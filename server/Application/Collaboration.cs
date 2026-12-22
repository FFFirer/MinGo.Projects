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
