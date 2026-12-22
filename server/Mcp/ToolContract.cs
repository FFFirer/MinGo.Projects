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
public record MemberList(MemberDto[] Members, Guid CurrentUserId);
public record MemberListRequest(Guid ProjectId);
public record ItemRequest(Guid ProjectId, Guid ItemId);
public record EditItemRequest(Guid ProjectId, Guid ItemId, long Version, string? Title = null, string? Body = null)
{
    public JsonElement ParentId { get; init; }
}
public record MoveItemRequest(Guid ProjectId, Guid ItemId, Guid FieldId, long Version,
    Guid? ChoiceId = null, Guid? AfterId = null, Guid? BeforeId = null);
public record AddCommentRequest(Guid ProjectId, Guid ItemId, string Body);
public record ArchiveItemRequest(Guid ProjectId, Guid ItemId, long Version);
public record ToolError(string Code, string Recovery, string? Path);
public record ToolResponse<T>(T? Result, ToolError? Error);
public record EmptyRequest();

public sealed class ToolContract(ProjectAccess access, ProjectService projectService, IdentityService identityService, ItemService itemService, QueryService queryService, ToolRequestContext context, ToolAuditWriter audit)
{
    static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;
    static readonly JsonSchemaExporterOptions Schema = new() { TreatNullObliviousAsNonNullable = true };

    public static readonly string[] ReadOperations =
        ["query_items", "get_item", "list_members", "list_comments", "list_activities"];
    public static readonly string[] WriteOperations =
    [
        "query_items", "get_item", "list_members", "list_comments", "list_activities",
        "create_item", "edit_item", "set_field", "move_item", "add_comment", "archive_item", "restore_item"
    ];

    public static readonly IReadOnlyDictionary<string, string> Descriptions = new Dictionary<string, string>
    {
        ["list_projects"] = "列出当前令牌或账户可访问的活动项目。",
        ["discover_fields"] = "发现项目字段、选项、当前账户与可用操作。",
        ["list_members"] = "读取项目成员与当前账户 ID，供填写 User 字段。",
        ["query_items"] = "按搜索、结构化条件、排序、分组、归档范围与游标查询工作项。",
        ["get_item"] = "按 ID 读取工作项正文、字段值、父项与版本。",
        ["create_item"] = "在项目中创建使用默认字段值的工作项。",
        ["edit_item"] = "局部修改工作项标题、正文或父项，需要当前版本。",
        ["set_field"] = "设置或清除单个字段值，需要当前版本；状态不能清除。",
        ["move_item"] = "按项目看板规则移动或排订单选字段卡片，需要当前版本。",
        ["list_comments"] = "读取工作项评论。",
        ["add_comment"] = "追加普通评论，不推断负责人、状态或工作流。",
        ["list_activities"] = "读取工作项变更历史。",
        ["archive_item"] = "归档工作项，保留编号、字段、评论与历史。",
        ["restore_item"] = "恢复已归档工作项。"
    };

    static ToolDefinition Define<TIn,TOut>(string name) => new(name,
        Json.GetJsonSchemaAsNode(typeof(TIn), Schema),
        Json.GetJsonSchemaAsNode(typeof(ToolResponse<TOut>), Schema));

    public static readonly ToolDefinition[] Tools =
    [
        Define<EmptyRequest,ProjectList>("list_projects"),
        Define<DiscoveryRequest,FieldDiscovery>("discover_fields"),
        Define<QueryRequest,QueryResult>("query_items"),
        Define<CreateRequest,ItemDto>("create_item"),
        Define<SetRequest,ItemDto>("set_field"),
        Define<MemberListRequest,MemberList>("list_members"),
        Define<ItemRequest,ItemDto>("get_item"),
        Define<EditItemRequest,ItemDto>("edit_item"),
        Define<MoveItemRequest,ItemDto>("move_item"),
        Define<ItemRequest,CommentDto[]>("list_comments"),
        Define<AddCommentRequest,CommentDto>("add_comment"),
        Define<ItemRequest,ActivityDto[]>("list_activities"),
        Define<ArchiveItemRequest,ItemDto>("archive_item"),
        Define<ArchiveItemRequest,ItemDto>("restore_item")
    ];

    static string Recovery(string code) => code switch
    {
        "invalid_option" or "field_not_found" or "field_disabled" or "invalid_field" or "invalid_group_field"
            => "discover_fields",
        "version_conflict" or "version_required" or "stale_neighbors" => "query_items",
        _ => "correct_input"
    };

    record ToolOutcome(JsonElement Payload, string Code, bool Success);

    async Task<ToolOutcome> Invoke<TIn,TOut>(JsonElement raw, Func<TIn,Task<TOut>> handler)
        where TIn : class
    {
        ToolResponse<TOut> response;
        string code;
        bool success;
        try
        {
            var input = raw.Deserialize<TIn>(Json) ?? throw new Fault("invalid_input");
            var result = await handler(input);
            response = new(result, null);
            code = "ok";
            success = true;
        }
        catch (Fault error)
        {
            response = new(default, new ToolError(error.Code, Recovery(error.Code), error.Path));
            code = error.Code;
            success = false;
        }
        catch (JsonException)
        {
            response = new(default, new ToolError("invalid_input", "correct_input", null));
            code = "invalid_input";
            success = false;
        }
        return new ToolOutcome(JsonSerializer.SerializeToElement(response, Json), code, success);
    }

    async Task<ToolOutcome> Dispatch(string name, JsonElement input)
    {
        switch (name)
        {
            case "list_projects":
                return await Invoke<EmptyRequest,ProjectList>(input, async _ =>
                {
                    // 令牌等同于签发账户：项目范围由当前成员资格决定，不再按令牌过滤。
                    return new ProjectList(await projectService.List());
                });
            case "discover_fields":
                return await Invoke<DiscoveryRequest,FieldDiscovery>(input, async r =>
                {
                    var project = await projectService.Detail(r.ProjectId);
                    var role = await access.RequireProjectRole(r.ProjectId, "Viewer");
                    var canWrite = (role is "Owner" or "Editor") && project.ArchivedAt == null;
                    return new FieldDiscovery(project.Fields, canWrite ? WriteOperations : ReadOperations);
                });
            case "query_items":
                return await Invoke<QueryRequest,QueryResult>(input, r =>
                    queryService.Query(r.ProjectId, r.Query ?? throw new Fault("invalid_query")));
            case "create_item":
                return await Invoke<CreateRequest,ItemDto>(input, r =>
                    itemService.CreateItem(r.ProjectId, new NewItem(r.Title, r.Body)));
            case "set_field":
                return await Invoke<SetRequest,ItemDto>(input, r =>
                    itemService.Set(r.ProjectId, r.ItemId, r.FieldId, ApplicationRules.Tag(r.Version),
                        r.Value.ValueKind == JsonValueKind.Null ? null : r.Value));
            case "list_members":
                return await Invoke<MemberListRequest,MemberList>(input, async r =>
                {
                    var members = await projectService.ListMembers(r.ProjectId);
                    var userId = context.UserId ?? identityService.CurrentUserId ?? throw new Fault("unauthorized", 401);
                    return new MemberList(members, userId);
                });
            case "get_item":
                return await Invoke<ItemRequest,ItemDto>(input, r =>
                    itemService.GetItem(r.ProjectId, r.ItemId));
            case "edit_item":
                return await Invoke<EditItemRequest,ItemDto>(input, r =>
                {
                    var patch = new ItemPatch(r.Title, r.Body) { ParentId = r.ParentId };
                    return itemService.EditItem(r.ProjectId, r.ItemId, ApplicationRules.Tag(r.Version), patch);
                });
            case "move_item":
                return await Invoke<MoveItemRequest,ItemDto>(input, r =>
                    itemService.Move(r.ProjectId, r.ItemId, ApplicationRules.Tag(r.Version),
                        new MoveRequest(r.FieldId, r.ChoiceId, r.AfterId, r.BeforeId)));
            case "list_comments":
                return await Invoke<ItemRequest,CommentDto[]>(input, r =>
                    itemService.ListComments(r.ProjectId, r.ItemId));
            case "add_comment":
                return await Invoke<AddCommentRequest,CommentDto>(input, r =>
                    itemService.AddComment(r.ProjectId, r.ItemId, new NewComment(r.Body)));
            case "list_activities":
                return await Invoke<ItemRequest,ActivityDto[]>(input, r =>
                    itemService.ListActivities(r.ProjectId, r.ItemId));
            case "archive_item":
                return await Invoke<ArchiveItemRequest,ItemDto>(input, r =>
                    itemService.ArchiveItem(r.ProjectId, r.ItemId, ApplicationRules.Tag(r.Version), true));
            case "restore_item":
                return await Invoke<ArchiveItemRequest,ItemDto>(input, r =>
                    itemService.ArchiveItem(r.ProjectId, r.ItemId, ApplicationRules.Tag(r.Version), false));
            default:
                throw new Fault("unknown_tool");
        }
    }

    static Guid? RequestedProjectId(JsonElement input)
    {
        if (input.ValueKind != JsonValueKind.Object) return null;
        foreach (var property in input.EnumerateObject())
        {
            if (string.Equals(property.Name, "projectId", StringComparison.OrdinalIgnoreCase)
                && property.Value.ValueKind == JsonValueKind.String
                && property.Value.TryGetGuid(out var id))
                return id;
        }
        return null;
    }

    async Task AuditCall(string name, JsonElement input, string code, bool success)
    {
        if (!context.IsTokenRequest) return;
        // 令牌不再绑定项目：审计记录本次调用实际访问的项目。
        var projectId = RequestedProjectId(input);
        await audit.Record(context.UserId, context.TokenId, projectId, name, context.Source, code, success);
    }

    public async Task<JsonElement> Call(string name, JsonElement input)
    {
        if (!Tools.Any(t => t.Name == name))
        {
            await AuditCall(name, input, "unknown_tool", false);
            throw new Fault("unknown_tool");
        }
        ToolOutcome outcome;
        try { outcome = await Dispatch(name, input); }
        catch (Exception)
        {
            await AuditCall(name, input, "internal_error", false);
            throw;
        }
        await AuditCall(name, input, outcome.Code, outcome.Success);
        return outcome.Payload;
    }
}
