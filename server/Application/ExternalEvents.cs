using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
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
