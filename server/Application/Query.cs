using System.Linq.Expressions;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record Filter(string Op, Guid? FieldId, Filter[]? Children = null) { public JsonElement Value { get; init; } }
public record ItemQuery(string? Search = null, bool Archived = false, Filter? Filter = null,
    Guid? SortBy = null, bool Descending = false, Guid? GroupBy = null, int Limit = 50, string? Cursor = null);
public record ItemPage(Guid? ChoiceId, int Total, ItemDto[] Items, string? Next);
public record QueryResult(ItemPage[] Groups);
