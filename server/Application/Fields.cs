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

public partial class Workspace
{
    static Field FieldById(Project p, Guid id) =>
        p.Fields.SingleOrDefault(f => f.Id == id) ?? throw new Fault("field_not_found", 404);

    static Choice Option(Field f, Guid id) =>
        f.Choices.SingleOrDefault(c => c.Id == id) ?? throw new Fault("invalid_option");

    static void AddChoices(Field f, string?[] names)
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

    static void Default(Field f, JsonElement value, ISet<Guid>? members = null)
    {
        if (value.ValueKind == JsonValueKind.Undefined) return;
        if (value.ValueKind == JsonValueKind.Null)
        {
            if (f.Key == "status") throw new Fault("status_required");
            f.DefaultJson = null;
            return;
        }
        var sample = new WorkItem { Title = "" };
        SetValue(sample, f, value, members);
        f.DefaultJson = sample.Values.Count == 0 ? null : JsonSerializer.Serialize(ValueOf(sample.Values.Single()));
    }

    public Task<FieldDto> AddField(Guid projectId, NewField input) => Write(projectId, async p =>
    {
        var key = Name(input.Key);
        if (p.Fields.Any(f => StringComparer.OrdinalIgnoreCase.Equals(f.Key, key)))
            throw new Fault("duplicate_key");
        if (input.Type is not ("SingleSelect" or "MultiSelect" or "Text" or "Number" or "Boolean" or "Date" or "URL" or "User"))
            throw new Fault("invalid_type");
        var f = new Field { ProjectId = p.Id, Key = key, Type = input.Type, Name = Name(input.Name),
            Position = p.Fields.Count, Disabled = false };
        if (f.Type is "SingleSelect" or "MultiSelect") AddChoices(f, input.Choices ?? []);
        else if (input.Choices != null) throw new Fault("unexpected_choices");
        if (f.Type == "User") Default(f, input.DefaultValue, await MemberIds(p.Id));
        else Default(f, input.DefaultValue);
        db.Fields.Add(f);
        return Map(f);
    }, requiredRole: "Owner");

    public Task<FieldDto> EditField(Guid projectId, Guid id, FieldPatch patch) => Write(projectId, async p =>
    {
        var f = FieldById(p, id);
        if (patch.Name != null) f.Name = Name(patch.Name);
        if (patch.Position is int position) f.Position = position;
        if (patch.Disabled is bool disabled)
        {
            if (disabled && f.Key == "status") throw new Fault("status_required");
            f.Disabled = disabled;
        }
        if (f.Type == "User") Default(f, patch.DefaultValue, await MemberIds(p.Id));
        else Default(f, patch.DefaultValue);
        return Map(f);
    }, requiredRole: "Owner");

    public Task<FieldDto> EditChoice(Guid projectId, Guid id, Guid? choiceId, ChoicePatch patch) =>
        Write(projectId, p =>
        {
            var f = FieldById(p, id);
            if (f.Type is not ("SingleSelect" or "MultiSelect")) throw new Fault("unexpected_choices");
            if (choiceId == null) AddChoices(f, [patch.Name]);
            var c = choiceId == null ? f.Choices.Last() : Option(f, choiceId.Value);
            if (choiceId == null) db.Add(c);
            if (patch.Name != null)
            {
                var name = Name(patch.Name);
                if (f.Choices.Any(x => x != c && StringComparer.OrdinalIgnoreCase.Equals(x.Name, name)))
                    throw new Fault("duplicate_choice");
                c.Name = name;
            }
            if (patch.Position is int position) c.Position = position;
            if (patch.Color != null) c.Color = patch.Color;
            return Task.FromResult(Map(f));
        }, requiredRole: "Owner");

    IQueryable<WorkItem> Affected(Guid projectId, Guid id, Guid choiceId) =>
        Items(projectId).Where(i => i.Values.Any(v => v.FieldId == id &&
            (v.ChoiceId == choiceId || v.Selections.Any(s => s.ChoiceId == choiceId))));

    static Guid[] Defaults(Field f) => f.DefaultJson == null ? [] : f.Type == "MultiSelect"
        ? JsonSerializer.Deserialize<Guid[]>(f.DefaultJson)! : [JsonSerializer.Deserialize<Guid>(f.DefaultJson)];

    public async Task<object> Impact(Guid projectId, Guid id, Guid choiceId)
    {
        var f = FieldById(await Load(projectId), id);
        Option(f, choiceId);
        return new { count = await Affected(projectId, id, choiceId).CountAsync(),
            isDefault = Defaults(f).Contains(choiceId) };
    }

    public Task<FieldDto> RemoveChoice(Guid projectId, Guid id, Guid choiceId, Guid? replacement) =>
        Write(projectId, async p =>
        {
            var f = FieldById(p, id);
            var old = Option(f, choiceId);
            if (replacement == choiceId || f.Choices.Count == 1) throw new Fault("invalid_replacement");
            if (replacement.HasValue) Option(f, replacement.Value);
            var defaults = Defaults(f);
            var items = await Affected(projectId, id, choiceId).ToListAsync();
            if (items.Count > 0 || defaults.Contains(choiceId))
            {
                var next = replacement ?? throw new Fault("replacement_required", 409);
                if (defaults.Contains(choiceId))
                    f.DefaultJson = f.Type == "SingleSelect" ? JsonSerializer.Serialize(next) :
                        JsonSerializer.Serialize(defaults.Select(x => x == choiceId ? next : x).Distinct());
                foreach (var item in items)
                {
                    var v = item.Values.Single(v => v.FieldId == id);
                    if (v.ChoiceId == choiceId) v.ChoiceId = next;
                    else
                    {
                        v.Selections.RemoveAll(s => s.ChoiceId == choiceId);
                        if (!v.Selections.Any(s => s.ChoiceId == next))
                            v.Selections.Add(new SelectedChoice { ChoiceId = next });
                    }
                    item.Version++;
                }
                await db.SaveChangesAsync();
            }
            f.Choices.Remove(old);
            db.Remove(old);
            return Map(f);
        }, requiredRole: "Owner");

    static bool HasValue(FieldValue v) =>
        v.ChoiceId != null || v.Text != null || v.Numeric != null || v.Date != null || v.Flag != null ||
        v.Selections.Count > 0 || v.Users.Count > 0;

    static object ValueOf(FieldValue v) =>
        v.Users.Count > 0 ? v.Users.Select(u => u.UserId).ToArray()
        : (object?)v.ChoiceId ?? v.Text ?? (object?)v.Numeric ??
        (object?)v.Date ?? (object?)v.Flag ?? v.Selections.Select(s => s.ChoiceId).ToArray();

    static Guid ReadOption(Field field, JsonElement raw) =>
        raw.ValueKind == JsonValueKind.String && raw.TryGetGuid(out var id)
            ? Option(field, id).Id : throw new Fault("invalid_option");

    static Guid ReadUser(JsonElement raw) =>
        raw.ValueKind == JsonValueKind.String && raw.TryGetGuid(out var id)
            ? id : throw new Fault("invalid_value");

    static void SetValue(WorkItem item, Field f, JsonElement raw, ISet<Guid>? members = null)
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
}

