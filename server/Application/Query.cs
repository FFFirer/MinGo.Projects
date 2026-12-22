using System.Linq.Expressions;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record Filter(string Op, Guid? FieldId, Filter[]? Children = null) { public JsonElement Value { get; init; } }
public record ItemQuery(string? Search = null, bool Archived = false, Filter? Filter = null,
    Guid? SortBy = null, bool Descending = false, Guid? GroupBy = null, int Limit = 50, string? Cursor = null);
public record ItemPage(Guid? ChoiceId, int Total, ItemDto[] Items, string? Next);
public record QueryResult(ItemPage[] Groups);

public partial class Workspace
{
    record Bookmark(string Scope, Guid? Group, JsonElement Key, Guid Id, string? KeyHash = null);

    static string KeyHash(string value) => Convert.ToHexString(
        System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(value)));

    public async Task<QueryResult> Query(Guid projectId, ItemQuery q)
    {
        if (q.Limit is < 1 or > 100) throw new Fault("invalid_limit");
        await RequireProjectRole(projectId, "Viewer");
        var project = await Projects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == projectId)
            ?? throw new Fault("project_not_found", 404);
        var source = Items(projectId).AsNoTracking().Where(i => i.IsArchived == q.Archived);
        if (q.Search?.Trim() is { Length: > 0 } search)
        {
            var term = search.ToLowerInvariant();
            source = source.Where(i => i.Title.ToLower().Contains(term) || i.Body.ToLower().Contains(term));
        }
        if (q.Filter != null) source = source.Where(Predicate(project, q.Filter, "filter", 0));
        var sort = q.SortBy is Guid sid ? QueryField(project, sid, "sortBy") : null;
        var group = q.GroupBy is Guid gid ? QueryField(project, gid, "groupBy") : null;
        if (group != null && group.Type != "SingleSelect") throw new Fault("invalid_group", 400, "groupBy");

        var scope = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            JsonSerializer.SerializeToUtf8Bytes(new { projectId, query = q with { Cursor = null } }, CursorJson)));
        var cursor = q.Cursor == null ? null : Decode(q.Cursor, scope);
        var buckets = new List<Guid?>();
        if (group != null)
        {
            buckets.AddRange(group.Choices.OrderBy(c => c.Position).ThenBy(c => c.Id).Select(c => (Guid?)c.Id));
            if (group.Key != "status") buckets.Add(null);
        }
        else buckets.Add(null);
        if (cursor != null && !buckets.Contains(cursor.Group)) throw new Fault("invalid_cursor");

        var pages = new List<ItemPage>();
        foreach (var bucket in buckets)
        {
            if (cursor != null && bucket != cursor.Group) continue;
            var rows = source;
            if (group != null)
                rows = bucket == null ? rows.Where(i => !i.Values.Any(v => v.FieldId == group.Id))
                    : rows.Where(i => i.Values.Any(v => v.FieldId == group.Id && v.ChoiceId == bucket));
            var count = await rows.CountAsync();
            var field = sort?.Id ?? Guid.Empty;
            pages.Add(sort?.Type switch
            {
                null => await Page(rows, i => i.Rank, q, cursor, scope, bucket, count),
                "Text" or "URL" => await Page(rows, i => i.Values.Where(v => v.FieldId == field)
                    .Select(v => v.Text).FirstOrDefault(), q, cursor, scope, bucket, count),
                "Number" => await Page(rows, i => i.Values.Where(v => v.FieldId == field)
                    .Select(v => v.Numeric).FirstOrDefault(), q, cursor, scope, bucket, count),
                "Date" => await Page(rows, i => i.Values.Where(v => v.FieldId == field)
                    .Select(v => v.Date).FirstOrDefault(), q, cursor, scope, bucket, count),
                "Boolean" => await Page(rows, i => i.Values.Where(v => v.FieldId == field)
                    .Select(v => v.Flag == null ? (int?)null : v.Flag == true ? 1 : 0).FirstOrDefault(), q, cursor, scope, bucket, count),
                "SingleSelect" => await Page(rows, i => db.Set<Choice>().Where(c => c.FieldId == field &&
                    i.Values.Any(v => v.FieldId == field && v.ChoiceId == c.Id))
                    .Select(c => (int?)c.Position).FirstOrDefault(), q, cursor, scope, bucket, count),
                _ => throw new Fault("invalid_sort", 400, "sortBy")
            });
        }
        return new QueryResult(pages.ToArray());
    }

    // Omit undefined filter operands when fingerprinting groups and isEmpty predicates.
    static readonly JsonSerializerOptions CursorJson = new()
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingDefault
    };

    static Bookmark Decode(string token, string scope)
    {
        try
        {
            if (token.Length <= 32768 &&
                JsonSerializer.Deserialize<Bookmark>(WebEncoders.Base64UrlDecode(token)) is { } mark &&
                mark.Scope == scope && mark.Key.ValueKind != JsonValueKind.Undefined) return mark;
        }
        catch (Exception e) when (e is FormatException or JsonException or ArgumentException) { }
        throw new Fault("invalid_cursor");
    }

    // Use the same SQL key expression for ordering, comparison and the page boundary.
    static async Task<ItemPage> Page<T>(IQueryable<WorkItem> rows, Expression<Func<WorkItem,T>> key,
        ItemQuery q, Bookmark? cursor, string scope, Guid? bucket, int count)
    {
        var arg = key.Parameters[0];
        var empty = Expression.Equal(key.Body, Expression.Constant(null, typeof(T)));
        if (cursor != null)
        {
            T? last;
            try
            {
                if (cursor.KeyHash != null)
                {
                    last = await rows.Where(i => i.Id == cursor.Id).Select(key).SingleOrDefaultAsync();
                    if (last is not string text || KeyHash(text) != cursor.KeyHash)
                        throw new Fault("invalid_cursor");
                }
                else last = cursor.Key.Deserialize<T>();
            }
            catch (JsonException) { throw new Fault("invalid_cursor"); }
            Expression<Func<WorkItem,bool>> afterId = i => i.Id.CompareTo(cursor.Id) > 0;
            var tie = Expression.Invoke(afterId, arg);
            Expression after;
            if (last == null) after = Expression.AndAlso(empty, tie);
            else
            {
                Expression<Func<T>> lastValue = () => last;
                var previous = lastValue.Body;
                Expression greater;
                if (typeof(T) == typeof(string))
                {
                    var compare = Expression.Call(typeof(string), nameof(string.Compare), null, key.Body, previous);
                    greater = q.Descending ? Expression.LessThan(compare, Expression.Constant(0))
                        : Expression.GreaterThan(compare, Expression.Constant(0));
                }
                else greater = q.Descending ? Expression.LessThan(key.Body, previous)
                    : Expression.GreaterThan(key.Body, previous);
                after = Expression.OrElse(empty, Expression.OrElse(greater,
                    Expression.AndAlso(Expression.Equal(key.Body, previous), tie)));
            }
            rows = rows.Where(Expression.Lambda<Func<WorkItem,bool>>(after, arg));
        }
        var ordered = rows.OrderBy(Expression.Lambda<Func<WorkItem,bool>>(empty, arg));
        var sorted = (q.Descending ? ordered.ThenByDescending(key) : ordered.ThenBy(key)).ThenBy(i => i.Id);
        var values = await sorted.Take(q.Limit + 1).ToListAsync();
        string? next = null;
        if (values.Count > q.Limit)
        {
            values.RemoveAt(q.Limit);
            var tail = values[^1];
            var tailKey = await rows.Where(i => i.Id == tail.Id).Select(key).SingleAsync();
            // Keep long text boundaries within the cursor limit, even after JSON escaping.
            var bookmark = tailKey is string text && text.Length > 3000
                ? new Bookmark(scope, bucket, JsonSerializer.SerializeToElement<string?>(null), tail.Id, KeyHash(text))
                : new Bookmark(scope, bucket, JsonSerializer.SerializeToElement(tailKey), tail.Id);
            next = WebEncoders.Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(bookmark));
        }
        return new ItemPage(bucket, count, values.Select(Map).ToArray(), next);
    }

    static Field QueryField(Project project, Guid? fieldId, string path) =>
        project.Fields.SingleOrDefault(f => f.Id == fieldId && !f.Disabled)
        ?? throw new Fault("invalid_field", 400, path);

    static Expression<Func<WorkItem,bool>> Predicate(Project p, Filter? filter, string path, int depth)
    {
        if (filter == null || depth > 6) throw new Fault("invalid_filter", 400, path);
        if (filter.Op is "and" or "or")
        {
            if (filter.Children is not { Length: > 0 and <= 32 }) throw new Fault("invalid_children", 400, path);
            var item = Expression.Parameter(typeof(WorkItem));
            Expression body = Expression.Constant(filter.Op == "and");
            for (int j = 0; j < filter.Children.Length; j++)
            {
                var child = Predicate(p, filter.Children[j], $"{path}.children[{j}]", depth + 1);
                var condition = Expression.Invoke(child, item);
                body = filter.Op == "and" ? Expression.AndAlso(body, condition) : Expression.OrElse(body, condition);
            }
            return Expression.Lambda<Func<WorkItem,bool>>(body, item);
        }
        var f = QueryField(p, filter.FieldId, path);
        var id = f.Id;
        if (filter.Op == "isEmpty")
        {
            if (f.Type == "MultiSelect") return i => !i.Values.Any(v => v.FieldId == id && v.Selections.Any());
            if (f.Type == "User") return i => !i.Values.Any(v => v.FieldId == id && v.Users.Any());
            if (f.Type == "SingleSelect") return i => !i.Values.Any(v => v.FieldId == id && v.ChoiceId != null);
            if (f.Type == "Number") return i => !i.Values.Any(v => v.FieldId == id && v.Numeric != null);
            if (f.Type == "Date") return i => !i.Values.Any(v => v.FieldId == id && v.Date != null);
            if (f.Type == "Boolean") return i => !i.Values.Any(v => v.FieldId == id && v.Flag != null);
            return i => !i.Values.Any(v => v.FieldId == id && v.Text != null);
        }
        var sample = new WorkItem { Title = "" };
        try { SetValue(sample, f, filter.Value); }
        catch (Fault e) { throw new Fault(e.Code, 400, path); }
        var x = sample.Values.SingleOrDefault();
        if (f.Type == "MultiSelect" && filter.Op is "any" or "all")
        {
            if (x == null || x.Selections.Count == 0) throw new Fault("empty_selection", 400, path);
            var ids = x.Selections.Select(s => s.ChoiceId).ToArray();
            return filter.Op == "all"
                ? i => i.Values.Any(v => v.FieldId == id && v.Selections.Count(s => ids.Contains(s.ChoiceId)) == ids.Length)
                : i => i.Values.Any(v => v.FieldId == id && v.Selections.Any(s => ids.Contains(s.ChoiceId)));
        }
        if (x == null) throw new Fault("invalid_operator", 400, path);
        return (f.Type, filter.Op) switch
        {
            ("Number", "gte") => i => i.Values.Any(v => v.FieldId == id && v.Numeric >= x.Numeric),
            ("Number", "lte") => i => i.Values.Any(v => v.FieldId == id && v.Numeric <= x.Numeric),
            ("Number", "eq") => i => i.Values.Any(v => v.FieldId == id && v.Numeric == x.Numeric),
            ("Date", "gte") => i => i.Values.Any(v => v.FieldId == id && v.Date >= x.Date),
            ("Date", "lte") => i => i.Values.Any(v => v.FieldId == id && v.Date <= x.Date),
            ("Date", "eq") => i => i.Values.Any(v => v.FieldId == id && v.Date == x.Date),
            ("Boolean", "eq") => i => i.Values.Any(v => v.FieldId == id && v.Flag == x.Flag),
            ("SingleSelect", "eq") => i => i.Values.Any(v => v.FieldId == id && v.ChoiceId == x.ChoiceId),
            ("Text" or "URL", "eq") => i => i.Values.Any(v => v.FieldId == id && v.Text == x.Text),
            ("Text", "contains") => i => i.Values.Any(v => v.FieldId == id && v.Text!.Contains(x.Text!)),
            _ => throw new Fault("invalid_operator", 400, path)
        };
    }
}

