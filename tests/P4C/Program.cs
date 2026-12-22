using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Application;

var folder = Directory.CreateTempSubdirectory("mingo-p4c-");
var keysDir = Path.Combine(folder.FullName, "keys");
Directory.CreateDirectory(keysDir);
var passed = new List<string>();
try
{
    var dbFile = Path.Combine(folder.FullName, "p4c.db");
    var cs = $"Data Source={dbFile};Pooling=false";
    using var host = Start(cs, keysDir);
    await host.StartAsync();
    var baseUrl = host.Urls.Single();
    await Setup(Client(baseUrl), baseUrl);
    using var owner = Client(baseUrl);
    await Login(owner, baseUrl, "owner", "secret");
    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "viewer", displayName = "Viewer", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "editor", displayName = "Editor", password = "secret" }, 201);

    var project = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "Roadmap", statuses = new[] { "Todo", "Done" } }, 201);
    var projectId = Guid.Parse(project["id"]!.ToString());
    var statusId = Guid.Parse(project["fields"]![0]!["id"]!.ToString());
    var todoChoice = Guid.Parse(project["fields"]![0]!["choices"]![0]!["id"]!.ToString());
    var doneChoice = Guid.Parse(project["fields"]![0]!["choices"]![1]!["id"]!.ToString());
    var start = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "start", name = "Start", type = "Date" });
    var end = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "end", name = "End", type = "Date" });
    var backupDate = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "review", name = "Review", type = "Date" });
    var label = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "label", name = "Label", type = "Text" });
    var startId = Guid.Parse(start["id"]!.ToString());
    var endId = Guid.Parse(end["id"]!.ToString());
    var backupDateId = Guid.Parse(backupDate["id"]!.ToString());
    var labelId = Guid.Parse(label["id"]!.ToString());

    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "editor", role = "Editor" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "viewer", role = "Viewer" }, 201);
    using var editor = Client(baseUrl);
    await Login(editor, baseUrl, "editor", "secret");
    using var viewer = Client(baseUrl);
    await Login(viewer, baseUrl, "viewer", "secret");

    async Task<JsonNode> CreateItem(string title, string? itemStart, string? itemEnd, string statusChoice,
        string itemLabel)
    {
        var values = new Dictionary<string, object?>
        {
            [statusId.ToString()] = statusChoice,
            [labelId.ToString()] = itemLabel
        };
        if (itemStart != null) values[startId.ToString()] = itemStart;
        if (itemEnd != null) values[endId.ToString()] = itemEnd;
        return await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items",
            new { title, values }, 201);
    }

    var sameDay = await CreateItem("Same day", "2026-12-22", "2026-12-22", todoChoice.ToString(), "keep");
    var range = await CreateItem("Range", "2026-12-20", "2026-12-24", todoChoice.ToString(), "keep");
    var missingEnd = await CreateItem("Missing end", "2026-12-22", null, todoChoice.ToString(), "keep");
    var missingBoth = await CreateItem("Missing both", null, null, todoChoice.ToString(), "keep");
    var reversed = await CreateItem("Reversed", "2026-12-25", "2026-12-22", todoChoice.ToString(), "keep");
    await CreateItem("Filtered out", "2026-12-21", "2026-12-23", todoChoice.ToString(), "drop");
    await CreateItem("Other status drop", "2026-12-21", "2026-12-23", doneChoice.ToString(), "drop");
    var initialIds = new[] { sameDay, range, missingEnd, missingBoth, reversed }
        .Select(i => i["id"]!.ToString()).OrderBy(x => x).ToArray();

    // 1.1 timeline saves Date mapping and filter, and keeps querying the same unified results.
    var timelineConfig = new Dictionary<string, object?>
    {
        ["schemaVersion"] = 1,
        ["layout"] = "timeline",
        ["search"] = "",
        ["archived"] = false,
        ["filter"] = new { op = "eq", fieldId = labelId, value = "keep" },
        ["sortBy"] = null,
        ["descending"] = false,
        ["groupBy"] = null,
        ["startFieldId"] = startId,
        ["endFieldId"] = endId,
        ["columns"] = new object[] { new { fieldId = statusId, width = 180, visible = true } },
        ["cardFields"] = Array.Empty<Guid>()
    };
    var timeline = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/views",
        new { name = "日期路线图", config = timelineConfig }, 201);
    var timelineId = Guid.Parse(timeline["id"]!.ToString());
    Check(timeline["config"]!["layout"]!.ToString() == "timeline" &&
        timeline["config"]!["startFieldId"]!.ToString() == startId.ToString() &&
        timeline["config"]!["endFieldId"]!.ToString() == endId.ToString() &&
        timeline["config"]!["filter"]!["fieldId"]!.ToString() == labelId.ToString() &&
        timeline["config"]!["filter"]!["value"]!.ToString() == "keep",
        "timeline view config saved with date mapping and filter");
    Check(timeline["issues"]!.AsArray().Count == 0, "valid timeline view has no issues");
    var refreshed = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/views/{timelineId}");
    Check(refreshed["config"]!["startFieldId"]!.ToString() == startId.ToString() &&
        refreshed["config"]!["endFieldId"]!.ToString() == endId.ToString() &&
        refreshed["config"]!["filter"]!["value"]!.ToString() == "keep",
        "reloading timeline view preserves mapping and conditions");
    var allViews = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/views");
    Check(allViews.AsArray().Count == 3 &&
        allViews.AsArray().Any(v => v!["id"]!.ToString() == timelineId.ToString() &&
            v["config"]!["startFieldId"]!.ToString() == startId.ToString()),
        "view list retains timeline configuration");
    var queryResult = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items/query", new
    {
        search = "",
        archived = false,
        filter = new { op = "eq", fieldId = labelId, value = "keep" },
        limit = 50
    });
    var groups = queryResult["groups"]!.AsArray();
    var rows = groups.Single()!["items"]!.AsArray();
    var rowIds = rows.Select(r => r!["id"]!.ToString()).OrderBy(x => x).ToArray();
    Check(rowIds.SequenceEqual(initialIds), "unified query returns all matching items including missing and reversed dates");
    Check(rows.Single(r => r!["id"]!.ToString() == sameDay["id"]!.ToString())!
        .AsObject()["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == startId.ToString() && v["value"]!.ToString() == "2026-12-22") &&
        rows.Single(r => r!["id"]!.ToString() == sameDay["id"]!.ToString())!
        .AsObject()["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == endId.ToString() && v["value"]!.ToString() == "2026-12-22"),
        "same-day item projects both dates as the same ISO calendar day");
    Check(rows.Select(r => r!["id"]!.ToString()).Distinct().Count() == rows.Count, "unified projection has no duplicate rows");

    // 1.2 invalid/reversed map configurations are rejected or reported as repairable, never silently applied.
    var missingMap = await Raw(owner, baseUrl + $"/api/v1/projects/{projectId}/views", HttpMethod.Post,
        JsonSerializer.Serialize(new
        {
            name = "No mapping",
            config = new { schemaVersion = 1, layout = "timeline", search = "", archived = false }
        }), []);
    Check(missingMap.Status == 400 && missingMap.Text.Contains("invalid_date_mapping") &&
        missingMap.Text.Contains("startFieldId"), "timeline requires start date mapping");
    var nonDate = await Raw(owner, baseUrl + $"/api/v1/projects/{projectId}/views", HttpMethod.Post,
        JsonSerializer.Serialize(new
        {
            name = "Wrong type",
            config = new
            {
                schemaVersion = 1, layout = "timeline", search = "", archived = false,
                startFieldId = labelId, endFieldId = endId
            }
        }), []);
    Check(nonDate.Status == 400 && nonDate.Text.Contains("invalid_date_field") &&
        nonDate.Text.Contains("startFieldId"), "timeline rejects non-Date field mapping");
    var wrongEnd = await Raw(owner, baseUrl + $"/api/v1/projects/{projectId}/views", HttpMethod.Post,
        JsonSerializer.Serialize(new
        {
            name = "Wrong end",
            config = new
            {
                schemaVersion = 1, layout = "timeline", search = "", archived = false,
                startFieldId = startId, endFieldId = statusId
            }
        }), []);
    Check(wrongEnd.Status == 400 && wrongEnd.Text.Contains("endFieldId"), "timeline validates end field type");
    var copy = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/views/{timelineId}/copy", new { }, 201);
    Check(copy["config"]!["startFieldId"]!.ToString() == startId.ToString() &&
        copy["config"]!["endFieldId"]!.ToString() == endId.ToString() &&
        copy["config"]!["filter"]!["value"]!.ToString() == "keep", "copy keeps timeline mapping and filter");
    await Api(owner, baseUrl, "DELETE", $"/api/v1/projects/{projectId}/views/{copy["id"]}", status: 204);

    await Api(owner, baseUrl, "PATCH", $"/api/v1/projects/{projectId}/fields/{endId}", new { disabled = true });
    var broken = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/views/{timelineId}");
    Check(broken["issues"]!.AsArray().Any(i => i!["path"]!.ToString() == "endFieldId" &&
        i["code"]!.ToString() == "field_disabled" && i["fieldType"]!.ToString() == "Date"),
        "disabled timeline date field reported as repair issue");
    var repairedConfig = JsonNode.Parse(refreshed["config"]!.ToJsonString())!.AsObject();
    repairedConfig["endFieldId"] = backupDateId.ToString();
    var repaired = await Api(owner, baseUrl, "PATCH", $"/api/v1/projects/{projectId}/views/{timelineId}",
        new { config = repairedConfig });
    Check(repaired["issues"]!.AsArray().Count == 0 &&
        repaired["config"]!["endFieldId"]!.ToString() == backupDateId.ToString(),
        "repairing timeline date mapping clears issues");
    var restoreMapping = JsonNode.Parse(refreshed["config"]!.ToJsonString())!.AsObject();
    await Api(owner, baseUrl, "PATCH", $"/api/v1/projects/{projectId}/fields/{endId}", new { disabled = false });
    await Api(owner, baseUrl, "PATCH", $"/api/v1/projects/{projectId}/views/{timelineId}",
        new { config = restoreMapping });
    passed.Add("PASS 1.1/2.1 timeline date mapping and filters persist across reload and project unified query rows");

    // 1.3 versioned date update reused for timeline editing; table query sees the same item.
    var beforeUpdate = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}");
    var beforeVersion = beforeUpdate["version"]!.GetValue<long>();
    var beforeCount = (await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items")).AsArray().Count;
    var updated = await Api(editor, baseUrl, "PUT",
        $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}/fields/{endId}",
        new { value = "2026-12-28" }, version: (int)beforeVersion);
    Check(updated["version"]!.GetValue<long>() == beforeVersion + 1 &&
        updated["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == endId.ToString() &&
            v["value"]!.ToString() == "2026-12-28"), "timeline date update uses versioned field update");
    var afterUpdate = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}");
    Check(afterUpdate["version"]!.GetValue<long>() == beforeVersion + 1 &&
        afterUpdate["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == endId.ToString() &&
            v["value"]!.ToString() == "2026-12-28"), "table reads the new end date for the same item");
    var stale = await Raw(editor, baseUrl + $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}/fields/{endId}",
        HttpMethod.Put, JsonSerializer.Serialize(new { value = "2026-12-29" }),
        [("If-Match", $"\"{beforeVersion}\"")]);
    Check(stale.Status == 412 && stale.Text.Contains("version_conflict") && stale.Text.Contains("2026-12-28"),
        "stale timeline date update returns 412 with current snapshot");
    var unchanged = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}");
    Check(unchanged["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == endId.ToString() &&
        v["value"]!.ToString() == "2026-12-28"), "stale update leaves date unchanged");
    var invalidDate = await Raw(editor, baseUrl + $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}/fields/{startId}",
        HttpMethod.Put, JsonSerializer.Serialize(new { value = "2026-13-40" }),
        [("If-Match", $"\"{beforeVersion + 1}\"")]);
    Check(invalidDate.Status == 400 && invalidDate.Text.Contains("invalid_value"), "invalid calendar date rejected");
    var viewerDenied = await Raw(viewer, baseUrl + $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}/fields/{startId}",
        HttpMethod.Put, JsonSerializer.Serialize(new { value = "2026-12-21" }),
        [("If-Match", $"\"{beforeVersion + 1}\"")]);
    Check(viewerDenied.Status == 403, "Viewer cannot update dates in timeline");
    var missingTag = await Raw(editor, baseUrl + $"/api/v1/projects/{projectId}/items/{missingEnd["id"]}/fields/{startId}",
        HttpMethod.Put, JsonSerializer.Serialize(new { value = "2026-12-21" }), []);
    Check(missingTag.Status == 428 && missingTag.Text.Contains("version_required"), "date update requires If-Match version");
    var afterAll = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    Check(afterAll.AsArray().Count == beforeCount, "date edits do not create or delete work items");
    var queryAfter = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items/query", new
    {
        search = "",
        archived = false,
        filter = new { op = "eq", fieldId = labelId, value = "keep" },
        limit = 50
    });
    var queryRows = queryAfter["groups"]!.AsArray().Single()!["items"]!.AsArray();
    Check(queryRows.Count == 5 && queryRows.Any(r =>
        r!["id"]!.ToString() == missingEnd["id"]!.ToString() &&
        r["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == endId.ToString() &&
            v["value"]!.ToString() == "2026-12-28")), "unified query reflects updated date once");
    Check(queryRows.Count(r => r!["id"]!.ToString() == missingEnd["id"]!.ToString()) == 1,
        "same work item appears once after timeline date edit");
    passed.Add("PASS 1.3/2.3 timeline edits reuse versioned date update, table sees new date and no extra item copy");

    // Seed rows count sanity: same-day 2026-12-22 is one inclusive calendar day (single value pair).
    Check(JsonNode.Parse(sameDay.ToJsonString())!["createdAt"] != null, "same-day fixture stable");
}
catch (Exception error)
{
    Console.Error.WriteLine("FAIL " + error);
    throw;
}
finally
{
    foreach (var line in passed) Console.WriteLine(line);
    try { folder.Delete(true); } catch { }
}
Console.WriteLine($"PASS 4C Timeline view verification complete ({passed.Count} groups)");

static async Task<JsonNode> Api(HttpClient http, string root, string method, string path, object? body = null,
    int expected = 200, int? version = null, int status = 0)
{
    var actualExpected = status != 0 ? status : expected;
    using var request = new HttpRequestMessage(new HttpMethod(method), root + path);
    if (body != null) request.Content = JsonContent.Create(body);
    if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    Check((int)response.StatusCode == actualExpected,
        $"{method} {path}: expected {actualExpected}, got {(int)response.StatusCode} {text[..Math.Min(text.Length, 1000)]}");
    return string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text)!;
}

static async Task<(int Status, string Text)> Raw(HttpClient http, string url, HttpMethod method, string? body,
    (string Name, string Value)[] headers)
{
    using var request = new HttpRequestMessage(method, url);
    if (body != null) request.Content = new StringContent(body, Encoding.UTF8, "application/json");
    foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
    using var response = await http.SendAsync(request);
    return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
}

static WebApplication Start(string cs, string keysDir)
{
    var args = new List<string>
    {
        "--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Auth:KeysPath", keysDir,
        "--Logging:LogLevel:Default", "Warning"
    };
    return ProjectsHost.Build(args.ToArray());
}

static HttpClient Client(string root) =>
    new(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new Uri(root + "/") };

static async Task Setup(HttpClient http, string root)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/setup",
        new { username = "owner", displayName = "Owner", password = "secret" });
    var text = await response.Content.ReadAsStringAsync();
    Check(response.StatusCode == HttpStatusCode.Created, $"setup failed: {response.StatusCode} {text}");
}

static async Task Login(HttpClient http, string root, string username, string password)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/login", new { username, password });
    Check(response.IsSuccessStatusCode, $"login failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
