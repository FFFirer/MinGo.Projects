using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record NewView(string Name, JsonElement? Config);
public record ViewPatch(string? Name, JsonElement? Config);
public record CopyView(string? Name);
public record ViewIssue(string Path, string Code, Guid? FieldId, string? FieldType);
public record ViewDto(Guid Id, Guid ProjectId, string Name, JsonElement Config, ViewIssue[] Issues);
