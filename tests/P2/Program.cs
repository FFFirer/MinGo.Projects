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

var folder = Directory.CreateTempSubdirectory("mingo-p2-");
var file = Path.Combine(folder.FullName, "projects.db");
var backup = Path.Combine(folder.FullName, "backup.db");
var cs = $"Data Source={file};Pooling=false";
var options = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(cs).Options;
var legacy = Guid.NewGuid();
var legacyField = Guid.NewGuid();
var legacyChoice = Guid.NewGuid();
try
{
    await using (var db = new ProjectsDb(options))
    {
        await db.GetService<IMigrator>().MigrateAsync("20261218163416_DataCore");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Projects (Id, Name, Description) VALUES ({legacy}, 'Legacy', '')");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Fields (Id, ProjectId, Key, Name, Type, Position, Disabled, DefaultJson) VALUES ({legacyField}, {legacy}, 'status', 'Status', 'SingleSelect', 0, 0, NULL)");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Choice (Id, FieldId, Name, Position) VALUES ({legacyChoice}, {legacyField}, 'Open', 0)");
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE Fields SET DefaultJson = (SELECT json_quote(lower(Id)) FROM Choice WHERE FieldId = {legacyField} LIMIT 1) WHERE Id = {legacyField}");
    }
    File.Copy(file, backup);

    await using (var db = new ProjectsDb(options))
    {
        await db.Database.MigrateAsync();
        var views = await db.Views.Where(v => v.ProjectId == legacy).OrderBy(v => v.Position).ToListAsync();
        Check(views.Count == 2 && views[0].Name == "表格" && views[1].Name == "看板", "migration default views");
        var tableConfig = JsonNode.Parse(views[0].ConfigJson)!;
        var boardConfig = JsonNode.Parse(views[1].ConfigJson)!;
        Check(tableConfig["layout"]!.ToString() == "table" && tableConfig["groupBy"] == null &&
            boardConfig["layout"]!.ToString() == "board" &&
            boardConfig["groupBy"]!.ToString() == legacyField.ToString(), "migration configs");
    }
    File.Copy(backup, file, true);
    await using (var db = new ProjectsDb(options))
    {
        Check((await db.Database.GetAppliedMigrationsAsync()).Count() == 2, "pre-upgrade restore");
    }

    await using (var first = ProjectsHost.Build(["--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Logging:LogLevel:Default", "Critical"]))
    {
        await first.StartAsync();
        var root = first.Urls.Single();
        using var http = Client(root);
        await Setup(http, root);
        var legacyViews = await Json(http.GetAsync($"{legacy}/views"));
        Check(legacyViews.AsArray().Count == 2 &&
            legacyViews.AsArray().Any(v => v!["config"]!["layout"]!.ToString() == "table") &&
            legacyViews.AsArray().Any(v => v!["config"]!["layout"]!.ToString() == "board"), "upgraded startup views");
        await first.StopAsync();
    }
    await using (var second = ProjectsHost.Build(["--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Logging:LogLevel:Default", "Critical"]))
    {
        await second.StartAsync();
        var root = second.Urls.Single();
        using var http = Client(root);
        await Login(http, root);
        var legacyViews = await Json(http.GetAsync($"{legacy}/views"));
        Check(legacyViews.AsArray().Count == 2, "repeat startup idempotent");
        await second.StopAsync();
    }

    var freshFile = Path.Combine(folder.FullName, "fresh.db");
    var freshCs = $"Data Source={freshFile};Pooling=false";
    await using var app = ProjectsHost.Build(["--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", freshCs, "--Logging:LogLevel:Default", "Critical"]);
    await app.StartAsync();
    var freshRoot = app.Urls.Single();
    using var client = Client(freshRoot);
    await Setup(client, freshRoot);
    async Task<JsonNode> Api(string method, string path, object? body = null, int status = 200, int? version = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (body != null) request.Content = JsonContent.Create(body);
        if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
        using var result = await client.SendAsync(request);
        var text = await result.Content.ReadAsStringAsync();
        Check((int)result.StatusCode == status, $"{method} {path}: {result.StatusCode} {text[..Math.Min(text.Length, 1200)]}");
        if (status == 500 || text.Length == 0) return new JsonObject();
        var node = JsonNode.Parse(text)!;
        if (node is JsonObject && node["version"] != null)
            Check(result.Headers.ETag?.Tag == $"\"{node["version"]}\"", "ETag");
        return node;
    }
    static async Task<JsonNode> Json(Task<HttpResponseMessage> pending)
    {
        using var response = await pending;
        var text = await response.Content.ReadAsStringAsync();
        Check(response.IsSuccessStatusCode, $"GET failed: {response.StatusCode} {text}");
        return JsonNode.Parse(text)!;
    }

    var a = await Api("POST", "", new { name = "Dev", statuses = new[] { "Todo", "Dev", "Review", "Done" } }, 201);
    var b = await Api("POST", "", new { name = "Content", statuses = new[] { "Idea", "Draft", "Published" } }, 201);
    var pid = a["id"]!.ToString();
    var status = a["fields"]![0]!;
    var fid = status["id"]!.ToString();
    var todo = status["choices"]![0]!["id"]!.ToString();
    var devChoice = status["choices"]![1]!["id"]!.ToString();
    var review = status["choices"]![2]!["id"]!.ToString();

    var viewsA = await Api("GET", $"{pid}/views");
    Check(viewsA.AsArray().Count == 2, "new project views");
    var table = viewsA.AsArray().Single(v => v!["config"]!["layout"]!.ToString() == "table")!;
    var board = viewsA.AsArray().Single(v => v!["config"]!["layout"]!.ToString() == "board")!;
    Check(board["config"]!["groupBy"]!.ToString() == fid && table["config"]!["columns"]!.AsArray().Count > 0, "default view configs");

    var priority = await Api("POST", $"{pid}/fields/", new { key = "priority", name = "Priority", type = "SingleSelect", choices = new[] { "Low", "High", "Urgent" } });
    var priorityId = priority["id"]!.ToString();
    var priorityChoices = priority["choices"]!.AsArray().Select(c => c!["id"]!.ToString()).ToArray();
    var label1 = await Api("POST", $"{pid}/fields/", new { key = "label1", name = "Label 1", type = "Text" });
    var label2 = await Api("POST", $"{pid}/fields/", new { key = "label2", name = "Label 2", type = "Text" });
    var label1Id = label1["id"]!.ToString();
    var label2Id = label2["id"]!.ToString();

    var config = new
    {
        schemaVersion = 1,
        layout = "table",
        search = "",
        archived = false,
        filter = new { op = "eq", fieldId = priorityId, value = priorityChoices[2] },
        sortBy = (string?)null,
        descending = false,
        groupBy = (string?)null,
        columns = new[] { new { fieldId = priorityId, width = 140, visible = true } },
        cardFields = new[] { priorityId }
    };
    var created = await Api("POST", $"{pid}/views", new { name = "Urgent", config }, 201);
    var urgentViewId = created["id"]!.ToString();
    var copy = await Api("POST", $"{pid}/views/{urgentViewId}/copy", new { name = "Urgent Copy" }, 201);
    var copyId = copy["id"]!.ToString();
    var copyConfig = new
    {
        schemaVersion = 1,
        layout = "board",
        search = "",
        archived = false,
        filter = new { op = "eq", fieldId = priorityId, value = priorityChoices[2] },
        sortBy = (string?)null,
        descending = false,
        groupBy = priorityId,
        columns = new[] {
            new { fieldId = fid, width = 220, visible = true },
            new { fieldId = priorityId, width = 90, visible = false }
        },
        cardFields = new[] { fid, priorityId }
    };
    await Api("PATCH", $"{pid}/views/{copyId}", new { config = copyConfig });
    var originalAfter = await Api("GET", $"{pid}/views/{urgentViewId}");
    var copiedAfter = await Api("GET", $"{pid}/views/{copyId}");
    Check(originalAfter["config"]!["layout"]!.ToString() == "table" &&
        copiedAfter["config"]!["layout"]!.ToString() == "board" &&
        copiedAfter["config"]!["columns"]![0]!["width"]!.ToString() == "220" &&
        copiedAfter["config"]!["cardFields"]!.AsArray().Count == 2, "copy independent");
    var renamed = await Api("PATCH", $"{pid}/views/{copyId}", new { name = "Urgent Board" });
    Check(renamed["name"]!.ToString() == "Urgent Board", "rename view");
    await Api("POST", $"{pid}/views/{copyId}/copy", new { name = "Urgent Board" }, 409);

    var item = await Api("POST", $"{pid}/items", new { title = "Item one" }, 201);
    var itemId = item["id"]!.ToString();
    var countBefore = (await Api("GET", $"{pid}/items")).AsArray().Count;
    await Api("DELETE", $"{pid}/views/{urgentViewId}", status: 204);
    await Api("GET", $"{pid}/views/{urgentViewId}", status: 404);
    var countAfter = (await Api("GET", $"{pid}/items")).AsArray().Count;
    Check(countBefore == countAfter && countAfter == 1, "view delete keeps items");

    var viewsB = await Api("GET", $"{b["id"]}/views");
    await Api("DELETE", $"{b["id"]}/views/{viewsB.AsArray()[0]!["id"]}", status: 204);
    await Api("DELETE", $"{b["id"]}/views/{viewsB.AsArray()[1]!["id"]}", status: 409);
    var lastView = (await Api("GET", $"{b["id"]}/views")).AsArray().Single();
    await Api("GET", $"{b["id"]}/views/{copyId}", status: 404);
    await Api("PATCH", $"{pid}/views/{lastView!["id"]}", new { name = "x" }, 404);
    Check((await Api("GET", $"{b["id"]}/views")).AsArray().Count == 1, "last view protected");

    // Cross-project field IDs cannot be stored in view config.
    await Api("POST", $"{pid}/views", new
    {
        name = "Foreign",
        config = new
        {
            schemaVersion = 1, layout = "table", search = "", archived = false,
            filter = new { op = "eq", fieldId = b["fields"]![0]!["id"]!.ToString(), value = b["fields"]![0]!["choices"]![0]!["id"]!.ToString() }
        }
    }, 400);

    var labelView = await Api("POST", $"{pid}/views", new
    {
        name = "Labeled",
        config = new
        {
            schemaVersion = 1, layout = "table", search = "", archived = false,
            filter = new { op = "eq", fieldId = label1Id, value = "alpha" },
            columns = new[] { new { fieldId = label1Id, width = 160, visible = true } }
        }
    }, 201);
    var labelViewId = labelView["id"]!.ToString();
    await Api("PATCH", $"{pid}/fields/{label1Id}", new { disabled = true });
    var broken = await Api("GET", $"{pid}/views/{labelViewId}");
    Check(broken["issues"]!.AsArray().Count == 1 &&
        broken["issues"]![0]!["code"]!.ToString() == "field_disabled" &&
        broken["issues"]![0]!["path"]!.ToString() == "filter.fieldId" &&
        broken["config"]!["filter"]!["fieldId"]!.ToString() == label1Id, "disabled field issue");
    var repairedConfig = new
    {
        schemaVersion = 1, layout = "table", search = "", archived = false,
        filter = new { op = "eq", fieldId = label2Id, value = "alpha" },
        columns = new[] { new { fieldId = label2Id, width = 160, visible = true } }
    };
    var repaired = await Api("PATCH", $"{pid}/views/{labelViewId}", new { config = repairedConfig });
    Check(repaired["issues"]!.AsArray().Count == 0 &&
        repaired["config"]!["filter"]!["fieldId"]!.ToString() == label2Id, "repair view");

    // Empty MultiSelect any/all filter values are rejected and never persisted.
    var multi = await Api("POST", $"{pid}/fields/", new { key = "labels", name = "Labels", type = "MultiSelect", choices = new[] { "Alpha", "Beta" } });
    var multiId = multi["id"]!.ToString();
    var viewsBeforeEmpty = (await Api("GET", $"{pid}/views")).AsArray().Count;
    var emptyAny = await Api("POST", $"{pid}/views", new
    {
        name = "Empty Multi",
        config = new
        {
            schemaVersion = 1, layout = "table", search = "", archived = false,
            filter = new { op = "any", fieldId = multiId, value = Array.Empty<string>() }
        }
    }, 400);
    Check(emptyAny["code"]!.ToString() == "empty_selection" && emptyAny["path"]!.ToString() == "filter.value", "empty any selection code");
    var viewsAfterEmpty = await Api("GET", $"{pid}/views");
    Check(viewsAfterEmpty.AsArray().Count == viewsBeforeEmpty &&
        viewsAfterEmpty.AsArray().All(v => v!["name"]!.ToString() != "Empty Multi"), "invalid view not saved");
    var emptyAll = await Api("PATCH", $"{pid}/views/{labelViewId}", new
    {
        config = new
        {
            schemaVersion = 1, layout = "table", search = "", archived = false,
            filter = new { op = "all", fieldId = multiId, value = Array.Empty<string>() },
            columns = new[] { new { fieldId = label2Id, width = 160, visible = true } }
        }
    }, 400);
    Check(emptyAll["code"]!.ToString() == "empty_selection" && emptyAll["path"]!.ToString() == "filter.value", "empty all selection code");
    var notPatched = await Api("GET", $"{pid}/views/{labelViewId}");
    Check(notPatched["config"]!["filter"]!["fieldId"]!.ToString() == label2Id &&
        notPatched["config"]!["filter"]!["op"]!.ToString() == "eq", "invalid patch not saved");
    Console.WriteLine("PASS 2A migration defaults, idempotent startup, copy, repair, isolation, empty selection rejection");

    // Moves: optional grouping includes empty and unset columns exactly once.
    var m = await Api("POST", "", new { name = "Moves", statuses = new[] { "Todo", "Dev", "Review", "Done" } }, 201);
    var mid = m["id"]!.ToString();
    var mStatus = m["fields"]![0]!;
    var mStatusId = mStatus["id"]!.ToString();
    var mDev = mStatus["choices"]![1]!["id"]!.ToString();
    var mReview = mStatus["choices"]![2]!["id"]!.ToString();
    var mPriority = await Api("POST", $"{mid}/fields/", new { key = "priority", name = "Priority", type = "SingleSelect", choices = new[] { "Low", "High", "Urgent" } });
    var mPriorityId = mPriority["id"]!.ToString();
    var pLow = mPriority["choices"]![0]!["id"]!.ToString();
    var pHigh = mPriority["choices"]![1]!["id"]!.ToString();
    var createdItems = new List<JsonNode>();
    for (var i = 1; i <= 4; i++) createdItems.Add(await Api("POST", $"{mid}/items", new { title = "Task " + i }, 201));
    var i1 = createdItems[0]; var i2 = createdItems[1]; var i3 = createdItems[2]; var i4 = createdItems[3];
    var i1Id = i1["id"]!.ToString(); var i2Id = i2["id"]!.ToString();
    var i3Id = i3["id"]!.ToString(); var i4Id = i4["id"]!.ToString();
    await Api("PUT", $"{mid}/items/{i1Id}/fields/{mPriorityId}", new { value = pLow }, 200, 1);
    await Api("PUT", $"{mid}/items/{i2Id}/fields/{mPriorityId}", new { value = pHigh }, 200, 1);
    var boardPriority = await Api("POST", $"{mid}/items/query", new { groupBy = mPriorityId, limit = 50 });
    var groups = boardPriority["groups"]!.AsArray();
    Check(groups.Count == 4, "all priority options plus unset");
    var allIds = groups.SelectMany(g => g!["items"]!.AsArray().Select(x => x!["id"]!.ToString())).ToList();
    Check(allIds.Count == 4 && allIds.Distinct().Count() == 4, "unset appears once");
    Check(groups.Single(g => g!["choiceId"] == null)!["items"]!.AsArray().Select(x => x!["id"]!.ToString()).SequenceEqual(new[] { i3Id, i4Id }), "unset column contents");

    // Empty optional choice column still returned.
    var boardStatus = await Api("POST", $"{mid}/items/query", new { groupBy = mStatusId, limit = 50 });
    Check(boardStatus["groups"]!.AsArray().Count == 4, "all status columns");
    async Task MoveItem(string id, string fieldId, string? choiceId, string? afterId, string? beforeId, int version, int status = 200)
    {
        await Api("POST", $"{mid}/items/{id}/move",
            new { fieldId = Guid.Parse(fieldId), choiceId, afterId, beforeId }, status, version);
    }

    // Move i4, i3, i1 into Dev in a chosen order.
    var moved4 = await MoveReturning(i4Id, mStatusId, mDev, null, null, 1);
    var moved3 = await MoveReturning(i3Id, mStatusId, mDev, i4Id, null, 1);
    var moved1 = await MoveReturning(i1Id, mStatusId, mDev, i4Id, i3Id, 2);
    Check(moved4["version"]!.ToString() == "2" && moved3["version"]!.ToString() == "2" && moved1["version"]!.ToString() == "3", "move versions");
    var devGroup = await DevGroup();
    var devIds = devGroup["items"]!.AsArray().Select(x => x!["id"]!.ToString()).ToArray();
    Check(devIds.SequenceEqual(new[] { i4Id, i1Id, i3Id }), "cross-column rank order");
    Check(devGroup["total"]!.ToString() == "3", "group total after moves");

    // Same-column move persists rank order.
    var moved3Again = await MoveReturning(i3Id, mStatusId, mDev, i4Id, i1Id, 2);
    Check(moved3Again["version"]!.ToString() == "3", "same column version");
    devIds = (await DevGroup())["items"]!.AsArray().Select(x => x!["id"]!.ToString()).ToArray();
    Check(devIds.SequenceEqual(new[] { i4Id, i3Id, i1Id }), "same column rank order");

    // Adjacent rank forces a local rebalance without losing order.
    await Sql($"UPDATE Items SET Rank = '000000000001' WHERE Id = '{i4Id}'; UPDATE Items SET Rank = '000000000002' WHERE Id = '{i3Id}';");
    var i1Current = await Api("GET", $"{mid}/items/{i1Id}");
    // Fresh call with current version targets the pair boundary; use i1 (not in pair) moving before i3.
    await MoveReturning(i1Id, mStatusId, mDev, i4Id, i3Id, int.Parse(i1Current["version"]!.ToString()));
    devIds = (await DevGroup())["items"]!.AsArray().Select(x => x!["id"]!.ToString()).ToArray();
    Check(devIds.SequenceEqual(new[] { i4Id, i1Id, i3Id }), "rebalance preserves order");
    var allRanks = (await Api("GET", $"{mid}/items")).AsArray().Select(x => x!["rank"]!.ToString()).ToList();
    Check(allRanks.Count == 4 && allRanks.Distinct().Count() == 4, "rebalanced unique ranks");

    // Version conflict leaves group and rank untouched.
    var beforeConflict = await Api("GET", $"{mid}/items/{i2Id}");
    await MoveItem(i2Id, mStatusId, mReview, null, null, 1, 412);
    var afterConflict = await Api("GET", $"{mid}/items/{i2Id}");
    Check(JsonNode.DeepEquals(beforeConflict, afterConflict) &&
        afterConflict["values"]!.AsArray().Single(v => v!["fieldId"]!.ToString() == mStatusId)!["choiceId"]!.ToString() ==
            mStatus["choices"]![0]!["id"]!.ToString(), "conflict atomic");

    // Invalid neighbor leaves group and rank untouched.
    var i2Current = await Api("GET", $"{mid}/items/{i2Id}");
    await MoveItem(i2Id, mStatusId, mReview, i4Id, null, int.Parse(i2Current["version"]!.ToString()), 409);
    Check(JsonNode.DeepEquals(i2Current, await Api("GET", $"{mid}/items/{i2Id}")), "stale neighbor atomic");

    // Optional field can move to unset; required status cannot.
    var pItem = createdItems[0]; // i1 changed version through moves; read fresh
    var i1Fresh = await Api("GET", $"{mid}/items/{i1Id}");
    await MoveReturning(i1Id, mPriorityId, pLow, null, null, int.Parse(i1Fresh["version"]!.ToString()));
    var i1WithPriority = await Api("GET", $"{mid}/items/{i1Id}");
    var cleared = await MoveReturning(i1Id, mPriorityId, null, null, null, int.Parse(i1WithPriority["version"]!.ToString()));
    Check(cleared["values"]!.AsArray().All(v => v!["fieldId"]!.ToString() != mPriorityId), "move to unset");
    await MoveItem(i1Id, mStatusId, null, null, null, int.Parse(cleared["version"]!.ToString()), 400);
    Console.WriteLine("PASS 2D optional columns, atomic moves, rank persistence, conflicts");

    async Task<JsonNode> MoveReturning(string id, string fieldId, string? choiceId, string? afterId, string? beforeId, int version)
    {
        return await Api("POST", $"{mid}/items/{id}/move",
            new { fieldId = Guid.Parse(fieldId), choiceId, afterId, beforeId }, 200, version);
    }
    async Task<JsonNode> DevGroup()
    {
        var page = await Api("POST", $"{mid}/items/query", new { groupBy = mStatusId, limit = 50 });
        return page["groups"]!.AsArray().Single(g => g!["choiceId"]!.ToString() == mDev)!;
    }
    async Task Sql(string sql)
    {
        using var conn = new SqliteConnection(freshCs);
        await conn.OpenAsync();
        using var command = conn.CreateCommand();
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync();
    }

    await app.StopAsync();
}
finally
{
    folder.Delete(true);
}

static HttpClient Client(string root) =>
    new(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new Uri(root + "/api/v1/projects/") };

static async Task Setup(HttpClient http, string root)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/setup",
        new { username = "owner", displayName = "Owner", password = "secret" });
    Check(response.IsSuccessStatusCode, $"setup failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
}

static async Task Login(HttpClient http, string root)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/login", new { username = "owner", password = "secret" });
    Check(response.IsSuccessStatusCode, $"login failed: {response.StatusCode}");
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
