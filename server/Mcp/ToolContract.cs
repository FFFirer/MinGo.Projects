using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Schema;
using MinGo.Projects.Application;

namespace MinGo.Projects.Mcp;

public record ToolDefinition(string Name, JsonNode InputSchema, JsonNode OutputSchema);
public record ProjectList(ProjectDto[] Projects);
public record FieldDiscovery(FieldDto[] Fields, string[] Operations);
public record DiscoveryRequest(Guid ProjectId);
public record QueryRequest(Guid ProjectId, ItemQuery Query);
public record CreateRequest(Guid ProjectId, string Title, string Body = "");
public record SetRequest(Guid ProjectId, Guid ItemId, Guid FieldId, long Version, JsonElement Value);
public record ToolError(string Code, string Recovery, string? Path);
public record ToolResponse<T>(T? Result, ToolError? Error);
public record EmptyRequest();

// Contract only. No public transport is registered before project authorization exists.
public sealed class ToolContract(Workspace workspace)
{
    static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;
    static readonly JsonSchemaExporterOptions Schema = new() { TreatNullObliviousAsNonNullable = true };

    static ToolDefinition Define<TIn,TOut>(string name) => new(name,
        Json.GetJsonSchemaAsNode(typeof(TIn), Schema),
        Json.GetJsonSchemaAsNode(typeof(ToolResponse<TOut>), Schema));

    public static readonly ToolDefinition[] Tools =
    [
        Define<EmptyRequest,ProjectList>("list_projects"),
        Define<DiscoveryRequest,FieldDiscovery>("discover_fields"),
        Define<QueryRequest,QueryResult>("query_items"),
        Define<CreateRequest,ItemDto>("create_item"),
        Define<SetRequest,ItemDto>("set_field")
    ];

    public Task<JsonElement> Call(string name, JsonElement input) => name switch
    {
        "list_projects" => Invoke<EmptyRequest,ProjectList>(input, async _ => new(await workspace.List())),
        "discover_fields" => Invoke<DiscoveryRequest,FieldDiscovery>(input, async r =>
        {
            var p = await workspace.Detail(r.ProjectId);
            return new(p.Fields, p.ArchivedAt == null ? ["query_items","create_item","set_field"] : ["query_items"]);
        }),
        "query_items" => Invoke<QueryRequest,QueryResult>(input, r =>
            workspace.Query(r.ProjectId, r.Query ?? throw new Fault("invalid_query"))),
        "create_item" => Invoke<CreateRequest,ItemDto>(input, r =>
            workspace.CreateItem(r.ProjectId, new NewItem(r.Title, r.Body))),
        "set_field" => Invoke<SetRequest,ItemDto>(input, r =>
            workspace.Set(r.ProjectId, r.ItemId, r.FieldId, Workspace.Tag(r.Version),
                r.Value.ValueKind == JsonValueKind.Null ? null : r.Value)),
        _ => throw new Fault("unknown_tool")
    };

    static async Task<JsonElement> Invoke<TIn,TOut>(JsonElement raw, Func<TIn,Task<TOut>> handler)
        where TIn : class
    {
        ToolResponse<TOut> response;
        try
        {
            var input = raw.Deserialize<TIn>(Json) ?? throw new Fault("invalid_input");
            response = new(await handler(input), null);
        }
        catch (Fault error)
        {
            var recovery = error.Code switch
            {
                "invalid_option" or "field_not_found" or "field_disabled" => "discover_fields",
                "version_conflict" or "version_required" => "query_items",
                _ => "correct_input"
            };
            response = new(default, new(error.Code, recovery, error.Path));
        }
        catch (JsonException) { response = new(default, new("invalid_input", "correct_input", null)); }
        return JsonSerializer.SerializeToElement(response, Json);
    }
}
