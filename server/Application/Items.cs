using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using System.Text.Json;

namespace MinGo.Projects.Application;

public record NewItem(string Title, string Body = "", System.Text.Json.JsonElement? Values = null);
public record ItemPatch(string? Title, string? Body) { public JsonElement ParentId { get; init; } }
public record ValueDto(Guid FieldId, Guid? ChoiceId, object Value);
public record ItemDto(Guid Id, Guid ProjectId, int Number, string Rank, Guid? ParentId, string Title, string Body,
    DateTime CreatedAt, bool IsArchived, long Version, ValueDto[] Values);

public partial class Workspace
{
    static ItemDto Map(WorkItem i) => new(i.Id, i.ProjectId, i.Number, i.Rank, i.ParentId, i.Title, i.Body,
        i.CreatedAt, i.IsArchived, i.Version, i.Values.Where(HasValue).Select(v =>
            new ValueDto(v.FieldId, v.ChoiceId, ValueOf(v))).ToArray());

    IQueryable<WorkItem> Items(Guid projectId) => db.Items.Where(i => i.ProjectId == projectId)
        .Include(i => i.Values).ThenInclude(v => v.Selections)
        .Include(i => i.Values).ThenInclude(v => v.Users).AsSplitQuery();

    async Task<WorkItem> Find(Guid projectId, Guid id) =>
        await Items(projectId).SingleOrDefaultAsync(i => i.Id == id) ?? throw new Fault("item_not_found", 404);

    public async Task<ItemDto> GetItem(Guid projectId, Guid id)
    {
        await RequireProjectRole(projectId, "Viewer");
        return Map(await Find(projectId, id));
    }

    public async Task<ItemDto[]> ListItems(Guid projectId, bool archived)
    {
        await RequireProjectRole(projectId, "Viewer");
        return (await Items(projectId).AsNoTracking().Where(i => i.IsArchived == archived)
            .OrderBy(i => i.Rank).ThenBy(i => i.Id).ToListAsync()).Select(Map).ToArray();
    }

    public Task<ItemDto> CreateItem(Guid projectId, NewItem input) => Write(projectId, async p =>
    {
        var last = await db.Items.Where(i => i.ProjectId == p.Id).MaxAsync(i => (int?)i.Number) ?? 0;
        var item = new WorkItem
        {
            ProjectId = p.Id, Title = Name(input.Title), Body = input.Body ?? "",
            Number = last + 1, Rank = (last + 1).ToString("D12")
        };
        ISet<Guid>? members = null;
        if (p.Fields.Any(f => !f.Disabled && f.DefaultJson != null && f.Type == "User"))
            members = await MemberIds(p.Id);
        foreach (var f in p.Fields.Where(f => !f.Disabled && f.DefaultJson != null))
            SetValue(item, f, JsonSerializer.Deserialize<JsonElement>(f.DefaultJson!), members);
        if (input.Values is JsonElement valuesElement)
        {
            if (valuesElement.ValueKind != JsonValueKind.Object) throw new Fault("invalid_input");
            foreach (var property in valuesElement.EnumerateObject())
            {
                if (!Guid.TryParse(property.Name, out var fieldId)) throw new Fault("invalid_field");
                var f = p.Fields.SingleOrDefault(x => x.Id == fieldId) ?? throw new Fault("invalid_field");
                if (f.Disabled) throw new Fault("field_disabled");
                if (property.Value.ValueKind == JsonValueKind.Null)
                {
                    if (f.Key == "status") throw new Fault("status_required");
                    item.Values.RemoveAll(v => v.FieldId == f.Id);
                }
                else
                {
                    var fieldMembers = f.Type == "User" ? members ??= await MemberIds(p.Id) : null;
                    SetValue(item, f, property.Value, fieldMembers);
                }
            }
        }
        db.Items.Add(item);
        LogActivity(p, item.Id, "item.created", null, null, null,
            new { item.Number, item.Title, item.Body }, "创建工作项");
        return Map(item);
    });

    Task<ItemDto> Update(Guid projectId, Guid id, string? etag, Func<Project, WorkItem, Task> change,
        bool allowArchived = false) => Write(projectId, async p =>
    {
        var item = await Find(projectId, id);
        if (string.IsNullOrWhiteSpace(etag)) throw new Fault("version_required", 428);
        if (etag != Tag(item.Version)) throw new Fault("version_conflict", 412) { Detail = Map(item) };
        if (!allowArchived && item.IsArchived) throw new Fault("item_archived", 409);
        await change(p, item);
        item.Version++;
        return Map(item);
    });

    public static string Tag(long version) => $"\"{version}\"";

    public Task<ItemDto> EditItem(Guid projectId, Guid id, string? tag, ItemPatch patch) =>
        Update(projectId, id, tag, async (p, item) =>
        {
            if (patch.Title != null)
            {
                var title = Name(patch.Title);
                if (title != item.Title)
                {
                    var old = item.Title;
                    item.Title = title;
                    LogActivity(p, item.Id, "item.updated", "title", null, old, title, "修改标题");
                }
            }
            if (patch.Body != null && patch.Body != item.Body)
            {
                var old = item.Body;
                item.Body = patch.Body;
                LogActivity(p, item.Id, "item.updated", "body", null, old, patch.Body, "修改正文");
            }
            if (patch.ParentId.ValueKind != JsonValueKind.Undefined)
            {
                Guid? newParent = null;
                if (patch.ParentId.ValueKind != JsonValueKind.Null)
                {
                    if (!patch.ParentId.TryGetGuid(out var parentId) || parentId == item.Id)
                        throw new Fault("invalid_parent");
                    var target = await db.Items.AsNoTracking()
                        .SingleOrDefaultAsync(i => i.ProjectId == p.Id && i.Id == parentId)
                        ?? throw new Fault("invalid_parent");
                    var cursor = target.ParentId;
                    var guard = 0;
                    while (cursor is Guid ancestor && guard++ < 10_000)
                    {
                        if (ancestor == item.Id) throw new Fault("parent_cycle");
                        cursor = await db.Items.Where(i => i.ProjectId == p.Id && i.Id == ancestor)
                            .Select(i => i.ParentId).SingleOrDefaultAsync();
                    }
                    newParent = parentId;
                }
                if (item.ParentId != newParent)
                {
                    var old = item.ParentId;
                    item.ParentId = newParent;
                    LogActivity(p, item.Id, "item.updated", "parentId", null, old, newParent, "修改父工作项");
                }
            }
        });

    public Task<ItemDto> ArchiveItem(Guid projectId, Guid id, string? tag, bool archive) =>
        Update(projectId, id, tag, (p, item) =>
        {
            if (item.IsArchived != archive)
            {
                var old = item.IsArchived;
                item.IsArchived = archive;
                LogActivity(p, item.Id, archive ? "item.archived" : "item.restored",
                    "isArchived", null, old, archive, archive ? "归档工作项" : "恢复工作项");
            }
            return Task.CompletedTask;
        }, allowArchived: true);

    public Task<ItemDto> Set(Guid projectId, Guid id, Guid fieldId, string? tag, JsonElement? value) =>
        Update(projectId, id, tag, async (p, item) =>
        {
            var field = FieldById(p, fieldId);
            if (field.Disabled) throw new Fault("field_disabled");
            var oldValue = item.Values.FirstOrDefault(v => v.FieldId == field.Id && HasValue(v)) is { } oldRow
                ? ValueOf(oldRow) : null;
            if (value.HasValue)
            {
                ISet<Guid>? members = field.Type == "User" ? await MemberIds(p.Id) : null;
                SetValue(item, field, value.Value, members);
            }
            else if (field.Key == "status") throw new Fault("status_required");
            else item.Values.RemoveAll(v => v.FieldId == field.Id);
            var newValue = item.Values.FirstOrDefault(v => v.FieldId == field.Id && HasValue(v)) is { } newRow
                ? ValueOf(newRow) : null;
            if (JsonSerializer.Serialize(oldValue) != JsonSerializer.Serialize(newValue))
                LogActivity(p, item.Id, "field.updated", field.Key, field.Id, oldValue, newValue, $"修改字段 {field.Name}");
            await Task.CompletedTask;
        });
}
