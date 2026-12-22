using System.Text.Json;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record NewField(string Key, string Name, string Type, string?[]? Choices) { public JsonElement DefaultValue { get; init; } }
public record FieldPatch(string? Name, int? Position, bool? Disabled) { public JsonElement DefaultValue { get; init; } }
public record ChoicePatch(string? Name, int? Position, string? Color);
public record FieldInput(Guid? ChoiceId = null)
{
    public JsonElement Value { get; init; }
    public JsonElement Read() => ChoiceId.HasValue && Value.ValueKind == JsonValueKind.Undefined
        ? JsonSerializer.SerializeToElement(ChoiceId.Value)
        : ChoiceId == null ? Value : throw new Fault("ambiguous_value");
}
