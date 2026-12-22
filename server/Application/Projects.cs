using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public sealed class Fault(string code, int status = 400, string? path = null) : Exception(code)
{
    public string Code => Message;
    public int Status => status;
    public string? Path => path;
    public object? Detail { get; init; }
}

public record NewProject(string Name, string?[]? Statuses, string Description = "");
public record ProjectPatch(string? Name, string? Description);
public record ProjectDto(Guid Id, string Name, string Description, DateTime? ArchivedAt, FieldDto[] Fields);
public record FieldDto(Guid Id, Guid ProjectId, string Key, string Name, string Type, int Position,
    bool Disabled, JsonElement? DefaultValue, ChoiceDto[] Choices);
public record ChoiceDto(Guid Id, Guid FieldId, string Name, int Position, string? Color);
