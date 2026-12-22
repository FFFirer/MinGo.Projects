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

public sealed class FieldService(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access) : ApplicationRules(db, current, events, externalOptions, access)
{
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
        if (f.Type == "User") Default(f, input.DefaultValue, await access.MemberIds(p.Id));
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
        if (f.Type == "User") Default(f, patch.DefaultValue, await access.MemberIds(p.Id));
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

    private static void Default(Field f, JsonElement value, ISet<Guid>? members = null)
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

    private IQueryable<WorkItem> Affected(Guid projectId, Guid id, Guid choiceId) =>
        Items(projectId).Where(i => i.Values.Any(v => v.FieldId == id &&
            (v.ChoiceId == choiceId || v.Selections.Any(s => s.ChoiceId == choiceId))));

    private static Guid[] Defaults(Field f) => f.DefaultJson == null ? [] : f.Type == "MultiSelect"
        ? JsonSerializer.Deserialize<Guid[]>(f.DefaultJson)! : [JsonSerializer.Deserialize<Guid>(f.DefaultJson)];

}
