using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Data.Sqlite;
using MinGo.Projects.Application;

var folder = Directory.CreateTempSubdirectory("mingo-p4d-");
var keysDir = Path.Combine(folder.FullName, "keys");
Directory.CreateDirectory(keysDir);
var passed = new List<string>();
try
{
    var dbFile = Path.Combine(folder.FullName, "p4d.db");
    var cs = $"Data Source={dbFile};Pooling=false";
    using var host = Start(cs, keysDir);
    await host.StartAsync();
    var baseUrl = host.Urls.Single();
    await Setup(Client(baseUrl), baseUrl);
    using var owner = Client(baseUrl);
    await Login(owner, baseUrl, "owner", "secret");

    var template = await RunTemplateSample(owner, baseUrl);
    passed.Add(template);
    var iteration = RunIterationSample();
    passed.Add(iteration);
    var stats = await RunStatsSample(owner, baseUrl);
    passed.Add(stats);
    var automation = RunAutomationSample();
    passed.Add(automation);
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
Console.WriteLine($"PASS 4D Extension evaluation isolated sample complete ({passed.Count} groups)");

static async Task<string> RunTemplateSample(HttpClient owner, string baseUrl)
{
    // Source project deliberately contains fields/options/views plus members, history and issued tokens.
    var project = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "Template Source", statuses = new[] { "Todo", "Dev" }, description = "source description" }, 201);
    var projectId = project["id"]!.ToString();
    var statusId = project["fields"]![0]!["id"]!.ToString();
    var priority = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/", new
    {
        key = "priority", name = "Priority", type = "SingleSelect", choices = new[] { "Low", "High" }
    });
    var priorityId = priority["id"]!.ToString();
    var highChoice = priority["choices"]![1]!["id"]!.ToString();
    var start = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "start", name = "Start", type = "Date" });
    var end = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "end", name = "End", type = "Date" });
    var startId = start["id"]!.ToString();
    var endId = end["id"]!.ToString();
    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "templateeditor", displayName = "Template Editor", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "templateeditor", role = "Editor" }, 201);
    var itemA = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items", new
    {
        title = "Template Task Alpha",
        body = "template alpha body",
        values = new Dictionary<string, object?>
        {
            [statusId] = project["fields"]![0]!["choices"]![0]!["id"]!.ToString(),
            [priorityId] = highChoice,
            [startId] = "2026-12-21",
            [endId] = "2026-12-23"
        }
    }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items", new { title = "Template Task Beta" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items/{itemA["id"]}/comments",
        new { body = "Template secret comment" }, 201);
    var issued = await Api(owner, baseUrl, "POST", "/api/v1/tokens", new { name = "template-token" }, 201);
    var tokenPlain = issued["token"]!.ToString();
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/views", new
    {
        name = "Priority Filter View",
        config = new
        {
            schemaVersion = 1, layout = "table", search = "", archived = false,
            filter = new { op = "eq", fieldId = priorityId, value = highChoice },
            sortBy = priorityId, descending = true, groupBy = (string?)null,
            columns = new object[]
            {
                new { fieldId = statusId, width = 180, visible = true },
                new { fieldId = priorityId, width = 160, visible = true }
            },
            cardFields = new[] { statusId, priorityId }
        }
    }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/views", new
    {
        name = "Timeline Config View",
        config = new
        {
            schemaVersion = 1, layout = "timeline", search = "", archived = false,
            startFieldId = startId, endFieldId = endId, columns = Array.Empty<object>(), cardFields = Array.Empty<string>()
        }
    }, 201);

    var sourceProject = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}");
    var sourceViews = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/views");
    var sourceItems = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    var sourceMembers = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/members");
    var sourceTokens = await Api(owner, baseUrl, "GET", "/api/v1/tokens");
    var sourceComments = await Api(owner, baseUrl, "GET",
        $"/api/v1/projects/{projectId}/items/{itemA["id"]}/comments");

    var template = BuildTemplate(sourceProject, sourceViews);
    var templateText = template.ToJsonString();
    var templateFields = template["fields"]!.AsArray();
    var templateViews = template["views"]!.AsArray();
    var templateChoices = templateFields.SelectMany(f => f!["choices"]!.AsArray()).ToArray();
    Check(templateFields.Count == sourceProject["fields"]!.AsArray().Count, "template copies all fields");
    Check(templateChoices.Length == sourceProject["fields"]!.AsArray()
        .Sum(f => f!["choices"]!.AsArray().Count), "template copies all choices");
    Check(templateViews.Count == sourceViews.AsArray().Count, "template copies all views");

    var sourceFieldIds = sourceProject["fields"]!.AsArray().Select(f => f!["id"]!.ToString()).ToArray();
    var sourceChoiceIds = sourceProject["fields"]!.AsArray()
        .SelectMany(f => f!["choices"]!.AsArray().Select(c => c!["id"]!.ToString())).ToArray();
    var sourceViewIds = sourceViews.AsArray().Select(v => v!["id"]!.ToString()).ToArray();
    var newFieldIds = templateFields.Select(f => f!["id"]!.ToString()).ToArray();
    var newChoiceIds = templateChoices.Select(c => c!["id"]!.ToString()).ToArray();
    var newViewIds = templateViews.Select(v => v!["id"]!.ToString()).ToArray();
    var allNewIds = newFieldIds.Concat(newChoiceIds).Concat(newViewIds).ToArray();
    Check(allNewIds.Distinct().Count() == allNewIds.Length, "remapped template IDs are unique");
    Check(newFieldIds.All(id => !sourceFieldIds.Contains(id)) &&
        newChoiceIds.All(id => !sourceChoiceIds.Contains(id)) &&
        newViewIds.All(id => !sourceViewIds.Contains(id)), "all template IDs differ from source IDs");
    foreach (var oldId in sourceFieldIds.Concat(sourceChoiceIds).Concat(sourceViewIds))
        Check(!templateText.Contains(oldId, StringComparison.OrdinalIgnoreCase), "old ID absent from template");
    var priorityView = templateViews.Single(v => v!["name"]!.ToString() == "Priority Filter View")!;
    Check(templateChoices.Any(c => c!["id"]!.ToString() == priorityView["config"]!["filter"]!["value"]!.ToString()),
        "view filter choice reference remapped");
    var timelineView = templateViews.Single(v => v!["name"]!.ToString() == "Timeline Config View")!;
    Check(newFieldIds.Contains(timelineView["config"]!["startFieldId"]!.ToString()) &&
        newFieldIds.Contains(timelineView["config"]!["endFieldId"]!.ToString()),
        "timeline date field references remapped");
    Check(templateViews.All(v => v!["config"]!["columns"]!.AsArray().All(c =>
            newFieldIds.Contains(c!["fieldId"]!.ToString())) &&
        v["config"]!["cardFields"]!.AsArray().All(id => newFieldIds.Contains(id!.ToString()))),
        "view columns and card fields reference remapped fields");

    var forbiddenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "items", "members", "tokens", "comments", "activities", "projects"
    };
    void CheckNoForbiddenKeys(JsonNode? node, string path = "template")
    {
        if (node is JsonObject obj)
        {
            foreach (var property in obj)
            {
                Check(!forbiddenKeys.Contains(property.Key), $"template includes forbidden key {path}.{property.Key}");
                CheckNoForbiddenKeys(property.Value, $"{path}.{property.Key}");
            }
        }
        else if (node is JsonArray array)
        {
            for (var i = 0; i < array.Count; i++) CheckNoForbiddenKeys(array[i], $"{path}[{i}]");
        }
    }
    CheckNoForbiddenKeys(template);
    foreach (var forbidden in new[]
             {
                 "Template Task Alpha", "Template Task Beta", "template alpha body", "Template secret comment",
                 "templateeditor", tokenPlain, issued["prefix"]!.ToString(), "source description"
             })
        Check(!templateText.Contains(forbidden, StringComparison.Ordinal), $"template omits sensitive source data: {forbidden}");

    var afterItems = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    var afterMembers = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/members");
    var afterTokens = await Api(owner, baseUrl, "GET", "/api/v1/tokens");
    var afterComments = await Api(owner, baseUrl, "GET",
        $"/api/v1/projects/{projectId}/items/{itemA["id"]}/comments");
    Check(afterItems.AsArray().Count == sourceItems.AsArray().Count && afterItems.AsArray().Count == 2 &&
        afterMembers.AsArray().Count == sourceMembers.AsArray().Count && afterMembers.AsArray().Count == 2 &&
        afterTokens.AsArray().Count == sourceTokens.AsArray().Count &&
        afterComments.AsArray().Count == sourceComments.AsArray().Count,
        "building template does not mutate source project data, members, tokens or history");

    return $"PASS 4D template-only sample: {templateFields.Count} fields, {templateChoices.Length} choices, " +
           $"{templateViews.Count} views remapped IDs; 0 items, 0 members, 0 tokens copied";
}

static JsonObject BuildTemplate(JsonNode project, JsonNode views)
{
    var fieldMap = new Dictionary<string, string>();
    var choiceMap = new Dictionary<string, string>();
    var viewMap = new Dictionary<string, string>();
    foreach (var field in project["fields"]!.AsArray())
    {
        var oldField = field!["id"]!.ToString();
        fieldMap[oldField] = Guid.NewGuid().ToString();
        foreach (var choice in field["choices"]!.AsArray())
        {
            var oldChoice = choice!["id"]!.ToString();
            choiceMap[oldChoice] = Guid.NewGuid().ToString();
        }
    }
    foreach (var view in views.AsArray())
        viewMap[view!["id"]!.ToString()] = Guid.NewGuid().ToString();

    string? MapField(string? value) =>
        value != null && fieldMap.TryGetValue(value, out var mapped) ? mapped : value;

    JsonNode? RemapFilter(JsonNode? node)
    {
        if (node is not JsonObject filter) return node?.DeepClone();
        var copy = filter.DeepClone().AsObject();
        if (copy["children"] is JsonArray children)
        {
            var mappedChildren = new JsonArray();
            foreach (var child in children) mappedChildren.Add(RemapFilter(child));
            copy["children"] = mappedChildren;
        }
        if (copy["fieldId"] is JsonValue fieldValue && fieldValue.TryGetValue<string>(out var fieldId))
            copy["fieldId"] = MapField(fieldId);
        if (copy["value"] is JsonValue single && single.TryGetValue<string>(out var choiceValue) &&
            choiceMap.TryGetValue(choiceValue, out var mappedChoice))
            copy["value"] = mappedChoice;
        else if (copy["value"] is JsonArray values)
        {
            var mapped = new JsonArray();
            foreach (var value in values)
            {
                if (value is JsonValue text && text.TryGetValue<string>(out var raw) &&
                    choiceMap.TryGetValue(raw, out var replacement))
                    mapped.Add(replacement);
                else mapped.Add(value?.DeepClone());
            }
            copy["value"] = mapped;
        }
        return copy;
    }

    var templateFields = new JsonArray();
    foreach (var field in project["fields"]!.AsArray())
    {
        var oldField = field!["id"]!.ToString();
        var newField = fieldMap[oldField];
        var choices = new JsonArray();
        foreach (var choice in field["choices"]!.AsArray())
        {
            var oldChoice = choice!["id"]!.ToString();
            choices.Add(new JsonObject
            {
                ["id"] = choiceMap[oldChoice],
                ["fieldId"] = newField,
                ["name"] = choice["name"]!.DeepClone(),
                ["position"] = choice["position"]!.DeepClone(),
                ["color"] = choice["color"]?.DeepClone()
            });
        }
        JsonNode? defaultValue = null;
        if (field["defaultValue"] is { } defaultNode && defaultNode.GetValueKind() != JsonValueKind.Null)
        {
            if (defaultNode is JsonValue defaultText && defaultText.TryGetValue<string>(out var defaultChoice) &&
                choiceMap.TryGetValue(defaultChoice, out var mappedDefault))
                defaultValue = mappedDefault;
            else if (defaultNode is JsonArray defaultValues)
            {
                var mappedDefaults = new JsonArray();
                foreach (var value in defaultValues)
                {
                    if (value is JsonValue itemText && itemText.TryGetValue<string>(out var raw) &&
                        choiceMap.TryGetValue(raw, out var replacement))
                        mappedDefaults.Add(replacement);
                    else mappedDefaults.Add(value?.DeepClone());
                }
                defaultValue = mappedDefaults;
            }
            else defaultValue = defaultNode.DeepClone();
        }
        templateFields.Add(new JsonObject
        {
            ["id"] = newField,
            ["key"] = field["key"]!.DeepClone(),
            ["name"] = field["name"]!.DeepClone(),
            ["type"] = field["type"]!.DeepClone(),
            ["position"] = field["position"]!.DeepClone(),
            ["disabled"] = field["disabled"]!.DeepClone(),
            ["defaultValue"] = defaultValue,
            ["choices"] = choices
        });
    }

    var templateViews = new JsonArray();
    foreach (var view in views.AsArray())
    {
        var oldView = view!["id"]!.ToString();
        var config = view["config"]!.DeepClone().AsObject();
        foreach (var property in new[] { "sortBy", "groupBy", "startFieldId", "endFieldId" })
        {
            if (config[property] is JsonValue value && value.TryGetValue<string>(out var fieldId))
                config[property] = MapField(fieldId);
        }
        if (config["columns"] is JsonArray columns)
        {
            foreach (var column in columns)
            {
                if (column is JsonObject columnObject && columnObject["fieldId"] is JsonValue fieldValue &&
                    fieldValue.TryGetValue<string>(out var fieldId))
                    columnObject["fieldId"] = MapField(fieldId);
            }
        }
        if (config["cardFields"] is JsonArray cardFields)
        {
            var mappedCards = new JsonArray();
            foreach (var id in cardFields)
                mappedCards.Add(id is JsonValue value && value.TryGetValue<string>(out var fieldId)
                    ? MapField(fieldId) : id?.DeepClone());
            config["cardFields"] = mappedCards;
        }
        if (config.ContainsKey("filter"))
            config["filter"] = RemapFilter(config["filter"]);
        templateViews.Add(new JsonObject
        {
            ["id"] = viewMap[oldView],
            ["name"] = view["name"]!.DeepClone(),
            ["config"] = config
        });
    }

    return new JsonObject
    {
        ["schemaVersion"] = 1,
        ["name"] = project["name"]!.ToString() + " template",
        ["fields"] = templateFields,
        ["views"] = templateViews
    };
}

static string RunIterationSample()
{
    var periods = new[]
    {
        new SamplePeriod("A", new DateOnly(2026, 12, 21), new DateOnly(2026, 12, 27)),
        new SamplePeriod("B", new DateOnly(2026, 12, 28), new DateOnly(2027, 1, 3))
    };
    var sampleItems = new[]
    {
        new PeriodItem("Boundary End", new DateOnly(2026, 12, 26), new DateOnly(2026, 12, 27)),
        new PeriodItem("Boundary Start", new DateOnly(2026, 12, 28), new DateOnly(2026, 12, 29)),
        new PeriodItem("Boundary Day", new DateOnly(2026, 12, 27), new DateOnly(2026, 12, 27)),
        new PeriodItem("Unassigned", null, null),
        new PeriodItem("Cross Period", new DateOnly(2026, 12, 26), new DateOnly(2026, 12, 30)),
        new PeriodItem("Missing End", new DateOnly(2027, 1, 2), null)
    };

    var primary = new Dictionary<string, List<string>>();
    var rollover = new Dictionary<string, List<string>>();
    foreach (var period in periods) { primary[period.Name] = []; rollover[period.Name] = []; }
    var primaryUnassigned = new List<string>();
    var incomplete = new List<string>();
    var crossPeriod = new List<string>();
    var overlaps = new Dictionary<string, List<string>>();
    foreach (var period in periods) overlaps[period.Name] = [];

    foreach (var item in sampleItems)
    {
        if (item.Start == null && item.End == null)
        {
            primaryUnassigned.Add(item.Title);
            continue;
        }
        var anchor = item.Start ?? item.End!.Value;
        var owner = periods.FirstOrDefault(p => anchor >= p.Start && anchor <= p.End);
        if (owner == null)
        {
            primaryUnassigned.Add(item.Title);
            continue;
        }
        primary[owner.Name].Add(item.Title);
        if (item.Start == null || item.End == null) incomplete.Add(item.Title);
        if (item.Start != null && item.End != null)
        {
            if (item.End < item.Start)
                throw new Exception("sample item has reversed interval");
            if (item.End > item.Start)
            {
                var touched = periods.Where(p => p.Start <= item.End && p.End >= item.Start)
                    .Select(p => p.Name).ToList();
                if (touched.Count > 1)
                {
                    crossPeriod.Add(item.Title);
                    foreach (var period in touched) overlaps[period].Add(item.Title);
                    for (var i = 1; i < touched.Count; i++) rollover[touched[i]].Add(item.Title);
                }
            }
        }
    }

    Check(primary["A"].OrderBy(x => x).SequenceEqual(new[] { "Boundary Day", "Boundary End", "Cross Period" }),
        "primary period A owns boundary day, end boundary and cross-period start");
    Check(primary["B"].OrderBy(x => x).SequenceEqual(new[] { "Boundary Start", "Missing End" }),
        "primary period B owns its boundary start and incomplete anchor");
    Check(primaryUnassigned.SequenceEqual(new[] { "Unassigned" }), "missing both dates stays unassigned");
    Check(incomplete.SequenceEqual(new[] { "Missing End" }), "missing end date is flagged incomplete");
    Check(crossPeriod.SequenceEqual(new[] { "Cross Period" }) &&
        overlaps["A"].SequenceEqual(new[] { "Cross Period" }) &&
        overlaps["B"].SequenceEqual(new[] { "Cross Period" }) &&
        rollover["B"].SequenceEqual(new[] { "Cross Period" }),
        "cross-period task is attributed to start period and listed as overlap/rollover without duplicate primary item");
    Check(primary.Values.SelectMany(x => x).Distinct().Count() == 5 &&
        primary.Values.SelectMany(x => x).Count() == 5, "primary assignment contains each dated item once");
    var boundaryDate = new DateOnly(2026, 12, 27);
    Check(periods.Count(p => boundaryDate >= p.Start && boundaryDate <= p.End) == 1 &&
        periods.Single(p => boundaryDate >= p.Start && boundaryDate <= p.End).Name == "A",
        "adjacent boundary day belongs to exactly one period");
    var nextBoundary = new DateOnly(2026, 12, 28);
    Check(periods.Single(p => nextBoundary >= p.Start && nextBoundary <= p.End).Name == "B",
        "day after boundary belongs to next period");

    return "PASS 4D iteration sample: boundary day once in A, next day in B, unassigned=1, " +
           "cross-period=1 with primary=A and rollover list B, missing-end=1";
}

static async Task<string> RunStatsSample(HttpClient owner, string baseUrl)
{
    var project = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "Stats Sample", statuses = new[] { "Todo", "Dev" } }, 201);
    var projectId = project["id"]!.ToString();
    var statusId = project["fields"]![0]!["id"]!.ToString();
    var todo = project["fields"]![0]!["choices"]![0]!["id"]!.ToString();
    var dev = project["fields"]![0]!["choices"]![1]!["id"]!.ToString();
    var priority = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/", new
    {
        key = "priority", name = "Priority", type = "SingleSelect", choices = new[] { "Low", "High" }
    });
    var priorityId = priority["id"]!.ToString();
    var low = priority["choices"]![0]!["id"]!.ToString();
    var high = priority["choices"]![1]!["id"]!.ToString();
    var area = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/", new
    {
        key = "area", name = "Area", type = "SingleSelect", choices = new[] { "Alpha", "Beta", "Gamma" }
    });
    var areaId = area["id"]!.ToString();
    var alpha = area["choices"]![0]!["id"]!.ToString();
    var beta = area["choices"]![1]!["id"]!.ToString();

    async Task CreateStatsItem(string title, string status, string? priorityChoice, string? areaChoice)
    {
        var values = new Dictionary<string, object?> { [statusId] = status };
        if (priorityChoice != null) values[priorityId] = priorityChoice;
        if (areaChoice != null) values[areaId] = areaChoice;
        await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items",
            new { title, values }, 201);
    }
    await CreateStatsItem("S1", todo, low, alpha);
    await CreateStatsItem("S2", todo, low, beta);
    await CreateStatsItem("S3", dev, low, alpha);
    await CreateStatsItem("S4", dev, high, beta);
    await CreateStatsItem("S5", todo, high, alpha);
    await CreateStatsItem("S6", todo, null, null);
    var archivedItem = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/items", new
    {
        title = "S7 Archived", values = new Dictionary<string, object?>
        {
            [statusId] = todo, [priorityId] = low, [areaId] = alpha
        }
    }, 201);
    await Api(owner, baseUrl, "POST",
        $"/api/v1/projects/{projectId}/items/{archivedItem["id"]}/archive", new { }, 200,
        version: (int)archivedItem["version"]!.GetValue<long>());

    var other = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "Other Private", statuses = new[] { "Todo" } }, 201);
    var otherId = other["id"]!.ToString();
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{otherId}/items",
        new { title = "Unauthorized Secret Task" }, 201);

    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "statsviewer", displayName = "Stats Viewer", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "statsoutsider", displayName = "Stats Outsider", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "statsviewer", role = "Viewer" }, 201);
    using var viewer = Client(baseUrl);
    await Login(viewer, baseUrl, "statsviewer", "secret");
    using var outsider = Client(baseUrl);
    await Login(outsider, baseUrl, "statsoutsider", "secret");

    async Task<JsonNode> Query(HttpClient http, string pid, object query, int expected = 200) =>
        await Api(http, baseUrl, "POST", $"/api/v1/projects/{pid}/items/query", query, expected);

    var listAll = await Query(viewer, projectId, new { limit = 100 });
    var listPage = listAll["groups"]!.AsArray().Single()!;
    var listItems = listPage["items"]!.AsArray();
    var listIds = listItems.Select(i => i!["id"]!.ToString()).OrderBy(x => x).ToArray();
    Check(listPage["total"]!.GetValue<int>() == 6 && listItems.Count == 6, "non-archived list has 6 items");
    Check(listItems.All(i => i!["title"]!.ToString() != "S7 Archived"), "default query excludes archived item");

    var groupedArea = await Query(viewer, projectId, new { groupBy = areaId, limit = 100 });
    var areaGroups = groupedArea["groups"]!.AsArray();
    Check(areaGroups.Count == 4, "optional SingleSelect grouping returns choices plus unset bucket");
    var areaCounts = areaGroups.ToDictionary(g => g!["choiceId"]?.ToString() ?? "unset", g => g!["total"]!.GetValue<int>());
    Check(areaCounts[alpha] == 3 && areaCounts[beta] == 2 && areaCounts[area["choices"]![2]!["id"]!.ToString()] == 0 &&
        areaCounts["unset"] == 1, "grouped counts include zero-count choice and unset bucket");
    var areaIds = areaGroups.SelectMany(g => g!["items"]!.AsArray().Select(i => i!["id"]!.ToString()))
        .OrderBy(x => x).ToArray();
    Check(areaIds.SequenceEqual(listIds), "grouped item IDs equal list IDs under same permissions and filter");
    Check(areaGroups.Sum(g => g!["total"]!.GetValue<int>()) == listItems.Count, "sum of grouped counts equals list count");

    var groupedPriority = await Query(viewer, projectId, new { groupBy = priorityId, limit = 100 });
    var priorityCounts = groupedPriority["groups"]!.AsArray()
        .ToDictionary(g => g!["choiceId"]?.ToString() ?? "unset", g => g!["total"]!.GetValue<int>());
    Check(priorityCounts[low] == 3 && priorityCounts[high] == 2 && priorityCounts["unset"] == 1,
        "grouped counts match priority distribution including unset");
    var priorityFilter = new { op = "eq", fieldId = priorityId, value = low };
    var filteredList = await Query(viewer, projectId, new { filter = priorityFilter, limit = 100 });
    var filteredListItems = filteredList["groups"]!.AsArray().Single()!["items"]!.AsArray();
    var filteredGrouped = await Query(viewer, projectId, new { filter = priorityFilter, groupBy = statusId, limit = 100 });
    var filteredGroupedItems = filteredGrouped["groups"]!.AsArray()
        .SelectMany(g => g!["items"]!.AsArray()).Select(i => i!["id"]!.ToString()).OrderBy(x => x).ToArray();
    var filteredListIds = filteredListItems.Select(i => i!["id"]!.ToString()).OrderBy(x => x).ToArray();
    Check(filteredListItems.Count == 3 && filteredGroupedItems.SequenceEqual(filteredListIds) &&
        filteredGrouped["groups"]!.AsArray().Sum(g => g!["total"]!.GetValue<int>()) == 3,
        "same filter returns identical IDs and counts in list and grouped stats");
    var ownerFiltered = await Query(owner, projectId, new { filter = priorityFilter, groupBy = statusId, limit = 100 });
    Check(JsonNode.DeepEquals(ownerFiltered, filteredGrouped),
        "same project read permission yields identical grouped result for owner and viewer");

    var groupedLimited = await Query(viewer, projectId, new { groupBy = areaId, limit = 2 });
    var limitedGroups = groupedLimited["groups"]!.AsArray();
    var limitedGroupedItems = limitedGroups.Sum(g => g!["items"]!.AsArray().Count);
    var limitedSumTotal = limitedGroups.Sum(g => g!["total"]!.GetValue<int>());
    Check(limitedSumTotal == 6 && limitedGroupedItems == 5 &&
        limitedGroups.Any(g => g!["next"] != null), "group totals stay full while items are page-limited");
    var listLimited = await Query(viewer, projectId, new { limit = 2 });
    Check(listLimited["groups"]!.AsArray().Single()!["total"]!.GetValue<int>() == 6 &&
        listLimited["groups"]!.AsArray().Single()!["items"]!.AsArray().Count == 2 &&
        listLimited["groups"]!.AsArray().Single()!["next"] != null, "list total stays full while page is limited");

    var archivedList = await Query(viewer, projectId, new { archived = true, limit = 100 });
    var archivedGrouped = await Query(viewer, projectId, new { archived = true, groupBy = areaId, limit = 100 });
    Check(archivedList["groups"]!.AsArray().Single()!["total"]!.GetValue<int>() == 1 &&
        archivedList["groups"]!.AsArray().Single()!["items"]!.AsArray().Single()!["title"]!.ToString() == "S7 Archived" &&
        archivedGrouped["groups"]!.AsArray().Sum(g => g!["total"]!.GetValue<int>()) == 1,
        "archived scope consistent between grouped stats and list");

    var deniedOther = await Query(viewer, otherId, new { limit = 100 }, 404);
    Check(deniedOther["code"]!.ToString() == "project_not_found" &&
        !deniedOther.ToJsonString().Contains("Unauthorized Secret Task") &&
        !listAll.ToJsonString().Contains("Unauthorized Secret Task") &&
        !groupedArea.ToJsonString().Contains("Unauthorized Secret Task"),
        "unauthorized project data is not counted or exposed in lists or grouped stats");
    var outsiderDenied = await Query(outsider, projectId, new { limit = 100 }, 404);
    Check(outsiderDenied["code"]!.ToString() == "project_not_found", "non-member cannot see grouped or list data");
    var viewerProjects = await Api(viewer, baseUrl, "GET", "/api/v1/projects");
    Check(viewerProjects.AsArray().Count == 1 && viewerProjects[0]!["id"]!.ToString() == projectId,
        "viewer project list only includes authorized project");

    return "PASS 4D stats consistency sample: list=6, grouped sum=6, IDs equal; differences: " +
           "zero-count choice group Gamma=0 and unset bucket included, limit=2 grouped page items=5 vs total=6 " +
           "(per-group pagination), archived excluded by default; unauthorized project returns 404 and is not counted";
}

static string RunAutomationSample()
{
    var engine = new SampleRuleEngine(
        rules:
        [
            new SampleRule("rule-a", "next", "A", "next", "B"),
            new SampleRule("rule-b", "next", "B", "next", "A")
        ],
        initialState: new Dictionary<string, string> { ["next"] = "initial" },
        maxHops: 8,
        maxEffectsPerRoot: 16);
    var rootEvent = new SampleAutomationEvent("evt-root", "evt-root", "next", "A", 0);
    var first = engine.Process(rootEvent);
    var firstEffects = engine.Effects.Count;
    Check(firstEffects == 2, "mutually triggering rules apply bounded effects before cycle termination");
    Check(engine.Audit.Any(a => a.Kind == "terminated" && a.Reason == "cycle_detected"),
        "cycle detection terminates mutual rule trigger chain");
    Check(engine.State["next"] == "A" && firstEffects <= 8, "state is consistent after termination");
    var appliedKeys = engine.Audit.Where(a => a.Kind == "applied").Select(a => a.IdempotencyKey).ToArray();
    Check(appliedKeys.All(key => key.Contains("rule-")) && appliedKeys.Distinct().Count() == appliedKeys.Length,
        "every applied rule effect records a unique idempotency key");

    var duplicate = engine.Process(rootEvent);
    Check(duplicate.Count == 0 && engine.Effects.Count == firstEffects,
        "duplicate delivery of same event produces no duplicate effects");
    Check(engine.Audit.Any(a => a.Kind == "duplicate_event" && a.EventId == "evt-root"),
        "duplicate delivery is audited as ignored");
    Check(engine.Effects.Count == 2 && engine.Audit.Count(a => a.Kind == "applied") == 2,
        "audit log records each applied effect once plus termination and duplicate events");
    Check(engine.State["next"] == "A", "duplicate delivery leaves state unchanged");
    var lastRoot = engine.Audit.Last(a => a.Kind == "applied").RootEventId;
    Check(lastRoot == "evt-root", "audit rows retain root event correlation");

    return "PASS 4D automation sample: 2 mutually triggering rules terminate via cycle_detected; " +
           "2 unique idempotency-keyed effects; duplicate root delivery ignored with audit; " +
           "termination conditions maxHops=8, cycle detection, no-op suppression and effect dedupe";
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

static async Task<JsonNode> Api(HttpClient http, string root, string method, string path, object? body = null,
    int expected = 200, int? version = null)
{
    using var request = new HttpRequestMessage(new HttpMethod(method), root + path);
    if (body != null) request.Content = JsonContent.Create(body);
    if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    Check((int)response.StatusCode == expected,
        $"{method} {path}: expected {expected}, got {(int)response.StatusCode} {text[..Math.Min(text.Length, 1000)]}");
    return string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text)!;
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

record SamplePeriod(string Name, DateOnly Start, DateOnly End);
record PeriodItem(string Title, DateOnly? Start, DateOnly? End);
record SampleRule(string Id, string TriggerField, string TriggerValue, string TargetField, string TargetValue);
record SampleAutomationEvent(string EventId, string RootEventId, string Field, string Value, int Hop);
record SampleEffect(string RuleId, string IdempotencyKey, string EventId, string RootEventId, string ItemId,
    string Field, string OldValue, string NewValue, int Hop);
record SampleAuditEntry(string Kind, string EventId, string RootEventId, string? RuleId, string? IdempotencyKey,
    string? Reason, string Detail);

sealed class SampleRuleEngine
{
    readonly List<SampleRule> rules;
    readonly Dictionary<string, string> state;
    readonly int maxHops;
    readonly int maxEffectsPerRoot;
    readonly HashSet<string> processedEvents = new(StringComparer.Ordinal);
    readonly HashSet<string> appliedKeys = new(StringComparer.Ordinal);
    readonly HashSet<string> visitedRuleStates = new(StringComparer.Ordinal);
    readonly Queue<SampleAutomationEvent> queue = new();
    int effectsForRoot;

    public List<SampleEffect> Effects { get; } = [];
    public List<SampleAuditEntry> Audit { get; } = [];
    public IReadOnlyDictionary<string, string> State => state;
    const string ItemId = "sample-item-1";

    public SampleRuleEngine(List<SampleRule> rules, Dictionary<string, string> initialState, int maxHops,
        int maxEffectsPerRoot)
    {
        this.rules = rules;
        state = new Dictionary<string, string>(initialState);
        this.maxHops = maxHops;
        this.maxEffectsPerRoot = maxEffectsPerRoot;
    }

    public List<SampleEffect> Process(SampleAutomationEvent root)
    {
        var before = Effects.Count;
        effectsForRoot = 0;
        visitedRuleStates.Clear();
        queue.Enqueue(root);
        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (processedEvents.Contains(current.EventId))
            {
                Audit.Add(new SampleAuditEntry("duplicate_event", current.EventId, current.RootEventId, null, null,
                    "duplicate_event", "event id already processed"));
                continue;
            }
            if (current.Hop > maxHops)
            {
                Audit.Add(new SampleAuditEntry("terminated", current.EventId, current.RootEventId, null, null,
                    "max_hops", $"hop {current.Hop} exceeds {maxHops}"));
                continue;
            }
            processedEvents.Add(current.EventId);
            foreach (var rule in rules.Where(r => r.TriggerField == current.Field && r.TriggerValue == current.Value))
            {
                var key = $"{rule.Id}|{ItemId}|{current.EventId}";
                if (appliedKeys.Contains(key))
                {
                    Audit.Add(new SampleAuditEntry("duplicate_effect", current.EventId, current.RootEventId, rule.Id,
                        key, "duplicate_effect", "idempotency key already applied"));
                    continue;
                }
                if (effectsForRoot >= maxEffectsPerRoot)
                {
                    Audit.Add(new SampleAuditEntry("terminated", current.EventId, current.RootEventId, rule.Id, key,
                        "max_effects", $"root effect limit {maxEffectsPerRoot} reached"));
                    continue;
                }
                var visitedKey = $"{current.RootEventId}|{rule.Id}|{ItemId}|{rule.TargetField}|{rule.TargetValue}";
                if (!visitedRuleStates.Add(visitedKey))
                {
                    Audit.Add(new SampleAuditEntry("terminated", current.EventId, current.RootEventId, rule.Id, key,
                        "cycle_detected", $"repeated rule/target state {visitedKey}"));
                    continue;
                }
                var oldValue = state.TryGetValue(rule.TargetField, out var value) ? value : "";
                if (oldValue == rule.TargetValue)
                {
                    Audit.Add(new SampleAuditEntry("noop", current.EventId, current.RootEventId, rule.Id, key,
                        "noop", "target field already equals desired value"));
                    continue;
                }
                appliedKeys.Add(key);
                state[rule.TargetField] = rule.TargetValue;
                effectsForRoot++;
                Effects.Add(new SampleEffect(rule.Id, key, current.EventId, current.RootEventId, ItemId,
                    rule.TargetField, oldValue, rule.TargetValue, current.Hop));
                Audit.Add(new SampleAuditEntry("applied", current.EventId, current.RootEventId, rule.Id, key, null,
                    $"{rule.TriggerField}={rule.TriggerValue} -> {rule.TargetField}={rule.TargetValue}"));
                queue.Enqueue(new SampleAutomationEvent(Guid.NewGuid().ToString("N"), current.RootEventId,
                    rule.TargetField, rule.TargetValue, current.Hop + 1));
            }
        }
        return Effects.Skip(before).ToList();
    }
}
