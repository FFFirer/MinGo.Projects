using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;
using System.Globalization;
using System.Linq.Expressions;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Text;

namespace MinGo.Projects.Application;

public sealed class ItemService(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access) : ApplicationRules(db, current, events, externalOptions, access)
{
    public async Task<ItemDto> GetItem(Guid projectId, Guid id)
    {
        await access.RequireProjectRole(projectId, "Viewer");
        return Map(await Find(projectId, id));
    }

    public async Task<ItemDto[]> ListItems(Guid projectId, bool archived)
    {
        await access.RequireProjectRole(projectId, "Viewer");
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
            members = await access.MemberIds(p.Id);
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
                    var fieldMembers = f.Type == "User" ? members ??= await access.MemberIds(p.Id) : null;
                    SetValue(item, f, property.Value, fieldMembers);
                }
            }
        }
        db.Items.Add(item);
        LogActivity(p, item.Id, "item.created", null, null, null,
            new { item.Number, item.Title, item.Body }, "创建工作项");
        return Map(item);
    });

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
                        .SingleOrDefaultAsync(i => i.ProjectId == p.Id && i.Id == parentId && i.TrashedAt == null)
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

    public async Task<TrashedItemDto[]> ListTrash(Guid projectId)
    {
        await access.RequireProjectRole(projectId, "Owner");
        return await db.Items.AsNoTracking().Where(i => i.ProjectId == projectId && i.TrashedAt != null)
            .OrderByDescending(i => i.TrashedAt).ThenByDescending(i => i.Number)
            .Select(i => new TrashedItemDto(i.Id, i.Number, i.Title, i.IsArchived, i.Version, i.TrashedAt!.Value))
            .ToArrayAsync();
    }

    public async Task CheckTrashEligibility(Guid projectId, Guid id)
    {
        await access.RequireProjectRole(projectId, "Owner");
        if (await db.Projects.AnyAsync(p => p.Id == projectId && p.ArchivedAt != null))
            throw new Fault("project_archived", 409);
        await EnsureTrashEligible(await Find(projectId, id));
    }

    public Task<ItemDto> ChangeTrash(Guid projectId, Guid id, string? tag, bool trash) =>
        Write(projectId, async project =>
        {
            var item = await Find(projectId, id, includeTrashed: true);
            ValidateVersion(item, tag);
            var previous = item.TrashedAt;
            if (trash)
            {
                if (item.TrashedAt != null) throw new Fault("item_trashed", 409);
                await EnsureTrashEligible(item);
                item.TrashedAt = DateTime.UtcNow;
                item.TrashedById = current.UserId ?? throw new Fault("unauthorized", 401);
            }
            else
            {
                if (item.TrashedAt == null) throw new Fault("item_not_trashed", 409);
                item.TrashedAt = null;
                item.TrashedById = null;
            }
            item.Version++;
            LogActivity(project, id, trash ? "item.trashed" : "item.recovered", "trashedAt", null,
                previous, item.TrashedAt, trash ? "移到回收站" : "从回收站恢复");
            return Map(item) with { TrashedAt = item.TrashedAt };
        }, requiredRole: "Owner");

    private async Task EnsureTrashEligible(WorkItem item)
    {
        if (item.ParentId != null || await db.Items.AnyAsync(i => i.ProjectId == item.ProjectId && i.ParentId == item.Id))
            throw new Fault("item_has_hierarchy", 409);
        if (await db.Comments.AnyAsync(c => c.ProjectId == item.ProjectId && c.WorkItemId == item.Id))
            throw new Fault("item_has_comments", 409);
        if (await db.IssueMappings.AnyAsync(m => m.ProjectId == item.ProjectId && m.WorkItemId == item.Id) ||
            await db.ExternalRuns.AnyAsync(r => r.ProjectId == item.ProjectId && r.WorkItemId == item.Id))
            throw new Fault("item_has_external_links", 409);
    }

    public Task<ItemDto> Set(Guid projectId, Guid id, Guid fieldId, string? tag, JsonElement? value) =>
        Update(projectId, id, tag, async (p, item) =>
        {
            var field = FieldById(p, fieldId);
            if (field.Disabled) throw new Fault("field_disabled");
            var oldValue = item.Values.FirstOrDefault(v => v.FieldId == field.Id && HasValue(v)) is { } oldRow
                ? ValueOf(oldRow) : null;
            if (value.HasValue)
            {
                ISet<Guid>? members = field.Type == "User" ? await access.MemberIds(p.Id) : null;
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
    public Task<ItemDto> Move(Guid projectId, Guid itemId, string? etag, MoveRequest input) => Write(projectId, async p =>
    {
        var item = await Find(projectId, itemId);
        ValidateVersion(item, etag);
        if (item.IsArchived) throw new Fault("item_archived", 409);

        var field = FieldById(p, input.FieldId);
        if (field.Type != "SingleSelect") throw new Fault("invalid_group_field", 400, "fieldId");
        if (field.Disabled) throw new Fault("field_disabled");
        if (input.ChoiceId is Guid choiceId)
            Option(field, choiceId);
        else if (field.Key == "status")
            throw new Fault("status_required");

        bool InTarget(WorkItem row)
        {
            var value = row.Values.FirstOrDefault(v => v.FieldId == field.Id);
            return input.ChoiceId is Guid target ? value?.ChoiceId == target : value == null || value.ChoiceId == null;
        }

        var active = await Items(projectId)
            .Where(i => !i.IsArchived && i.Id != itemId).ToListAsync();
        var target = active.Where(InTarget).OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();

        int? afterIndex = null, beforeIndex = null;
        if (input.AfterId is Guid afterId)
        {
            afterIndex = target.FindIndex(i => i.Id == afterId);
            if (afterIndex < 0) throw new Fault("stale_neighbors", 409);
        }
        if (input.BeforeId is Guid beforeId)
        {
            beforeIndex = target.FindIndex(i => i.Id == beforeId);
            if (beforeIndex < 0) throw new Fault("stale_neighbors", 409);
        }
        if (afterIndex != null && beforeIndex != null && afterIndex >= beforeIndex)
            throw new Fault("stale_neighbors", 409);

        var insertIndex = afterIndex != null ? afterIndex.Value + 1
            : beforeIndex != null ? beforeIndex.Value : target.Count;
        string? lower = insertIndex > 0 ? target[insertIndex - 1].Rank : null;
        string? upper = insertIndex < target.Count ? target[insertIndex].Rank : null;
        var rank = RankBetween(lower, upper);
        if (rank == null)
        {
            var all = await db.Items.Where(i => i.ProjectId == projectId && i.TrashedAt == null).ToListAsync();
            RebalanceRanks(all);
            target = active.Where(InTarget).OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();
            lower = insertIndex > 0 ? target[insertIndex - 1].Rank : null;
            upper = insertIndex < target.Count ? target[insertIndex].Rank : null;
            rank = RankBetween(lower, upper)
                ?? throw new Fault("rank_exhausted", 409);
        }

        var oldChoice = item.Values.FirstOrDefault(v => v.FieldId == field.Id)?.ChoiceId;
        var oldRank = item.Rank;
        if (input.ChoiceId is Guid next)
            SetValue(item, field, JsonSerializer.SerializeToElement(next));
        else
            item.Values.RemoveAll(v => v.FieldId == field.Id);
        item.Rank = rank;
        LogActivity(p, item.Id, "item.moved", field.Key, field.Id,
            new { choiceId = oldChoice, rank = oldRank },
            new { choiceId = input.ChoiceId, rank }, "移动工作项");
        item.Version++;
        return Map(item);
    });
    public async Task<CommentDto[]> ListComments(Guid projectId, Guid itemId)
    {
        await access.RequireProjectRole(projectId, "Viewer");
        await RequireItemInProject(projectId, itemId);
        return await db.Comments.AsNoTracking()
            .Where(c => c.WorkItemId == itemId && c.ProjectId == projectId)
            .Join(db.Users, c => c.AuthorId, u => u.Id, (c, u) => new { Comment = c, User = u })
            .OrderBy(x => x.Comment.CreatedAt).ThenBy(x => x.Comment.Id)
            .Select(x => new CommentDto(x.Comment.Id, x.Comment.WorkItemId, x.Comment.AuthorId,
                x.User.Username, x.User.DisplayName, x.Comment.Body, x.Comment.CreatedAt))
            .ToArrayAsync();
    }

    public Task<CommentDto> AddComment(Guid projectId, Guid itemId, NewComment input) =>
        Write(projectId, async p =>
        {
            var item = await Find(projectId, itemId);
            if (item.IsArchived) throw new Fault("item_archived", 409);
            var body = input.Body?.Trim() ?? "";
            if (body.Length is < 1 or > 10_000) throw new Fault("invalid_comment");
            var actorId = current.UserId ?? throw new Fault("unauthorized", 401);
            var comment = new Comment { ProjectId = projectId, WorkItemId = itemId, AuthorId = actorId, Body = body };
            db.Comments.Add(comment);
            LogActivity(p, itemId, "comment.added", "comment", null, null, body, "发表评论");
            var actor = await db.Users.AsNoTracking().SingleAsync(u => u.Id == actorId);
            return new CommentDto(comment.Id, comment.WorkItemId, actor.Id, actor.Username, actor.DisplayName,
                comment.Body, comment.CreatedAt);
        });

    public async Task<ActivityDto[]> ListActivities(Guid projectId, Guid itemId)
    {
        await access.RequireProjectRole(projectId, "Viewer");
        await RequireItemInProject(projectId, itemId);
        var rows = await db.Activities.AsNoTracking()
            .Where(a => a.WorkItemId == itemId && a.ProjectId == projectId)
            .Join(db.Users, a => a.ActorId, u => u.Id, (a, u) => new { a, u })
            .OrderByDescending(x => x.a.CreatedAt).ThenByDescending(x => x.a.Id)
            .ToListAsync();
        return rows.Select(x => new ActivityDto(
            x.a.Id, x.a.WorkItemId, x.a.ActorId, x.u.Username, x.u.DisplayName, x.a.Type,
            x.a.Field, x.a.FieldId, ParseNullableJson(x.a.OldValueJson), ParseNullableJson(x.a.NewValueJson),
            x.a.Summary, x.a.CreatedAt)).ToArray();
    }
    private async Task<WorkItem> Find(Guid projectId, Guid id, bool includeTrashed = false)
    {
        var item = await Items(projectId, includeTrashed: true).SingleOrDefaultAsync(i => i.Id == id)
            ?? throw new Fault("item_not_found", 404);
        if (!includeTrashed && item.TrashedAt != null) throw new Fault("item_trashed", 409);
        return item;
    }

    private static void ValidateVersion(WorkItem item, string? etag)
    {
        if (string.IsNullOrWhiteSpace(etag)) throw new Fault("version_required", 428);
        if (etag != Tag(item.Version)) throw new Fault("version_conflict", 412) { Detail = Map(item) };
    }

    private Task<ItemDto> Update(Guid projectId, Guid id, string? etag, Func<Project, WorkItem, Task> change,
        bool allowArchived = false) => Write(projectId, async p =>
    {
        var item = await Find(projectId, id);
        ValidateVersion(item, etag);
        if (!allowArchived && item.IsArchived) throw new Fault("item_archived", 409);
        await change(p, item);
        item.Version++;
        return Map(item);
    });

    private const long RankStep = 1000;

    private static string RankText(long value) => value.ToString("D12");

    private static bool TryRank(string rank, out long value) => long.TryParse(rank, out value) && rank.Length == 12;

    private static string? RankBetween(string? lowerRank, string? upperRank)
    {
        long? lower = null, upper = null;
        if (lowerRank != null)
        {
            if (!TryRank(lowerRank, out var l)) return null;
            lower = l;
        }
        if (upperRank != null)
        {
            if (!TryRank(upperRank, out var u)) return null;
            upper = u;
        }
        if (lower == null && upper == null) return RankText(RankStep);
        if (lower == null)
            return upper is > 1 ? RankText(upper.Value / 2) : null;
        if (upper == null)
            return lower < long.MaxValue - RankStep ? RankText(lower.Value + RankStep) : null;
        return upper.Value - lower.Value > 1
            ? RankText(lower.Value + (upper.Value - lower.Value) / 2)
            : null;
    }

    private static void RebalanceRanks(IEnumerable<WorkItem> items)
    {
        var ordered = items.OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();
        for (var i = 0; i < ordered.Count; i++) ordered[i].Rank = RankText((i + 1) * RankStep);
    }

    private void LogActivity(Project p, Guid itemId, string type, string? field, Guid? fieldId,
        object? oldValue, object? newValue, string? summary)
    {
        var actorId = current.UserId ?? throw new Fault("unauthorized", 401);
        db.Activities.Add(new Activity
        {
            ProjectId = p.Id, WorkItemId = itemId, ActorId = actorId, Type = type,
            Field = field, FieldId = fieldId,
            OldValueJson = oldValue == null ? null : JsonSerializer.Serialize(oldValue),
            NewValueJson = newValue == null ? null : JsonSerializer.Serialize(newValue),
            Summary = summary
        });
    }

    private static JsonElement? ParseNullableJson(string? json)
    {
        if (json == null) return null;
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }

    private async Task RequireItemInProject(Guid projectId, Guid itemId)
    {
        if (!await db.Items.AnyAsync(i => i.Id == itemId && i.ProjectId == projectId && i.TrashedAt == null))
            throw new Fault("item_not_found", 404);
    }


}
