using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record MoveRequest(Guid FieldId, Guid? ChoiceId, Guid? AfterId, Guid? BeforeId, long? Version = null);

public partial class Workspace
{
    const long RankStep = 1000;

    static string RankText(long value) => value.ToString("D12");

    static bool TryRank(string rank, out long value) => long.TryParse(rank, out value) && rank.Length == 12;

    static string? RankBetween(string? lowerRank, string? upperRank)
    {
        long? lower = null, upper = null;
        if (lowerRank != null)
        {
            if (!TryRank(lowerRank, out var l)) return null;
            lower = l;
        }
        if (upperRank != null)
        {
            if (!TryRank(upperRank, out var u)) return null;
            upper = u;
        }
        if (lower == null && upper == null) return RankText(RankStep);
        if (lower == null)
            return upper is > 1 ? RankText(upper.Value / 2) : null;
        if (upper == null)
            return lower < long.MaxValue - RankStep ? RankText(lower.Value + RankStep) : null;
        return upper.Value - lower.Value > 1
            ? RankText(lower.Value + (upper.Value - lower.Value) / 2)
            : null;
    }

    static void RebalanceRanks(IEnumerable<WorkItem> items)
    {
        var ordered = items.OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();
        for (var i = 0; i < ordered.Count; i++) ordered[i].Rank = RankText((i + 1) * RankStep);
    }

    public Task<ItemDto> Move(Guid projectId, Guid itemId, string? etag, MoveRequest input) => Write(projectId, async p =>
    {
        var item = await Find(projectId, itemId);
        if (string.IsNullOrWhiteSpace(etag)) throw new Fault("version_required", 428);
        if (etag != Tag(item.Version)) throw new Fault("version_conflict", 412) { Detail = Map(item) };
        if (item.IsArchived) throw new Fault("item_archived", 409);

        var field = FieldById(p, input.FieldId);
        if (field.Type != "SingleSelect") throw new Fault("invalid_group_field", 400, "fieldId");
        if (field.Disabled) throw new Fault("field_disabled");
        if (input.ChoiceId is Guid choiceId)
            Option(field, choiceId);
        else if (field.Key == "status")
            throw new Fault("status_required");

        bool InTarget(WorkItem row)
        {
            var value = row.Values.FirstOrDefault(v => v.FieldId == field.Id);
            return input.ChoiceId is Guid target ? value?.ChoiceId == target : value == null || value.ChoiceId == null;
        }

        var active = await Items(projectId)
            .Where(i => !i.IsArchived && i.Id != itemId).ToListAsync();
        var target = active.Where(InTarget).OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();

        int? afterIndex = null, beforeIndex = null;
        if (input.AfterId is Guid afterId)
        {
            afterIndex = target.FindIndex(i => i.Id == afterId);
            if (afterIndex < 0) throw new Fault("stale_neighbors", 409);
        }
        if (input.BeforeId is Guid beforeId)
        {
            beforeIndex = target.FindIndex(i => i.Id == beforeId);
            if (beforeIndex < 0) throw new Fault("stale_neighbors", 409);
        }
        if (afterIndex != null && beforeIndex != null && afterIndex >= beforeIndex)
            throw new Fault("stale_neighbors", 409);

        var insertIndex = afterIndex != null ? afterIndex.Value + 1
            : beforeIndex != null ? beforeIndex.Value : target.Count;
        string? lower = insertIndex > 0 ? target[insertIndex - 1].Rank : null;
        string? upper = insertIndex < target.Count ? target[insertIndex].Rank : null;
        var rank = RankBetween(lower, upper);
        if (rank == null)
        {
            var all = await db.Items.Where(i => i.ProjectId == projectId).ToListAsync();
            RebalanceRanks(all);
            target = active.Where(InTarget).OrderBy(i => i.Rank, StringComparer.Ordinal).ThenBy(i => i.Id).ToList();
            lower = insertIndex > 0 ? target[insertIndex - 1].Rank : null;
            upper = insertIndex < target.Count ? target[insertIndex].Rank : null;
            rank = RankBetween(lower, upper)
                ?? throw new Fault("rank_exhausted", 409);
        }

        var oldChoice = item.Values.FirstOrDefault(v => v.FieldId == field.Id)?.ChoiceId;
        var oldRank = item.Rank;
        if (input.ChoiceId is Guid next)
            SetValue(item, field, JsonSerializer.SerializeToElement(next));
        else
            item.Values.RemoveAll(v => v.FieldId == field.Id);
        item.Rank = rank;
        LogActivity(p, item.Id, "item.moved", field.Key, field.Id,
            new { choiceId = oldChoice, rank = oldRank },
            new { choiceId = input.ChoiceId, rank }, "移动工作项");
        item.Version++;
        return Map(item);
    });
}
