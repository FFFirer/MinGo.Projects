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

public sealed class QueryService(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access) : ApplicationRules(db, current, events, externalOptions, access)
{
    public async Task<QueryResult> Query(Guid projectId, ItemQuery q)
    {
        if (q.Limit is < 1 or > 100) throw new Fault("invalid_limit");
        await access.RequireProjectRole(projectId, "Viewer");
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
    public async Task EnsureDefaultViews()
    {
        var existing = (await db.Views.AsNoTracking().Select(v => v.ProjectId).Distinct().ToListAsync()).ToHashSet();
        var missing = await Projects.Where(p => !existing.Contains(p.Id)).ToListAsync();
        if (missing.Count == 0) return;
        foreach (var project in missing) db.Views.AddRange(DefaultViews(project));
        await db.SaveChangesAsync();
    }

    public async Task<ViewDto[]> ListViews(Guid projectId)
    {
        var project = await Load(projectId);
        var views = await db.Views.AsNoTracking().Where(v => v.ProjectId == projectId)
            .OrderBy(v => v.Position).ThenBy(v => v.CreatedAt).ThenBy(v => v.Id).ToListAsync();
        return views.Select(v => MapView(project, v)).ToArray();
    }

    public async Task<ViewDto> GetView(Guid projectId, Guid viewId)
    {
        var project = await Load(projectId);
        var view = await db.Views.AsNoTracking().SingleOrDefaultAsync(v => v.Id == viewId && v.ProjectId == projectId)
            ?? throw new Fault("view_not_found", 404);
        return MapView(project, view);
    }

    public Task<ViewDto> CreateView(Guid projectId, NewView input) => Write(projectId, async p =>
    {
        var name = ViewName(input.Name);
        await EnsureViewName(p.Id, name);
        var config = input.Config.HasValue && input.Config.Value.ValueKind != JsonValueKind.Null
            ? input.Config.Value : DefaultConfig(p, "table");
        ValidateConfig(p, config);
        var position = await db.Views.Where(v => v.ProjectId == p.Id).MaxAsync(v => (int?)v.Position) ?? -1;
        var view = new ProjectView { ProjectId = p.Id, Name = name, Position = position + 1, ConfigJson = config.GetRawText() };
        db.Views.Add(view);
        return MapView(p, view);
    });

    public Task<ViewDto> EditView(Guid projectId, Guid id, ViewPatch patch) => Write(projectId, async p =>
    {
        var view = await FindView(p, id);
        if (patch.Name != null)
        {
            var name = ViewName(patch.Name);
            await EnsureViewName(p.Id, name, view.Id);
            view.Name = name;
        }
        if (patch.Config.HasValue)
        {
            ValidateConfig(p, patch.Config.Value);
            view.ConfigJson = patch.Config.Value.GetRawText();
        }
        return MapView(p, view);
    });

    public Task<ViewDto> CopyView(Guid projectId, Guid id, CopyView input) => Write(projectId, async p =>
    {
        var source = await FindView(p, id);
        var name = input.Name == null ? await UniqueCopyName(p.Id, source.Name) : ViewName(input.Name);
        await EnsureViewName(p.Id, name);
        var position = await db.Views.Where(v => v.ProjectId == p.Id).MaxAsync(v => (int?)v.Position) ?? -1;
        var copy = new ProjectView
        {
            ProjectId = p.Id, Name = name, Position = position + 1,
            ConfigJson = source.ConfigJson, IsDefault = false
        };
        db.Views.Add(copy);
        return MapView(p, copy);
    });

    public Task<bool> DeleteView(Guid projectId, Guid id) => Write(projectId, async p =>
    {
        var view = await FindView(p, id);
        if (await db.Views.CountAsync(v => v.ProjectId == p.Id) <= 1) throw new Fault("last_view", 409);
        db.Views.Remove(view);
        await Task.CompletedTask;
        return true;
    });
    private record Bookmark(string Scope, Guid? Group, JsonElement Key, Guid Id, string? KeyHash = null);

    private static string KeyHash(string value) => Convert.ToHexString(
        System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(value)));

    private static readonly JsonSerializerOptions CursorJson = new()
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingDefault
    };

    private static Bookmark Decode(string token, string scope)
    {
        try
        {
            if (token.Length <= 32768 &&
                JsonSerializer.Deserialize<Bookmark>(System.Buffers.Text.Base64Url.DecodeFromChars(token)) is { } mark &&
                mark.Scope == scope && mark.Key.ValueKind != JsonValueKind.Undefined) return mark;
        }
        catch (Exception e) when (e is FormatException or JsonException or ArgumentException) { }
        throw new Fault("invalid_cursor");
    }

    // Use the same SQL key expression for ordering, comparison and the page boundary.
    private static async Task<ItemPage> Page<T>(IQueryable<WorkItem> rows, Expression<Func<WorkItem,T>> key,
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
            next = System.Buffers.Text.Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(bookmark));
        }
        return new ItemPage(bucket, count, values.Select(Map).ToArray(), next);
    }

    private static Field QueryField(Project project, Guid? fieldId, string path) =>
        project.Fields.SingleOrDefault(f => f.Id == fieldId && !f.Disabled)
        ?? throw new Fault("invalid_field", 400, path);

    private static Expression<Func<WorkItem,bool>> Predicate(Project p, Filter? filter, string path, int depth)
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
    private static string ViewName(string? value) => Name(value);

    private static void ValidateFilter(Project p, JsonElement filter, string path, bool depth, List<ViewIssue> issues)
    {
        if (filter.ValueKind != JsonValueKind.Object) throw new Fault("invalid_filter", 400, path);
        if (!filter.TryGetProperty("op", out var opElement) || opElement.ValueKind != JsonValueKind.String)
            throw new Fault("invalid_filter", 400, path);
        var op = opElement.GetString();
        if (op is "and" or "or")
        {
            if (!filter.TryGetProperty("children", out var children) || children.ValueKind != JsonValueKind.Array)
                throw new Fault("invalid_children", 400, path);
            var length = children.GetArrayLength();
            if (length is < 1 or > 32) throw new Fault("invalid_children", 400, path);
            var i = 0;
            foreach (var child in children.EnumerateArray())
            {
                ValidateFilter(p, child, $"{path}.children[{i}]", true, issues);
                i++;
            }
            return;
        }
        if (!filter.TryGetProperty("fieldId", out var fidElement) || !fidElement.TryGetGuid(out var fieldId))
            throw new Fault("invalid_field", 400, $"{path}.fieldId");
        var field = p.Fields.SingleOrDefault(f => f.Id == fieldId)
            ?? throw new Fault("invalid_field", 400, $"{path}.fieldId");
        if (field.Disabled)
            issues.Add(new ViewIssue($"{path}.fieldId", "field_disabled", field.Id, field.Type));
        var allowed = field.Type switch
        {
            "Number" or "Date" => new[] { "gte", "lte", "eq", "isEmpty" },
            "Boolean" or "SingleSelect" or "URL" => new[] { "eq", "isEmpty" },
            "Text" => new[] { "eq", "contains", "isEmpty" },
            "MultiSelect" => new[] { "any", "all", "isEmpty" },
            _ => new[] { "isEmpty" }
        };
        if (op == null || !allowed.Contains(op))
            throw new Fault("invalid_operator", 400, $"{path}.op");
        if (op == "isEmpty") return;
        if (!filter.TryGetProperty("value", out var value))
            throw new Fault("invalid_value", 400, $"{path}.value");
        var sample = new WorkItem { Title = "" };
        try { SetValue(sample, field, value); }
        catch (Fault e) { throw new Fault(e.Code, 400, $"{path}.value"); }
        if (field.Type == "MultiSelect" && sample.Values.SingleOrDefault() is not { Selections.Count: > 0 })
            throw new Fault("empty_selection", 400, $"{path}.value");
    }

    private static ViewIssue[] ValidateConfig(Project p, JsonElement config)
    {
        if (config.ValueKind != JsonValueKind.Object) throw new Fault("invalid_config", 400, "config");
        var issues = new List<ViewIssue>();
        if (!config.TryGetProperty("schemaVersion", out var version) || version.ValueKind != JsonValueKind.Number ||
            !version.TryGetInt32(out var schemaVersion) || schemaVersion != 1)
            throw new Fault("invalid_config", 400, "schemaVersion");
        if (!config.TryGetProperty("layout", out var layoutElement) || layoutElement.ValueKind != JsonValueKind.String ||
            layoutElement.GetString() is not ("table" or "board" or "timeline"))
            throw new Fault("invalid_config", 400, "layout");
        if (config.TryGetProperty("search", out var search) && search.ValueKind is not (JsonValueKind.String or JsonValueKind.Null))
            throw new Fault("invalid_config", 400, "search");
        if (config.TryGetProperty("archived", out var archived) && archived.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new Fault("invalid_config", 400, "archived");
        if (config.TryGetProperty("descending", out var descending) && descending.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new Fault("invalid_config", 400, "descending");
        if (config.TryGetProperty("filter", out var filter) && filter.ValueKind != JsonValueKind.Null)
            ValidateFilter(p, filter, "filter", false, issues);

        Guid? FieldRef(string property)
        {
            if (!config.TryGetProperty(property, out var element) || element.ValueKind == JsonValueKind.Null) return null;
            if (!element.TryGetGuid(out var id)) throw new Fault("invalid_field", 400, property);
            var f = p.Fields.SingleOrDefault(x => x.Id == id) ?? throw new Fault("invalid_field", 400, property);
            if (f.Disabled) issues.Add(new ViewIssue(property, "field_disabled", f.Id, f.Type));
            return id;
        }

        var sortBy = FieldRef("sortBy");
        if (sortBy != null)
        {
            var f = p.Fields.Single(x => x.Id == sortBy);
            if (f.Type is not ("Text" or "URL" or "Number" or "Date" or "Boolean" or "SingleSelect"))
                throw new Fault("invalid_sort", 400, "sortBy");
        }
        var groupBy = FieldRef("groupBy");
        if (groupBy != null && p.Fields.Single(x => x.Id == groupBy).Type != "SingleSelect")
            throw new Fault("invalid_group", 400, "groupBy");

        Guid? DateFieldRef(string property)
        {
            if (!config.TryGetProperty(property, out var element) || element.ValueKind == JsonValueKind.Null) return null;
            if (!element.TryGetGuid(out var id)) throw new Fault("invalid_field", 400, property);
            var f = p.Fields.SingleOrDefault(x => x.Id == id) ?? throw new Fault("invalid_field", 400, property);
            if (f.Type != "Date") throw new Fault("invalid_date_field", 400, property);
            if (f.Disabled) issues.Add(new ViewIssue(property, "field_disabled", f.Id, f.Type));
            return id;
        }

        var startFieldId = DateFieldRef("startFieldId");
        var endFieldId = DateFieldRef("endFieldId");
        if (config.GetProperty("layout").GetString() == "timeline")
        {
            if (startFieldId == null) throw new Fault("invalid_date_mapping", 400, "startFieldId");
            if (endFieldId == null) throw new Fault("invalid_date_mapping", 400, "endFieldId");
        }

        if (config.TryGetProperty("columns", out var columns) && columns.ValueKind != JsonValueKind.Null)
        {
            if (columns.ValueKind != JsonValueKind.Array) throw new Fault("invalid_config", 400, "columns");
            var i = 0;
            foreach (var column in columns.EnumerateArray())
            {
                var path = $"columns[{i}]";
                if (column.ValueKind != JsonValueKind.Object ||
                    !column.TryGetProperty("fieldId", out var fieldEl) || !fieldEl.TryGetGuid(out var id))
                    throw new Fault("invalid_config", 400, path);
                if (!p.Fields.Any(f => f.Id == id)) throw new Fault("invalid_field", 400, $"{path}.fieldId");
                if (column.TryGetProperty("width", out var width) &&
                    (width.ValueKind != JsonValueKind.Number || !width.TryGetDouble(out var w) || w is < 40 or > 1200))
                    throw new Fault("invalid_config", 400, $"{path}.width");
                if (column.TryGetProperty("visible", out var visible) &&
                    visible.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new Fault("invalid_config", 400, $"{path}.visible");
                i++;
            }
        }
        if (config.TryGetProperty("cardFields", out var cards) && cards.ValueKind != JsonValueKind.Null)
        {
            if (cards.ValueKind != JsonValueKind.Array) throw new Fault("invalid_config", 400, "cardFields");
            var i = 0;
            foreach (var card in cards.EnumerateArray())
            {
                if (!card.TryGetGuid(out var id) || !p.Fields.Any(f => f.Id == id))
                    throw new Fault("invalid_field", 400, $"cardFields[{i}]");
                i++;
            }
        }
        return issues.ToArray();
    }

    private static ViewDto MapView(Project p, ProjectView view)
    {
        var config = JsonSerializer.Deserialize<JsonElement>(view.ConfigJson);
        return new ViewDto(view.Id, view.ProjectId, view.Name, config, ValidateConfig(p, config));
    }

    private async Task<ProjectView> FindView(Project p, Guid id) =>
        await db.Views.SingleOrDefaultAsync(v => v.Id == id && v.ProjectId == p.Id)
        ?? throw new Fault("view_not_found", 404);

    private async Task<string> UniqueCopyName(Guid projectId, string source)
    {
        var candidate = source.Length > 190 ? source[..190] + " 副本" : source + " 副本";
        var names = await db.Views.Where(v => v.ProjectId == projectId).Select(v => v.Name).ToListAsync();
        if (!names.Contains(candidate)) return candidate;
        for (var i = 2; ; i++)
        {
            var next = source.Length > 186 ? source[..186] + $" 副本 {i}" : source + $" 副本 {i}";
            if (!names.Contains(next)) return next;
        }
    }

    private async Task EnsureViewName(Guid projectId, string name, Guid? except = null)
    {
        if (await db.Views.AnyAsync(v => v.ProjectId == projectId && v.Id != except && v.Name == name))
            throw new Fault("duplicate_view", 409);
    }

}
