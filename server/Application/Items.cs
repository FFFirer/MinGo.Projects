using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using System.Text.Json;

namespace MinGo.Projects.Application;

public record NewItem(string Title, string Body = "");
public record ItemPatch(string? Title, string? Body);
public record ValueDto(Guid FieldId, Guid? ChoiceId, object Value);
public record ItemDto(Guid Id, Guid ProjectId, int Number, string Rank, string Title, string Body,
    DateTime CreatedAt, bool IsArchived, long Version, ValueDto[] Values);

public partial class Workspace
{
    static ItemDto Map(WorkItem i) => new(i.Id, i.ProjectId, i.Number, i.Rank, i.Title, i.Body,
        i.CreatedAt, i.IsArchived, i.Version, i.Values.Select(v =>
            new ValueDto(v.FieldId, v.ChoiceId, ValueOf(v))).ToArray());

    IQueryable<WorkItem> Items(Guid projectId) => db.Items.Where(i => i.ProjectId == projectId)
        .Include(i => i.Values).ThenInclude(v => v.Selections).AsSplitQuery();

    async Task<WorkItem> Find(Guid projectId, Guid id) =>
        await Items(projectId).SingleOrDefaultAsync(i => i.Id == id) ?? throw new Fault("item_not_found", 404);

    public async Task<ItemDto> GetItem(Guid projectId, Guid id) => Map(await Find(projectId, id));

    public async Task<ItemDto[]> ListItems(Guid projectId, bool archived) =>
        (await Items(projectId).AsNoTracking().Where(i => i.IsArchived == archived)
            .OrderBy(i => i.Rank).ThenBy(i => i.Id).ToListAsync()).Select(Map).ToArray();

    public Task<ItemDto> CreateItem(Guid projectId, NewItem input) => Write(projectId, async p =>
    {
        var last = await db.Items.Where(i => i.ProjectId == p.Id).MaxAsync(i => (int?)i.Number) ?? 0;
        var item = new WorkItem
        {
            ProjectId = p.Id, Title = Name(input.Title), Body = input.Body ?? "",
            Number = last + 1, Rank = (last + 1).ToString("D12")
        };
        foreach (var f in p.Fields.Where(f => !f.Disabled && f.DefaultJson != null))
            SetValue(item, f, JsonSerializer.Deserialize<JsonElement>(f.DefaultJson!));
        db.Items.Add(item);
        return Map(item);
    });

    Task<ItemDto> Update(Guid projectId, Guid id, string? etag, Action<Project, WorkItem> change,
        bool allowArchived = false) => Write(projectId, async p =>
    {
        var item = await Find(projectId, id);
        if (string.IsNullOrWhiteSpace(etag)) throw new Fault("version_required", 428);
        if (etag != Tag(item.Version)) throw new Fault("version_conflict", 412);
        if (!allowArchived && item.IsArchived) throw new Fault("item_archived", 409);
        change(p, item);
        item.Version++;
        return Map(item);
    });

    public static string Tag(long version) => $"\"{version}\"";

    public Task<ItemDto> EditItem(Guid projectId, Guid id, string? tag, ItemPatch patch) =>
        Update(projectId, id, tag, (_, item) =>
        {
            if (patch.Title != null) item.Title = Name(patch.Title);
            if (patch.Body != null) item.Body = patch.Body;
        });

    public Task<ItemDto> ArchiveItem(Guid projectId, Guid id, string? tag, bool archive) =>
        Update(projectId, id, tag, (_, i) => i.IsArchived = archive, allowArchived: true);

    public Task<ItemDto> Set(Guid projectId, Guid id, Guid fieldId, string? tag, JsonElement? value) =>
        Update(projectId, id, tag, (p, item) =>
        {
            var field = FieldById(p, fieldId);
            if (field.Disabled) throw new Fault("field_disabled");
            if (value.HasValue) SetValue(item, field, value.Value);
            else if (field.Key == "status") throw new Fault("status_required");
            else item.Values.RemoveAll(v => v.FieldId == field.Id);
        });
}
