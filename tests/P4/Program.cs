using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using MinGo.Projects.Application;
using MinGo.Projects.Infrastructure;

var folder = Directory.CreateTempSubdirectory("mingo-p4-");
var keysDir = Path.Combine(folder.FullName, "keys");
Directory.CreateDirectory(keysDir);
var originalOut = Console.Out;
var logCapture = new StringWriter();
var passed = new List<string>();
var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
try
{
    // 4A storage: empty/old migration, preserving existing data.
    var oldDb = Path.Combine(folder.FullName, "old.db");
    var oldCs = $"Data Source={oldDb};Pooling=false";
    var oldOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(oldCs).Options;
    var legacyProject = Guid.NewGuid();
    var legacyItem = Guid.NewGuid();
    var legacyUser = Guid.NewGuid();
    var legacyField = Guid.NewGuid();
    var legacyChoice = Guid.NewGuid();
    await using (var old = new ProjectsDb(oldOptions))
    {
        await old.GetService<IMigrator>().MigrateAsync("20261219131630_AccountAdministration");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Users (Id, IsAdmin, Username, NormalizedUsername, DisplayName, PasswordHash, PasswordSalt, CreatedAt) VALUES ({legacyUser}, 1, 'legacy', 'legacy', 'Legacy', '', '', {DateTime.UtcNow})");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Projects (Id, Name, Description) VALUES ({legacyProject}, 'Legacy', '')");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Fields (Id, ProjectId, Key, Name, Type, Position, Disabled, DefaultJson) VALUES ({legacyField}, {legacyProject}, 'status', 'Status', 'SingleSelect', 0, 0, NULL)");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Choice (Id, FieldId, Name, Position) VALUES ({legacyChoice}, {legacyField}, 'Open', 0)");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Items (Id, ProjectId, Number, Title, Body, Rank, IsArchived, Version, CreatedAt) VALUES ({legacyItem}, {legacyProject}, 1, 'Legacy item', 'Body', '000000000001', 0, 1, {DateTime.UtcNow})");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Comments (Id, ProjectId, WorkItemId, AuthorId, Body, CreatedAt) VALUES ({Guid.NewGuid()}, {legacyProject}, {legacyItem}, {legacyUser}, 'Legacy comment', {DateTime.UtcNow})");
        await old.Database.MigrateAsync();
        Check(await old.Items.CountAsync() == 1 && await old.Comments.CountAsync() == 1 &&
            await old.Fields.CountAsync() == 1 && await old.ToolTokens.CountAsync() == 0 &&
            await old.ToolInvocations.CountAsync() == 0, "old database migration preserves data and adds tool tables");
        var applied = (await old.Database.GetAppliedMigrationsAsync()).ToList();
        Check(applied.Contains("20261220083330_P4AgentAccess") &&
            applied.Any(m => m.EndsWith("UserEquivalentTokens")), "4A migration recorded");
        var tokenColumns = await old.Database.SqlQueryRaw<string>(
            "SELECT name AS Value FROM pragma_table_info('ToolTokens')").ToListAsync();
        Check(!tokenColumns.Contains("ProjectId") && !tokenColumns.Contains("Scope") &&
            tokenColumns.Contains("UserId"), "token storage drops project and scope columns");
    }
    await using (var empty = new ProjectsDb(new DbContextOptionsBuilder<ProjectsDb>()
        .UseSqlite($"Data Source={Path.Combine(folder.FullName, "empty.db")};Pooling=false").Options))
    {
        await empty.Database.MigrateAsync();
        Check((await empty.Database.GetAppliedMigrationsAsync()).Contains("20261220083330_P4AgentAccess"),
            "empty database migration includes 4A");
    }
    passed.Add("PASS 4A migration: old and empty database upgrade adds token/audit storage and preserves data");

    var dbFile = Path.Combine(folder.FullName, "p4.db");
    var cs = $"Data Source={dbFile};Pooling=false";
    var dbOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(cs).Options;
    Console.SetOut(logCapture);
    using var host = Start(cs, keysDir);
    await host.StartAsync();
    var baseUrl = host.Urls.Single();
    await Setup(Client(baseUrl), baseUrl);
    using var ownerHttp = Client(baseUrl);
    await Login(ownerHttp, baseUrl, "owner", "secret");

    var dev = await Api(ownerHttp, baseUrl, "POST", "/api/v1/projects",
        new { name = "Dev", statuses = new[] { "待处理", "开发", "评审", "发布" } }, 201);
    var content = await Api(ownerHttp, baseUrl, "POST", "/api/v1/projects",
        new { name = "Content", statuses = new[] { "选题", "撰写", "校对", "上线" } }, 201);
    var devId = Guid.Parse(dev["id"]!.ToString());
    var contentId = Guid.Parse(content["id"]!.ToString());
    var statusFieldId = Guid.Parse(dev["fields"]![0]!["id"]!.ToString());
    var statusChoices = dev["fields"]![0]!["choices"]!.AsArray().Select(c => c!["id"]!.ToString()).ToArray();
    var contentStatusFieldId = Guid.Parse(content["fields"]![0]!["id"]!.ToString());
    var contentStatusChoices = content["fields"]![0]!["choices"]!.AsArray().Select(c => c!["id"]!.ToString()).ToArray();

    var priority = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/fields/",
        new { key = "priority", name = "优先级", type = "SingleSelect", choices = new[] { "低", "紧急" } });
    var priorityFieldId = Guid.Parse(priority["id"]!.ToString());
    var priorityLow = priority["choices"]![0]!["id"]!.ToString();
    var priorityUrgent = priority["choices"]![1]!["id"]!.ToString();
    var owners = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/fields/",
        new { key = "owners", name = "负责人", type = "User" });
    var ownersFieldId = Guid.Parse(owners["id"]!.ToString());
    var notes = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/fields/",
        new { key = "notes", name = "备注", type = "Text" });
    var notesFieldId = Guid.Parse(notes["id"]!.ToString());
    var tag = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/fields/",
        new { key = "tag", name = "标签", type = "SingleSelect", choices = new[] { "x", "y" } });
    var tagFieldId = Guid.Parse(tag["id"]!.ToString());
    var tagX = tag["choices"]![0]!["id"]!.ToString();
    var tagY = tag["choices"]![1]!["id"]!.ToString();

    var ownerUser = await Api(ownerHttp, baseUrl, "GET", "/api/v1/auth/me");
    var ownerId = Guid.Parse(ownerUser["id"]!.ToString());
    var editorUser = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users",
        new { username = "editor", displayName = "Editor", password = "secret" }, 201);
    var viewerUser = await Api(ownerHttp, baseUrl, "POST", "/api/v1/users",
        new { username = "viewer", displayName = "Viewer", password = "secret" }, 201);
    await Api(ownerHttp, baseUrl, "POST", "/api/v1/users",
        new { username = "outsider", displayName = "Outsider", password = "secret" }, 201);
    var editorId = Guid.Parse(editorUser["id"]!.ToString());
    var viewerId = Guid.Parse(viewerUser["id"]!.ToString());
    foreach (var projectId in new[] { devId, contentId })
        await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
            new { username = "editor", role = "Editor" }, 201);
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/members",
        new { username = "viewer", role = "Viewer" }, 201);

    using var editorHttp = Client(baseUrl);
    await Login(editorHttp, baseUrl, "editor", "secret");
    using var viewerHttp = Client(baseUrl);
    await Login(viewerHttp, baseUrl, "viewer", "secret");
    using var outsiderHttp = Client(baseUrl);
    await Login(outsiderHttp, baseUrl, "outsider", "secret");
    using var mcp = new HttpClient();

    // Token management: a token binds to the issuing account, with no project or read/write scope.
    var editorToken = await Api(editorHttp, baseUrl, "POST", "/api/v1/tokens", new { }, 201);
    var editorTokenId = Guid.Parse(editorToken["id"]!.ToString());
    var editorSecret = editorToken["token"]!.ToString();
    Check(editorSecret.StartsWith("mgt_", StringComparison.Ordinal) &&
        editorToken["name"]!.ToString() == "个人工具令牌" &&
        editorToken["scope"] == null && editorToken["projectId"] == null && editorToken["projectName"] == null &&
        editorToken["prefix"]!.ToString()!.StartsWith("mgt_", StringComparison.Ordinal),
        "account token issued without project or scope and with plaintext once");
    var editorAltToken = await Api(editorHttp, baseUrl, "POST", "/api/v1/tokens",
        new { name = "p4 editor alt" }, 201);
    var editorAltTokenId = Guid.Parse(editorAltToken["id"]!.ToString());
    var editorAltSecret = editorAltToken["token"]!.ToString();
    Check(editorAltToken["name"]!.ToString() == "p4 editor alt" && editorAltSecret != editorSecret,
        "named token keeps its name and stays distinct");
    var viewerToken = await Api(viewerHttp, baseUrl, "POST", "/api/v1/tokens",
        new { name = "p4 viewer token" }, 201);
    var viewerTokenId = Guid.Parse(viewerToken["id"]!.ToString());
    var viewerSecret = viewerToken["token"]!.ToString();
    var outsiderToken = await Api(outsiderHttp, baseUrl, "POST", "/api/v1/tokens",
        new { name = "p4 outsider token" }, 201);
    var outsiderSecret = outsiderToken["token"]!.ToString();
    Check(viewerToken["id"] != null && outsiderToken["id"] != null,
        "any signed-in account can issue an account-scoped token");
    var viewerDenied = await CallTool(mcp, baseUrl, viewerSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "viewer token denied" }, "p4-mcp-client");
    Check(viewerDenied["error"]!["code"]!.ToString() == "forbidden", "Viewer token denied by account role");
    var outsiderList = RequireOk(await CallTool(mcp, baseUrl, outsiderSecret, "list_projects",
        new Dictionary<string, object?>(), "p4-mcp-client"), "outsider list");
    Check(outsiderList["projects"]!.AsArray().Count == 0, "token of an account without membership reaches no project");
    var listedTokens = await Api(editorHttp, baseUrl, "GET", "/api/v1/tokens");
    Check(listedTokens.AsArray().Count == 2 && listedTokens.AsArray().All(t => t!["token"] == null) &&
        listedTokens.AsArray().All(t => t!["scope"] == null && t!["projectId"] == null) &&
        !listedTokens.ToJsonString().Contains(editorSecret) && !listedTokens.ToJsonString().Contains(editorAltSecret),
        "token list never exposes plaintext and carries no project or scope");
    await using (var inspect = new ProjectsDb(dbOptions))
    {
        var storedEditor = await inspect.ToolTokens.AsNoTracking().SingleAsync(t => t.Id == editorTokenId);
        Check(storedEditor.TokenHash == Hash(editorSecret) && storedEditor.TokenHash != editorSecret &&
            storedEditor.UserId == editorId && storedEditor.TokenHash != editorAltSecret,
            "only token digest persisted");
        var rawMatches = await inspect.Database.SqlQueryRaw<int>(
            "SELECT COUNT(*) AS Value FROM ToolTokens WHERE TokenHash = {0} OR TokenHash = {1} OR Name = {0}",
            editorSecret, editorAltSecret).SingleAsync();
        Check(rawMatches == 0, "plaintext not stored in token table");
    }
    var anonymousRaw = await Raw(Client(baseUrl), baseUrl + "/api/v1/tokens", HttpMethod.Get, null, []);
    Check(anonymousRaw.Status == 401, "token management requires browser session");
    var tokenOnApi = await Raw(editorHttp, baseUrl + $"/api/v1/projects/{devId}/members", HttpMethod.Get, null,
        [("Authorization", "Bearer " + editorSecret)]);
    Check(tokenOnApi.Status == 401 && tokenOnApi.Text.Contains("token_not_allowed"),
        "tool token rejected by browser API even with valid cookie");
    var tokenOnApiAnon = await Raw(Client(baseUrl), baseUrl + $"/api/v1/projects/{devId}/items", HttpMethod.Post,
        new { title = "forbidden" }, [("Authorization", "Bearer " + editorSecret)]);
    Check(tokenOnApiAnon.Status == 401 && tokenOnApiAnon.Text.Contains("token_not_allowed"),
        "token cannot call browser endpoints without cookie");
    passed.Add("PASS 1.1/1.2 account-scoped token issue, one-time plaintext, digest-only storage, revoke-ready management, browser isolation");

    // MCP Streamable HTTP transport and protocol checks.
    var mcpGet = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Get, null, []);
    Check(mcpGet.Status == 405, "GET /mcp is 405");
    var cookieOnly = await Raw(editorHttp, baseUrl + "/mcp", HttpMethod.Post,
        new { jsonrpc = "2.0", id = 1, method = "initialize", @params = new { protocolVersion = "2025-06-18" } }, []);
    Check(cookieOnly.Status == 401 && cookieOnly.WwwAuthenticate == "Bearer", "MCP rejects cookie-only identity");
    var noAuth = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post,
        new { jsonrpc = "2.0", id = 1, method = "tools/call", @params = new { name = "list_projects", arguments = new { } } }, []);
    Check(noAuth.Status == 401 && noAuth.Text.Contains("unauthorized"), "MCP requires bearer token");
    var unknownAuth = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post,
        new { jsonrpc = "2.0", id = 1, method = "initialize", @params = new { protocolVersion = "2025-06-18" } },
        [("Authorization", "Bearer mgt_not_a_real_token_1234567890")]);
    Check(unknownAuth.Status == 401 && unknownAuth.Text.Contains("unauthorized"), "unknown token rejected");

    var initBody = new JsonObject
    {
        ["jsonrpc"] = "2.0", ["id"] = 1, ["method"] = "initialize",
        ["params"] = new JsonObject
        {
            ["protocolVersion"] = "2025-06-18", ["capabilities"] = new JsonObject(),
            ["clientInfo"] = new JsonObject { ["name"] = "p4-test", ["version"] = "1.0" }
        }
    };
    var initReply = await McpPost(mcp, baseUrl, editorSecret, initBody, "p4-mcp-client");
    Check(initReply.Status == 200 && initReply.Text.Contains("\"protocolVersion\":\"2025-06-18\"") &&
        initReply.Text.Contains("\"tools\""), "MCP initialize");
    var initJson = JsonNode.Parse(initReply.Text)!;
    var negotiated = initJson["result"]!["protocolVersion"]!.ToString();
    var notified = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject { ["jsonrpc"] = "2.0", ["method"] = "notifications/initialized" }, "p4-mcp-client", negotiated);
    Check(notified.Status == 202 && notified.Text.Length == 0, "MCP initialized notification accepted");
    var ping = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 2, ["method"] = "ping" }, "p4-mcp-client", negotiated);
    Check(ping.Status == 200 && JsonNode.Parse(ping.Text)!["result"] is JsonObject, "MCP ping");
    var toolsList = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 3, ["method"] = "tools/list" }, "p4-mcp-client", negotiated);
    var toolsNode = JsonNode.Parse(toolsList.Text)!["result"]!["tools"]!.AsArray();
    var listRequest = new { jsonrpc = "2.0", id = 4, method = "tools/list" };
    var readList = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post, listRequest,
        [("Authorization", "Bearer " + viewerSecret), ("Origin", new Uri(baseUrl).GetLeftPart(UriPartial.Authority))]);
    var readNames = JsonNode.Parse(readList.Text)!["result"]!["tools"]!.AsArray()
        .Select(t => t!["name"]!.ToString()).ToHashSet();
    Check(readNames.SetEquals(["list_projects", "discover_fields", "list_members", "query_items",
        "get_item", "list_comments", "list_activities"]), "Viewer account token only advertises read tools");
    var outsiderToolList = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post, listRequest,
        [("Authorization", "Bearer " + outsiderSecret)]);
    var outsiderNames = JsonNode.Parse(outsiderToolList.Text)!["result"]!["tools"]!.AsArray()
        .Select(t => t!["name"]!.ToString()).ToHashSet();
    Check(outsiderNames.SetEquals(["list_projects"]), "token without membership advertises no project tool");
    var otherOrigin = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post, listRequest,
        [("Authorization", "Bearer " + editorSecret), ("Origin", "https://other.example")]);
    Check(otherOrigin.Status == 403, "MCP refuses cross-origin browser requests");
    await CallTool(mcp, baseUrl, viewerSecret, "list_projects", new Dictionary<string, object?>(), viewerSecret);
    var expectedTools = new[]
    {
        "list_projects", "discover_fields", "query_items", "create_item", "set_field", "list_members",
        "get_item", "edit_item", "move_item", "list_comments", "add_comment", "list_activities",
        "archive_item", "restore_item"
    };
    Check(toolsNode.Count == expectedTools.Length &&
        expectedTools.All(name => toolsNode.Any(t => t!["name"]!.ToString() == name &&
            t!["inputSchema"]!["type"]!.ToString() == "object" && t!["outputSchema"]!["type"]!.ToString() == "object")),
        "MCP tools/list exposes all 14 tools and schemas");
    var editSchema = toolsNode.Single(t => t!["name"]!.ToString() == "edit_item")!["inputSchema"]!;
    Check(editSchema["properties"]!["parentId"] != null, "edit_item schema exposes parentId");
    var invalidJson = await Raw(mcp, baseUrl + "/mcp", HttpMethod.Post, null,
        [("Authorization", "Bearer " + editorSecret), ("Content-Type", "application/json")], "{");
    Check(invalidJson.Status == 400 && invalidJson.Text.Contains("-32700"), "MCP parse error");
    var badVersion = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 4, ["method"] = "ping" }, "p4-mcp-client", "1999-01-01");
    Check(badVersion.Status == 400, "MCP rejects unsupported protocol version header");
    var badMethod = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 5, ["method"] = "missing/method" }, "p4-mcp-client", negotiated);
    Check(badMethod.Status == 200 && badMethod.Text.Contains("-32601"), "MCP method not found");
    var badArgs = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject
        {
            ["jsonrpc"] = "2.0", ["id"] = 6, ["method"] = "tools/call",
            ["params"] = new JsonObject { ["name"] = "list_projects", ["arguments"] = new JsonArray() }
        }, "p4-mcp-client", negotiated);
    Check(badArgs.Status == 200 && badArgs.Text.Contains("-32602"), "MCP invalid params rejected");
    passed.Add("PASS 1.2 real MCP Streamable HTTP protocol, bearer-only auth, tool discovery and error handling");

    // Discovery and permissions: the token mirrors the issuing account's own reach.
    var list = await CallTool(mcp, baseUrl, editorSecret, "list_projects", new Dictionary<string, object?>(), "p4-mcp-client");
    var listedProjects = RequireOk(list, "editor list_projects")["projects"]!.AsArray()
        .Select(p => p!["id"]!.ToString()).ToHashSet();
    Check(listedProjects.SetEquals(new[] { devId.ToString(), contentId.ToString() }),
        "token lists every project the account can access");
    var viewerProjects = RequireOk(await CallTool(mcp, baseUrl, viewerSecret, "list_projects",
        new Dictionary<string, object?>(), "p4-mcp-client"), "viewer list_projects")["projects"]!.AsArray();
    Check(viewerProjects.Count == 1 && viewerProjects[0]!["id"]!.ToString() == devId.ToString(),
        "token list follows the account membership");
    var discoveredRead = RequireOk(await CallTool(mcp, baseUrl, viewerSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client"), "read discover_fields");
    var browserDev = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}");
    Check(JsonNode.DeepEquals(discoveredRead["fields"], browserDev["fields"]), "discover_fields matches browser fields");
    Check(discoveredRead["operations"]!.AsArray().Select(x => x!.ToString()).OrderBy(x => x)
        .SequenceEqual(new[] { "get_item", "list_activities", "list_comments", "list_members", "query_items" }),
        "Viewer account discover only declares read operations");
    var editorContent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = contentId }, "p4-mcp-client"), "editor content discover");
    Check(editorContent["operations"]!.AsArray().Any(x => x!.ToString() == "create_item"),
        "token reaches every project the account can write");
    var outOfScope = await CallTool(mcp, baseUrl, viewerSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = contentId }, "p4-mcp-client");
    var missingProject = await CallTool(mcp, baseUrl, viewerSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = Guid.NewGuid() }, "p4-mcp-client");
    Check(JsonNode.DeepEquals(outOfScope, missingProject) && outOfScope["error"]!["code"]!.ToString() == "project_not_found",
        "non-member project indistinguishable from missing project");
    var queryOutOfScope = await CallTool(mcp, baseUrl, viewerSecret, "query_items",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["query"] = new Dictionary<string, object?>() }, "p4-mcp-client");
    Check(queryOutOfScope["error"]!["code"]!.ToString() == "project_not_found", "non-member query denied");
    var outsiderProject = await CallTool(mcp, baseUrl, outsiderSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client");
    var outsiderMissing = await CallTool(mcp, baseUrl, outsiderSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = Guid.NewGuid() }, "p4-mcp-client");
    Check(JsonNode.DeepEquals(outsiderProject, outsiderMissing) &&
        outsiderProject["error"]!["code"]!.ToString() == "project_not_found",
        "token without membership cannot reach any project");
    var readMembers = RequireOk(await CallTool(mcp, baseUrl, viewerSecret, "list_members",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client"), "list_members");
    var browserMembers = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/members");
    Check(readMembers["currentUserId"]!.ToString() == viewerId.ToString() &&
        JsonNode.DeepEquals(readMembers["members"], browserMembers), "list_members returns current user and browser parity");
    var readOnlyWrite = await CallTool(mcp, baseUrl, viewerSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "read-only denied" }, "p4-mcp-client");
    Check(readOnlyWrite["error"]!["code"]!.ToString() == "forbidden", "Viewer account token write denied");
    var contentBefore = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items");
    Check(contentBefore.AsArray().All(i => i!["title"]!.ToString() != "read-only denied"), "read-only write left no item");
    passed.Add("PASS 1.2 discovery/execution mirror the account: all member projects visible, role decides read/write, non-member equal to missing");

    // Seed dev item via browser API for MCP workflow.
    var seeded = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/items",
        new { title = "Existing Task", body = "Existing body" }, 201);
    var seededId = Guid.Parse(seeded["id"]!.ToString());
    await Api(ownerHttp, baseUrl, "PUT", $"/api/v1/projects/{devId}/items/{seededId}/fields/{ownersFieldId}",
        new { value = new[] { ownerId } }, 200, 1);
    await Api(ownerHttp, baseUrl, "PUT", $"/api/v1/projects/{devId}/items/{seededId}/fields/{priorityFieldId}",
        new { value = priorityLow }, 200, 2);
    await Api(ownerHttp, baseUrl, "PUT", $"/api/v1/projects/{devId}/items/{seededId}/fields/{notesFieldId}",
        new { value = "original note" }, 200, 3);

    var discoveredWrite = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client"), "write discover_fields");
    var ops = discoveredWrite["operations"]!.AsArray().Select(x => x!.ToString()).ToArray();
    Check(ops.Length == 12 && ops.Contains("create_item") && ops.Contains("edit_item") && ops.Contains("move_item") &&
        ops.Contains("add_comment") && ops.Contains("archive_item") && ops.Contains("restore_item") &&
        discoveredWrite["fields"]!.AsArray().Any(f => f!["id"]!.ToString() == ownersFieldId.ToString()),
        "write token discover declares write operations");

    var toolQuery = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId,
            ["query"] = new Dictionary<string, object?> { ["search"] = "Existing", ["limit"] = 10 }
        }, "p4-mcp-client"), "query_items");
    var browserQuery = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/items/query",
        new { search = "Existing", limit = 10 });
    Check(JsonNode.DeepEquals(toolQuery, browserQuery), "query_items matches browser query");
    var seededVersion = toolQuery["groups"]![0]!["items"]![0]!["version"]!.GetValue<long>();
    var initialGet = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "get_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-mcp-client"), "get_item");
    Check(initialGet["title"]!.ToString() == "Existing Task" && initialGet["body"]!.ToString() == "Existing body" &&
        initialGet["version"]!.GetValue<long>() == seededVersion && initialGet["parentId"] == null, "get_item detail");

    // Find task and update owners, preserving other fields.
    var ownersUpdate = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = ownersFieldId,
            ["version"] = seededVersion, ["value"] = new[] { ownerId, editorId, editorId }
        }, "p4-mcp-client"), "set_field owners");
    seededVersion = ownersUpdate["version"]!.GetValue<long>();
    var browserAfterOwners = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}");
    string[] Owners(JsonNode item) => item["values"]!.AsArray()
        .Single(v => v!["fieldId"]!.ToString() == ownersFieldId.ToString())!["value"]!.AsArray()
        .Select(v => v!.ToString()).OrderBy(x => x).ToArray();
    string[] OtherValues(JsonNode item) => item["values"]!.AsArray()
        .Where(v => v!["fieldId"]!.ToString() != ownersFieldId.ToString())
        .Select(v => v!.ToJsonString()).OrderBy(x => x).ToArray();
    Check(Owners(ownersUpdate).SequenceEqual(Owners(browserAfterOwners)) &&
        Owners(ownersUpdate).SequenceEqual(new[] { ownerId.ToString(), editorId.ToString() }.OrderBy(x => x)) &&
        OtherValues(ownersUpdate).SequenceEqual(OtherValues(browserAfterOwners)) &&
        ownersUpdate["version"]!.GetValue<long>() == browserAfterOwners["version"]!.GetValue<long>() &&
        ownersUpdate["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == priorityFieldId.ToString())!["value"]!.ToString() == priorityLow &&
        ownersUpdate["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == notesFieldId.ToString())!["value"]!.ToString() == "original note",
        "browser and tool return the same owner set and preserve untouched fields");
    passed.Add("PASS 2.1/3.1 find task and update owners with browser parity");

    // Detail, comments, activity, create child, partial edits, parent rules.
    var parentItem = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "Parent Task", ["body"] = "Parent body" }, "p4-mcp-client"), "create parent");
    var parentId = Guid.Parse(parentItem["id"]!.ToString());
    var parentVersion = parentItem["version"]!.GetValue<long>();
    var parentComments = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "list_comments",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = parentId }, "p4-mcp-client"), "list_comments empty");
    var parentActivities = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "list_activities",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = parentId }, "p4-mcp-client"), "list_activities");
    Check(parentComments.AsArray().Count == 0 && parentActivities.AsArray().Any(a => a!["type"]!.ToString() == "item.created"),
        "detail collaboration initial state");
    var editedParent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = parentId, ["version"] = parentVersion,
            ["title"] = "Parent Renamed", ["body"] = "Updated parent body"
        }, "p4-mcp-client"), "edit_item parent");
    parentVersion = editedParent["version"]!.GetValue<long>();
    Check(editedParent["title"]!.ToString() == "Parent Renamed" && editedParent["body"]!.ToString() == "Updated parent body" &&
        editedParent["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == statusFieldId.ToString()),
        "partial edit changes title/body and preserves default fields");
    var onlyBody = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = parentId, ["version"] = parentVersion, ["body"] = "Body only changed"
        }, "p4-mcp-client"), "edit_item body only");
    parentVersion = onlyBody["version"]!.GetValue<long>();
    Check(onlyBody["title"]!.ToString() == "Parent Renamed" && onlyBody["body"]!.ToString() == "Body only changed",
        "edit_item local mutation keeps title");

    var childItem = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "Child Task", ["body"] = "Child body" }, "p4-mcp-client"), "create child");
    var childId = Guid.Parse(childItem["id"]!.ToString());
    var childVersion = childItem["version"]!.GetValue<long>();
    var childWithParent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["version"] = childVersion, ["parentId"] = parentId
        }, "p4-mcp-client"), "set child parent");
    childVersion = childWithParent["version"]!.GetValue<long>();
    Check(childWithParent["parentId"]!.ToString() == parentId.ToString(), "edit_item sets parent");
    var clearedParent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["version"] = childVersion, ["parentId"] = null
        }, "p4-mcp-client"), "clear child parent");
    childVersion = clearedParent["version"]!.GetValue<long>();
    Check(clearedParent["parentId"] == null, "edit_item null clears parent");
    childWithParent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["version"] = childVersion, ["parentId"] = parentId
        }, "p4-mcp-client"), "set child parent again");
    childVersion = childWithParent["version"]!.GetValue<long>();

    var grandItem = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "Grand Task" }, "p4-mcp-client"), "create grand");
    var grandId = Guid.Parse(grandItem["id"]!.ToString());
    var grandVersion = grandItem["version"]!.GetValue<long>();
    var grand = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = grandId, ["version"] = grandVersion, ["parentId"] = childId
        }, "p4-mcp-client"), "set grand parent");
    grandVersion = grand["version"]!.GetValue<long>();
    var cycle = await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = parentId, ["version"] = parentVersion, ["parentId"] = grandId
        }, "p4-mcp-client");
    Check(cycle["error"]!["code"]!.ToString() == "parent_cycle", "parent cycle rejected");
    var selfParent = await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = parentId, ["version"] = parentVersion, ["parentId"] = parentId
        }, "p4-mcp-client");
    Check(selfParent["error"]!["code"]!.ToString() == "invalid_parent", "self parent rejected");
    var foreignContent = await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{contentId}/items",
        new { title = "Foreign content item" }, 201);
    var crossParent = await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["version"] = childVersion,
            ["parentId"] = foreignContent["id"]!.ToString()
        }, "p4-mcp-client");
    Check(crossParent["error"]!["code"]!.ToString() == "invalid_parent", "cross-project parent rejected");
    var childAfterRejected = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{childId}");
    Check(childAfterRejected["parentId"]!.ToString() == parentId.ToString() &&
        childAfterRejected["version"]!.GetValue<long>() == childVersion, "rejected parent edits do not change data");
    var readBackChild = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "get_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = childId }, "p4-mcp-client"), "get child");
    Check(readBackChild["parentId"]!.ToString() == parentId.ToString() &&
        readBackChild["values"]!.AsArray().Any(v => v!["fieldId"]!.ToString() == statusFieldId.ToString()),
        "get_item reads parent and version");
    passed.Add("PASS 2.1/2.2/3.1 detail, comments/activities, child creation, partial title/body/parent edits and cycle/cross-project rejection");

    // Delivery comment followed by status change; stale conflict leaves published comment.
    var deliveryText = "交付成果：https://example.org/delivery run-4A";
    var deliveryComment = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["body"] = deliveryText }, "p4-mcp-client"), "add_comment");
    Check(deliveryComment["authorId"]!.ToString() == editorId.ToString() &&
        deliveryComment["body"]!.ToString() == deliveryText, "comment author and body returned");
    var comments = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "list_comments",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-mcp-client"), "list_comments");
    Check(comments.AsArray().Any(c => c!["body"]!.ToString() == deliveryText), "comment readable via tool");
    var browserComments = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}/comments");
    Check(browserComments.AsArray().Any(c => c!["body"]!.ToString() == deliveryText), "comment visible in browser API");
    var activities = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "list_activities",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-mcp-client"), "list_activities");
    Check(activities.AsArray().Any(a => a!["type"]!.ToString() == "comment.added"), "comment activity recorded");

    var staleCommentStatus = await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = statusFieldId,
            ["version"] = seededVersion - 1, ["value"] = statusChoices[2]
        }, "p4-mcp-client");
    Check(staleCommentStatus["error"]!["code"]!.ToString() == "version_conflict" &&
        staleCommentStatus["error"]!["recovery"]!.ToString() == "query_items", "stale status update conflicts");
    var commentAfterConflict = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}/comments");
    Check(commentAfterConflict.AsArray().Any(c => c!["body"]!.ToString() == deliveryText),
        "previously published comment survives later status conflict");
    var statusUpdated = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = statusFieldId,
            ["version"] = seededVersion, ["value"] = statusChoices[2]
        }, "p4-mcp-client"), "set status after conflict");
    seededVersion = statusUpdated["version"]!.GetValue<long>();
    var browserStatus = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}");
    Check(browserStatus["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == statusFieldId.ToString())!["choiceId"]!.ToString() == statusChoices[2],
        "status change visible in browser");
    var notesUpdate = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = notesFieldId,
            ["version"] = seededVersion, ["value"] = "updated note"
        }, "p4-mcp-client"), "set notes");
    seededVersion = notesUpdate["version"]!.GetValue<long>();
    var notesCleared = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = notesFieldId,
            ["version"] = seededVersion, ["value"] = null
        }, "p4-mcp-client"), "clear notes");
    seededVersion = notesCleared["version"]!.GetValue<long>();
    Check(notesCleared["values"]!.AsArray().All(v => v!["fieldId"]!.ToString() != notesFieldId.ToString()), "set_field null clears optional field");
    var clearStatus = await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["fieldId"] = statusFieldId,
            ["version"] = seededVersion, ["value"] = null
        }, "p4-mcp-client");
    Check(clearStatus["error"]!["code"]!.ToString() == "status_required", "status cannot be cleared");
    passed.Add("PASS 2.2/3.2 independent delivery comment and status update; later conflict preserves comment");

    // Board move, stale neighbors, removed option discovery hint, version conflict.
    var moveParent = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "move_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = parentId, ["fieldId"] = statusFieldId,
            ["version"] = parentVersion, ["choiceId"] = statusChoices[1]
        }, "p4-mcp-client"), "move parent to second column");
    parentVersion = moveParent["version"]!.GetValue<long>();
    Check(moveParent["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == statusFieldId.ToString())!["choiceId"]!.ToString() == statusChoices[1],
        "move updates group field");
    var moveChild = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "move_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["fieldId"] = statusFieldId,
            ["version"] = childVersion, ["choiceId"] = statusChoices[1], ["afterId"] = parentId
        }, "p4-mcp-client"), "move child after parent");
    childVersion = moveChild["version"]!.GetValue<long>();
    Check(moveChild["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == statusFieldId.ToString())!["choiceId"]!.ToString() == statusChoices[1],
        "move with afterId succeeds");
    await ModuleChecks.Run(host.Services, cs, devId, childId, editorId: Guid.Parse(editorUser["id"]!.ToString()),
        statusFieldId, Guid.Parse(statusChoices[0]));
    var restStaleMove = await Raw(editorHttp, baseUrl + $"/api/v1/projects/{devId}/items/{childId}/move", HttpMethod.Post,
        new { fieldId = statusFieldId, choiceId = statusChoices[0], version = childVersion - 1 }, []);
    Check(restStaleMove.Status == 412, "REST move shares version conflict rule");
    var toolStaleMove = await CallTool(mcp, baseUrl, editorSecret, "move_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = childId,
            ["fieldId"] = statusFieldId, ["choiceId"] = statusChoices[0], ["version"] = childVersion - 1 }, "p4-mcp-client");
    Check(toolStaleMove["error"]!["code"]!.ToString() == "version_conflict", "MCP move shares version conflict rule");
    var deniedRestMove = await Raw(viewerHttp, baseUrl + $"/api/v1/projects/{devId}/items/{childId}/move", HttpMethod.Post,
        new { fieldId = statusFieldId, choiceId = statusChoices[0], version = childVersion }, []);
    Check(deniedRestMove.Status == 403, "REST viewer cannot move");
    var deniedToolMove = await CallTool(mcp, baseUrl, viewerSecret, "move_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = childId,
            ["fieldId"] = statusFieldId, ["choiceId"] = statusChoices[0], ["version"] = childVersion }, "p4-mcp-client");
    Check(deniedToolMove["error"]!["code"]!.ToString() == "forbidden", "MCP viewer cannot move");
    passed.Add("PASS application modules: DI boundaries, failed save rollback, REST/MCP move conflict and denial parity");
    var restMove = await Api(editorHttp, baseUrl, "POST", $"/api/v1/projects/{devId}/items/{parentId}/move",
        new { fieldId = statusFieldId, choiceId = statusChoices[1], beforeId = childId, version = parentVersion });
    parentVersion = restMove["version"]!.GetValue<long>();
    Check(restMove["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == statusFieldId.ToString())!["choiceId"]!.ToString() == statusChoices[1],
        "REST and MCP successful moves apply the same field rule");
    var movedBoard = requireGroup(RequireOk(await CallTool(mcp, baseUrl, editorSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId,
            ["query"] = new Dictionary<string, object?> { ["groupBy"] = statusFieldId, ["limit"] = 100 }
        }, "p4-mcp-client"), "grouped board query"), statusChoices[1]);
    var boardIds = movedBoard["items"]!.AsArray().Select(i => i!["id"]!.ToString()).ToList();
    Check(boardIds.IndexOf(parentId.ToString()) >= 0 && boardIds.IndexOf(childId.ToString()) == boardIds.IndexOf(parentId.ToString()) + 1,
        "board move ordering matches rank rules");
    var staleNeighbors = await CallTool(mcp, baseUrl, editorSecret, "move_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["fieldId"] = statusFieldId,
            ["version"] = childVersion, ["choiceId"] = statusChoices[1], ["afterId"] = Guid.NewGuid()
        }, "p4-mcp-client");
    Check(staleNeighbors["error"]!["code"]!.ToString() == "stale_neighbors", "stale neighbors rejected");
    var conflictEdit = await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["version"] = childVersion - 1, ["title"] = "stale"
        }, "p4-mcp-client");
    Check(conflictEdit["error"]!["code"]!.ToString() == "version_conflict" &&
        conflictEdit["error"]!["recovery"]!.ToString() == "query_items", "old version conflict reports recovery");
    var childStable = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{childId}");
    Check(childStable["title"]!.ToString() == "Child Task", "stale edit did not overwrite data");

    await Api(ownerHttp, baseUrl, "DELETE", $"/api/v1/projects/{devId}/fields/{tagFieldId}/choices/{tagX}");
    var invalidOption = await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["fieldId"] = tagFieldId,
            ["version"] = childVersion, ["value"] = tagX
        }, "p4-mcp-client");
    Check(invalidOption["error"]!["code"]!.ToString() == "invalid_option" &&
        invalidOption["error"]!["recovery"]!.ToString() == "discover_fields", "removed option reports rediscover");
    var validTag = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "set_field",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = childId, ["fieldId"] = tagFieldId,
            ["version"] = childVersion, ["value"] = tagY
        }, "p4-mcp-client"), "set remaining option");
    childVersion = validTag["version"]!.GetValue<long>();
    passed.Add("PASS 2.2/3.1 board move ordering, stale neighbors, removed option hint and old-version conflict preservation");

    // Content project without owner/review configuration.
    var contentItem = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["title"] = "Content Task", ["body"] = "Article draft" }, "p4-mcp-client"), "content create");
    var contentItemId = Guid.Parse(contentItem["id"]!.ToString());
    var contentDiscover = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = contentId }, "p4-mcp-client"), "content discover");
    Check(contentDiscover["fields"]!.AsArray().Count == 1 &&
        contentDiscover["fields"]![0]!["key"]!.ToString() == "status", "content project only returns configured fields");
    var contentComment = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["itemId"] = contentItemId, ["body"] = "普通评论，无流程记录" }, "p4-mcp-client"), "content comment");
    var contentAfter = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "get_item",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["itemId"] = contentItemId }, "p4-mcp-client"), "content get");
    var contentActs = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "list_activities",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["itemId"] = contentItemId }, "p4-mcp-client"), "content activities");
    Check(contentAfter["values"]!.AsArray().Count == 1 &&
        contentAfter["values"]![0]!["fieldId"]!.ToString() == contentStatusFieldId.ToString() &&
        contentActs.AsArray().All(a => a!["type"]!.ToString() is "item.created" or "comment.added") &&
        contentComment["body"]!.ToString() == "普通评论，无流程记录", "comment does not invent owner/status/workflow records");
    var contentProject = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{contentId}");
    Check(contentProject["fields"]!.AsArray().Count == 1, "content field configuration unchanged");
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{contentId}/archive");
    var archivedDiscover = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = contentId }, "p4-mcp-client"), "archived project discover");
    Check(archivedDiscover["operations"]!.AsArray().All(x => x!.ToString() is "query_items" or "get_item" or
        "list_members" or "list_comments" or "list_activities"), "archived project discover exposes read only");
    var archivedProjectWrite = await CallTool(mcp, baseUrl, editorAltSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["title"] = "blocked" }, "p4-mcp-client");
    Check(archivedProjectWrite["error"]!["code"]!.ToString() == "project_archived", "archived project write rejected");
    var archivedProjectComment = await CallTool(mcp, baseUrl, editorAltSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = contentId, ["itemId"] = contentItemId, ["body"] = "blocked" }, "p4-mcp-client");
    Check(archivedProjectComment["error"]!["code"]!.ToString() == "project_archived", "archived project comment rejected");
    var archivedProjectQuery = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = contentId,
            ["query"] = new Dictionary<string, object?> { ["search"] = "Content Task" }
        }, "p4-mcp-client"), "archived project read");
    Check(archivedProjectQuery["groups"]![0]!["total"]!.GetValue<int>() == 1, "archived project remains readable");
    await Api(ownerHttp, baseUrl, "POST", $"/api/v1/projects/{contentId}/restore");
    passed.Add("PASS 3.1 project without owners/review config, archived project read-only discovery and write rejection");

    // Archive and restore item preserve number, fields, comments and history.
    var archiveComment = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["body"] = "归档前评论" }, "p4-mcp-client"), "archive pre-comment");
    var beforeArchive = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}");
    var archivedItem = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "archive_item",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId, ["itemId"] = seededId, ["version"] = seededVersion
        }, "p4-mcp-client"), "archive_item");
    seededVersion = archivedItem["version"]!.GetValue<long>();
    Check(archivedItem["isArchived"]!.GetValue<bool>(), "archive_item sets archived flag");
    var archivedQuery = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId,
            ["query"] = new Dictionary<string, object?> { ["archived"] = true, ["search"] = "Existing Task" }
        }, "p4-mcp-client"), "archived query");
    Check(archivedQuery["groups"]![0]!["items"]!.AsArray().Any(i => i!["id"]!.ToString() == seededId.ToString() &&
        i!["number"]!.ToString() == beforeArchive["number"]!.ToString()), "archived query finds item with original number");
    var archivedCommentAttempt = await CallTool(mcp, baseUrl, editorSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["body"] = "blocked" }, "p4-mcp-client");
    Check(archivedCommentAttempt["error"]!["code"]!.ToString() == "item_archived", "archived item rejects comment");
    var archivedEditAttempt = await CallTool(mcp, baseUrl, editorSecret, "edit_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["version"] = seededVersion, ["title"] = "blocked" }, "p4-mcp-client");
    Check(archivedEditAttempt["error"]!["code"]!.ToString() == "item_archived", "archived item rejects edit");
    var restoredItem = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "restore_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["version"] = seededVersion }, "p4-mcp-client"), "restore_item");
    seededVersion = restoredItem["version"]!.GetValue<long>();
    Check(!restoredItem["isArchived"]!.GetValue<bool>(), "restore_item clears archived flag");
    var restoredComments = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{seededId}/comments");
    var restoredActivities = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "list_activities",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-mcp-client"), "restored activities");
    Check(restoredItem["number"]!.ToString() == beforeArchive["number"]!.ToString() &&
        JsonNode.DeepEquals(restoredItem["values"], beforeArchive["values"]) &&
        restoredComments.AsArray().Any(c => c!["body"]!.ToString() == archiveComment["body"]!.ToString()) &&
        restoredActivities.AsArray().Any(a => a!["type"]!.ToString() == "item.archived") &&
        restoredActivities.AsArray().Any(a => a!["type"]!.ToString() == "item.restored"), "archive/restore preserves number, fields, comments and history");
    passed.Add("PASS 2.2/3.1 archive and restore preserve identity, fields, comments and activity history");

    var markerText = "SECRET_BUSINESS_PAYLOAD_4A";
    RequireOk(await CallTool(mcp, baseUrl, editorSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["body"] = markerText },
        "p4-audit-source"), "audit marker comment");

    // CLI reuses MCP, secure stdin token, JSON output, and non-zero error codes.
    var repoRoot = FindRepoRoot();
    var cliPath = Path.Combine(repoRoot, "cli", "mingo.mjs");
    var cliHelp = RunCli(cliPath, repoRoot, ["--help"], null, null);
    Check(cliHelp.ExitCode == 0 && expectedTools.All(name => cliHelp.Stdout.Contains(name)), "CLI help lists all tools");
    var cliList = RunCli(cliPath, repoRoot, ["list_projects", "--url", baseUrl, "--json"], viewerSecret + "\n", null);
    Check(cliList.ExitCode == 0, $"CLI list_projects failed: {cliList.Stderr}");
    var cliListJson = JsonNode.Parse(cliList.Stdout)!;
    Check(cliListJson["error"] == null && cliListJson["result"]!["projects"]!.AsArray().Count == 1 &&
        !cliList.Stdout.Contains(viewerSecret) && !cliList.Stderr.Contains(viewerSecret), "CLI stdin token JSON success");
    var cliDiscover = RunCli(cliPath, repoRoot,
        ["discover_fields", "--url", baseUrl, "--project", devId.ToString(), "--json"], null,
        new Dictionary<string, string?> { ["MINGO_TOKEN"] = editorSecret });
    Check(cliDiscover.ExitCode == 0 && JsonNode.Parse(cliDiscover.Stdout)!["result"]!["operations"]!.AsArray().Any(x => x!.ToString() == "edit_item"),
        "CLI env token discover");
    var cliCreate = RunCli(cliPath, repoRoot,
        ["create_item", "--url", baseUrl, "--project", devId.ToString(), "--title", "CLI Task",
            "--body", "CLI Body", "--source", "cli-p4", "--json"], editorSecret + "\n", null);
    Check(cliCreate.ExitCode == 0, $"CLI create failed: {cliCreate.Stderr}");
    var cliItem = JsonNode.Parse(cliCreate.Stdout)!["result"]!;
    var cliItemId = Guid.Parse(cliItem["id"]!.ToString());
    var cliEdit = RunCli(cliPath, repoRoot,
        ["edit_item", "--url", baseUrl, "--project", devId.ToString(), "--item", cliItemId.ToString(),
            "--version", "1", "--title", "CLI Renamed", "--json"], editorSecret + "\n", null);
    Check(cliEdit.ExitCode == 0 && JsonNode.Parse(cliEdit.Stdout)!["result"]!["title"]!.ToString() == "CLI Renamed",
        $"CLI edit failed: {cliEdit.Stderr}");
    var cliConflict = RunCli(cliPath, repoRoot,
        ["edit_item", "--url", baseUrl, "--project", devId.ToString(), "--item", cliItemId.ToString(),
            "--version", "1", "--title", "CLI Stale", "--json"], editorSecret + "\n", null);
    Check(cliConflict.ExitCode != 0 && JsonNode.Parse(cliConflict.Stdout)!["error"]!["code"]!.ToString() == "version_conflict" &&
        JsonNode.Parse(cliConflict.Stdout)!["error"]!["recovery"]!.ToString() == "query_items",
        $"CLI stale conflict mismatch: {cliConflict.ExitCode} {cliConflict.Stdout}");
    var cliItemAfter = await Api(ownerHttp, baseUrl, "GET", $"/api/v1/projects/{devId}/items/{cliItemId}");
    Check(cliItemAfter["title"]!.ToString() == "CLI Renamed" && cliItemAfter["version"]!.GetValue<long>() == 2,
        "CLI conflict did not overwrite");
    var cliInvalidOption = RunCli(cliPath, repoRoot,
        ["set_field", "--url", baseUrl, "--project", devId.ToString(), "--item", cliItemId.ToString(),
            "--field", tagFieldId.ToString(), "--version", "2", "--value", tagX, "--json"], editorSecret + "\n", null);
    Check(cliInvalidOption.ExitCode != 0 &&
        JsonNode.Parse(cliInvalidOption.Stdout)!["error"]!["code"]!.ToString() == "invalid_option" &&
        JsonNode.Parse(cliInvalidOption.Stdout)!["error"]!["recovery"]!.ToString() == "discover_fields",
        $"CLI invalid option mismatch: {cliInvalidOption.Stdout}");
    var cliReadOnlyWrite = RunCli(cliPath, repoRoot,
        ["create_item", "--url", baseUrl, "--project", devId.ToString(), "--title", "CLI denied", "--json"],
        viewerSecret + "\n", null);
    Check(cliReadOnlyWrite.ExitCode != 0 &&
        JsonNode.Parse(cliReadOnlyWrite.Stdout)!["error"]!["code"]!.ToString() == "forbidden",
        $"CLI read-only write mismatch: {cliReadOnlyWrite.Stdout}");
    var cliComment = RunCli(cliPath, repoRoot,
        ["add_comment", "--url", baseUrl, "--project", devId.ToString(), "--item", cliItemId.ToString(),
            "--body", "CLI delivered https://example.org/cli", "--json"], editorSecret + "\n", null);
    Check(cliComment.ExitCode == 0 && JsonNode.Parse(cliComment.Stdout)!["result"]!["body"]!.ToString() == "CLI delivered https://example.org/cli",
        $"CLI comment failed: {cliComment.Stderr}");
    var cliTokenFile = Path.Combine(folder.FullName, "token.txt");
    await File.WriteAllTextAsync(cliTokenFile, editorSecret);
    var cliWithFile = RunCli(cliPath, repoRoot,
        ["list_projects", "--url", baseUrl, "--token-file", cliTokenFile, "--json"], null, null);
    Check(cliWithFile.ExitCode == 0 && !cliWithFile.Stdout.Contains(editorSecret), "CLI token file input");
    passed.Add("PASS 2.3 CLI uses MCP, reads token via stdin/env/file without argv, emits JSON and non-zero codes for conflict/option/permission errors");

    // Role downgrade and removal revoke effective write/discovery access on the next call.
    await Api(ownerHttp, baseUrl, "PATCH", $"/api/v1/projects/{devId}/members/{editorId}", new { role = "Viewer" });
    var downgradedDiscover = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client"), "downgraded discover");
    Check(downgradedDiscover["operations"]!.AsArray().Count == 5 &&
        downgradedDiscover["operations"]!.AsArray().All(x => x!.ToString() is "query_items" or "get_item" or "list_members" or "list_comments" or "list_activities"),
        "role downgrade removes write operations from discovery");
    var downgradedWrite = await CallTool(mcp, baseUrl, editorSecret, "create_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["title"] = "downgraded denied" }, "p4-mcp-client");
    Check(downgradedWrite["error"]!["code"]!.ToString() == "forbidden", "role downgrade rejects write");
    var downgradedComment = await CallTool(mcp, baseUrl, editorSecret, "add_comment",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId, ["body"] = "downgraded denied" }, "p4-mcp-client");
    Check(downgradedComment["error"]!["code"]!.ToString() == "forbidden", "role downgrade rejects comment");
    var downgradedRead = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "get_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-mcp-client"), "downgraded read");
    Check(downgradedRead["id"]!.ToString() == seededId.ToString(), "downgraded account can still read");
    var downgradedOtherProject = RequireOk(await CallTool(mcp, baseUrl, editorSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = contentId }, "p4-mcp-client"), "downgraded other project");
    Check(downgradedOtherProject["operations"]!.AsArray().Any(x => x!.ToString() == "create_item"),
        "downgrade in one project keeps the account's other project rights");

    var viewerBefore = RequireOk(await CallTool(mcp, baseUrl, viewerSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId,
            ["query"] = new Dictionary<string, object?> { ["limit"] = 1 }
        }, "p4-mcp-client"), "viewer read before removal");
    Check(viewerBefore["groups"]![0]!["total"]!.GetValue<int>() >= 1, "viewer token works while member");
    await Api(ownerHttp, baseUrl, "DELETE", $"/api/v1/projects/{devId}/members/{viewerId}", null, 204);
    var removedQuery = await CallTool(mcp, baseUrl, viewerSecret, "query_items",
        new Dictionary<string, object?>
        {
            ["projectId"] = devId,
            ["query"] = new Dictionary<string, object?> { ["limit"] = 1 }
        }, "p4-mcp-client");
    Check(removedQuery["error"]!["code"]!.ToString() == "project_not_found", "removed member query returns project_not_found");
    var removedList = RequireOk(await CallTool(mcp, baseUrl, viewerSecret, "list_projects",
        new Dictionary<string, object?>(), "p4-mcp-client"), "removed member list");
    Check(removedList["projects"]!.AsArray().Count == 0, "removed member sees no projects");
    var removedDiscover = await CallTool(mcp, baseUrl, viewerSecret, "discover_fields",
        new Dictionary<string, object?> { ["projectId"] = devId }, "p4-mcp-client");
    Check(removedDiscover["error"]!["code"]!.ToString() == "project_not_found", "removed member discovery denied");
    passed.Add("PASS 1.2 role downgrade and member removal revalidated on every discovery/execution");

    // Audit trail and redaction (database and logs).
    await using (var auditDb = new ProjectsDb(dbOptions))
    {
        var rows = await auditDb.ToolInvocations.AsNoTracking().ToListAsync();
        Check(rows.Count > 12 && rows.Any(r => r.Tool == "query_items" && r.Result == "ok" && r.Success) &&
            rows.Any(r => r.Tool == "create_item" && r.Result == "forbidden" && !r.Success) &&
            rows.Any(r => r.Tool == "set_field" && r.Result == "version_conflict" && !r.Success) &&
            rows.Any(r => r.Tool == "set_field" && r.Result == "invalid_option" && !r.Success) &&
            rows.Any(r => r.Tool == "edit_item" && r.Result == "parent_cycle" && !r.Success) &&
            rows.Any(r => r.Source == "p4-audit-source" && r.Tool == "add_comment" && r.Result == "ok"), "audit covers success, denial and conflict");
        var tokenRows = rows.Where(r => r.TokenId == editorTokenId).ToList();
        var reachable = new HashSet<Guid?> { devId, contentId, null };
        Check(tokenRows.Count > 5 && tokenRows.All(r => r.UserId == editorId && reachable.Contains(r.ProjectId) &&
            !string.IsNullOrWhiteSpace(r.Tool) && !string.IsNullOrWhiteSpace(r.Source) && !string.IsNullOrWhiteSpace(r.Result)),
            "audit identifies subject, token, targeted project, tool, source and result");
        var contentRows = rows.Where(r => r.TokenId == editorAltTokenId && r.ProjectId == contentId).ToList();
        Check(contentRows.Count > 0 && contentRows.All(r => r.UserId == editorId),
            "audit records the project each call actually targeted");
        var cliRows = rows.Where(r => r.Source == "cli-p4").ToList();
        Check(cliRows.Count > 0 && cliRows.Any(r => r.Tool == "create_item" && r.Result == "ok"), "CLI calls audited with declared source");
        Check(rows.Any(r => r.Tool == "create_item" && r.Result == "forbidden" && r.TokenId == editorTokenId &&
                r.UserId == editorId && r.ProjectId == devId) &&
            rows.Any(r => r.Tool == "add_comment" && r.Result == "forbidden" && r.TokenId == editorTokenId &&
                r.UserId == editorId && r.ProjectId == devId) &&
            rows.Any(r => r.Tool == "create_item" && r.Result == "forbidden" && r.TokenId == viewerTokenId &&
                r.UserId == viewerId && r.ProjectId == devId),
            "denied calls trace to token/user/project");
        var serialized = JsonSerializer.Serialize(rows);
        Check(!serialized.Contains(editorSecret) && !serialized.Contains(editorAltSecret) &&
            !serialized.Contains(viewerSecret) && !serialized.Contains(outsiderSecret) &&
            !serialized.Contains(markerText) &&
            !serialized.Contains("交付成果") && !serialized.Contains("CLI Task"), "audit excludes credentials and full business parameters");
    }
    Console.SetOut(originalOut);
    var capturedLogs = logCapture.ToString();
    Console.SetOut(logCapture);
    Check(capturedLogs.Contains("tool_audit") && capturedLogs.Contains("p4-audit-source"),
        "logs include redacted audit summary");
    Check(!capturedLogs.Contains(editorSecret) && !capturedLogs.Contains(editorAltSecret) &&
        !capturedLogs.Contains(viewerSecret) && !capturedLogs.Contains(outsiderSecret) &&
        !capturedLogs.Contains(markerText) &&
        !capturedLogs.Contains("交付成果") && !capturedLogs.Contains("CLI Task") && !capturedLogs.Contains("CLI Renamed"),
        "logs exclude credentials and full business parameters");
    passed.Add("PASS 1.3 audit records actor, token, targeted project, tool, source and result; logs/audit redact credentials and full payloads");

    // Revocation: token is rejected on next call even with a valid browser cookie.
    var revokeRead = await Api(viewerHttp, baseUrl, "DELETE", $"/api/v1/tokens/{viewerTokenId}");
    Check(revokeRead["revokedAt"] != null, "token revocation recorded");
    var revokeAgain = await Api(viewerHttp, baseUrl, "DELETE", $"/api/v1/tokens/{viewerTokenId}");
    Check(revokeAgain["revokedAt"] != null, "revocation idempotent");
    var revokedWithCookie = await McpPost(viewerHttp, baseUrl, viewerSecret,
        new JsonObject
        {
            ["jsonrpc"] = "2.0", ["id"] = 1, ["method"] = "tools/call",
            ["params"] = new JsonObject { ["name"] = "query_items", ["arguments"] = new JsonObject { ["projectId"] = devId, ["query"] = new JsonObject() } }
        }, "p4-revoked-source");
    Check(revokedWithCookie.Status == 401 && revokedWithCookie.Text.Contains("token_revoked") &&
        !revokedWithCookie.Text.Contains("Existing"), "revoked token rejected without falling back to valid cookie");
    var revokedListed = await Api(viewerHttp, baseUrl, "GET", "/api/v1/tokens");
    Check(revokedListed.AsArray().Any(t => t!["id"]!.ToString() == viewerTokenId.ToString() && t!["revokedAt"] != null &&
        !revokedListed.ToJsonString().Contains(viewerSecret)), "revoked token visible without plaintext");
    await using (var afterRevokeDb = new ProjectsDb(dbOptions))
    {
        var revokedAudit = await afterRevokeDb.ToolInvocations.AsNoTracking()
            .Where(r => r.TokenId == viewerTokenId && r.Result == "token_revoked").ToListAsync();
        Check(revokedAudit.Count >= 1 && revokedAudit.Any(r => r.UserId == viewerId && r.ProjectId == devId &&
            r.Tool == "query_items" && r.Source == "p4-revoked-source" && !r.Success), "revoked attempt audited");
    }
    var cliRevoked = RunCli(cliPath, repoRoot, ["list_projects", "--url", baseUrl, "--json"], viewerSecret + "\n", null);
    Check(cliRevoked.ExitCode != 0 && JsonNode.Parse(cliRevoked.Stdout)!["error"]!["code"]!.ToString() == "token_revoked",
        $"CLI revoked token mismatch: {cliRevoked.ExitCode} {cliRevoked.Stdout} {cliRevoked.Stderr}");
    passed.Add("PASS 1.1/1.2 revoked token rejects next MCP/CLI call even with valid cookie and is audited without fallback");

    // Backup/restore verifies token and audit storage plus existing work item data.
    var backupPath = Path.Combine(folder.FullName, "backup", "projects-before-revoke.db");
    Check(ProjectsHost.RunDatabaseTool(["--backup", dbFile, backupPath]) == 0, "backup tool succeeds");
    var writeRevoke = await Api(editorHttp, baseUrl, "DELETE", $"/api/v1/tokens/{editorTokenId}");
    Check(writeRevoke["revokedAt"] != null, "editor token revoked after backup");
    var revokedWriteCall = await McpPost(mcp, baseUrl, editorSecret,
        new JsonObject
        {
            ["jsonrpc"] = "2.0", ["id"] = 1, ["method"] = "tools/call",
            ["params"] = new JsonObject { ["name"] = "query_items", ["arguments"] = new JsonObject { ["projectId"] = devId, ["query"] = new JsonObject() } }
        }, "p4-mcp-client");
    Check(revokedWriteCall.Status == 401 && revokedWriteCall.Text.Contains("token_revoked"), "editor token revoked before restore");
    var siblingStillWorks = RequireOk(await CallTool(mcp, baseUrl, editorAltSecret, "list_projects",
        new Dictionary<string, object?>(), "p4-mcp-client"), "sibling token");
    Check(siblingStillWorks["projects"]!.AsArray().Count > 0, "revoking one token leaves the account's other token usable");
    var restoredDb = Path.Combine(folder.FullName, "restored", "projects.db");
    Check(ProjectsHost.RunDatabaseTool(["--restore", backupPath, restoredDb]) == 0, "restore tool succeeds");
    await host.StopAsync();
    await using var restoredHost = Start($"Data Source={restoredDb};Pooling=false", keysDir);
    await restoredHost.StartAsync();
    var restoredRoot = restoredHost.Urls.Single();
    using var restoredMcp = new HttpClient();
    var restoredList = await CallTool(restoredMcp, restoredRoot, editorSecret, "list_projects",
        new Dictionary<string, object?>(), "p4-restored");
    Check(RequireOk(restoredList, "restored token")["projects"]!.AsArray().Any(p => p!["id"]!.ToString() == devId.ToString()),
        "backup keeps active token usable after restore");
    var restoredItemGet = RequireOk(await CallTool(restoredMcp, restoredRoot, editorSecret, "get_item",
        new Dictionary<string, object?> { ["projectId"] = devId, ["itemId"] = seededId }, "p4-restored"), "restored item");
    Check(restoredItemGet["title"]!.ToString() == "Existing Task", "restore preserves item and fields");
    using var restoredOwner = Client(restoredRoot);
    await Login(restoredOwner, restoredRoot, "owner", "secret");
    var restoredBrowserComments = await Api(restoredOwner, restoredRoot, "GET", $"/api/v1/projects/{devId}/items/{seededId}/comments");
    Check(restoredBrowserComments.AsArray().Any(c => c!["body"]!.ToString() == deliveryText), "restore preserves collaboration history");
    await using (var restoredDbConn = new ProjectsDb(new DbContextOptionsBuilder<ProjectsDb>()
        .UseSqlite($"Data Source={restoredDb};Pooling=false").Options))
    {
        Check(await restoredDbConn.ToolTokens.CountAsync() == 4 &&
            await restoredDbConn.ToolInvocations.CountAsync() > 12, "restore preserves token and audit storage");
    }
    await restoredHost.StopAsync();
    passed.Add("PASS 1.1 backup/restore preserves active tokens, audit rows, work items and collaboration history");

    Console.SetOut(originalOut);
    foreach (var line in passed) originalOut.WriteLine(line);
    originalOut.WriteLine($"PASS 4A Agent access verification complete ({passed.Count} groups)");
}
catch (Exception error)
{
    Console.SetOut(originalOut);
    originalOut.WriteLine("FAIL " + error);
    throw;
}
finally
{
    Console.SetOut(originalOut);
    try { folder.Delete(true); } catch { }
}

static JsonNode RequireOk(JsonNode envelope, string label)
{
    Check(envelope["error"] is null, $"{label}: expected success, got {envelope.ToJsonString()}");
    return envelope["result"] ?? new JsonObject();
}

static JsonNode requireGroup(JsonNode queryResult, string choiceId)
{
    var group = queryResult["groups"]!.AsArray()
        .SingleOrDefault(g => g!["choiceId"]?.ToString() == choiceId)
        ?? throw new Exception($"group {choiceId} missing: {queryResult.ToJsonString()}");
    return group;
}

static string Hash(string raw) =>
    Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();

static string FindRepoRoot()
{
    var dir = new DirectoryInfo(AppContext.BaseDirectory);
    while (dir != null && !File.Exists(Path.Combine(dir.FullName, "cli", "mingo.mjs"))) dir = dir.Parent;
    return dir?.FullName ?? throw new Exception("repository root not found");
}

static WebApplication Start(string cs, string keysDir, string? webRoot = null)
{
    var args = new List<string>
    {
        "--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Auth:KeysPath", keysDir,
        "--Logging:LogLevel:Default", "Information"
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
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/login", new { username, password });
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
    Check((int)response.StatusCode == expected,
        $"{method} {path}: expected {expected}, got {(int)response.StatusCode} {text[..Math.Min(text.Length, 1200)]}");
    return string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text)!;
}

static async Task<(int Status, string Text, string? WwwAuthenticate, string? Allow)> Raw(
    HttpClient http, string url, HttpMethod method, object? body, (string Name, string Value)[] headers,
    string? rawBody = null)
{
    using var request = new HttpRequestMessage(method, url);
    if (rawBody != null) request.Content = new StringContent(rawBody, Encoding.UTF8, "application/json");
    else if (body != null) request.Content = JsonContent.Create(body);
    foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    var challenge = response.Headers.WwwAuthenticate.ToString();
    var allow = response.Content.Headers.Allow.ToString();
    return ((int)response.StatusCode, text, string.IsNullOrWhiteSpace(challenge) ? null : challenge,
        string.IsNullOrWhiteSpace(allow) ? null : allow);
}

static async Task<(int Status, string Text)> McpPost(HttpClient http, string root, string token, JsonNode body,
    string? source = "p4-mcp-client", string? protocolVersion = null)
{
    var headers = new List<(string, string)>
    {
        ("Authorization", "Bearer " + token), ("Accept", "application/json, text/event-stream")
    };
    if (source != null) headers.Add(("X-Mingo-Source", source));
    if (protocolVersion != null) headers.Add(("MCP-Protocol-Version", protocolVersion));
    using var request = new HttpRequestMessage(HttpMethod.Post, root + "/mcp")
    {
        Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json")
    };
    foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    return ((int)response.StatusCode, text);
}

static async Task<JsonNode> CallTool(HttpClient http, string root, string token, string name, object arguments,
    string? source = "p4-mcp-client")
{
    var node = JsonSerializer.SerializeToNode(arguments, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    var body = new JsonObject
    {
        ["jsonrpc"] = "2.0", ["id"] = 1, ["method"] = "tools/call",
        ["params"] = new JsonObject { ["name"] = name, ["arguments"] = node }
    };
    var (status, text) = await McpPost(http, root, token, body, source);
    Check(status == 200, $"tools/call {name}: HTTP {status} {text[..Math.Min(text.Length, 1200)]}");
    var response = JsonNode.Parse(text)!;
    Check(response["result"] != null, $"tools/call {name}: {text}");
    var result = response["result"]!;
    var contentText = result["content"]![0]!["text"]!.ToString();
    var envelope = JsonNode.Parse(contentText)!;
    Check(JsonNode.DeepEquals(envelope, result["structuredContent"]), $"{name}: content/structuredContent mismatch");
    Check(result["isError"]!.GetValue<bool>() == (envelope["error"] != null), $"{name}: isError mismatch");
    return envelope;
}

static (int ExitCode, string Stdout, string Stderr) RunCli(string cliPath, string repoRoot, string[] args,
    string? stdin, Dictionary<string, string?>? env)
{
    var info = new ProcessStartInfo
    {
        FileName = "node",
        WorkingDirectory = repoRoot,
        RedirectStandardInput = true,
        RedirectStandardOutput = true,
        RedirectStandardError = true,
        UseShellExecute = false,
        CreateNoWindow = true
    };
    info.ArgumentList.Add(cliPath);
    foreach (var arg in args) info.ArgumentList.Add(arg);
    info.Environment.Remove("MINGO_TOKEN");
    info.Environment.Remove("MINGO_URL");
    if (env != null)
        foreach (var pair in env)
            if (pair.Value == null) info.Environment.Remove(pair.Key);
            else info.Environment[pair.Key] = pair.Value;
    using var process = Process.Start(info) ?? throw new Exception("unable to start CLI");
    if (stdin != null)
    {
        process.StandardInput.Write(stdin);
        process.StandardInput.Close();
    }
    else process.StandardInput.Close();
    var stdoutTask = process.StandardOutput.ReadToEndAsync();
    var stderrTask = process.StandardError.ReadToEndAsync();
    if (!process.WaitForExit(30000))
    {
        process.Kill(true);
        throw new Exception("CLI timed out");
    }
    Task.WaitAll(stdoutTask, stderrTask);
    return (process.ExitCode, stdoutTask.Result, stderrTask.Result);
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
