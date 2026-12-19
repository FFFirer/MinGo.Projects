using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record NewComment(string Body);
public record CommentDto(Guid Id, Guid WorkItemId, Guid AuthorId, string AuthorUsername,
    string AuthorDisplayName, string Body, DateTime CreatedAt);
public record ActivityDto(Guid Id, Guid WorkItemId, Guid ActorId, string ActorUsername,
    string ActorDisplayName, string Type, string? Field, Guid? FieldId,
    JsonElement? OldValue, JsonElement? NewValue, string? Summary, DateTime CreatedAt);

public partial class Workspace
{
    void LogActivity(Project p, Guid itemId, string type, string? field, Guid? fieldId,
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

    static JsonElement? ParseNullableJson(string? json)
    {
        if (json == null) return null;
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }

    async Task RequireItemInProject(Guid projectId, Guid itemId)
    {
        if (!await db.Items.AnyAsync(i => i.Id == itemId && i.ProjectId == projectId))
            throw new Fault("item_not_found", 404);
    }

    public async Task<CommentDto[]> ListComments(Guid projectId, Guid itemId)
    {
        await RequireProjectRole(projectId, "Viewer");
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
            var item = await db.Items.SingleOrDefaultAsync(i => i.Id == itemId && i.ProjectId == projectId)
                ?? throw new Fault("item_not_found", 404);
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
        await RequireProjectRole(projectId, "Viewer");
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
}
