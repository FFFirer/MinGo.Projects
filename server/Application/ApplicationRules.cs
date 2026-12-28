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

public abstract class ApplicationRules(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access)
{
    protected readonly ProjectAccess access = access;
    protected readonly ProjectsDb db = db;
    protected readonly CurrentUser current = current;
    protected readonly ProjectEventBus events = events;
    protected readonly ExternalEventOptions externalOptions = externalOptions;
    protected static string Name(string? value) => value?.Trim() is { Length: > 0 and <= 200 } name
        ? name : throw new Fault("invalid_name");

    protected static FieldDto Map(Field f) => new(f.Id, f.ProjectId, f.Key, f.Name, f.Type, f.Position,
        f.Disabled, f.DefaultJson == null ? null : JsonSerializer.Deserialize<JsonElement>(f.DefaultJson),
        f.Choices.OrderBy(c => c.Position).ThenBy(c => c.Id)
            .Select(c => new ChoiceDto(c.Id, c.FieldId, c.Name, c.Position, c.Color)).ToArray());

    protected static ProjectDto Map(Project p) => new(p.Id, p.Name, p.Description, p.ArchivedAt,
        p.Fields.OrderBy(f => f.Position).ThenBy(f => f.Id).Select(Map).ToArray());

    protected IQueryable<Project> Projects => db.Projects.Include(p => p.Fields).ThenInclude(f => f.Choices);

    protected async Task<Project> Load(Guid id)
    {
        await access.RequireProjectRole(id, "Viewer");
        return await Projects.SingleOrDefaultAsync(p => p.Id == id) ?? throw new Fault("project_not_found", 404);
    }

    protected async Task<T> Write<T>(Guid projectId, Func<Project, Task<T>> change,
        string requiredRole = "Editor", bool allowArchived = false)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        try
        {
            await access.RequireProjectRole(projectId, requiredRole);
            var project = await Projects.SingleOrDefaultAsync(p => p.Id == projectId)
                ?? throw new Fault("project_not_found", 404);
            if (!allowArchived && project.ArchivedAt != null) throw new Fault("project_archived", 409);
            var result = await change(project);
            var now = DateTime.UtcNow;
            QueueProjectEvent(project, result, now);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            if (result is ItemDto item)
                events.Publish(projectId, new ProjectEvent("item.changed", item.Id, item.Version, current.UserId, DateTime.UtcNow));
            else
                events.Publish(projectId, new ProjectEvent("project.changed", null, null, current.UserId, DateTime.UtcNow));
            return result;
        }
        finally { db.ChangeTracker.Clear(); }
    }

    public Guid? CurrentUserId => current.UserId;

    public static string HashToolToken(string raw) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();

    protected static Field FieldById(Project p, Guid id) =>
        p.Fields.SingleOrDefault(f => f.Id == id) ?? throw new Fault("field_not_found", 404);

    protected static Choice Option(Field f, Guid id) =>
        f.Choices.SingleOrDefault(c => c.Id == id) ?? throw new Fault("invalid_option");

    protected static void AddChoices(Field f, string?[] names)
    {
        if (names.Length == 0 || f.Choices.Count + names.Length > 100) throw new Fault("invalid_choices");
        foreach (var raw in names)
        {
            var name = Name(raw);
            if (f.Choices.Any(c => StringComparer.OrdinalIgnoreCase.Equals(c.Name, name)))
                throw new Fault("duplicate_choice");
            f.Choices.Add(new Choice { FieldId = f.Id, Name = name, Position = f.Choices.Count });
        }
    }

    protected static bool HasValue(FieldValue v) =>
        v.ChoiceId != null || v.Text != null || v.Numeric != null || v.Date != null || v.Flag != null ||
        v.Selections.Count > 0 || v.Users.Count > 0;

    protected static object ValueOf(FieldValue v) =>
        v.Users.Count > 0 ? v.Users.Select(u => u.UserId).ToArray()
        : (object?)v.ChoiceId ?? v.Text ?? (object?)v.Numeric ??
        (object?)v.Date ?? (object?)v.Flag ?? v.Selections.Select(s => s.ChoiceId).ToArray();

    protected static Guid ReadOption(Field field, JsonElement raw) =>
        raw.ValueKind == JsonValueKind.String && raw.TryGetGuid(out var id)
            ? Option(field, id).Id : throw new Fault("invalid_option");

    protected static Guid ReadUser(JsonElement raw) =>
        raw.ValueKind == JsonValueKind.String && raw.TryGetGuid(out var id)
            ? id : throw new Fault("invalid_value");

    protected static void SetValue(WorkItem item, Field f, JsonElement raw, ISet<Guid>? members = null)
    {
        if (f.Type == "User")
        {
            if (raw.ValueKind != JsonValueKind.Array) throw new Fault("invalid_value");
            var userIds = raw.EnumerateArray().Select(ReadUser).ToHashSet();
            if (members != null && userIds.Any(id => !members.Contains(id))) throw new Fault("invalid_member");
            if (userIds.Count == 0)
            {
                item.Values.RemoveAll(x => x.FieldId == f.Id);
                return;
            }
            var userValue = item.Values.SingleOrDefault(x => x.FieldId == f.Id);
            if (userValue == null)
            {
                userValue = new FieldValue { WorkItemId = item.Id, FieldId = f.Id };
                item.Values.Add(userValue);
            }
            userValue.Users.RemoveAll(u => !userIds.Contains(u.UserId));
            foreach (var id in userIds.Except(userValue.Users.Select(u => u.UserId)).ToArray())
                userValue.Users.Add(new SelectedUser { WorkItemId = item.Id, FieldId = f.Id, UserId = id });
            return;
        }
        var v = item.Values.SingleOrDefault(x => x.FieldId == f.Id);
        if (v == null)
        {
            v = new FieldValue { WorkItemId = item.Id, FieldId = f.Id };
            item.Values.Add(v);
        }
        var text = raw.ValueKind == JsonValueKind.String ? raw.GetString() : null;
        switch (f.Type)
        {
            case "SingleSelect":
                v.ChoiceId = ReadOption(f, raw);
                break;
            case "MultiSelect" when raw.ValueKind == JsonValueKind.Array:
                var ids = raw.EnumerateArray().Select(e => ReadOption(f, e)).ToHashSet();
                if (ids.Count == 0)
                {
                    item.Values.RemoveAll(x => x.FieldId == f.Id);
                    break;
                }
                v.Selections.RemoveAll(s => !ids.Contains(s.ChoiceId));
                foreach (var id in ids.Except(v.Selections.Select(s => s.ChoiceId)).ToArray())
                    v.Selections.Add(new SelectedChoice { WorkItemId = item.Id, FieldId = f.Id, ChoiceId = id });
                break;
            case "Text" when text != null:
            case "URL" when Uri.TryCreate(text, UriKind.Absolute, out var url) && url.Scheme is "http" or "https":
                v.Text = text;
                break;
            case "Number" when raw.ValueKind == JsonValueKind.Number && raw.TryGetDouble(out var n) && double.IsFinite(n):
                v.Numeric = n;
                break;
            case "Boolean" when raw.ValueKind is JsonValueKind.True or JsonValueKind.False:
                v.Flag = raw.GetBoolean();
                break;
            case "Date" when DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date):
                v.Date = date;
                break;
            default: throw new Fault("invalid_value");
        }
    }
    protected static ItemDto Map(WorkItem i) => new(i.Id, i.ProjectId, i.Number, i.Rank, i.ParentId, i.Title, i.Body,
        i.CreatedAt, i.IsArchived, i.Version, i.Values.Where(HasValue).Select(v =>
            new ValueDto(v.FieldId, v.ChoiceId, ValueOf(v))).ToArray());

    protected IQueryable<WorkItem> Items(Guid projectId, bool includeTrashed = false) =>
        db.Items.Where(i => i.ProjectId == projectId && (includeTrashed || i.TrashedAt == null))
        .Include(i => i.Values).ThenInclude(v => v.Selections)
        .Include(i => i.Values).ThenInclude(v => v.Users).AsSplitQuery();

    public static string Tag(long version) => $"\"{version}\"";

    protected static readonly JsonSerializerOptions ViewJson = JsonSerializerOptions.Web;

    protected static JsonElement DefaultConfig(Project p, string layout)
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

    protected static ProjectView[] DefaultViews(Project p) =>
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

    protected static T FieldProp<T>(JsonElement obj, string name, string path)
    {
        if (!obj.TryGetProperty(name, out var element))
            throw new Fault("invalid_config", 400, $"{path}.{name}");
        try { return JsonSerializer.Deserialize<T>(element, ViewJson)!; }
        catch (JsonException) { throw new Fault("invalid_config", 400, $"{path}.{name}"); }
    }

    protected void QueueProjectEvent(Project project, object? result, DateTime now)
    {
        var endpoints = db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.ProjectId == project.Id && e.Enabled).Select(e => e.Id).ToList();
        if (endpoints.Count == 0) return;
        var eventId = Guid.NewGuid();
        string type;
        object data;
        if (result is ItemDto item)
        {
            type = "item.changed";
            data = item.TrashedAt != null
                ? new { item.Id, item.ProjectId, item.Number, item.Version, item.TrashedAt }
                : new
            {
                item.Id, item.ProjectId, item.Number, item.Title, item.Body, item.Rank,
                item.ParentId, item.IsArchived, item.Version
            };
        }
        else if (result is ProjectDto dto)
        {
            type = "project.changed";
            data = new { dto.Id, dto.Name, dto.ArchivedAt };
        }
        else
        {
            type = "project.changed";
            data = new { projectId = project.Id, project.Name, project.ArchivedAt };
        }
        var payload = new
        {
            eventId,
            type,
            projectId = project.Id,
            occurredAt = now,
            origin = externalOptions.InstanceId,
            chain = new[] { externalOptions.InstanceId },
            data
        };
        var json = JsonSerializer.Serialize(payload, JsonSerializerOptions.Web);
        var maxAttempts = Math.Max(1, externalOptions.MaxAttempts);
        foreach (var endpointId in endpoints)
        {
            db.WebhookDeliveries.Add(new WebhookDelivery
            {
                ProjectId = project.Id,
                EndpointId = endpointId,
                EventId = eventId,
                EventType = type,
                PayloadJson = json,
                Status = "pending",
                Attempts = 0,
                MaxAttempts = maxAttempts,
                NextAttemptAt = now,
                CreatedAt = now,
                UpdatedAt = now
            });
        }
    }

}
