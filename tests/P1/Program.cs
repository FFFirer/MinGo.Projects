using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using MinGo.Projects.Application;
using MinGo.Projects.Mcp;
using MinGo.Projects.Infrastructure;

var folder = Directory.CreateTempSubdirectory("mingo-p1-");
var file = Path.Combine(folder.FullName, "projects.db");
var backup = Path.Combine(folder.FullName, "backup.db");
var cs = $"Data Source={file};Pooling=false";
var options = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(cs).Options;
var legacy = Guid.NewGuid();
var field = Guid.NewGuid();
var option = Guid.NewGuid();
var oldIds = new[] { Guid.NewGuid(), Guid.NewGuid() };
try
{
    await using (var db = new ProjectsDb(options))
    {
        await db.GetService<IMigrator>().MigrateAsync("20261218160137_Initial");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Projects VALUES ({legacy}, 'Original')");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Fields VALUES ({field}, {legacy}, 'Status', 'status')");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Choice VALUES ({option}, {field}, 'Open', 0)");
        foreach (var id in oldIds)
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO Items VALUES ({id}, {legacy}, 'Original', '2026-12-01 00:00:00')");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO FieldValue VALUES ({id}, {field}, {option})");
        }
    }
    File.Copy(file, backup);
    await using (var db = new ProjectsDb(options))
    {
        await db.Database.MigrateAsync();
        Check(await db.Items.CountAsync() == 2, "upgrade");
    }
    File.Copy(backup, file, true);
    await using (var db = new ProjectsDb(options))
    {
        Check((await db.Database.GetAppliedMigrationsAsync()).Count() == 1, "restore");
    }
    await using var app = ProjectsHost.Build(["--environment","Development","--urls","http://127.0.0.1:0",
        "--ConnectionStrings:Projects",cs,"--Logging:LogLevel:Default","Critical"]);
    await app.StartAsync();
    var rootUrl = app.Urls.Single();
    using var handler = new HttpClientHandler { CookieContainer = new CookieContainer() };
    using var http = new HttpClient(handler) { BaseAddress = new Uri(rootUrl + "/api/v1/projects/") };
    var owner = await Setup(http, rootUrl);
    var ownerId = Guid.Parse(owner["id"]!.ToString());
    async Task<JsonNode> Api(string method, string path, object? body = null, int status = 200, int? version = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (body != null) request.Content = JsonContent.Create(body);
        if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
        using var result = await http.SendAsync(request);
        var text = await result.Content.ReadAsStringAsync();
        Check((int)result.StatusCode == status, $"{method} {path}: {result.StatusCode} {text[..Math.Min(text.Length,1200)]}");
        if (status == 500) return new JsonObject();
        var node = JsonNode.Parse(text)!;
        if (node is JsonObject && node["version"] != null)
            Check(result.Headers.ETag?.Tag == $"\"{node["version"]}\"", "ETag");
        return node;
    }
    async Task<JsonNode> Tool(string name, object input)
    {
        using var scope = app.Services.CreateScope();
        var current = scope.ServiceProvider.GetRequiredService<CurrentUser>();
        current.UserId = ownerId; current.Username = "owner"; current.DisplayName = "Owner";
        var tools = scope.ServiceProvider.GetRequiredService<ToolContract>();
        return JsonNode.Parse((await tools.Call(name, JsonSerializer.SerializeToElement(input))).GetRawText())!;
    }
    var openApi = await Api("GET", "/openapi/v1.json");
    Check(openApi["paths"]!.AsObject().Any(x => x.Key.Contains("restore")), "OpenAPI");
    var original = await Api("GET", $"{legacy}");
    Check(original["archivedAt"] == null && original["fields"]![0]!["defaultValue"]!.GetValue<Guid>() == option, "backfill");
    var before = await Api("GET", $"{legacy}/items");
    Check(before[0]!["number"]!.GetValue<int>() == 1 && before[1]!["number"]!.GetValue<int>() == 2 &&
        before[0]!["rank"]!.ToString() != before[1]!["rank"]!.ToString(), "numbers");
    await Api("PATCH", $"{legacy}", new {name=" "}, 400);
    await Api("GET", $"{Guid.NewGuid()}", status:404);
    await Api("PATCH", $"{legacy}", new {name="Docs", description="**bold**"});
    var detail = await Api("GET", $"{legacy}");
    Check(detail["description"]!.ToString() == "**bold**" && detail["name"]!.ToString() == "Docs", "markdown");
    Check((await Api("PATCH", $"{legacy}", new {description=""}))["description"]!.ToString() == "", "clear");
    await Api("POST", $"{legacy}/archive");
    await Api("POST", $"{legacy}/archive");
    Check((await Api("GET","")).AsArray().Count == 0 && (await Api("GET","?archived=true")).AsArray().Count == 1,"archived");
    await Api("POST", $"{legacy}/items", new {title="blocked"},409);
    await Api("PUT", $"{legacy}/items/{oldIds[0]}/fields/{field}",new {choiceId=option},409,1);
    await Api("POST", $"{legacy}/restore");
    await Api("POST", $"{legacy}/restore");
    Check(JsonNode.DeepEquals(before,await Api("GET",$"{legacy}/items")), "preserve");
    Console.WriteLine("PASS 1A migration, restore, archive, OpenAPI");

    var a = await Api("POST","",new {name="Dev",statuses=new[]{"Open","Review","Done"}},201);
    var b = await Api("POST","",new {name="Content",statuses=new[]{"Idea","Published"}},201);
    var pid = a["id"]!.ToString();
    var status = a["fields"]![0]!;
    var fid = status["id"]!.ToString();
    var first = status["choices"]![0]!["id"]!.ToString();
    var second = status["choices"]![1]!["id"]!.ToString();
    var foreign = b["fields"]![0]!["choices"]![0]!["id"]!.ToString();
    var items = pid + "/items";
    var pair = await Task.WhenAll(Enumerable.Range(1,2).Select(n =>
        Api("POST",items,new { title="Spec " + n, body="body" },201)));
    Check(pair[0]["number"]!.ToString()!=pair[1]["number"]!.ToString() &&
        pair[0]["rank"]!.ToString()!=pair[1]["rank"]!.ToString(),"concurrent");
    var item = items + "/" + pair[0]["id"];
    await Api("PATCH",item,new {title="no tag"},428);
    var edited = await Api("PATCH",item,new {title="Spec changed"},200,1);
    Check(edited["body"]!.ToString()=="body" && edited["version"]!.ToString()=="2" &&
        edited["rank"]!.ToString()==pair[0]["rank"]!.ToString() &&
        JsonNode.DeepEquals(edited["values"],pair[0]["values"]),"patch");
    await Api("PUT",item+"/fields/"+fid,new {choiceId=second},412,1);
    Check(JsonNode.DeepEquals(edited,await Api("GET",item)),"conflict");
    await Api("POST",item+"/archive",version:2);
    Check((await Api("GET",items)).AsArray().Count==1,"hidden");
    var third = await Api("POST",items,new {title="Spec 3"},201);
    Check(third["number"]!.ToString()=="3","reuse");
    var restored = await Api("POST",item+"/restore",version:3);
    Check(JsonNode.DeepEquals(restored["number"],edited["number"]) &&
        JsonNode.DeepEquals(restored["values"],edited["values"]) &&
        (await Api("GET",items)).AsArray().Any(x=>x!["id"]!.ToString()==pair[0]["id"]!.ToString()),
        "restore item");
    Console.WriteLine("PASS 1B concurrency, PATCH, ETag, archive");

    var fields = pid + "/fields/";
    var priority = await Api("POST",fields,new {key="priority",name="Priority",type="SingleSelect",choices=new[]{"A","B"}});
    var priorityId = priority["id"]!.ToString();
    await Api("PATCH",fields+priorityId,new { defaultValue=foreign },400);
    var priorityFields = await Api("GET",fields);
    Check(priorityFields.AsArray().Single(f=>f!["id"]!.ToString()==priorityId)!["defaultValue"]==null,
        "rejected default unchanged");
    await Api("PATCH",fields+fid,new { disabled=true },400);
    await Api("PATCH",fields+priorityId,new { disabled=true });
    await Api("PUT",item+"/fields/"+priorityId,new {value=priority["choices"]![0]!["id"]},400,4);
    var choice = fields+fid+"/choices/"+first;
    await Api("PATCH",choice,new {name="Backlog",color="#888888",position=4});
    await Api("PATCH",fields+fid,new { disabled=true },400);
    var statusAfterRename = (await Api("GET",fields)).AsArray().Single(f=>f!["id"]!.ToString()==fid)!;
    Check(statusAfterRename["choices"]!.AsArray().Any(c=>c!["id"]!.ToString()==first &&
        c!["name"]!.ToString()=="Backlog") &&
        (await Api("GET",item))["values"]![0]!["choiceId"]!.ToString()==first,
        "rename status option");
    Check((await Api("GET",choice+"/impact"))["count"]!.ToString()=="3","impact");
    await Api("DELETE",choice,status:409);
    await using var conn = new SqliteConnection(cs);
    await conn.OpenAsync();
    async Task Sql(string sql)
    {
        using var command = conn.CreateCommand();
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync();
    }
    await Sql("CREATE TRIGGER fail_delete BEFORE DELETE ON Choice BEGIN SELECT RAISE(ABORT,'rollback'); END");
    await Api("DELETE",choice+"?replacement="+second,status:500);
    await Sql("DROP TRIGGER fail_delete");
    Check(JsonNode.DeepEquals(restored,await Api("GET",item)) &&
        (await Api("GET",choice+"/impact"))["isDefault"]!.GetValue<bool>(),"rollback");
    var replaced = await Api("DELETE",choice+"?replacement="+second);
    Check(replaced["defaultValue"]!.ToString()==second && (await Api("GET",item))["values"]![0]!["choiceId"]!.ToString()==second,"replace");
    Console.WriteLine("PASS 1C choice impact, transactional rollback, defaults");

    var ids = new Dictionary<string,string>();
    foreach(var type in new[]{"Number","Boolean","Date","URL","Text","MultiSelect"})
    {
        var created = await Api("POST",fields,new {key=type,name=type,type,choices=type=="MultiSelect"?new[]{"A","B"}:null});
        ids[type]=created["id"]!.ToString();
        if(type=="MultiSelect")
        {
            ids["a"]=created["choices"]![0]!["id"]!.ToString();
            ids["b"]=created["choices"]![1]!["id"]!.ToString();
        }
    }
    var version = 5;
    async Task Set(string type,object value,int expected=200)
    {
        await Api("PUT",item+"/fields/"+ids[type],new {value},expected,version);
        if(expected==200) version++;
    }
    await Set("Number",0);
    await Set("Boolean",false);
    await Set("Date","2026-02-29",400);
    await Set("Date","2026-12-01");
    await Set("Text","design");
    await Set("URL","javascript:alert(1)",400);
    await Set("URL","https://example.org");
    await Set("MultiSelect",new[]{ids["a"],ids["a"],foreign},400);
    await Set("MultiSelect",new[]{ids["a"],ids["a"],ids["b"]});
    var batch=(await Api("GET",items)).AsArray().Single(x=>x!["id"]!.ToString()==pair[0]["id"]!.ToString())!;
    JsonNode Value(string type)=>batch["values"]!.AsArray().Single(v=>v!["fieldId"]!.ToString()==ids[type])!["value"]!;
    Check(Value("Boolean").GetValue<bool>()==false && Value("Number").GetValue<double>()==0 &&
        Value("Date").ToString()=="2026-12-01" && Value("Text").ToString()=="design" &&
        Value("URL").ToString()=="https://example.org" && Value("MultiSelect").AsArray().Count==2,"typed values");
    var beforeStatusClear = await Api("GET", item);
    await Api("DELETE",item+"/fields/"+fid,status:400,version:version);
    Check(JsonNode.DeepEquals(beforeStatusClear, await Api("GET", item)), "status required");
    Console.WriteLine("PASS 1D typed round trips, validation, deduplication");

    var query = items + "/query";
    object Term(string type, string op, object value) => new { fieldId=ids[type], op, value };
    var filter = new {op="and",children=new[]{
        Term("Date","gte","2026-12-01"),Term("Date","lte","2026-12-02"),
        Term("Boolean","eq",false),Term("MultiSelect","all",new[]{ids["a"],ids["b"]})}};
    async Task<JsonNode> Page(object args) => (await Api("POST",query,args))["groups"]![0]!;
    Check((await Page(new {filter}))["total"]!.ToString()=="1","typed and");
    Check((await Page(new {filter=Term("MultiSelect","any",new[]{ids["b"]})}))["total"]!.ToString()=="1",
        "multi any");
    var invalid = await Api("POST",query,new {filter=new {op="or",children=new[]{Term("Number","contains",0)}}},400);
    Check(invalid["path"]!.ToString()=="filter.children[0]","error path");
    var emptySelection = await Api("POST",query,
        new {filter=Term("MultiSelect","any",Array.Empty<string>())},400);
    Check(emptySelection["code"]!.ToString()=="empty_selection" &&
        emptySelection["path"]!.ToString()=="filter","empty selection validation");
    await Set("MultiSelect",Array.Empty<string>());
    var afterMultiClear = await Api("GET",item);
    Check(afterMultiClear["values"]!.AsArray().All(v=>v!["fieldId"]!.ToString()!=ids["MultiSelect"]),
        "clear multiselect removes value");
    await using(var seedDb = new ProjectsDb(options))
    {
        seedDb.Add(new MinGo.Projects.Domain.FieldValue
        {
            WorkItemId = Guid.Parse(pair[1]["id"]!.ToString()),
            FieldId = Guid.Parse(ids["MultiSelect"])
        });
        await seedDb.SaveChangesAsync();
    }
    var staleMulti = await Api("GET",items+"/"+pair[1]["id"]);
    Check(staleMulti["values"]!.AsArray().All(v=>v!["fieldId"]!.ToString()!=ids["MultiSelect"]),
        "stale empty multiselect row hidden");
    var emptyMultiPage = await Page(new {filter=new {op="isEmpty",fieldId=ids["MultiSelect"]}});
    Check(emptyMultiPage["items"]!.AsArray().Any(x=>x!["id"]!.ToString()==pair[0]["id"]!.ToString()) &&
        emptyMultiPage["items"]!.AsArray().Any(x=>x!["id"]!.ToString()==pair[1]["id"]!.ToString()),
        "isEmpty treats cleared multiselect as unset");
    await Api("DELETE",item+"/fields/"+ids["Boolean"],version:version++);
    var afterBooleanClear = await Api("GET", item);
    Check(afterBooleanClear["values"]!.AsArray().All(v=>v!["fieldId"]!.ToString()!=ids["Boolean"]),"clear false");
    Check((await Page(new {filter=Term("Boolean","eq",false)}))["total"]!.ToString()=="0","false vs absent");
    await Api("POST",b["id"]+"/items",new {title="Spec external"},201);
    await Api("POST",items+"/"+third["id"]+"/archive",version:2);
    var orFilter = new {op="or",children=new object[]{Term("Number","eq",0),new {op="isEmpty",fieldId=ids["Number"]}}};
    foreach(var archived in new[]{true,false})
    {
        var matches=await Page(new {filter=orFilter,search="SPEC",archived});
        Check(matches["total"]!.GetValue<int>()==(archived?1:2) &&
            matches["items"]!.AsArray().All(x=>x!["projectId"]!.ToString()==pid),"archive & scope");
    }
    await Api("POST",items+"/"+third["id"]+"/restore",version:3);
    var tied=pair[1]["id"]!.ToString();
    var tiedVersion=2;
    await Api("PUT",items+"/"+tied+"/fields/"+ids["Number"],new {value=0},200,tiedVersion++);
    await Api("PUT",items+"/"+tied+"/fields/"+ids["Date"],new {value="2026-12-01"},200,tiedVersion++);
    await Api("PUT",items+"/"+tied+"/fields/"+ids["Text"],new {value="design"},200,tiedVersion++);
    await Api("PUT",items+"/"+tied+"/fields/"+ids["URL"],new {value="https://example.org"},200,tiedVersion++);
    await Api("PUT",items+"/"+tied+"/fields/"+ids["Boolean"],new {value=false},200,tiedVersion++);
    var noValues=await Api("POST",items,new {title="No values"},201);
    await Api("PUT",items+"/"+noValues["id"]+"/fields/"+ids["Boolean"],new {value=true},200,1);
    foreach(var sortBy in new string?[]{null,ids["Number"],ids["Date"],ids["Boolean"],ids["Text"],ids["URL"],fid})
    foreach(var descending in new[]{false,true})
    {
        var full=(await Api("POST",query,new {groupBy=fid,limit=4,sortBy,descending}))["groups"]!
            .AsArray().Single(g=>g!["choiceId"]!.ToString()==second)!;
        var expected=full["items"]!.AsArray();
        Check(full["total"]!.ToString()=="4" && expected.Count==4 && full["next"]==null,"group count");
        string? cursor=null;
        var seen=new List<string>();
        do
        {
            var page=(await Api("POST",query,new {groupBy=fid,limit=1,sortBy,descending,cursor}))["groups"]!
                .AsArray().Single(g=>g!["choiceId"]!.ToString()==second)!;
            foreach(var row in page["items"]!.AsArray())
            {
                var id=row!["id"]!.ToString();
                Check(page["total"]!.ToString()=="4" && !seen.Contains(id) &&
                    id==expected[seen.Count]!["id"]!.ToString(),"pagination order");
                seen.Add(id);
            }
            cursor=page["next"]?.ToString();
        } while(cursor!=null);
        Check(seen.Count==4 && seen.SequenceEqual(expected.Select(x=>x!["id"]!.ToString())),"pagination missing");
        JsonNode? SortValue(JsonNode row) => sortBy==null ? row["rank"]
            : row["values"]!.AsArray().SingleOrDefault(v=>v!["fieldId"]!.ToString()==sortBy)?["value"];
        var missing=false;
        for(var i=0;i<expected.Count;i++)
        {
            var value=SortValue(expected[i]!);
            if(value==null) missing=true;
            else
            {
                Check(!missing,$"nulls last {sortBy}");
                if(i>0 && JsonNode.DeepEquals(SortValue(expected[i-1]!),value))
                    Check(string.CompareOrdinal(expected[i-1]!["id"]!.ToString(),
                        expected[i]!["id"]!.ToString())<0,$"id tie {sortBy}");
            }
        }
    }
    await Api("PUT",items+"/"+tied+"/fields/"+ids["Text"],new {value=new string('a',40000)},200,tiedVersion++);
    var longPage=(await Api("POST",query,new {sortBy=ids["Text"],limit=1}))["groups"]![0]!;
    var longCursor=longPage["next"]!.ToString();
    Check(longPage["items"]![0]!["id"]!.ToString()==tied && longCursor.Length<=32768,"bounded text cursor");
    var following=(await Api("POST",query,new {sortBy=ids["Text"],limit=1,cursor=longCursor}))["groups"]![0]!;
    Check(following["items"]![0]!["id"]!.ToString()!=tied,"long text continuation");
    await Api("POST",query,new {cursor="garbage"},400);
    foreach(var statement in new[]{"SELECT Id FROM Items WHERE ProjectId='x' AND IsArchived=0 ORDER BY Rank,Id",
        "SELECT WorkItemId FROM FieldValue WHERE FieldId='x' AND ChoiceId='y'"})
    {
        using var command=conn.CreateCommand();
        command.CommandText="EXPLAIN QUERY PLAN "+statement;
        using var reader=await command.ExecuteReaderAsync();
        Check(await reader.ReadAsync() && reader.GetString(3).Contains("INDEX"),"index "+statement);
    }
    Console.WriteLine("PASS 1E filters, scope, pagination, SQLite index plans");

    var originalTools = new[] { "list_projects", "discover_fields", "query_items", "create_item", "set_field" };
    Check(ToolContract.Tools.Length == 14 && originalTools.All(name => ToolContract.Tools.Any(t => t.Name == name)) &&
        ToolContract.Tools.All(t => t.InputSchema["type"] != null && t.OutputSchema["properties"]!["error"] != null),
        "tool schemas and preserved 1F tools");
    var list=(await Tool("list_projects",new {}))["result"]!["projects"]!.AsArray();
    Check(list.Count==3,"tool project list");
    var discoveredFields=new List<string>();
    var discoveredChoices=new List<string>();
    JsonNode? devDiscovery=null;
    foreach(var p in new[]{a,b})
    {
        var discovered=(await Tool("discover_fields",new {projectId=p["id"]}))["result"]!;
        var current=await Api("GET",p["id"]!.ToString());
        var currentStatus=current["fields"]!.AsArray().Single(f=>f!["key"]!.ToString()=="status")!;
        var found=discovered["fields"]!.AsArray().Single(f=>f!["key"]!.ToString()=="status")!;
        Check(found["id"]!.ToString()==currentStatus["id"]!.ToString() &&
            JsonNode.DeepEquals(found["choices"],currentStatus["choices"]) &&
            discovered["operations"]!.AsArray().Select(x=>x!.ToString()).OrderBy(x=>x)
                .SequenceEqual(ToolContract.WriteOperations.OrderBy(x=>x)),"dynamic tools");
        discoveredFields.Add(found["id"]!.ToString());
        discoveredChoices.AddRange(found["choices"]!.AsArray().Select(c=>c!["id"]!.ToString()));
        if(p["id"]!.ToString()==pid) devDiscovery=found;
    }
    Check(discoveredFields.Distinct().Count()==2 &&
        discoveredChoices.Distinct().Count()==discoveredChoices.Count,"isolated discovery");
    var toolFid=devDiscovery!["id"]!.ToString();
    var done=devDiscovery["choices"]!.AsArray().Single(c=>c!["name"]!.ToString()=="Done")!["id"]!.ToString();
    var createdItem=(await Tool("create_item",new {projectId=pid,title="Agent",body="preserve"}))["result"]!;
    var itemId=createdItem["id"]!.ToString();
    Task<JsonNode> SetTool(string value,int version) =>
        Tool("set_field",new {projectId=pid,itemId,fieldId=toolFid,version,value});
    var deleted=(await SetTool(first,1))["error"]!;
    var viaApi=await Api("PUT",items+"/"+itemId+"/fields/"+toolFid,new {value=first},400,1);
    Check(deleted["recovery"]!.ToString()=="discover_fields" &&
        JsonNode.DeepEquals(deleted["code"],viaApi["code"]),"rediscover");
    var afterRejected=await Api("GET",items+"/"+itemId);
    Check(afterRejected["version"]!.ToString()=="1" &&
        afterRejected["values"]![0]!["choiceId"]!.ToString()==second,"removed option preserved");
    var changed=(await SetTool(done,1))["result"]!;
    Check(changed["title"]!.ToString()=="Agent" && changed["body"]!.ToString()=="preserve" &&
        changed["version"]!.ToString()=="2" &&
        changed["values"]![0]!["choiceId"]!.ToString()==done,"tool update");
    var afterChange=await Api("GET",items+"/"+itemId);
    var staleError=(await SetTool(second,1))["error"]!;
    Check(staleError["recovery"]!.ToString()=="query_items" &&
        staleError["code"]!.ToString()=="version_conflict" &&
        staleError["code"]!.ToString()!=deleted["code"]!.ToString() &&
        JsonNode.DeepEquals(afterChange,await Api("GET",items+"/"+itemId)),"stale tool");
    var criteria=new {filter=new {op="eq",fieldId=toolFid,value=done}};
    var toolPage=(await Tool("query_items",new {projectId=pid,query=criteria}))["result"]!;
    Check(JsonNode.DeepEquals(toolPage,await Api("POST",query,criteria)) &&
        toolPage["groups"]![0]!["items"]![0]!["id"]!.ToString()==itemId,"query parity");
    Console.WriteLine("PASS 1F MCP schemas, discovery, API parity, recovery");
    await app.StopAsync();
}
finally
{
    folder.Delete(true);
}

static async Task<JsonNode> Setup(HttpClient http, string rootUrl)
{
    using var response = await http.PostAsJsonAsync(rootUrl + "/api/v1/auth/setup",
        new { username = "owner", displayName = "Owner", password = "secret" });
    var text = await response.Content.ReadAsStringAsync();
    Check(response.StatusCode == HttpStatusCode.Created, $"setup failed: {response.StatusCode} {text}");
    return JsonNode.Parse(text)!;
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
