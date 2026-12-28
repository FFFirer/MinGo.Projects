using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using System.Text.Json;

namespace MinGo.Projects.Application;

public record NewItem(string Title, string Body = "", System.Text.Json.JsonElement? Values = null);
public record ItemPatch(string? Title, string? Body) { public JsonElement ParentId { get; init; } }
public record ValueDto(Guid FieldId, Guid? ChoiceId, object Value);
public record ItemDto(Guid Id, Guid ProjectId, int Number, string Rank, Guid? ParentId, string Title, string Body,
    DateTime CreatedAt, bool IsArchived, long Version, ValueDto[] Values)
{
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public DateTime? TrashedAt { get; init; }
}
public record TrashedItemDto(Guid Id, int Number, string Title, bool IsArchived, long Version, DateTime TrashedAt);
