using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MinGo.Projects.Application;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

var folder = Directory.CreateTempSubdirectory("mingo-p4b-");
var keysDir = Path.Combine(folder.FullName, "keys");
Directory.CreateDirectory(keysDir);
const string InstanceId = "mingo-p4b-test";
var passed = new List<string>();
try
{
    // 2.4 migration on previous-version database and empty database.
    var oldDb = Path.Combine(folder.FullName, "old.db");
    var oldCs = $"Data Source={oldDb};Pooling=false";
    var oldOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(oldCs).Options;
    var legacyProject = Guid.NewGuid();
    var legacyItem = Guid.NewGuid();
    var legacyUser = Guid.NewGuid();
    var legacyField = Guid.NewGuid();
    var legacyChoice = Guid.NewGuid();
    await using (var old = new ProjectsDb(oldOptions))
    {
        await old.GetService<IMigrator>().MigrateAsync("20261221092716_UserEquivalentTokens");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Users (Id, IsAdmin, Username, NormalizedUsername, DisplayName, PasswordHash, PasswordSalt, CreatedAt) VALUES ({legacyUser}, 1, 'legacy', 'legacy', 'Legacy', '', '', {DateTime.UtcNow})");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Projects (Id, Name, Description) VALUES ({legacyProject}, 'Legacy', '')");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO ProjectMembers (ProjectId, UserId, Role, CreatedAt) VALUES ({legacyProject}, {legacyUser}, 'Owner', {DateTime.UtcNow})");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Fields (Id, ProjectId, Key, Name, Type, Position, Disabled, DefaultJson) VALUES ({legacyField}, {legacyProject}, 'status', 'Status', 'SingleSelect', 0, 0, NULL)");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Choice (Id, FieldId, Name, Position) VALUES ({legacyChoice}, {legacyField}, 'Open', 0)");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Items (Id, ProjectId, Number, Title, Body, Rank, IsArchived, Version, CreatedAt) VALUES ({legacyItem}, {legacyProject}, 1, 'Legacy item', 'Body', '000000000001', 0, 1, {DateTime.UtcNow})");
        await old.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO Comments (Id, ProjectId, WorkItemId, AuthorId, Body, CreatedAt) VALUES ({Guid.NewGuid()}, {legacyProject}, {legacyItem}, {legacyUser}, 'Legacy comment', {DateTime.UtcNow})");
    }
    Check(ProjectsHost.RunMigrations([
        "--migrate", "--ConnectionStrings:Projects", oldCs, "--Auth:KeysPath", keysDir
    ]) == 0, "previous-version database migrates via --migrate");
    await using (var upgraded = new ProjectsDb(oldOptions))
    {
        Check(await upgraded.Items.CountAsync() == 1 && await upgraded.Comments.CountAsync() == 1 &&
            await upgraded.ProjectMembers.CountAsync() == 1 && await upgraded.Fields.CountAsync() == 1 &&
            await upgraded.Projects.CountAsync() == 1, "previous-version data preserved by migration");
        Check((await upgraded.Database.GetAppliedMigrationsAsync()).Contains("20261222084449_P4ExternalEvents"),
            "P4ExternalEvents migration applied to previous-version database");
        foreach (var table in new[]
                 {
                     "ExternalIntegrations", "ExternalEvents", "IssueMappings", "ExternalRuns",
                     "WebhookEndpoints", "WebhookDeliveries", "WebhookDeliveryAttempts"
                 })
            Check(await upgraded.Database.SqlQueryRaw<int>(
                "SELECT COUNT(*) AS Value FROM sqlite_master WHERE type = 'table' AND name = {0}", table)
                .SingleAsync() == 1, $"migration creates table {table}");
        Check(await upgraded.Database.SqlQueryRaw<string>(
            "SELECT \"table\" AS Value FROM pragma_foreign_key_check").ToListAsync() is { Count: 0 },
            "upgraded database foreign key check passes");
    }
    var emptyDb = Path.Combine(folder.FullName, "empty.db");
    Check(ProjectsHost.RunMigrations([
        "--migrate", "--ConnectionStrings:Projects", $"Data Source={emptyDb};Pooling=false",
        "--Auth:KeysPath", keysDir
    ]) == 0, "empty database migrates via --migrate");
    await using (var empty = new ProjectsDb(new DbContextOptionsBuilder<ProjectsDb>()
        .UseSqlite($"Data Source={emptyDb};Pooling=false").Options))
    {
        Check((await empty.Database.GetAppliedMigrationsAsync()).Contains("20261222084449_P4ExternalEvents"),
            "empty database includes P4ExternalEvents");
        Check(await empty.Database.SqlQueryRaw<string>(
            "SELECT \"table\" AS Value FROM pragma_foreign_key_check").ToListAsync() is { Count: 0 },
            "empty database foreign key check passes");
    }
    passed.Add("PASS 2.4 old and empty database migrations preserve data, create event tables and pass foreign key checks");

    // Start target receiver for outbound webhook deliveries.
    var received = new ConcurrentQueue<ReceivedWebhook>();
    var hits = new ConcurrentDictionary<string, int>();
    var targetBuilder = WebApplication.CreateBuilder();
    targetBuilder.Logging.ClearProviders();
    targetBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    using var target = targetBuilder.Build();
    target.MapPost("/{kind}", async ctx =>
    {
        var body = await new StreamReader(ctx.Request.Body, Encoding.UTF8).ReadToEndAsync();
        var kind = (string?)ctx.Request.RouteValues["kind"] ?? "";
        var count = hits.AddOrUpdate(kind, 1, (_, old) => old + 1);
        received.Enqueue(new ReceivedWebhook(kind, body,
            ctx.Request.Headers["X-Mingo-Signature"].ToString(),
            ctx.Request.Headers["X-Mingo-Timestamp"].ToString(),
            ctx.Request.Headers["X-Mingo-Origin"].ToString(),
            ctx.Request.Headers["X-Mingo-Event-Id"].ToString(),
            DateTime.UtcNow));
        if (kind == "transient" && count <= 2)
        {
            ctx.Response.StatusCode = 503;
            await ctx.Response.WriteAsync("retry-later");
        }
        else if (kind is "transient" or "ok")
        {
            ctx.Response.StatusCode = 200;
            await ctx.Response.WriteAsync("ok");
        }
        else
        {
            ctx.Response.StatusCode = 500;
            await ctx.Response.WriteAsync("permanent-fail");
        }
    });
    await target.StartAsync();
    var targetRoot = target.Urls.Single();

    var dbFile = Path.Combine(folder.FullName, "p4b.db");
    var cs = $"Data Source={dbFile};Pooling=false";
    var dbOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(cs).Options;
    using var host = Start(cs, keysDir);
    await host.StartAsync();
    var baseUrl = host.Urls.Single();
    await Setup(Client(baseUrl), baseUrl);
    using var owner = Client(baseUrl);
    await Login(owner, baseUrl, "owner", "secret");
    using var anon = Client(baseUrl);
    var ownerUser = await Api(owner, baseUrl, "GET", "/api/v1/auth/me");
    var ownerId = Guid.Parse(ownerUser["id"]!.ToString());

    var project = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "External Events", statuses = new[] { "Todo", "Dev", "Done" } }, 201);
    var projectId = Guid.Parse(project["id"]!.ToString());
    var statusFieldId = Guid.Parse(project["fields"]![0]!["id"]!.ToString());
    var statusDefault = Guid.Parse(project["fields"]![0]!["choices"]![0]!["id"]!.ToString());
    var priority = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "priority", name = "Priority", type = "SingleSelect", choices = new[] { "Low", "Urgent" } });
    var priorityFieldId = Guid.Parse(priority["id"]!.ToString());
    var urgentChoiceId = Guid.Parse(priority["choices"]![1]!["id"]!.ToString());
    var notes = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/fields/",
        new { key = "notes", name = "Notes", type = "Text" });
    var notesFieldId = Guid.Parse(notes["id"]!.ToString());
    var editorUser = await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "editor", displayName = "Editor", password = "secret" }, 201);
    var viewerUser = await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "viewer", displayName = "Viewer", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", "/api/v1/users",
        new { username = "outsider", displayName = "Outsider", password = "secret" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "editor", role = "Editor" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{projectId}/members",
        new { username = "viewer", role = "Viewer" }, 201);
    using var editor = Client(baseUrl);
    await Login(editor, baseUrl, "editor", "secret");
    using var viewer = Client(baseUrl);
    await Login(viewer, baseUrl, "viewer", "secret");
    using var outsider = Client(baseUrl);
    await Login(outsider, baseUrl, "outsider", "secret");

    // 1.2 GitHub integration explicit mapping and permission checks.
    await Api(editor, baseUrl, "PUT", $"/api/v1/projects/{projectId}/integrations/github",
        new { secret = "nope", mapping = new { } }, 403);
    var badMapping = await Raw(owner, baseUrl + $"/api/v1/projects/{projectId}/integrations/github", HttpMethod.Put,
        JsonSerializer.Serialize(new
        {
            secret = "secret",
            mapping = new
            {
                title = true, body = false,
                labels = new[] { new { label = "urgent", fieldId = notesFieldId, choiceId = urgentChoiceId } }
            }
        }), []);
    Check(badMapping.Status == 400 && badMapping.Text.Contains("invalid_mapping"), "mapping requires select fields with valid choice");
    var integration = await Api(owner, baseUrl, "PUT", $"/api/v1/projects/{projectId}/integrations/github", new
    {
        secret = "github-secret",
        mapping = new
        {
            title = true, body = false,
            labels = new[] { new { label = "urgent", fieldId = priorityFieldId, choiceId = urgentChoiceId } }
        }
    });
    Check(integration["secret"]!.ToString() == "github-secret" &&
        integration["webhookPath"]!.ToString() == $"/api/v1/webhooks/{projectId}/github" &&
        integration["mapping"]!["title"]!.GetValue<bool>() &&
        !integration["mapping"]!["body"]!.GetValue<bool>() &&
        integration["mapping"]!["labels"]!.AsArray().Count == 1, "GitHub mapping saved explicitly");
    var integrationList = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/integrations");
    Check(integrationList.AsArray().Count == 1 && integrationList[0]!["source"]!.ToString() == "github",
        "integration list returns configured source");
    Check((await Raw(editor, baseUrl + $"/api/v1/projects/{projectId}/integrations", HttpMethod.Get, null, [])).Status == 403,
        "Editor cannot read integration secrets");
    Check((await Raw(viewer, baseUrl + $"/api/v1/projects/{projectId}/integrations/github", HttpMethod.Put,
        JsonSerializer.Serialize(new { secret = "x" }), [])).Status == 403, "Viewer cannot configure integrations");
    Check((await Raw(outsider, baseUrl + $"/api/v1/webhooks/{projectId}/unknown", HttpMethod.Post,
        "{}", [])).Status == 404, "webhook for unconfigured source is not found");

    // 2.1 invalid signature, stale timestamp and self-loop have no business side effects.
    var badEvent = JsonSerializer.Serialize(new
    {
        eventId = "evt-bad", type = "issue.created",
        payload = new
        {
            repository = new { full_name = "acme/tasks" },
            issue = new { id = 9000, number = 1, title = "Bad", body = "bad", labels = Array.Empty<object>() }
        }
    });
    var badSig = await SendWebhook(anon, baseUrl, projectId, "github", "wrong-secret", badEvent);
    Check(badSig.Status == 401 && badSig.Text.Contains("invalid_signature"), "wrong signature rejected");
    var staleSig = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", badEvent,
        timestamp: DateTimeOffset.UtcNow.ToUnixTimeSeconds() - 1000);
    Check(staleSig.Status == 401 && staleSig.Text.Contains("invalid_timestamp"), "stale timestamp rejected");
    var loopBody = JsonSerializer.Serialize(new
    {
        eventId = "evt-loop", type = "issue.created", origin = InstanceId, chain = new[] { InstanceId },
        payload = new { issue = new { id = 9002, number = 2, title = "Loop" } }
    });
    var loopSig = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", loopBody);
    Check(loopSig.Status == 400 && loopSig.Text.Contains("self_loop"), "self loop event rejected");
    await using (var noSideEffects = new ProjectsDb(dbOptions))
    {
        Check(await noSideEffects.Items.CountAsync() == 0 && await noSideEffects.ExternalEvents.CountAsync() == 0 &&
            await noSideEffects.IssueMappings.CountAsync() == 0 && await noSideEffects.ExternalRuns.CountAsync() == 0,
            "invalid webhook requests create no event, item, mapping or run");
    }
    passed.Add("PASS 1.1 failed signature, stale timestamp and self-loop are rejected with no business side effects");

    // 1.2/2.2 duplicate create delivery and mapped-only updates.
    var createBody = JsonSerializer.Serialize(new
    {
        eventId = "evt-create-1", type = "issue.created",
        payload = new
        {
            repository = new { full_name = "acme/tasks" },
            issue = new
            {
                id = 9001, number = 42, title = "Issue One", body = "raw body",
                labels = new[] { new { name = "urgent" } }
            }
        }
    });
    var created = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", createBody);
    Check(created.Status == 200 && created.Text.Contains("\"status\":\"created\""), $"create webhook accepted: {created.Text}");
    var createdAck = JsonNode.Parse(created.Text)!;
    var itemId = Guid.Parse(createdAck["workItemId"]!.ToString());
    var itemsAfterCreate = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    Check(itemsAfterCreate.AsArray().Count == 1, "create event creates one work item");
    var createdItem = itemsAfterCreate[0]!;
    Check(createdItem["title"]!.ToString() == "Issue One" &&
        createdItem["body"]!.ToString() == "" &&
        FieldValue(createdItem, statusFieldId) == statusDefault.ToString() &&
        FieldValue(createdItem, priorityFieldId) == urgentChoiceId.ToString() &&
        FieldValue(createdItem, notesFieldId) == null, "created item applies explicit title and label mapping only");
    var versionAfterCreate = createdItem["version"]!.GetValue<long>();

    // Replaying the same event ID is a delivery replay, not an object update.
    var replay = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", createBody);
    Check(replay.Status == 200 && replay.Text.Contains("\"status\":\"duplicate\""), "same event ID is duplicate delivery");
    var listAfterReplay = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    Check(listAfterReplay.AsArray().Count == 1 &&
        listAfterReplay[0]!["version"]!.GetValue<long>() == versionAfterCreate, "duplicate delivery has no side effects");

    // Set an unrelated field to prove later updates only touch mapped fields.
    var noted = await Api(owner, baseUrl, "PUT", $"/api/v1/projects/{projectId}/items/{itemId}/fields/{notesFieldId}",
        new { value = "keep me" }, version: (int)versionAfterCreate);
    Check(FieldValue(noted, notesFieldId) == "keep me", "unmapped field set before update");
    var versionBeforeUpdate = noted["version"]!.GetValue<long>();
    var updateBody = JsonSerializer.Serialize(new
    {
        eventId = "evt-update-1", type = "issue.updated",
        payload = new
        {
            repository = new { full_name = "acme/tasks" },
            issue = new
            {
                id = 9001, number = 42, title = "Issue One Updated", body = "edited body",
                labels = new[] { new { name = "urgent" }, new { name = "other" } }
            }
        }
    });
    var updated = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", updateBody);
    Check(updated.Status == 200 && updated.Text.Contains("\"status\":\"updated\""), $"update webhook accepted: {updated.Text}");
    var itemAfterUpdate = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}");
    Check(itemAfterUpdate["title"]!.ToString() == "Issue One Updated" &&
        itemAfterUpdate["body"]!.ToString() == "" &&
        FieldValue(itemAfterUpdate, notesFieldId) == "keep me" &&
        FieldValue(itemAfterUpdate, priorityFieldId) == urgentChoiceId.ToString() &&
        itemAfterUpdate["version"]!.GetValue<long>() == versionBeforeUpdate + 1,
        "update changes only mapped fields and increments version once");
    var allItems = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    Check(allItems.AsArray().Count == 1, "issue update never creates another work item");
    await using (var mappingCheck = new ProjectsDb(dbOptions))
    {
        Check(await mappingCheck.IssueMappings.CountAsync() == 1 &&
            await mappingCheck.ExternalEvents.CountAsync() == 2, "single issue mapping and two stored events after replay");
        var storedMapping = await mappingCheck.IssueMappings.AsNoTracking().SingleAsync();
        Check(storedMapping.WorkItemId == itemId && storedMapping.ExternalObjectId == "9001" &&
            storedMapping.Repository == "acme/tasks" && storedMapping.IssueNumber == 42, "external object mapping stored");
    }

    // GitHub standard body signature and delivery header also work.
    var ghBody = JsonSerializer.Serialize(new
    {
        action = "edited",
        repository = new { full_name = "acme/tasks" },
        issue = new { id = 9001, number = 42, title = "Issue One GitHub", body = "ignored", labels = Array.Empty<object>() }
    });
    var ghTimestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    var ghResponse = await Raw(anon, baseUrl + $"/api/v1/webhooks/{projectId}/github", HttpMethod.Post, ghBody, [
        ("X-Mingo-Timestamp", ghTimestamp.ToString()),
        ("X-Hub-Signature-256", WebhookSignature.SignBody("github-secret", ghBody)),
        ("X-GitHub-Event", "issues"),
        ("X-GitHub-Delivery", "gh-delivery-1")
    ]);
    Check(ghResponse.Status == 200 && ghResponse.Text.Contains("\"status\":\"updated\""), "GitHub signature/header event accepted");
    var itemAfterGitHub = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}");
    Check(itemAfterGitHub["title"]!.ToString() == "Issue One GitHub" &&
        itemAfterGitHub["body"]!.ToString() == "" &&
        FieldValue(itemAfterGitHub, notesFieldId) == "keep me" &&
        FieldValue(itemAfterGitHub, priorityFieldId) == null,
        "label removal clears only mapped choice and leaves unmapped fields untouched");
    var duplicateCreate = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", createBody.Replace("evt-create-1", "evt-create-1b"));
    Check(duplicateCreate.Status == 200 && duplicateCreate.Text.Contains("issue_already_mapped"),
        "different event ID for existing issue object does not create duplicate item");
    var unknownUpdate = await SendWebhook(anon, baseUrl, projectId, "github", "github-secret", updateBody.Replace("9001", "9999").Replace("evt-update-1", "evt-unknown"));
    Check(unknownUpdate.Status == 200 && unknownUpdate.Text.Contains("issue_not_mapped"),
        "update for unmapped issue is ignored without side effects");
    var afterExtra = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items");
    Check(afterExtra.AsArray().Count == 1, "duplicate create and unmapped update keep single item");
    passed.Add("PASS 1.2/2.2 GitHub explicit mapping, event replay dedupe, single linked item and mapped-only updates");

    // 1.3 external runs, one failed and one succeeded, without changing business status.
    var execution = await Api(owner, baseUrl, "PUT", $"/api/v1/projects/{projectId}/integrations/execution", new
    {
        secret = "exec-secret"
    });
    Check(execution["webhookPath"]!.ToString() == $"/api/v1/webhooks/{projectId}/execution", "execution integration configured");
    var beforeRun = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}");
    var runFailed = await SendWebhook(anon, baseUrl, projectId, "execution", "exec-secret", JsonSerializer.Serialize(new
    {
        eventId = "run-event-1", type = "run.completed",
        payload = new
        {
            workItemId = itemId, runId = "run-101", status = "failed", summary = "unit tests failed",
            result = new { exitCode = 1, stage = "unit" }, reference = "https://ci.example/runs/101"
        }
    }));
    Check(runFailed.Status == 200 && runFailed.Text.Contains("\"status\":\"recorded\""), "failed run recorded");
    var runSuccess = await SendWebhook(anon, baseUrl, projectId, "execution", "exec-secret", JsonSerializer.Serialize(new
    {
        eventId = "run-event-2", type = "run.completed",
        payload = new
        {
            workItemId = itemId, runId = "run-102", status = "succeeded", summary = "all checks passed",
            result = new { exitCode = 0, stage = "unit" }, reference = "https://ci.example/runs/102"
        }
    }));
    Check(runSuccess.Status == 200 && runSuccess.Text.Contains("\"status\":\"recorded\""), "succeeded run recorded");
    var runDuplicate = await SendWebhook(anon, baseUrl, projectId, "execution", "exec-secret", JsonSerializer.Serialize(new
    {
        eventId = "run-event-1",
        type = "run.completed",
        payload = new { workItemId = itemId, runId = "run-101", status = "failed" }
    }));
    Check(runDuplicate.Status == 200 && runDuplicate.Text.Contains("\"status\":\"duplicate\""), "duplicate run event ignored");
    var runs = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}/runs");
    var runList = runs.AsArray();
    Check(runList.Count == 2 &&
        runList.Any(r => r!["externalRunId"]!.ToString() == "run-101" &&
            r["status"]!.ToString() == "failed" &&
            r["reference"]!.ToString() == "https://ci.example/runs/101" &&
            r["result"]!["exitCode"]!.GetValue<int>() == 1) &&
        runList.Any(r => r!["externalRunId"]!.ToString() == "run-102" &&
            r["status"]!.ToString() == "succeeded" &&
            r["reference"]!.ToString() == "https://ci.example/runs/102" &&
            r["result"]!["exitCode"]!.GetValue<int>() == 0),
        "both run references and results are visible");
    var projectRuns = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/runs");
    Check(projectRuns.AsArray().Count == 2, "project runs list includes both references");
    var viewerRuns = await Api(viewer, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}/runs");
    Check(viewerRuns.AsArray().Count == 2, "Viewer can view external runs");
    Check((await Raw(outsider, baseUrl + $"/api/v1/projects/{projectId}/items/{itemId}/runs", HttpMethod.Get, null, [])).Status == 404,
        "outsider cannot view runs");
    var afterRun = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{projectId}/items/{itemId}");
    Check(FieldValue(afterRun, statusFieldId) == statusDefault.ToString() &&
        afterRun["version"]!.GetValue<long>() == beforeRun["version"]!.GetValue<long>() &&
        FieldValue(afterRun, notesFieldId) == "keep me",
        "external runs never change work item status or values");
    await Api(editor, baseUrl, "GET", $"/api/v1/projects/{projectId}/runs");
    passed.Add("PASS 1.3/2.3 multiple external runs with references/results recorded and business status unchanged");

    // 1.1 outbound signed delivery with retry/backoff and final failure record.
    var deliveryProject = await Api(owner, baseUrl, "POST", "/api/v1/projects",
        new { name = "Webhook Delivery", statuses = new[] { "Todo", "Done" } }, 201);
    var deliveryProjectId = Guid.Parse(deliveryProject["id"]!.ToString());
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/members",
        new { username = "editor", role = "Editor" }, 201);
    await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/members",
        new { username = "viewer", role = "Viewer" }, 201);
    var transientEndpoint = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints", new
    {
        name = "Transient", url = $"{targetRoot}/transient", secret = "target-secret"
    }, 201);
    var failEndpoint = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints", new
    {
        name = "Fail", url = $"{targetRoot}/fail", secret = "target-secret"
    }, 201);
    Check(transientEndpoint["secret"]!.ToString() == "target-secret" &&
        transientEndpoint["enabled"]!.GetValue<bool>(), "webhook endpoint create returns config");
    var endpoints = await Api(owner, baseUrl, "GET", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints");
    Check(endpoints.AsArray().Count == 2, "webhook endpoints listed");
    Check((await Raw(editor, baseUrl + $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints", HttpMethod.Get, null, [])).Status == 403,
        "Editor cannot manage webhook endpoints");
    var generated = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints", new
    {
        name = "Temporary", url = $"{targetRoot}/ok"
    }, 201);
    Check(generated["secret"]!.ToString()!.StartsWith("whsec_", StringComparison.Ordinal), "endpoint secret generated when omitted");
    var patchedEndpoint = await Api(owner, baseUrl, "PATCH", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints/{generated["id"]}", new
    {
        name = "Temporary Renamed", enabled = false
    });
    Check(patchedEndpoint["name"]!.ToString() == "Temporary Renamed" && !patchedEndpoint["enabled"]!.GetValue<bool>(),
        "webhook endpoint patch updates fields");
    await Api(owner, baseUrl, "DELETE", $"/api/v1/projects/{deliveryProjectId}/webhook-endpoints/{generated["id"]}", status: 204);

    var deliveryItem = await Api(owner, baseUrl, "POST", $"/api/v1/projects/{deliveryProjectId}/items",
        new { title = "Trigger delivery" }, 201);
    var settlement = await WaitForAsync(async () =>
    {
        await using var check = new ProjectsDb(dbOptions);
        var rows = await check.WebhookDeliveries.AsNoTracking()
            .Where(d => d.ProjectId == deliveryProjectId).ToListAsync();
        return rows.Count == 2 && rows.All(d => d.Status is "delivered" or "failed") ? rows : null;
    }, "outbound deliveries settle");
    var transientDelivery = settlement.Single(d => d.EndpointId == Guid.Parse(transientEndpoint["id"]!.ToString()));
    var failDelivery = settlement.Single(d => d.EndpointId == Guid.Parse(failEndpoint["id"]!.ToString()));
    Check(transientDelivery.Status == "delivered" && transientDelivery.Attempts == 3 &&
        transientDelivery.LastStatusCode == 200 && transientDelivery.CompletedAt != null,
        "transient failure retried by backoff and finally delivered");
    Check(failDelivery.Status == "failed" && failDelivery.Attempts == 3 &&
        failDelivery.LastStatusCode == 500 && failDelivery.LastError != null &&
        failDelivery.CompletedAt != null, "permanent failure recorded with final result");
    await using (var deliveryCheck = new ProjectsDb(dbOptions))
    {
        var transientAttempts = await deliveryCheck.WebhookDeliveryAttempts.AsNoTracking()
            .Where(a => a.DeliveryId == transientDelivery.Id).OrderBy(a => a.Attempt).ToListAsync();
        Check(transientAttempts.Count == 3 &&
            transientAttempts[0].StatusCode == 503 && transientAttempts[1].StatusCode == 503 &&
            transientAttempts[2].StatusCode == 200 && transientAttempts[2].Success,
            "attempt history records transient 503 responses and final 200");
        var gap1 = (transientAttempts[1].AttemptedAt - transientAttempts[0].AttemptedAt).TotalMilliseconds;
        var gap2 = (transientAttempts[2].AttemptedAt - transientAttempts[1].AttemptedAt).TotalMilliseconds;
        Check(gap1 >= 50 && gap2 >= 100, $"retry delays increase by backoff (gaps {gap1:F0}ms, {gap2:F0}ms)");
        var failAttempts = await deliveryCheck.WebhookDeliveryAttempts.AsNoTracking()
            .Where(a => a.DeliveryId == failDelivery.Id).OrderBy(a => a.Attempt).ToListAsync();
        Check(failAttempts.Count == 3 && failAttempts.All(a => a.StatusCode == 500 && !a.Success),
            "failed delivery records every attempt");
    }
    var receivedList = received.ToArray();
    var transientHits = receivedList.Where(r => r.Kind == "transient").ToArray();
    var failHits = receivedList.Where(r => r.Kind == "fail").ToArray();
    Check(transientHits.Length == 3 && failHits.Length == 3, "target received retry attempts");
    foreach (var hit in receivedList)
    {
        var expected = WebhookSignature.Sign("target-secret", long.Parse(hit.Timestamp), hit.Body);
        Check(hit.Signature == expected && hit.Origin == InstanceId && hit.EventId == transientDelivery.EventId.ToString() &&
            JsonNode.Parse(hit.Body)!["type"]!.ToString() == "item.changed",
            "outbound request is signed with timestamp and carries event identity without secrets");
    }
    var deliveriesDto = await Api(viewer, baseUrl, "GET", $"/api/v1/projects/{deliveryProjectId}/webhook-deliveries");
    var deliveryRows = deliveriesDto.AsArray();
    Check(deliveryRows.Count == 2 &&
        deliveryRows.Any(d => d!["status"]!.ToString() == "delivered" && d["attemptCount"]!.GetValue<int>() == 3 &&
            d["attemptHistory"]!.AsArray().Count == 3) &&
        deliveryRows.Any(d => d!["status"]!.ToString() == "failed" && d["lastStatusCode"]!.GetValue<int>() == 500),
        "delivery API exposes final states and attempt histories");
    var retryOnDelivered = await Raw(owner, baseUrl + $"/api/v1/projects/{deliveryProjectId}/webhook-deliveries/{transientDelivery.Id}/retry",
        HttpMethod.Post, null, []);
    Check(retryOnDelivered.Status == 409 && retryOnDelivered.Text.Contains("delivery_not_failed"),
        "only failed deliveries can be retried manually");
    var failedDto = deliveryRows.Single(d => d!["id"]!.ToString() == failDelivery.Id.ToString())!;
    var retried = await Api(owner, baseUrl, "POST",
        $"/api/v1/projects/{deliveryProjectId}/webhook-deliveries/{failDelivery.Id}/retry");
    Check(failedDto["status"]!.ToString() == "failed" && retried["status"]!.ToString() == "pending",
        "failed delivery can be queued for manual retry");
    var resettled = await WaitForAsync(async () =>
    {
        await using var check = new ProjectsDb(dbOptions);
        var row = await check.WebhookDeliveries.AsNoTracking().SingleAsync(d => d.Id == failDelivery.Id);
        return row.Status == "failed" && row.Attempts == 3 ? row : null;
    }, "manual retry settles again");
    Check(resettled.Attempts == 3, "manual retry respects max attempts");
    passed.Add("PASS 1.1/2.1 signed outbound delivery retries transient failures with backoff and records final failures");

    // 2.4 backup and restore rehearsal keeps event, run and integration state.
    var backupPath = Path.Combine(folder.FullName, "backup", "p4b-before-later.db");
    Check(ProjectsHost.RunDatabaseTool(["--backup", dbFile, backupPath]) == 0, "backup tool succeeds");
    var postBackupRun = await SendWebhook(anon, baseUrl, projectId, "execution", "exec-secret", JsonSerializer.Serialize(new
    {
        eventId = "run-event-post-backup", type = "run.completed",
        payload = new { workItemId = itemId, runId = "run-999", status = "succeeded", reference = "https://ci.example/runs/999" }
    }));
    Check(postBackupRun.Status == 200, "post-backup run recorded in live database");
    await host.StopAsync();
    await target.StopAsync();
    var restoredDb = Path.Combine(folder.FullName, "restored", "projects.db");
    Check(ProjectsHost.RunDatabaseTool(["--restore", backupPath, restoredDb]) == 0, "restore tool succeeds");
    await using (var restoredCheck = new ProjectsDb(new DbContextOptionsBuilder<ProjectsDb>()
        .UseSqlite($"Data Source={restoredDb};Pooling=false").Options))
    {
        Check((await restoredCheck.Database.SqlQueryRaw<string>("PRAGMA integrity_check").ToListAsync()).Single() == "ok" &&
            await restoredCheck.Database.SqlQueryRaw<string>(
                "SELECT \"table\" AS Value FROM pragma_foreign_key_check").ToListAsync() is { Count: 0 },
            "restored database integrity and foreign keys pass");
        Check(await restoredCheck.ExternalEvents.CountAsync() == 7 &&
            await restoredCheck.ExternalRuns.CountAsync() == 2 &&
            await restoredCheck.IssueMappings.CountAsync() == 1 &&
            await restoredCheck.ExternalIntegrations.CountAsync() == 2 &&
            await restoredCheck.WebhookEndpoints.CountAsync() == 2 &&
            await restoredCheck.WebhookDeliveries.CountAsync() == 2 &&
            await restoredCheck.WebhookDeliveryAttempts.CountAsync() == 9,
            "restored database keeps event, run, mapping, integration and delivery records");
    }
    await using (var restoredHost = Start($"Data Source={restoredDb};Pooling=false", keysDir))
    {
        await restoredHost.StartAsync();
        var restoredRoot = restoredHost.Urls.Single();
        using var restoredOwner = Client(restoredRoot);
        await Login(restoredOwner, restoredRoot, "owner", "secret");
        var restoredRuns = await Api(restoredOwner, restoredRoot, "GET", $"/api/v1/projects/{projectId}/items/{itemId}/runs");
        Check(restoredRuns.AsArray().Count == 2 &&
            restoredRuns.AsArray().All(r => r!["externalRunId"]!.ToString() != "run-999") &&
            restoredRuns.AsArray().Any(r => r!["externalRunId"]!.ToString() == "run-101"),
            "restore returns pre-backup runs only");
        var restoredEvents = await Api(restoredOwner, restoredRoot, "GET", $"/api/v1/projects/{projectId}/external-events");
        Check(restoredEvents.AsArray().Count == 7 &&
            restoredEvents.AsArray().Any(e => e!["externalEventId"]!.ToString() == "evt-create-1" &&
                e["sourceChain"] != null && e["outcome"]!.ToString() == "issue_created"),
            "restored events include source chain and outcome");
        var restoredItem = await Api(restoredOwner, restoredRoot, "GET", $"/api/v1/projects/{projectId}/items/{itemId}");
        Check(restoredItem["title"]!.ToString() == "Issue One GitHub" &&
            FieldValue(restoredItem, notesFieldId) == "keep me", "restored mapped work item state intact");
        var restoredDeliveries = await Api(restoredOwner, restoredRoot, "GET",
            $"/api/v1/projects/{deliveryProjectId}/webhook-deliveries");
        Check(restoredDeliveries.AsArray().Count == 2, "restored deliveries available through API");
        await restoredHost.StopAsync();
    }
    passed.Add("PASS 2.4 backup/restore preserves external events, runs, mappings, integrations and delivery history");
}
catch (Exception error)
{
    Console.Error.WriteLine("FAIL " + error);
    throw;
}
finally
{
    foreach (var line in passed) Console.WriteLine(line);
    try { folder.Delete(true); } catch { }
}
Console.WriteLine($"PASS 4B External events verification complete ({passed.Count} groups)");

static async Task<JsonNode> Api(HttpClient http, string root, string method, string path, object? body = null,
    int expected = 200, int? version = null, int status = 0)
{
    var actualExpected = status != 0 ? status : expected;
    using var request = new HttpRequestMessage(new HttpMethod(method), root + path);
    if (body != null) request.Content = JsonContent.Create(body);
    if (version != null) request.Headers.Add("If-Match", $"\"{version}\"");
    using var response = await http.SendAsync(request);
    var text = await response.Content.ReadAsStringAsync();
    Check((int)response.StatusCode == actualExpected,
        $"{method} {path}: expected {actualExpected}, got {(int)response.StatusCode} {text[..Math.Min(text.Length, 1000)]}");
    return string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text)!;
}

static async Task<(int Status, string Text)> Raw(HttpClient http, string url, HttpMethod method, string? body,
    (string Name, string Value)[] headers)
{
    using var request = new HttpRequestMessage(method, url);
    if (body != null) request.Content = new StringContent(body, Encoding.UTF8, "application/json");
    foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
    using var response = await http.SendAsync(request);
    return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
}

static async Task<(int Status, string Text)> SendWebhook(HttpClient http, string root, Guid projectId, string source,
    string secret, string body, long? timestamp = null, string? signature = null)
{
    var ts = timestamp ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    var sig = signature ?? WebhookSignature.Sign(secret, ts, body);
    using var request = new HttpRequestMessage(HttpMethod.Post, $"{root}/api/v1/webhooks/{projectId}/{source}")
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json")
    };
    request.Headers.TryAddWithoutValidation("X-Mingo-Timestamp", ts.ToString());
    request.Headers.TryAddWithoutValidation("X-Mingo-Signature", sig);
    using var response = await http.SendAsync(request);
    return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
}

static string? FieldValue(JsonNode item, Guid fieldId) =>
    item["values"]!.AsArray().SingleOrDefault(v => v!["fieldId"]!.ToString() == fieldId.ToString())?["value"]?.ToString();

static WebApplication Start(string cs, string keysDir)
{
    var args = new List<string>
    {
        "--environment", "Development", "--urls", "http://127.0.0.1:0",
        "--ConnectionStrings:Projects", cs, "--Auth:KeysPath", keysDir,
        "--Logging:LogLevel:Default", "Warning",
        "--ExternalEvents:InstanceId", "mingo-p4b-test",
        "--ExternalEvents:PollIntervalMs", "30",
        "--ExternalEvents:RetryBaseDelayMs", "80",
        "--ExternalEvents:MaxAttempts", "3",
        "--ExternalEvents:DeliveryTimeoutMs", "1500",
        "--ExternalEvents:TimestampWindowSeconds", "300"
    };
    return ProjectsHost.Build(args.ToArray());
}

static HttpClient Client(string root) =>
    new(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new Uri(root + "/") };

static async Task Setup(HttpClient http, string root)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/setup",
        new { username = "owner", displayName = "Owner", password = "secret" });
    var text = await response.Content.ReadAsStringAsync();
    Check(response.StatusCode == HttpStatusCode.Created, $"setup failed: {response.StatusCode} {text}");
}

static async Task Login(HttpClient http, string root, string username, string password)
{
    using var response = await http.PostAsJsonAsync(root + "/api/v1/auth/login", new { username, password });
    Check(response.IsSuccessStatusCode, $"login failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
}

static async Task<T> WaitForAsync<T>(Func<Task<T?>> probe, string message, int timeoutMs = 15000) where T : class
{
    var started = DateTime.UtcNow;
    while ((DateTime.UtcNow - started).TotalMilliseconds < timeoutMs)
    {
        var value = await probe();
        if (value != null) return value;
        await Task.Delay(40);
    }
    throw new Exception($"Timed out: {message}");
}

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

record ReceivedWebhook(string Kind, string Body, string Signature, string Timestamp, string Origin, string EventId,
    DateTime At);
