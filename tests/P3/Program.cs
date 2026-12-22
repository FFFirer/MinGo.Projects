using Microsoft.AspNetCore.Builder;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using MinGo.Projects.Infrastructure;

var folder = Directory.CreateTempSubdirectory("mingo-p3-");
var keysDir = Path.Combine(folder.FullName, "keys");
Directory.CreateDirectory(keysDir);
try
{
    // 3A: legacy database setup, unauthenticated enforcement, repeated restart and logout.
    var legacyDb = Path.Combine(folder.FullName, "legacy.db");
    var legacyCs = $"Data Source={legacyDb};Pooling=false";
    var legacyProject = Guid.NewGuid();
    var options = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(legacyCs).Options;
    await using (var db = new ProjectsDb(options))
    {
        await db.GetService<IMigrator>().MigrateAsync("20261218173300_P2Views");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Projects (Id, Name, Description) VALUES ({legacyProject}, 'Legacy Prototype', '')");
    }
    await using (var app = Start(legacyCs, keysDir))
    {
        await app.StartAsync();
        var root = app.Urls.Single();
        using var anon = Client(root);
        var before = await anon.GetAsync(root + "/api/v1/projects");
        Check(before.StatusCode == HttpStatusCode.Unauthorized, "unauthenticated list rejected");
        var status = await Json(anon.GetAsync(root + "/api/v1/auth/status"));
        Check(status["initialized"]!.GetValue<bool>() == false && status["user"] == null, "not auto claimed");
        var owner = await Setup(Client(root), root);
        Check(owner["username"]!.ToString() == "owner", "setup owner");
        using var legacyOwner = Client(root);
        await Login(legacyOwner, root, "owner", "secret");
        var projects = await Json(legacyOwner.GetAsync(root + "/api/v1/projects"));
        Check(projects.AsArray().Any(p => p!["id"]!.ToString() == legacyProject.ToString()), "legacy project assigned to first owner");
        using (var repeat = Client(root))
        {
            using var setupAgain = await repeat.PostAsJsonAsync(root + "/api/v1/auth/setup",
                new { username = "intruder", displayName = "Intruder", password = "secret" });
            Check(setupAgain.StatusCode == HttpStatusCode.Conflict, "setup one-time");
        }
        using var logout = await legacyOwner.PostAsync(root + "/api/v1/auth/logout", null);
        Check(logout.StatusCode == HttpStatusCode.NoContent, "logout");
        var afterLogout = await legacyOwner.GetAsync(root + "/api/v1/projects");
        Check(afterLogout.StatusCode == HttpStatusCode.Unauthorized, "logged out request unauthorized");
        await app.StopAsync();
    }
    await using (var app = Start(legacyCs, keysDir))
    {
        await app.StartAsync();
        var root = app.Urls.Single();
        using var legacyOwnerRestart = Client(root);
        await Login(legacyOwnerRestart, root, "owner", "secret");
        using var setupAgain = await legacyOwnerRestart.PostAsJsonAsync(root + "/api/v1/auth/setup",
            new { username = "other", displayName = "Other", password = "secret" });
        Check(setupAgain.StatusCode == HttpStatusCode.Conflict, "restart keeps initialized account");
        var projects = await Json(legacyOwnerRestart.GetAsync(root + "/api/v1/projects"));
        Check(projects.AsArray().Count == 1 && projects[0]!["name"]!.ToString() == "Legacy Prototype", "restart preserves project");
        await app.StopAsync();
    }
    Console.WriteLine("PASS 3A setup, no auto-claim, logout, restart persistence");

    // 3A: role matrix, last owner, and multi-user fields.
    var dbFile = Path.Combine(folder.FullName, "p3.db");
    var cs = $"Data Source={dbFile};Pooling=false";
    using var host = Start(cs, keysDir);
    host.MapGet("/api/v1/test-failure", (Microsoft.AspNetCore.Http.RequestDelegate)(_ =>
        throw new InvalidOperationException("secret-stack-marker")));
    await host.StartAsync();
    var baseUrl = host.Urls.Single();
    await Setup(Client(baseUrl), baseUrl);
    using var ownerHttp = Client(baseUrl);
    await Login(ownerHttp, baseUrl, "owner", "secret");
    async Task Problem(HttpClient client, string method, string path, int status, string? body = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (body != null) request.Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        var problem = JsonNode.Parse(text)!;
        Check((int)response.StatusCode == status && problem["status"]!.GetValue<int>() == status, "problem status " + path);
        Check(response.Content.Headers.ContentType?.MediaType == "application/problem+json", "problem content type");
        foreach (var key in new[] { "type", "title", "instance", "code", "traceId" })
            Check(!string.IsNullOrEmpty(problem[key]?.ToString()), "problem " + key);
        Check(problem["instance"]!.ToString() == path && problem["detail"] == null &&
            !text.Contains("secret-stack-marker") && !text.Contains("InvalidOperationException"), "safe problem details");
    }
    using (var anonymous = Client(baseUrl))
    {
        await Problem(anonymous, "GET", "/api/v1/projects", 401);
        foreach (var path in new[] { "/api/projects", "/api/v2/projects", "/api/v1/unknown" })
            await Problem(anonymous, "GET", path, 404);
    }
    await Problem(ownerHttp, "POST", "/api/v1/projects", 400, "{");
    await Problem(ownerHttp, "POST", "/api/v1/projects", 400, "{\"name\":\" \"}");
    await Problem(ownerHttp, "GET", "/api/v1/test-failure", 500);
    var contract = await Json(ownerHttp.GetAsync(baseUrl + "/openapi/v1.json"));
    var responses = contract["paths"]!["/api/v1/projects/{projectId}/items/{id}"]!["patch"]!["responses"]!;
    Check(responses["412"] != null && responses["428"] != null, "OpenAPI concurrency responses");
    Console.WriteLine("PASS v1 problem contract, binding, unknown versions and safe exceptions");
    var project = await Api(ownerHttp, baseUrl, "POST", "/api/v1/projects", new { name = "Team", statuses = new[] { "Todo", "Dev", "Done" } }, 201);
    var pid = project["id"]!.ToString();
    var statusId = project["fields"]![0]!["id"]!.ToString();
    var statusChoices = project["fields"]![0]!["choices"]!.AsArray().Select(c => c!["id"]!.ToString()).ToArray();
    var editorUser = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "editor", displayName = "Editor", password = "secret" }, 201);
    var viewerUser = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "viewer", displayName = "Viewer", password = "secret" }, 201);
    var outsiderUser = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "outsider", displayName = "Outsider", password = "secret" }, 201);
    var foundUsers = await Json(ownerHttp.GetAsync(baseUrl + "/api/v1/users?search=OUTSIDER"));
    Check(foundUsers.AsArray().Count == 1 && foundUsers[0]!["id"]!.ToString() == outsiderUser["id"]!.ToString(), "admin searches username case insensitively");
    Check(foundUsers[0]!.AsObject().Count == 3, "account list exposes only public identity fields");
    var sameName = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "outsider-copy", displayName = "Outsider", password = "initial-password" }, 201);
    Check((await Json(ownerHttp.GetAsync(baseUrl + "/api/v1/users?search=Outsider"))).AsArray().Count == 2, "duplicate display names allowed and searchable");
    await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "OUTSIDER", displayName = "Other", password = "private-failure-password" }, 409);
    using (var createdHttp = Client(baseUrl))
    {
        await Login(createdHttp, baseUrl, "outsider-copy", "initial-password");
        Check((await Json(createdHttp.GetAsync(baseUrl + "/api/v1/projects"))).AsArray().Count == 0, "new account can log in and has no project membership");
        using var deniedList = await createdHttp.GetAsync(baseUrl + "/api/v1/users");
        Check(deniedList.StatusCode == HttpStatusCode.Forbidden && !(await deniedList.Content.ReadAsStringAsync()).Contains("outsider"), "ordinary account cannot enumerate accounts");
    }
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/members", new { username = "editor", role = "Editor" }, 201);
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/members", new { username = "viewer", role = "Viewer" }, 201);

    using var editorHttp = Client(baseUrl);
    await Login(editorHttp, baseUrl, "editor", "secret");
    using var viewerHttp = Client(baseUrl);
    await Login(viewerHttp, baseUrl, "viewer", "secret");
    await Api(viewerHttp, baseUrl, "POST", "/api/v1/users", new { username = "denied", password = "secret" }, 403);
    using var outsiderHttp = Client(baseUrl);
    await Login(outsiderHttp, baseUrl, "outsider", "secret");

    Check((await outsiderHttp.GetAsync(baseUrl + "/api/v1/projects")).StatusCode == HttpStatusCode.OK &&
        (await Json(outsiderHttp.GetAsync(baseUrl + "/api/v1/projects"))).AsArray().Count == 0, "outsider list empty");
    Check((await outsiderHttp.GetAsync(baseUrl + $"/api/v1/projects/{pid}")).StatusCode == HttpStatusCode.NotFound, "outsider cannot enumerate project");
    Check((await outsiderHttp.GetAsync(baseUrl + $"/api/v1/projects/{pid}/views")).StatusCode == HttpStatusCode.NotFound, "outsider views 404");
    Check((await outsiderHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/items", new { title = "x" })).StatusCode == HttpStatusCode.NotFound, "outsider write 404");
    await Problem(viewerHttp, "POST", $"/api/v1/projects/{pid}/items", 403, "{\"title\":\"denied\"}");
    Check((await viewerHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/items", new { title = "x" })).StatusCode == HttpStatusCode.Forbidden, "viewer write forbidden");
    Check((await viewerHttp.GetAsync(baseUrl + $"/api/v1/projects/{pid}/items")).StatusCode == HttpStatusCode.OK, "viewer reads items");
    var editorItem = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Editor task" }, 201);
    var editorItemId = editorItem["id"]!.ToString();
    var patched = await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{editorItemId}", new { title = "Editor renamed" }, 200, 1);
    Check(patched["version"]!.ToString() == "2", "editor edits item");
    var editorField = await editorHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/fields/", new { key = "nope", name = "Nope", type = "Text" });
    Check(editorField.StatusCode == HttpStatusCode.Forbidden, "editor cannot manage fields");
    var editorMember = await editorHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/members", new { username = "outsider", role = "Editor" });
    Check(editorMember.StatusCode == HttpStatusCode.Forbidden, "editor cannot manage members");
    Check((await viewerHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/fields/", new { key = "nope", name = "Nope", type = "Text" })).StatusCode == HttpStatusCode.Forbidden, "viewer cannot manage fields");

    // Last owner protection and non-owner role changes.
    var ownerId = (await Json(ownerHttp.GetAsync(baseUrl + "/api/v1/auth/me")))["id"]!.ToString();
    var editorId = editorUser["id"]!.ToString();
    var viewerId = viewerUser["id"]!.ToString();
    var outsiderId = outsiderUser["id"]!.ToString();
    var editorChange = await editorHttp.PatchAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/members/{viewerId}", new { role = "Editor" });
    Check(editorChange.StatusCode == HttpStatusCode.Forbidden, "ordinary member cannot change roles");
    await Api(ownerHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/members/{ownerId}", new { role = "Viewer" }, 409);
    await Api(ownerHttp, baseUrl, "DELETE", $"/api/v1/projects/{pid}/members/{ownerId}", null, 409);
    var secondOwner = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users", new { username = "owner2", displayName = "Owner 2", password = "secret" }, 201);
    var secondOwnerId = secondOwner["id"]!.ToString();
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/members", new { username = "owner2", role = "Owner" }, 201);
    using var owner2Http = Client(baseUrl);
    await Login(owner2Http, baseUrl, "owner2", "secret");
    var concurrent = await Task.WhenAll(
        ownerHttp.PatchAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/members/{secondOwnerId}", new { role = "Editor" }),
        owner2Http.DeleteAsync(baseUrl + $"/api/v1/projects/{pid}/members/{ownerId}"));
    var membersResponse = await ownerHttp.GetAsync(baseUrl + $"/api/v1/projects/{pid}/members");
    if (!membersResponse.IsSuccessStatusCode)
    {
        membersResponse.Dispose();
        membersResponse = await owner2Http.GetAsync(baseUrl + $"/api/v1/projects/{pid}/members");
    }
    var membersText = await membersResponse.Content.ReadAsStringAsync();
    Check(membersResponse.IsSuccessStatusCode, $"members after concurrent owner changes: {(int)membersResponse.StatusCode} {membersText}");
    var membersAfter = JsonNode.Parse(membersText)!;
    Check(membersAfter.AsArray().Count(m => m!["role"]!.ToString() == "Owner") >= 1, "at least one owner remains");
    Check(concurrent.Any(r => r.StatusCode is HttpStatusCode.OK or HttpStatusCode.NoContent), "one concurrent owner change succeeds");
    var activeOwnerId = membersAfter.AsArray().First(m => m!["role"]!.ToString() == "Owner")!["userId"]!.ToString();
    var ownerClient = activeOwnerId == ownerId ? ownerHttp : owner2Http;
    var ownerClientUrl = baseUrl;

    // User field multi-select validation.
    var userField = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/fields/", new { key = "owners", name = "负责人", type = "User" }, 200);
    var userFieldId = userField["id"]!.ToString();
    Check(userField["disabled"]!.GetValue<bool>() == false, "User field enabled");
    var userItem = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Owned" }, 201);
    var userId = userItem["id"]!.ToString();
    await Api(ownerClient, ownerClientUrl, "PUT", $"/api/v1/projects/{pid}/items/{userId}/fields/{userFieldId}",
        new { value = new[] { activeOwnerId, editorId, editorId } }, 200, 1);
    var withUsers = await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items/{userId}");
    var userValue = withUsers["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == userFieldId)!["value"]!.AsArray()
        .Select(v => v!.ToString()).OrderBy(x => x).ToArray();
    Check(userValue.Length == 2 && userValue.Contains(activeOwnerId) && userValue.Contains(editorId), "multi user deduplicated");
    await Api(ownerClient, ownerClientUrl, "PUT", $"/api/v1/projects/{pid}/items/{userId}/fields/{userFieldId}",
        new { value = new[] { activeOwnerId, outsiderId } }, 400, 2);
    var afterInvalidUser = await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items/{userId}");
    Check(afterInvalidUser["version"]!.ToString() == "2", "invalid member rejected without version bump");
    await Api(ownerClient, ownerClientUrl, "DELETE", $"/api/v1/projects/{pid}/items/{userId}/fields/{userFieldId}", null, 200, 2);
    Console.WriteLine("PASS 3A role matrix, last owner protection, User field multi-select");

    // 3B: comments, parent hierarchy, and transactional activity diff.
    var comment = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items/{editorItemId}/comments",
        new { body = "First comment" }, 201);
    Check(comment["authorDisplayName"]!.ToString() == "Editor" && comment["createdAt"] != null, "comment author/time");
    var comments = await Api(viewerHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{editorItemId}/comments");
    Check(comments.AsArray().Count == 1 && comments[0]!["body"]!.ToString() == "First comment", "viewer reads comment");
    var viewerComment = await viewerHttp.PostAsJsonAsync(baseUrl + $"/api/v1/projects/{pid}/items/{editorItemId}/comments", new { body = "Reply" });
    Check(viewerComment.StatusCode == HttpStatusCode.Forbidden, "viewer reply rejected");
    Check((await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items/{editorItemId}/comments")).AsArray().Count == 1, "rejected reply not stored");

    var parentItem = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Parent" }, 201);
    var childItem = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Child" }, 201);
    var grandItem = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Grand" }, 201);
    var parentId = parentItem["id"]!.ToString();
    var childId = childItem["id"]!.ToString();
    var grandId = grandItem["id"]!.ToString();
    var otherProject = await Api(ownerHttp, baseUrl, "POST", "/api/v1/projects", new { name = "Other" }, 201);
    var foreignItem = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{otherProject["id"]}/items", new { title = "Foreign" }, 201);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{childId}", new { parentId }, 200, 1);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{grandId}", new { parentId = childId }, 200, 1);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{parentId}", new { parentId }, 400, 1);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{parentId}", new { parentId = childId }, 400, 1);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{parentId}", new { parentId = grandId }, 400, 1);
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{childId}", new { parentId = foreignItem["id"] }, 400, 2);
    var childAfter = await Api(editorHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{childId}");
    Check(childAfter["parentId"]!.ToString() == parentId, "parent stays unchanged after rejected updates");
    var parentAfter = await Api(editorHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{parentId}");
    Check(parentAfter["parentId"] == null, "self/descendant parent rejected");

    var activityBefore = await Api(viewerHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{childId}/activity");
    var countBefore = activityBefore.AsArray().Count;
    var childCurrent = await Api(editorHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{childId}");
    await Api(editorHttp, baseUrl, "PUT", $"/api/v1/projects/{pid}/items/{childId}/fields/{statusId}",
        new { value = statusChoices[1] }, 200, int.Parse(childCurrent["version"]!.ToString()));
    var successful = await Api(editorHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{childId}");
    await Api(editorHttp, baseUrl, "PUT", $"/api/v1/projects/{pid}/items/{childId}/fields/{statusId}",
        new { value = statusChoices[2] }, 412, int.Parse(childCurrent["version"]!.ToString()));
    var activityAfter = await Api(viewerHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{childId}/activity");
    var fieldActivities = activityAfter.AsArray().Where(a => a!["type"]!.ToString() == "field.updated").ToArray();
    Check(fieldActivities.Length == 1 && fieldActivities[0]!["actorDisplayName"]!.ToString() == "Editor" &&
        fieldActivities[0]!["createdAt"] != null &&
        fieldActivities[0]!["oldValue"]!.ToString() == statusChoices[0] &&
        fieldActivities[0]!["newValue"]!.ToString() == statusChoices[1], "activity records old/new actor/time");
    Check(activityAfter.AsArray().Count == countBefore + 1, "failed field update adds no activity");
    Check(successful["version"]!.ToString() == "3", "failed update leaves version");
    Console.WriteLine("PASS 3B comments, hierarchy cycle checks, transactional activity diff");

    // 3C: 412 current snapshot and SSE authorization lifecycle.
    var conflictItem = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "Conflict", body = "base" }, 201);
    var conflictId = conflictItem["id"]!.ToString();
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{conflictId}", new { body = "first" }, 200, 1);
    await Problem(editorHttp, "PATCH", $"/api/v1/projects/{pid}/items/{conflictId}", 428, "{\"body\":\"missing version\"}");
    var conflict = await PutRaw(editorHttp, baseUrl + $"/api/v1/projects/{pid}/items/{conflictId}", new { body = "second" }, 1);
    Check(conflict.Status == 412, "stale body update 412");
    var conflictBody = JsonNode.Parse(conflict.Body)!;
    Check(conflictBody["current"]!["body"]!.ToString() == "first" && conflictBody["current"]!["version"]!.ToString() == "2", "412 includes current snapshot");
    // The conflict body is expected to carry the latest item snapshot.
    Check((await Api(editorHttp, baseUrl, "GET", $"/api/v1/projects/{pid}/items/{conflictId}"))["body"]!.ToString() == "first", "conflict did not overwrite");
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{conflictId}", new { body = "second" }, 200, 2);

    await Api(ownerClient, baseUrl, "PATCH", $"/api/v1/projects/{pid}/fields/{userFieldId}",
        new { defaultValue = new[] { viewerId, editorId } }, 200);
    // SSE stream: viewer sees committed change, then removal closes connection and reconnect is rejected.
    using var sseClient = Client(baseUrl);
    await Login(sseClient, baseUrl, "viewer", "secret");
    using var sse = await sseClient.GetAsync(baseUrl + $"/api/v1/projects/{pid}/events", HttpCompletionOption.ResponseHeadersRead);
    Check(sse.StatusCode == HttpStatusCode.OK && sse.Content.Headers.ContentType?.MediaType == "text/event-stream", "SSE authorized");
    using var stream = await sse.Content.ReadAsStreamAsync();
    using var reader = new StreamReader(stream);
    await ReadLine(reader); await ReadLine(reader); // connected comment + blank
    var eventTask = ReadEvent(reader, "item.changed");
    await Api(editorHttp, baseUrl, "PATCH", $"/api/v1/projects/{pid}/items/{conflictId}", new { title = "Live" }, 200, 3);
    var itemEvent = await eventTask;
    Check(itemEvent.Contains(conflictId) && itemEvent.Contains("\"version\":4"), "SSE pushes ID and version");
    var revokedTask = ReadEvent(reader, "access.revoked");
    await Api(ownerClient, ownerClientUrl, "DELETE", $"/api/v1/projects/{pid}/members/{viewerId}", null, 204);
    await revokedTask;
    var afterRemoval = await Api(ownerClient, baseUrl, "POST", $"/api/v1/projects/{pid}/items", new { title = "After removal" }, 201);
    var assigned = afterRemoval["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == userFieldId)!["value"]!.AsArray();
    Check(assigned.Count == 1 && assigned[0]!.ToString() == editorId, "removed member pruned from defaults");
    Check(await ReadLine(reader, 3000) == null, "SSE closes after member removal");
    using var reconnect = await sseClient.GetAsync(baseUrl + $"/api/v1/projects/{pid}/events");
    Check(reconnect.StatusCode == HttpStatusCode.NotFound, "removed member SSE reconnect rejected");
    Console.WriteLine("PASS 3C conflict snapshot, authorized SSE, removal closes stream");

    // P5 server contract: computed admin capability, admin API guard and quick-create field overrides.
    var ownerStatus = await Json(ownerHttp.GetAsync(baseUrl + "/api/v1/auth/status"));
    var editorStatus = await Json(editorHttp.GetAsync(baseUrl + "/api/v1/auth/status"));
    Check(ownerStatus["isAdmin"]!.GetValue<bool>() && !editorStatus["isAdmin"]!.GetValue<bool>(),
        "auth status exposes computed IsAdmin capability");
    var adminCaps = await Api(ownerHttp, baseUrl, "GET", "/api/v1/admin/capabilities");
    Check(adminCaps["isAdmin"]!.GetValue<bool>() && adminCaps["account"]!["username"]!.ToString() == "owner" &&
        adminCaps["groups"]!.AsArray().Any(g => g!["id"]!.ToString() == "overview"), "admin capabilities from session");
    var deniedAdmin = await Api(editorHttp, baseUrl, "GET", "/api/v1/admin/capabilities", null, 403);
    Check(deniedAdmin["code"]!.ToString() == "forbidden" && deniedAdmin["account"] == null && deniedAdmin["groups"] == null,
        "project owner denied admin API without sensitive data");
    using (var anonAdmin = Client(baseUrl))
    {
        using var response = await anonAdmin.GetAsync(baseUrl + "/api/v1/admin/capabilities");
        Check(response.StatusCode == HttpStatusCode.Unauthorized, "anonymous admin API denied");
    }
    var overridden = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items",
        new { title = "Override", values = new Dictionary<string, object?> { [statusId] = statusChoices[1] } }, 201);
    Check(overridden["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == statusId && v["value"]!.ToString() == statusChoices[1]),
        "create item explicit field value overrides status default");
    var optionalField = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/fields/",
        new { key = "quick_optional", name = "Quick Optional", type = "SingleSelect", choices = new[] { "A", "B" } }, 200);
    var optionalId = optionalField["id"]!.ToString();
    var optionalChoice = optionalField["choices"]![0]!["id"]!.ToString();
    await Api(ownerClient, ownerClientUrl, "PATCH", $"/api/v1/projects/{pid}/fields/{optionalId}",
        new { defaultValue = optionalChoice }, 200);
    var cleared = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items",
        new { title = "Cleared", values = new Dictionary<string, object?> { [optionalId] = null } }, 201);
    Check(!cleared["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == optionalId),
        "create item explicit null clears optional default");
    var countBeforeBad = (await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items")).AsArray().Count;
    var badStatus = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items",
        new { title = "BadOverride", values = new Dictionary<string, object?> { [statusId] = null } }, 400);
    Check(badStatus["code"]!.ToString() == "status_required" &&
        (await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items")).AsArray().Count == countBeforeBad,
        "required status cannot be cleared by quick-create override");
    var badValuesArray = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items",
        new { title = "BadValuesArray", values = new[] { "not-an-object" } }, 400);
    Check(badValuesArray["code"]!.ToString() == "invalid_input", "non-object values array returns type error");
    var badValuesString = await Api(ownerClient, ownerClientUrl, "POST", $"/api/v1/projects/{pid}/items",
        new { title = "BadValuesString", values = "not-an-object" }, 400);
    Check(badValuesString["code"]!.ToString() == "invalid_input", "non-object values string returns type error");
    Check((await Api(ownerClient, ownerClientUrl, "GET", $"/api/v1/projects/{pid}/items")).AsArray().Count == countBeforeBad,
        "invalid values request creates no work item");
    Console.WriteLine("PASS P5 admin capability guard and quick-create field overrides");

    // 3D: backup/restore, persisted keys, same-origin static hosting, health and migration gate.
    var webRoot = Path.Combine(folder.FullName, "web");
    Directory.CreateDirectory(webRoot);
    await File.WriteAllTextAsync(Path.Combine(webRoot, "index.html"), "<html><body>MINGO_SPA</body></html>");
    var backupPath = Path.Combine(folder.FullName, "backup", "projects.db");
    Check(ProjectsHost.RunDatabaseTool(new[] { "--backup", dbFile, backupPath }) == 0, "backup succeeds");
    // Mutate production DB after backup.
    await Api(ownerClient, ownerClientUrl, "PATCH", $"/api/v1/projects/{pid}", new { name = "Mutated after backup" }, 200);
    await host.StopAsync();
    var restoredDir = Path.Combine(folder.FullName, "restored");
    var restoredDb = Path.Combine(restoredDir, "projects.db");
    Check(ProjectsHost.RunDatabaseTool(new[] { "--restore", backupPath, restoredDb }) == 0, "restore succeeds");
    await using (var restored = Start($"Data Source={restoredDb};Pooling=false", keysDir, webRoot))
    {
        await restored.StartAsync();
        var root = restored.Urls.Single();
        // Existing owner cookie survives restart because data protection keys are persisted.
        using var health = await ownerClient.GetAsync(root + "/health");
        Check(health.StatusCode == HttpStatusCode.OK && (await health.Content.ReadAsStringAsync()).Contains("Healthy"), "health healthy");
        using (var anonymous = Client(root))
        {
            foreach (var path in new[] { "/api/projects", "/api/v2/projects", "/api/v1/unknown" })
                await Problem(anonymous, "GET", path, 404);
        }
        var restoredProjects = await Api(ownerClient, root, "GET", "/api/v1/projects");
        var restoredProject = restoredProjects.AsArray()!.Single(p => p!["id"]!.ToString() == pid);
        Check(restoredProject!["name"]!.ToString() == "Team", "restore recovers project");
        var restoredFields = (await Api(ownerClient, root, "GET", $"/api/v1/projects/{pid}/fields/")).AsArray();
        Check(restoredFields.Any(f => f!["key"]!.ToString() == "owners"), "restore recovers fields");
        var restoredViews = await Api(ownerClient, root, "GET", $"/api/v1/projects/{pid}/views");
        Check(restoredViews.AsArray().Count == 2, "restore recovers views");
        var restoredMembers = await Api(ownerClient, root, "GET", $"/api/v1/projects/{pid}/members");
        Check(restoredMembers.AsArray().Any(m => m!["userId"]!.ToString() == editorId && m!["role"]!.ToString() == "Editor"), "restore recovers members");
        using var relogin = Client(root);
        await Login(relogin, root, "editor", "secret");
        Check((await Json(relogin.GetAsync(root + "/api/v1/auth/me")))["username"]!.ToString() == "editor", "member login after restore");
        using var spa = await ownerClient.GetAsync(root + "/");
        Check(spa.StatusCode == HttpStatusCode.OK && (await spa.Content.ReadAsStringAsync()).Contains("MINGO_SPA"), "same-origin SPA page");
        using var deep = await ownerClient.GetAsync(root + "/projects/abc/views/def");
        Check(deep.StatusCode == HttpStatusCode.OK && (await deep.Content.ReadAsStringAsync()).Contains("MINGO_SPA"), "SPA fallback");
        await restored.StopAsync();
    }
    await using (var prior = new ProjectsDb(new DbContextOptionsBuilder<ProjectsDb>()
        .UseSqlite($"Data Source={Path.Combine(folder.FullName, "prior.db")};Pooling=false").Options))
    {
        await prior.GetService<IMigrator>().MigrateAsync("20261219035703_P3AccessCollaboration");
        foreach (var name in new[] { "initial", "another" })
            await prior.Database.ExecuteSqlInterpolatedAsync(
                $"INSERT INTO Users (Id, Username, NormalizedUsername, DisplayName, PasswordHash, PasswordSalt, CreatedAt) VALUES ({Guid.NewGuid()}, {name}, {name}, {name}, '', '', {DateTime.UtcNow})");
        var projectId = Guid.NewGuid();
        var memberId = await prior.Users.Where(u => u.Username == "initial").Select(u => u.Id).SingleAsync();
        var stale = JsonSerializer.Serialize(new[] { memberId, Guid.NewGuid() });
        await prior.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Projects (Id, Name, Description) VALUES ({projectId}, 'Existing', '')");
        await prior.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO ProjectMembers (ProjectId, UserId, Role, CreatedAt) VALUES ({projectId}, {memberId}, 'Owner', {DateTime.UtcNow})");
        await prior.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Fields (Id, ProjectId, Name, Key, Type, Position, Disabled, DefaultJson) VALUES ({Guid.NewGuid()}, {projectId}, 'Assignee', 'assignee', 'User', 1, 0, {stale})");
        await prior.Database.MigrateAsync();
        Check((await prior.Fields.SingleAsync()).DefaultJson == JsonSerializer.Serialize(new[] { memberId }), "upgrade repairs stale defaults");
        Check((await prior.Users.SingleAsync(u => u.IsAdmin)).Username == "initial", "only original account becomes administrator");
    }

    // Pending migrations gate: production app does not auto-migrate and reports unhealthy.
    var oldDb = Path.Combine(folder.FullName, "old.db");
    var oldCs = $"Data Source={oldDb};Pooling=false";
    var oldOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(oldCs).Options;
    await using (var old = new ProjectsDb(oldOptions))
        await old.GetService<IMigrator>().MigrateAsync("20261218173300_P2Views");
    await using (var broken = ProjectsHost.Build([
        "--environment", "Production", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", oldCs, "--Logging:LogLevel:Default", "Critical"]))
    {
        await broken.StartAsync();
        using var client = new HttpClient();
        using var health = await client.GetAsync(broken.Urls.Single() + "/health");
        Check(health.StatusCode == HttpStatusCode.ServiceUnavailable &&
            (await health.Content.ReadAsStringAsync()).Contains("pending_migrations"), "pending migrations unhealthy");
        await broken.StopAsync();
    }
    Check(ProjectsHost.RunMigrations(new[] { "--migrate", "--ConnectionStrings:Projects", oldCs,
        "--Logging:LogLevel:Default", "Critical" }) == 0, "migration entrypoint succeeds");
    var originalError = Console.Error;
    Console.SetError(TextWriter.Null);
    try
    {
        Check(ProjectsHost.RunMigrations(new[] { "--migrate", "--ConnectionStrings:Projects",
            $"Data Source={folder.FullName};Pooling=false", "--Logging:LogLevel:Default", "Critical" }) == 1, "failed migration returns non-zero");
    }
    finally { Console.SetError(originalError); }
    Console.WriteLine("PASS 3D backup/restore, persisted keys, same-origin hosting, health and migration gate");

    await host.StopAsync();
}
finally
{
    folder.Delete(true);
}

static WebApplication Start(string cs, string keysDir, string? webRoot = null)
{
    var args = new List<string> {
        "--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Auth:KeysPath", keysDir,
        "--Logging:LogLevel:Default", "Critical"
    };
    if (webRoot != null) { args.Add("--WebRoot"); args.Add(webRoot); }
    return ProjectsHost.Build(args.ToArray());
}

static HttpClient Client(string root) =>
    new(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new Uri(root + "/") };

static async Task<JsonNode> Setup(HttpClient http, string root)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/setup",
        new { username = "owner", displayName = "Owner", password = "secret" });
    var text = await response.Content.ReadAsStringAsync();
    Check(response.StatusCode == HttpStatusCode.Created, $"setup failed: {response.StatusCode} {text}");
    return JsonNode.Parse(text)!;
}

static async Task Login(HttpClient http, string root, string username, string password)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/login",
        new { username, password });
    Check(response.IsSuccessStatusCode, $"login failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
}

static async Task<JsonNode> Api(HttpClient http, string root, string method, string path, object? body = null,
    int expected = 200, int? version = null)
{
    using var request = new HttpRequestMessage(new HttpMethod(method), root + path);
    if (body != null) request.Content = JsonContent.Create(body);
    if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    Check((int)response.StatusCode == expected, $"{method} {path}: {response.StatusCode} {text[..Math.Min(text.Length, 1000)]}");
    return string.IsNullOrEmpty(text) ? new JsonObject() : JsonNode.Parse(text)!;
}

static async Task<JsonNode> Json(Task<HttpResponseMessage> pending)
{
    using var response = await pending;
    var text = await response.Content.ReadAsStringAsync();
    Check(response.IsSuccessStatusCode, $"GET failed: {response.StatusCode} {text}");
    return JsonNode.Parse(text)!;
}

static async Task<(int Status, string Body)> PutRaw(HttpClient http, string url, object body, int version)
{
    using var request = new HttpRequestMessage(HttpMethod.Patch, url) { Content = JsonContent.Create(body) };
    request.Headers.Add("If-Match", $"\"{version}\"");
    using var response = await http.SendAsync(request);
    return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
}

static async Task<string?> ReadLine(StreamReader reader, int timeoutMs = 5000)
{
    var task = reader.ReadLineAsync();
    var done = await Task.WhenAny(task, Task.Delay(timeoutMs));
    if (done != task) throw new TimeoutException("SSE read timed out");
    return await task;
}

static async Task<string> ReadEvent(StreamReader reader, string expected, int timeoutMs = 5000)
{
    var gate = DateTime.UtcNow.AddMilliseconds(timeoutMs);
    while (DateTime.UtcNow < gate)
    {
        var line = await ReadLine(reader, Math.Max(100, (int)(gate - DateTime.UtcNow).TotalMilliseconds));
        if (line == null) throw new Exception($"SSE closed before {expected}");
        if (!line.StartsWith("event: ")) continue;
        var name = line[7..];
        var data = await ReadLine(reader);
        await ReadLine(reader);
        if (name == expected) return data ?? "";
    }
    throw new TimeoutException("SSE event timed out");
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
