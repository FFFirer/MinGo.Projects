using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public sealed class ExternalEventOptions
{
    public string InstanceId { get; set; } = "mingo-projects";
    public long TimestampWindowSeconds { get; set; } = 300;
    public int PollIntervalMs { get; set; } = 500;
    public int RetryBaseDelayMs { get; set; } = 500;
    public int MaxAttempts { get; set; } = 5;
    public int DeliveryTimeoutMs { get; set; } = 5000;
}

public static class WebhookSignature
{
    static byte[] Hash(string secret, string message) =>
        HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(message));

    public static string Sign(string secret, long timestamp, string body) =>
        "sha256=" + Convert.ToHexString(Hash(secret, $"{timestamp}.{body}")).ToLowerInvariant();

    public static string SignBody(string secret, string body) =>
        "sha256=" + Convert.ToHexString(Hash(secret, body)).ToLowerInvariant();
}

public record WebhookEndpointRequest(string Name, string Url, string? Secret = null);
public record WebhookEndpointPatch(string? Name, string? Url, string? Secret = null, bool? Enabled = null);
public record WebhookEndpointDto(Guid Id, Guid ProjectId, string Name, string Url, string Secret, bool Enabled,
    DateTime CreatedAt, DateTime UpdatedAt);
public record IntegrationConfigRequest(string? Secret = null, JsonElement? Mapping = null, bool? Enabled = null);
public record IntegrationDto(Guid ProjectId, string Source, string Secret, string WebhookPath, JsonElement Mapping,
    bool Enabled, DateTime CreatedAt, DateTime UpdatedAt);
public record IssueLabelMapping(string Label, Guid FieldId, Guid ChoiceId);
public record GitHubIssueMapping(bool Title, bool Body, IssueLabelMapping[] Labels);
public record ExternalEventDto(Guid Id, Guid ProjectId, string Source, string ExternalEventId, string Type,
    string Outcome, string[] SourceChain, JsonElement Payload, DateTime ReceivedAt);
public record ExternalRunDto(Guid Id, Guid ProjectId, Guid WorkItemId, string WorkItemTitle, string Source,
    string ExternalRunId, string Status, string? Summary, JsonElement? Result, string? Reference, DateTime ReceivedAt);
public record WebhookAttemptDto(int Attempt, int? StatusCode, bool Success, string? Error, string? ResponseBody,
    DateTime AttemptedAt);
public record WebhookDeliveryDto(Guid Id, Guid ProjectId, Guid EndpointId, string EndpointName, Guid EventId,
    string EventType, string Status, int AttemptCount, int MaxAttempts, DateTime NextAttemptAt,
    int? LastStatusCode, string? LastError, string? LastResponse, DateTime CreatedAt, DateTime UpdatedAt,
    DateTime? CompletedAt, WebhookAttemptDto[] AttemptHistory);
public record WebhookAck(string Status, string EventId, string Type, Guid? WorkItemId = null,
    string? RunId = null, string? Reason = null);

public partial class Workspace
{
    static readonly Regex SourcePattern = new(@"^[a-z0-9._-]{1,50}$", RegexOptions.Compiled | RegexOptions.CultureInvariant);
    static JsonElement ParseJson(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return JsonSerializer.Deserialize<JsonElement>("{}");
        try
        {
            using var doc = JsonDocument.Parse(value);
            return doc.RootElement.Clone();
        }
        catch (JsonException) { return JsonSerializer.Deserialize<JsonElement>("{}"); }
    }

    static JsonElement? ParseNullableJsonRaw(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        try
        {
            using var doc = JsonDocument.Parse(value);
            return doc.RootElement.Clone();
        }
        catch (JsonException) { return null; }
    }

    static string[] ParseStringArray(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return JsonSerializer.Deserialize<string[]>(json) ?? []; }
        catch (JsonException) { return []; }
    }

    static string ValidateSource(string? value)
    {
        var source = value?.Trim().ToLowerInvariant() ?? "";
        if (!SourcePattern.IsMatch(source)) throw new Fault("invalid_source", 400, "source");
        return source;
    }

    static string ValidateWebhookUrl(string? value)
    {
        var url = value?.Trim() ?? "";
        if (url.Length is < 1 or > 2000 || !Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("http" or "https"))
            throw new Fault("invalid_url", 400, "url");
        return url;
    }

    static string GenerateWebhookSecret() =>
        "whsec_" + WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(24));

    static string ValidateSecret(string? value, bool generateIfEmpty)
    {
        var secret = value?.Trim() ?? "";
        if (secret.Length == 0)
            return generateIfEmpty ? GenerateWebhookSecret() : throw new Fault("invalid_secret", 400, "secret");
        if (secret.Length > 200) throw new Fault("invalid_secret", 400, "secret");
        return secret;
    }

    static GitHubIssueMapping ParseGitHubMapping(Project project, JsonElement? raw, string path = "mapping")
    {
        var title = true;
        var body = false;
        var labels = new List<IssueLabelMapping>();
        if (raw.HasValue && raw.Value.ValueKind != JsonValueKind.Null)
        {
            var root = raw.Value;
            if (root.ValueKind != JsonValueKind.Object) throw new Fault("invalid_mapping", 400, path);
            if (root.TryGetProperty("title", out var titleEl))
            {
                if (titleEl.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new Fault("invalid_mapping", 400, $"{path}.title");
                title = titleEl.GetBoolean();
            }
            if (root.TryGetProperty("body", out var bodyEl))
            {
                if (bodyEl.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new Fault("invalid_mapping", 400, $"{path}.body");
                body = bodyEl.GetBoolean();
            }
            if (root.TryGetProperty("labels", out var labelsEl) && labelsEl.ValueKind != JsonValueKind.Null)
            {
                if (labelsEl.ValueKind != JsonValueKind.Array)
                    throw new Fault("invalid_mapping", 400, $"{path}.labels");
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var i = 0;
                foreach (var item in labelsEl.EnumerateArray())
                {
                    var itemPath = $"{path}.labels[{i}]";
                    if (item.ValueKind != JsonValueKind.Object ||
                        !item.TryGetProperty("label", out var labelEl) || labelEl.ValueKind != JsonValueKind.String ||
                        !item.TryGetProperty("fieldId", out var fieldEl) || !fieldEl.TryGetGuid(out var fieldId) ||
                        !item.TryGetProperty("choiceId", out var choiceEl) || !choiceEl.TryGetGuid(out var choiceId))
                        throw new Fault("invalid_mapping", 400, itemPath);
                    var label = labelEl.GetString()!.Trim();
                    if (label.Length is < 1 or > 100 || !seen.Add(label))
                        throw new Fault("invalid_mapping", 400, itemPath);
                    var field = project.Fields.SingleOrDefault(f => f.Id == fieldId);
                    if (field == null || field.Disabled || field.Type is not ("SingleSelect" or "MultiSelect") ||
                        !field.Choices.Any(c => c.Id == choiceId))
                        throw new Fault("invalid_mapping", 400, itemPath);
                    labels.Add(new IssueLabelMapping(label, fieldId, choiceId));
                    i++;
                }
            }
        }
        return new GitHubIssueMapping(title, body, labels.ToArray());
    }

    WebhookEndpointDto MapEndpoint(WebhookEndpoint endpoint) =>
        new(endpoint.Id, endpoint.ProjectId, endpoint.Name, endpoint.Url, endpoint.Secret, endpoint.Enabled,
            endpoint.CreatedAt, endpoint.UpdatedAt);

    IntegrationDto MapIntegration(ExternalIntegration integration) =>
        new(integration.ProjectId, integration.Source, integration.Secret,
            $"/api/webhooks/{integration.ProjectId}/{integration.Source}",
            ParseJson(integration.ConfigJson), integration.Enabled, integration.CreatedAt, integration.UpdatedAt);

    WebhookAttemptDto MapAttempt(WebhookDeliveryAttempt attempt) =>
        new(attempt.Attempt, attempt.StatusCode, attempt.Success, attempt.Error, attempt.ResponseBody, attempt.AttemptedAt);

    static WebhookDeliveryDto MapDelivery(WebhookDelivery delivery, string endpointName, WebhookAttemptDto[] attempts) =>
        new(delivery.Id, delivery.ProjectId, delivery.EndpointId, endpointName, delivery.EventId, delivery.EventType,
            delivery.Status, delivery.Attempts, delivery.MaxAttempts, delivery.NextAttemptAt, delivery.LastStatusCode,
            delivery.LastError, delivery.LastResponse, delivery.CreatedAt, delivery.UpdatedAt, delivery.CompletedAt,
            attempts);

    public async Task<IntegrationDto[]> ListIntegrations(Guid projectId)
    {
        await RequireProjectRole(projectId, "Owner");
        var rows = await db.ExternalIntegrations.AsNoTracking().Where(x => x.ProjectId == projectId)
            .OrderBy(x => x.Source).ToListAsync();
        return rows.Select(MapIntegration).ToArray();
    }

    public async Task<IntegrationDto> GetIntegration(Guid projectId, string source)
    {
        await RequireProjectRole(projectId, "Owner");
        var key = ValidateSource(source);
        var row = await db.ExternalIntegrations.AsNoTracking()
            .SingleOrDefaultAsync(x => x.ProjectId == projectId && x.Source == key)
            ?? throw new Fault("integration_not_found", 404);
        return MapIntegration(row);
    }

    public async Task<IntegrationDto> SaveIntegration(Guid projectId, string source, IntegrationConfigRequest input)
    {
        await RequireProjectRole(projectId, "Owner");
        var key = ValidateSource(source);
        var project = await Projects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == projectId)
            ?? throw new Fault("project_not_found", 404);
        if (project.ArchivedAt != null) throw new Fault("project_archived", 409);
        var existing = await db.ExternalIntegrations.SingleOrDefaultAsync(x => x.ProjectId == projectId && x.Source == key);
        string configJson;
        if (input.Mapping.HasValue && input.Mapping.Value.ValueKind != JsonValueKind.Null)
        {
            if (key == "github")
            {
                var mapping = ParseGitHubMapping(project, input.Mapping);
                configJson = JsonSerializer.Serialize(mapping, JsonSerializerOptions.Web);
            }
            else
            {
                if (input.Mapping.Value.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array))
                    throw new Fault("invalid_mapping", 400, "mapping");
                configJson = input.Mapping.Value.GetRawText();
            }
        }
        else if (existing != null)
        {
            configJson = existing.ConfigJson;
        }
        else if (key == "github")
        {
            configJson = JsonSerializer.Serialize(new GitHubIssueMapping(true, false, []), JsonSerializerOptions.Web);
        }
        else
        {
            configJson = "{}";
        }

        var now = DateTime.UtcNow;
        var integration = existing ?? new ExternalIntegration { ProjectId = projectId, Source = key, CreatedAt = now };
        integration.Secret = string.IsNullOrWhiteSpace(input.Secret)
            ? (existing != null && !string.IsNullOrWhiteSpace(existing.Secret) ? existing.Secret : GenerateWebhookSecret())
            : ValidateSecret(input.Secret, false);
        integration.ConfigJson = configJson;
        integration.Enabled = input.Enabled ?? existing?.Enabled ?? true;
        integration.UpdatedAt = now;
        if (existing == null) db.ExternalIntegrations.Add(integration);
        await db.SaveChangesAsync();
        return MapIntegration(integration);
    }

    public async Task<bool> DeleteIntegration(Guid projectId, string source)
    {
        await RequireProjectRole(projectId, "Owner");
        var key = ValidateSource(source);
        var row = await db.ExternalIntegrations.SingleOrDefaultAsync(x => x.ProjectId == projectId && x.Source == key)
            ?? throw new Fault("integration_not_found", 404);
        db.ExternalIntegrations.Remove(row);
        await db.SaveChangesAsync();
        return true;
    }

    public async Task<WebhookEndpointDto[]> ListWebhookEndpoints(Guid projectId)
    {
        await RequireProjectRole(projectId, "Owner");
        return (await db.WebhookEndpoints.AsNoTracking().Where(x => x.ProjectId == projectId)
            .OrderBy(x => x.CreatedAt).ThenBy(x => x.Id).ToListAsync()).Select(MapEndpoint).ToArray();
    }

    public async Task<WebhookEndpointDto> CreateWebhookEndpoint(Guid projectId, WebhookEndpointRequest input)
    {
        await RequireProjectRole(projectId, "Owner");
        var project = await db.Projects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == projectId)
            ?? throw new Fault("project_not_found", 404);
        if (project.ArchivedAt != null) throw new Fault("project_archived", 409);
        var now = DateTime.UtcNow;
        var endpoint = new WebhookEndpoint
        {
            ProjectId = projectId,
            Name = Name(input.Name),
            Url = ValidateWebhookUrl(input.Url),
            Secret = string.IsNullOrWhiteSpace(input.Secret) ? GenerateWebhookSecret() : ValidateSecret(input.Secret, false),
            Enabled = true,
            CreatedAt = now,
            UpdatedAt = now
        };
        db.WebhookEndpoints.Add(endpoint);
        await db.SaveChangesAsync();
        return MapEndpoint(endpoint);
    }

    public async Task<WebhookEndpointDto> UpdateWebhookEndpoint(Guid projectId, Guid id, WebhookEndpointPatch patch)
    {
        await RequireProjectRole(projectId, "Owner");
        var endpoint = await db.WebhookEndpoints.SingleOrDefaultAsync(x => x.Id == id && x.ProjectId == projectId)
            ?? throw new Fault("endpoint_not_found", 404);
        if (patch.Name != null) endpoint.Name = Name(patch.Name);
        if (patch.Url != null) endpoint.Url = ValidateWebhookUrl(patch.Url);
        if (patch.Secret != null) endpoint.Secret = ValidateSecret(patch.Secret, false);
        if (patch.Enabled is bool enabled) endpoint.Enabled = enabled;
        endpoint.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return MapEndpoint(endpoint);
    }

    public async Task<bool> DeleteWebhookEndpoint(Guid projectId, Guid id)
    {
        await RequireProjectRole(projectId, "Owner");
        var endpoint = await db.WebhookEndpoints.SingleOrDefaultAsync(x => x.Id == id && x.ProjectId == projectId)
            ?? throw new Fault("endpoint_not_found", 404);
        db.WebhookEndpoints.Remove(endpoint);
        await db.SaveChangesAsync();
        return true;
    }

    public async Task<WebhookDeliveryDto[]> ListWebhookDeliveries(Guid projectId)
    {
        await RequireProjectRole(projectId, "Viewer");
        var deliveries = await db.WebhookDeliveries.AsNoTracking().Where(x => x.ProjectId == projectId)
            .OrderByDescending(x => x.CreatedAt).ThenBy(x => x.Id).Take(100).ToListAsync();
        var endpointNames = await db.WebhookEndpoints.AsNoTracking().Where(x => x.ProjectId == projectId)
            .ToDictionaryAsync(x => x.Id, x => x.Name);
        var ids = deliveries.Select(x => x.Id).ToArray();
        var attempts = await db.WebhookDeliveryAttempts.AsNoTracking().Where(x => ids.Contains(x.DeliveryId))
            .OrderBy(x => x.Attempt).ToListAsync();
        var grouped = attempts.GroupBy(x => x.DeliveryId)
            .ToDictionary(x => x.Key, x => x.Select(MapAttempt).ToArray());
        return deliveries.Select(d => MapDelivery(d, endpointNames.GetValueOrDefault(d.EndpointId, "已删除端点"),
            grouped.GetValueOrDefault(d.Id, []))).ToArray();
    }

    public async Task<WebhookDeliveryDto> RetryWebhookDelivery(Guid projectId, Guid id)
    {
        await RequireProjectRole(projectId, "Owner");
        var delivery = await db.WebhookDeliveries.SingleOrDefaultAsync(x => x.Id == id && x.ProjectId == projectId)
            ?? throw new Fault("delivery_not_found", 404);
        if (delivery.Status != "failed") throw new Fault("delivery_not_failed", 409);
        var now = DateTime.UtcNow;
        delivery.Status = "pending";
        delivery.Attempts = 0;
        delivery.MaxAttempts = externalOptions.MaxAttempts;
        delivery.NextAttemptAt = now;
        delivery.CompletedAt = null;
        delivery.LastError = null;
        delivery.LastStatusCode = null;
        delivery.LastResponse = null;
        delivery.UpdatedAt = now;
        await db.SaveChangesAsync();
        var endpointName = await db.WebhookEndpoints.AsNoTracking()
            .Where(x => x.Id == delivery.EndpointId).Select(x => x.Name).SingleOrDefaultAsync() ?? "已删除端点";
        return MapDelivery(delivery, endpointName, []);
    }

    public async Task<ExternalEventDto[]> ListExternalEvents(Guid projectId)
    {
        await RequireProjectRole(projectId, "Viewer");
        var rows = await db.ExternalEvents.AsNoTracking().Where(x => x.ProjectId == projectId)
            .OrderByDescending(x => x.ReceivedAt).ThenByDescending(x => x.Id).Take(100).ToListAsync();
        return rows.Select(e => new ExternalEventDto(e.Id, e.ProjectId, e.Source, e.ExternalEventId, e.Type,
            e.Outcome, ParseStringArray(e.SourceChainJson), ParseJson(e.PayloadJson), e.ReceivedAt)).ToArray();
    }

    public async Task<ExternalRunDto[]> ListRuns(Guid projectId, Guid? itemId = null)
    {
        await RequireProjectRole(projectId, "Viewer");
        if (itemId is Guid filterId &&
            !await db.Items.AnyAsync(i => i.Id == filterId && i.ProjectId == projectId))
            throw new Fault("item_not_found", 404);
        var query = db.ExternalRuns.AsNoTracking().Where(r => r.ProjectId == projectId);
        if (itemId is Guid id) query = query.Where(r => r.WorkItemId == id);
        var rows = await query.Join(db.Items.AsNoTracking(), r => r.WorkItemId, i => i.Id,
                (r, i) => new { Run = r, Title = i.Title })
            .OrderBy(x => x.Run.ReceivedAt).ThenBy(x => x.Run.Id).Take(200).ToListAsync();
        return rows.Select(x => new ExternalRunDto(x.Run.Id, x.Run.ProjectId, x.Run.WorkItemId, x.Title,
            x.Run.Source, x.Run.ExternalRunId, x.Run.Status, x.Run.Summary,
            ParseNullableJsonRaw(x.Run.ResultJson), x.Run.Reference, x.Run.ReceivedAt)).ToArray();
    }

    // Queue outbound events inside the same SQLite transaction as the business change.
    void QueueProjectEvent(Project project, object? result, DateTime now)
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
            data = new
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

    static string? Header(IHeaderDictionary headers, string name)
    {
        var value = headers[name].ToString().Trim();
        return value.Length == 0 ? null : value;
    }

    static void VerifyInboundSignature(string secret, long timestamp, string body, string header, bool timestampPrefix)
    {
        if (!header.StartsWith("sha256=", StringComparison.OrdinalIgnoreCase))
            throw new Fault("invalid_signature", 401);
        var actualText = header["sha256=".Length..].Trim();
        if (actualText.Length != 64) throw new Fault("invalid_signature", 401);
        byte[] actual;
        try { actual = Convert.FromHexString(actualText); }
        catch (FormatException) { throw new Fault("invalid_signature", 401); }
        var message = timestampPrefix ? $"{timestamp}.{body}" : body;
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(message));
        if (!CryptographicOperations.FixedTimeEquals(expected, actual))
            throw new Fault("invalid_signature", 401);
    }

    static string? ReadString(JsonElement element, params string[] names)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;
        foreach (var name in names)
            if (element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String)
            {
                var text = value.GetString();
                if (!string.IsNullOrWhiteSpace(text)) return text.Trim();
            }
        return null;
    }

    static int ReadInt(JsonElement element, string name)
    {
        if (element.ValueKind == JsonValueKind.Object &&
            element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number &&
            value.TryGetInt32(out var number)) return number;
        return 0;
    }

    static HashSet<string> ReadIssueLabels(JsonElement issue)
    {
        var labels = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (issue.ValueKind != JsonValueKind.Object ||
            !issue.TryGetProperty("labels", out var array) || array.ValueKind != JsonValueKind.Array)
            return labels;
        foreach (var item in array.EnumerateArray())
        {
            var name = item.ValueKind == JsonValueKind.String
                ? item.GetString()?.Trim()
                : item.ValueKind == JsonValueKind.Object && item.TryGetProperty("name", out var nameEl) &&
                  nameEl.ValueKind == JsonValueKind.String ? nameEl.GetString()?.Trim() : null;
            if (!string.IsNullOrWhiteSpace(name)) labels.Add(name);
        }
        return labels;
    }

    static string ReadRepository(JsonElement root, JsonElement payload)
    {
        foreach (var source in payload.ValueKind == JsonValueKind.Object && payload.GetRawText() != root.GetRawText()
            ? new[] { root, payload } : new[] { root })
        {
            if (source.ValueKind != JsonValueKind.Object || !source.TryGetProperty("repository", out var repo)) continue;
            if (repo.ValueKind == JsonValueKind.String) return repo.GetString() ?? "";
            if (repo.ValueKind == JsonValueKind.Object && repo.TryGetProperty("full_name", out var full) &&
                full.ValueKind == JsonValueKind.String) return full.GetString() ?? "";
        }
        return "";
    }

    static bool ApplyLabelMappings(WorkItem item, Project project, GitHubIssueMapping mapping, HashSet<string> labels)
    {
        var changed = false;
        foreach (var group in mapping.Labels.GroupBy(x => x.FieldId))
        {
            var field = project.Fields.SingleOrDefault(f => f.Id == group.Key);
            if (field == null || field.Disabled || field.Type is not ("SingleSelect" or "MultiSelect")) continue;
            var existing = item.Values.FirstOrDefault(v => v.FieldId == field.Id);
            if (field.Type == "SingleSelect")
            {
                var present = group.FirstOrDefault(x => labels.Contains(x.Label));
                if (present != null)
                {
                    if (existing?.ChoiceId != present.ChoiceId)
                    {
                        SetValue(item, field, JsonSerializer.SerializeToElement(present.ChoiceId));
                        changed = true;
                    }
                }
                else
                {
                    var mapped = group.Select(x => x.ChoiceId).ToHashSet();
                    if (existing?.ChoiceId is Guid current && mapped.Contains(current) && field.Key != "status")
                    {
                        item.Values.Remove(existing);
                        changed = true;
                    }
                }
            }
            else
            {
                var mapped = group.Select(x => x.ChoiceId).ToHashSet();
                var present = group.Where(x => labels.Contains(x.Label)).Select(x => x.ChoiceId).ToHashSet();
                var existingIds = existing?.Selections.Select(s => s.ChoiceId).ToHashSet() ?? [];
                var currentMapped = existingIds.Where(mapped.Contains).ToHashSet();
                if (!currentMapped.SetEquals(present))
                {
                    var next = existingIds.Where(id => !mapped.Contains(id)).Concat(present).ToHashSet();
                    if (next.Count == 0) item.Values.RemoveAll(v => v.FieldId == field.Id);
                    else SetValue(item, field, JsonSerializer.SerializeToElement(next.ToArray()));
                    changed = true;
                }
            }
        }
        return changed;
    }

    public async Task<WebhookAck> HandleExternalWebhook(Guid projectId, string source, IHeaderDictionary headers,
        string body)
    {
        if (body.Length > 1_000_000) throw new Fault("payload_too_large", 413);
        var key = ValidateSource(source);
        var integration = await db.ExternalIntegrations.AsNoTracking()
            .SingleOrDefaultAsync(x => x.ProjectId == projectId && x.Source == key)
            ?? throw new Fault("integration_not_found", 404);
        if (!integration.Enabled) throw new Fault("integration_disabled", 409);

        var timestampText = Header(headers, "X-Mingo-Timestamp");
        if (!long.TryParse(timestampText, out var timestamp)) throw new Fault("invalid_timestamp", 401);
        var nowUnix = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var window = Math.Max(0, externalOptions.TimestampWindowSeconds);
        if (timestamp < nowUnix - window || timestamp > nowUnix + window)
            throw new Fault("invalid_timestamp", 401);
        var mingoSignature = Header(headers, "X-Mingo-Signature");
        var githubSignature = Header(headers, "X-Hub-Signature-256");
        if (mingoSignature != null) VerifyInboundSignature(integration.Secret, timestamp, body, mingoSignature, true);
        else if (githubSignature != null) VerifyInboundSignature(integration.Secret, timestamp, body, githubSignature, false);
        else throw new Fault("invalid_signature", 401);

        if (body.Length == 0) throw new Fault("invalid_payload", 400);
        JsonDocument document;
        try { document = JsonDocument.Parse(body); }
        catch (JsonException) { throw new Fault("invalid_payload", 400); }
        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) throw new Fault("invalid_payload", 400);

            var eventId = ReadString(root, "eventId")
                ?? Header(headers, "X-Mingo-Delivery") ?? Header(headers, "X-GitHub-Delivery");
            if (string.IsNullOrWhiteSpace(eventId) || eventId.Length > 200)
                throw new Fault("invalid_payload", 400, "eventId");

            var chain = new List<string>();
            void AddChain(string? value)
            {
                if (string.IsNullOrWhiteSpace(value)) return;
                var trimmed = value.Trim();
                if (!chain.Contains(trimmed, StringComparer.OrdinalIgnoreCase)) chain.Add(trimmed);
            }
            if (root.TryGetProperty("chain", out var chainEl) && chainEl.ValueKind == JsonValueKind.Array)
                foreach (var item in chainEl.EnumerateArray())
                    if (item.ValueKind == JsonValueKind.String) AddChain(item.GetString());
            var chainHeader = Header(headers, "X-Mingo-Chain");
            if (chainHeader != null)
                foreach (var part in chainHeader.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                    AddChain(part);
            if (root.TryGetProperty("origin", out var originEl) && originEl.ValueKind == JsonValueKind.String)
                AddChain(originEl.GetString());
            AddChain(Header(headers, "X-Mingo-Origin"));
            if (chain.Any(x => string.Equals(x, externalOptions.InstanceId, StringComparison.OrdinalIgnoreCase)))
                throw new Fault("self_loop", 400);

            var rawType = ReadString(root, "type") ?? Header(headers, "X-GitHub-Event") ?? "unknown";
            string kind;
            if (rawType.Equals("issues", StringComparison.OrdinalIgnoreCase))
            {
                var action = ReadString(root, "action");
                if (action == null && root.TryGetProperty("payload", out var wrapped) &&
                    wrapped.ValueKind == JsonValueKind.Object) action = ReadString(wrapped, "action");
                kind = action?.ToLowerInvariant() switch
                {
                    "opened" or "created" => "issue.created",
                    "edited" or "updated" => "issue.updated",
                    _ => "ignored"
                };
            }
            else
            {
                kind = rawType.ToLowerInvariant() switch
                {
                    "issue.created" or "issue.opened" => "issue.created",
                    "issue.updated" or "issue.edited" => "issue.updated",
                    "run.completed" or "execution.completed" => "run.completed",
                    _ => "ignored"
                };
            }
            var storedType = kind == "ignored" ? rawType : kind;
            JsonElement payload = root;
            if (root.TryGetProperty("payload", out var payloadEl) &&
                payloadEl.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
                payload = payloadEl;
            else if (root.TryGetProperty("data", out var dataEl) &&
                     dataEl.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
                payload = dataEl;

            await using var tx = await db.Database.BeginTransactionAsync();
            try
            {
                var duplicate = await db.ExternalEvents.AsNoTracking().SingleOrDefaultAsync(e =>
                    e.ProjectId == projectId && e.Source == key && e.ExternalEventId == eventId);
                if (duplicate != null)
                {
                    await tx.RollbackAsync();
                    return new WebhookAck("duplicate", eventId, duplicate.Type, null, null, duplicate.Outcome);
                }

                var externalEvent = new ExternalEvent
                {
                    ProjectId = projectId,
                    Source = key,
                    ExternalEventId = eventId,
                    Type = storedType,
                    Outcome = "processing",
                    PayloadJson = payload.GetRawText(),
                    SourceChainJson = JsonSerializer.Serialize(chain),
                    ReceivedAt = DateTime.UtcNow
                };
                db.ExternalEvents.Add(externalEvent);
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    await tx.RollbackAsync();
                    db.ChangeTracker.Clear();
                    var winner = await db.ExternalEvents.AsNoTracking().SingleOrDefaultAsync(e =>
                        e.ProjectId == projectId && e.Source == key && e.ExternalEventId == eventId);
                    if (winner != null)
                        return new WebhookAck("duplicate", eventId, winner.Type, null, null, winner.Outcome);
                    throw;
                }

                var outcome = "ignored_event";
                WebhookAck ack = new("ignored", eventId, storedType, null, null, "unsupported_event");
                var project = await Projects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == projectId)
                    ?? throw new Fault("project_not_found", 404);

                if (kind is "issue.created" or "issue.updated")
                {
                    if (project.ArchivedAt != null)
                    {
                        outcome = "project_archived";
                        ack = new("ignored", eventId, storedType, null, null, "project_archived");
                    }
                    else
                    {
                        var mapping = ParseGitHubMapping(project, ParseJson(integration.ConfigJson));
                        var issue = payload.ValueKind == JsonValueKind.Object &&
                                    payload.TryGetProperty("issue", out var issueProperty) &&
                                    issueProperty.ValueKind == JsonValueKind.Object ? issueProperty : payload;
                        if (issue.ValueKind != JsonValueKind.Object)
                            throw new Fault("invalid_payload", 400, "issue");
                        var objectId = ReadString(issue, "id") ??
                                       (issue.TryGetProperty("id", out var numericId) &&
                                        numericId.ValueKind == JsonValueKind.Number ? numericId.GetRawText() : null);
                        if (string.IsNullOrWhiteSpace(objectId) && issue.TryGetProperty("node_id", out var nodeId) &&
                            nodeId.ValueKind == JsonValueKind.String) objectId = nodeId.GetString();
                        var repository = ReadRepository(root, payload);
                        var issueNumber = ReadInt(issue, "number");
                        if (string.IsNullOrWhiteSpace(objectId))
                            objectId = $"{repository}#{issueNumber}";
                        var issueTitle = ReadString(issue, "title");
                        var issueBody = issue.TryGetProperty("body", out var bodyEl) && bodyEl.ValueKind == JsonValueKind.String
                            ? bodyEl.GetString() ?? "" : "";
                        var labels = ReadIssueLabels(issue);

                        if (kind == "issue.created")
                        {
                            var existingMapping = await db.IssueMappings.SingleOrDefaultAsync(m =>
                                m.ProjectId == projectId && m.Source == key && m.ExternalObjectId == objectId);
                            if (existingMapping != null)
                            {
                                outcome = "duplicate_issue";
                                ack = new("ignored", eventId, storedType, existingMapping.WorkItemId, null, "issue_already_mapped");
                            }
                            else
                            {
                                var now = DateTime.UtcNow;
                                var last = await db.Items.Where(i => i.ProjectId == projectId)
                                    .MaxAsync(i => (int?)i.Number) ?? 0;
                                var title = mapping.Title && issueTitle != null ? issueTitle.Trim() : $"Issue #{issueNumber}";
                                if (title.Length == 0 || title.Length > 200)
                                    title = (title.Length > 200 ? title[..200] : $"Issue #{issueNumber}");
                                var item = new WorkItem
                                {
                                    ProjectId = projectId,
                                    Title = title,
                                    Body = mapping.Body ? issueBody : "",
                                    Number = last + 1,
                                    Rank = (last + 1).ToString("D12"),
                                    Version = 1
                                };
                                ISet<Guid>? members = null;
                                if (project.Fields.Any(f => !f.Disabled && f.DefaultJson != null && f.Type == "User"))
                                    members = await MemberIds(projectId);
                                foreach (var field in project.Fields.Where(f => !f.Disabled && f.DefaultJson != null))
                                    SetValue(item, field, JsonSerializer.Deserialize<JsonElement>(field.DefaultJson!), members);
                                ApplyLabelMappings(item, project, mapping, labels);
                                db.Items.Add(item);
                                db.IssueMappings.Add(new IssueMapping
                                {
                                    ProjectId = projectId,
                                    Source = key,
                                    ExternalObjectId = objectId,
                                    Repository = repository,
                                    IssueNumber = issueNumber,
                                    WorkItemId = item.Id,
                                    CreatedAt = now,
                                    UpdatedAt = now
                                });
                                outcome = "issue_created";
                                ack = new("created", eventId, storedType, item.Id);
                            }
                        }
                        else
                        {
                            var issueMapping = await db.IssueMappings.SingleOrDefaultAsync(m =>
                                m.ProjectId == projectId && m.Source == key && m.ExternalObjectId == objectId);
                            if (issueMapping == null)
                            {
                                outcome = "issue_unmapped";
                                ack = new("ignored", eventId, storedType, null, null, "issue_not_mapped");
                            }
                            else
                            {
                                var item = await Items(projectId).SingleOrDefaultAsync(i => i.Id == issueMapping.WorkItemId);
                                if (item == null)
                                {
                                    outcome = "item_missing";
                                    ack = new("ignored", eventId, storedType, null, null, "item_missing");
                                }
                                else if (item.IsArchived)
                                {
                                    outcome = "item_archived";
                                    ack = new("ignored", eventId, storedType, item.Id, null, "item_archived");
                                }
                                else
                                {
                                    var changed = false;
                                    if (mapping.Title && issueTitle != null)
                                    {
                                        var title = issueTitle.Trim();
                                        if (title.Length is > 0 and <= 200 && title != item.Title)
                                        {
                                            item.Title = title;
                                            changed = true;
                                        }
                                    }
                                    if (mapping.Body && issueBody != item.Body)
                                    {
                                        item.Body = issueBody;
                                        changed = true;
                                    }
                                    if (ApplyLabelMappings(item, project, mapping, labels)) changed = true;
                                    if (changed)
                                    {
                                        item.Version++;
                                        issueMapping.UpdatedAt = DateTime.UtcNow;
                                        outcome = "issue_updated";
                                        ack = new("updated", eventId, storedType, item.Id);
                                    }
                                    else
                                    {
                                        outcome = "issue_unchanged";
                                        ack = new("unchanged", eventId, storedType, item.Id);
                                    }
                                }
                            }
                        }
                    }
                }
                else if (kind == "run.completed")
                {
                    if (payload.ValueKind != JsonValueKind.Object)
                        throw new Fault("invalid_payload", 400, "payload");
                    Guid? workItemId = null;
                    foreach (var name in new[] { "workItemId", "itemId" })
                    {
                        if (workItemId != null) break;
                        if (payload.TryGetProperty(name, out var idEl) && idEl.ValueKind == JsonValueKind.String &&
                            idEl.TryGetGuid(out var parsed)) workItemId = parsed;
                    }
                    if (workItemId == null) throw new Fault("invalid_payload", 400, "workItemId");
                    var runId = ReadString(payload, "runId", "executionId");
                    if (runId == null && payload.TryGetProperty("runId", out var runNum) &&
                        runNum.ValueKind == JsonValueKind.Number) runId = runNum.GetRawText();
                    if (string.IsNullOrWhiteSpace(runId) || runId.Length > 200)
                        throw new Fault("invalid_payload", 400, "runId");
                    var item = await db.Items.AsNoTracking()
                        .SingleOrDefaultAsync(i => i.Id == workItemId.Value && i.ProjectId == projectId)
                        ?? throw new Fault("item_not_found", 404);
                    var existingRun = await db.ExternalRuns.AsNoTracking().SingleOrDefaultAsync(r =>
                        r.ProjectId == projectId && r.Source == key && r.ExternalRunId == runId);
                    if (existingRun != null)
                    {
                        outcome = "duplicate_run";
                        ack = new("duplicate_run", eventId, storedType, item.Id, runId, "run_already_recorded");
                    }
                    else
                    {
                        var status = ReadString(payload, "status") ?? "unknown";
                        if (status.Length > 50) status = status[..50];
                        var resultJson = payload.TryGetProperty("result", out var resultEl) ? resultEl.GetRawText()
                            : payload.TryGetProperty("output", out var outputEl) ? outputEl.GetRawText() : null;
                        var run = new ExternalRun
                        {
                            ProjectId = projectId,
                            WorkItemId = item.Id,
                            Source = key,
                            ExternalRunId = runId,
                            Status = status,
                            Summary = ReadString(payload, "summary", "message"),
                            ResultJson = resultJson,
                            Reference = ReadString(payload, "reference", "url", "runUrl"),
                            ReceivedAt = DateTime.UtcNow
                        };
                        db.ExternalRuns.Add(run);
                        outcome = "run_recorded";
                        ack = new("recorded", eventId, storedType, item.Id, runId);
                    }
                }

                externalEvent.Outcome = outcome;
                await db.SaveChangesAsync();
                await tx.CommitAsync();
                return ack;
            }
            catch
            {
                try { await tx.RollbackAsync(); } catch (InvalidOperationException) { }
                throw;
            }
            finally
            {
                db.ChangeTracker.Clear();
            }
        }
    }
}

public sealed class WebhookDeliveryWorker(IServiceScopeFactory scopeFactory, ExternalEventOptions options,
    ILogger<WebhookDeliveryWorker> logger) : BackgroundService
{
    readonly HttpClient http = new() { Timeout = TimeSpan.FromMilliseconds(Math.Max(100, options.DeliveryTimeoutMs)) };

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var poll = Math.Max(10, options.PollIntervalMs);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessDueAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception error)
            {
                logger.LogError(error, "external_event_worker_error");
            }
            try { await Task.Delay(poll, stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }

    async Task ProcessDueAsync(CancellationToken cancel)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ProjectsDb>();
        var now = DateTime.UtcNow;
        var due = await db.WebhookDeliveries
            .Where(d => (d.Status == "pending" || d.Status == "retrying") && d.NextAttemptAt <= now)
            .OrderBy(d => d.NextAttemptAt).ThenBy(d => d.CreatedAt).ThenBy(d => d.Id)
            .Take(20).ToListAsync(cancel);
        foreach (var delivery in due)
        {
            if (cancel.IsCancellationRequested) break;
            var endpoint = await db.WebhookEndpoints.AsNoTracking()
                .SingleOrDefaultAsync(e => e.Id == delivery.EndpointId, cancel);
            var attemptNumber = delivery.Attempts + 1;
            var attemptedAt = DateTime.UtcNow;
            int? statusCode = null;
            string? errorText = null;
            string? responseBody = null;
            var success = false;
            if (endpoint == null || !endpoint.Enabled)
            {
                errorText = "endpoint_unavailable";
            }
            else
            {
                try
                {
                    var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                    using var request = new HttpRequestMessage(HttpMethod.Post, endpoint.Url)
                    {
                        Content = new StringContent(delivery.PayloadJson, Encoding.UTF8)
                    };
                    request.Content.Headers.ContentType =
                        new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
                    request.Headers.TryAddWithoutValidation("X-Mingo-Event-Id", delivery.EventId.ToString());
                    request.Headers.TryAddWithoutValidation("X-Mingo-Event-Type", delivery.EventType);
                    request.Headers.TryAddWithoutValidation("X-Mingo-Delivery-Id", delivery.Id.ToString());
                    request.Headers.TryAddWithoutValidation("X-Mingo-Origin", options.InstanceId);
                    request.Headers.TryAddWithoutValidation("X-Mingo-Timestamp", timestamp.ToString());
                    request.Headers.TryAddWithoutValidation("X-Mingo-Signature",
                        WebhookSignature.Sign(endpoint.Secret, timestamp, delivery.PayloadJson));
                    using var response = await http.SendAsync(request, cancel);
                    statusCode = (int)response.StatusCode;
                    var text = await response.Content.ReadAsStringAsync(cancel);
                    responseBody = text.Length > 500 ? text[..500] : text;
                    success = response.IsSuccessStatusCode;
                    if (!success) errorText = $"http_{statusCode}";
                }
                catch (OperationCanceledException) when (cancel.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    errorText = ex.GetType().Name + ": " + ex.Message;
                    if (errorText.Length > 300) errorText = errorText[..300];
                }
            }

            db.WebhookDeliveryAttempts.Add(new WebhookDeliveryAttempt
            {
                DeliveryId = delivery.Id,
                Attempt = attemptNumber,
                StatusCode = statusCode,
                Success = success,
                Error = errorText,
                ResponseBody = responseBody,
                AttemptedAt = attemptedAt
            });
            delivery.Attempts = attemptNumber;
            delivery.UpdatedAt = attemptedAt;
            delivery.LastStatusCode = statusCode;
            delivery.LastError = errorText;
            delivery.LastResponse = responseBody;
            if (success)
            {
                delivery.Status = "delivered";
                delivery.CompletedAt = attemptedAt;
                delivery.NextAttemptAt = attemptedAt;
            }
            else if (endpoint == null || !endpoint.Enabled)
            {
                delivery.Status = "failed";
                delivery.CompletedAt = attemptedAt;
                delivery.NextAttemptAt = attemptedAt;
            }
            else if (attemptNumber >= Math.Max(1, delivery.MaxAttempts))
            {
                delivery.Status = "failed";
                delivery.CompletedAt = attemptedAt;
                delivery.NextAttemptAt = attemptedAt;
            }
            else
            {
                delivery.Status = "retrying";
                var delay = Math.Min(300_000, Math.Max(1, options.RetryBaseDelayMs) * Math.Pow(2, attemptNumber - 1));
                delivery.NextAttemptAt = attemptedAt.AddMilliseconds(delay);
            }
            await db.SaveChangesAsync(cancel);
            logger.LogInformation(
                "external_event_delivery delivery={DeliveryId} endpoint={EndpointId} attempt={Attempt} status={Status} http={StatusCode}",
                delivery.Id, delivery.EndpointId, attemptNumber, delivery.Status, statusCode);
        }
    }

    public override void Dispose()
    {
        http.Dispose();
        base.Dispose();
    }
}
