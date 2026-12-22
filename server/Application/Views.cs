using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record NewView(string Name, JsonElement? Config);
public record ViewPatch(string? Name, JsonElement? Config);
public record CopyView(string? Name);
public record ViewIssue(string Path, string Code, Guid? FieldId, string? FieldType);
public record ViewDto(Guid Id, Guid ProjectId, string Name, JsonElement Config, ViewIssue[] Issues);

public partial class Workspace
{
    static readonly JsonSerializerOptions ViewJson = JsonSerializerOptions.Web;

    static JsonElement DefaultConfig(Project p, string layout)
    {
        var status = p.Fields.SingleOrDefault(f => f.Key == "status");
        var config = new
        {
            schemaVersion = 1,
            layout,
            search = "",
            archived = false,
            filter = (object?)null,
            sortBy = (string?)null,
            descending = false,
            groupBy = layout == "board" ? status?.Id : null,
            columns = p.Fields.Where(f => !f.Disabled)
                .OrderBy(f => f.Position).ThenBy(f => f.Id)
                .Select(f => new { fieldId = f.Id, width = f.Key == "status" ? 180 : 160, visible = true })
                .ToArray(),
            cardFields = status == null ? Array.Empty<Guid>() : new[] { status.Id }
        };
        return JsonSerializer.SerializeToElement(config, ViewJson);
    }

    static ProjectView[] DefaultViews(Project p) =>
    [
        new ProjectView
        {
            ProjectId = p.Id, Name = "表格", IsDefault = true, Position = 0,
            ConfigJson = DefaultConfig(p, "table").GetRawText()
        },
        new ProjectView
        {
            ProjectId = p.Id, Name = "看板", IsDefault = true, Position = 1,
            ConfigJson = DefaultConfig(p, "board").GetRawText()
        }
    ];

    public async Task EnsureDefaultViews()
    {
        var existing = (await db.Views.AsNoTracking().Select(v => v.ProjectId).Distinct().ToListAsync()).ToHashSet();
        var missing = await Projects.Where(p => !existing.Contains(p.Id)).ToListAsync();
        if (missing.Count == 0) return;
        foreach (var project in missing) db.Views.AddRange(DefaultViews(project));
        await db.SaveChangesAsync();
    }

    static string ViewName(string? value) => Name(value);

    static T FieldProp<T>(JsonElement obj, string name, string path)
    {
        if (!obj.TryGetProperty(name, out var element))
            throw new Fault("invalid_config", 400, $"{path}.{name}");
        try { return JsonSerializer.Deserialize<T>(element, ViewJson)!; }
        catch (JsonException) { throw new Fault("invalid_config", 400, $"{path}.{name}"); }
    }

    static void ValidateFilter(Project p, JsonElement filter, string path, bool depth, List<ViewIssue> issues)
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

    static ViewIssue[] ValidateConfig(Project p, JsonElement config)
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

    static ViewDto MapView(Project p, ProjectView view)
    {
        var config = JsonSerializer.Deserialize<JsonElement>(view.ConfigJson);
        return new ViewDto(view.Id, view.ProjectId, view.Name, config, ValidateConfig(p, config));
    }

    async Task<ProjectView> FindView(Project p, Guid id) =>
        await db.Views.SingleOrDefaultAsync(v => v.Id == id && v.ProjectId == p.Id)
        ?? throw new Fault("view_not_found", 404);

    async Task<string> UniqueCopyName(Guid projectId, string source)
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

    async Task EnsureViewName(Guid projectId, string name, Guid? except = null)
    {
        if (await db.Views.AnyAsync(v => v.ProjectId == projectId && v.Id != except && v.Name == name))
            throw new Fault("duplicate_view", 409);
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
}
