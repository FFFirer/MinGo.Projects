using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.FileProviders;
using MinGo.Projects.Application;
using MinGo.Projects.Infrastructure;
using MinGo.Projects.Mcp;
using Vite.AspNetCore;

if (args.Contains("--backup") || args.Contains("--restore"))
{
    Environment.ExitCode = ProjectsHost.RunDatabaseTool(args);
    return;
}
if (args.Contains("--migrate"))
{
    Environment.ExitCode = ProjectsHost.RunMigrations(args);
    return;
}
var app = ProjectsHost.Build(args);
app.Run();

public static class ProjectsHost
{
    const string Scheme = "Cookies";

    static bool PublicApi(PathString path) =>
        path.StartsWithSegments("/api/auth/status") ||
        path.StartsWithSegments("/api/auth/login") ||
        path.StartsWithSegments("/api/auth/setup") ||
        path.StartsWithSegments("/api/auth/logout") ||
        path.StartsWithSegments("/api/webhooks");

    public static WebApplication Build(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        var keysPath = builder.Configuration["Auth:KeysPath"];
        if (!string.IsNullOrWhiteSpace(keysPath))
        {
            Directory.CreateDirectory(keysPath);
            builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(keysPath));
        }
        builder.Services.AddDbContext<ProjectsDb>(o =>
            o.UseSqlite(builder.Configuration.GetConnectionString("Projects") ?? "Data Source=projects.db"));
        builder.Services.AddScoped<CurrentUser>();
        builder.Services.AddSingleton<ProjectEventBus>();
        var externalEvents = new ExternalEventOptions();
        builder.Configuration.GetSection("ExternalEvents").Bind(externalEvents);
        builder.Services.AddSingleton(externalEvents);
        builder.Services.AddHostedService<WebhookDeliveryWorker>();
        builder.Services.AddScoped<ProjectAccess>();
        builder.Services.AddScoped<ProjectService>();
        builder.Services.AddScoped<IdentityService>();
        builder.Services.AddScoped<FieldService>();
        builder.Services.AddScoped<ItemService>();
        builder.Services.AddScoped<QueryService>();
        builder.Services.AddScoped<IntegrationService>();
        builder.Services.AddScoped<ToolRequestContext>();
        builder.Services.AddScoped<ToolTokenAuthenticator>();
        builder.Services.AddScoped<MinGo.Projects.Mcp.ToolAuditWriter>();
        builder.Services.AddScoped<MinGo.Projects.Mcp.ToolContract>();
        builder.Services.AddOpenApi();
        builder.Services.AddHealthChecks().AddCheck<ProjectsHealthCheck>("database");
        builder.Services.AddAuthentication(Scheme).AddCookie(Scheme, o =>
        {
            o.Cookie.Name = "mingo_session";
            o.Cookie.HttpOnly = true;
            o.Cookie.SameSite = SameSiteMode.Lax;
            o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            o.ExpireTimeSpan = TimeSpan.FromDays(14);
            o.SlidingExpiration = true;
            o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
        });
        builder.Services.AddAuthorization();
        if (builder.Environment.IsDevelopment())
            builder.Services.AddViteServices();

        var app = builder.Build();

        if (app.Environment.IsDevelopment())
        {
            using var scope = app.Services.CreateScope();
            scope.ServiceProvider.GetRequiredService<ProjectsDb>().Database.Migrate();
            scope.ServiceProvider.GetRequiredService<QueryService>().EnsureDefaultViews().GetAwaiter().GetResult();
            app.MapOpenApi();
            app.UseViteDevelopmentServer(false);
            // Resolving the status triggers AutoRun before the first HTTP request.
            _ = app.Services.GetRequiredService<IViteDevServerStatus>();
        }

        app.Use(async (context, next) =>
        {
            try { await next(); }
            catch (Fault error)
            {
                context.Response.StatusCode = error.Status;
                if (error.Detail == null)
                    await context.Response.WriteAsJsonAsync(new { code = error.Code, path = error.Path });
                else
                    await context.Response.WriteAsJsonAsync(new { code = error.Code, path = error.Path, detail = error.Detail });
            }
        });

        var webRoot = app.Configuration["WebRoot"];
        if (string.IsNullOrWhiteSpace(webRoot)) webRoot = app.Environment.WebRootPath;
        if (string.IsNullOrWhiteSpace(webRoot)) webRoot = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
        var hasStatic = Directory.Exists(webRoot) && File.Exists(Path.Combine(webRoot, "index.html"));
        if (hasStatic)
        {
            var provider = new PhysicalFileProvider(webRoot);
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = provider });
            app.UseStaticFiles(new StaticFileOptions { FileProvider = provider });
        }

        app.UseAuthentication();
        app.Use(async (context, next) =>
        {
            var current = context.RequestServices.GetRequiredService<CurrentUser>();
            var isMcp = context.Request.Path.StartsWithSegments("/mcp");
            var isApi = context.Request.Path.StartsWithSegments("/api");
            if (isApi && context.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                context.Response.StatusCode = 401;
                await context.Response.WriteAsJsonAsync(new { code = "token_not_allowed", path = (string?)null });
                return;
            }
            // MCP requests authenticate exclusively with a tool token inside /mcp; never map a cookie session there.
            if (!isMcp && context.User.Identity?.IsAuthenticated == true)
            {
                if (Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
                    current.UserId = userId;
                current.Username = context.User.FindFirstValue(ClaimTypes.Name);
                current.DisplayName = context.User.FindFirstValue("display_name");
            }
            if (isApi && !PublicApi(context.Request.Path))
            {
                if (current.UserId == null)
                {
                    context.Response.StatusCode = 401;
                    await context.Response.WriteAsJsonAsync(new { code = "unauthorized", path = (string?)null });
                    return;
                }
                if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) &&
                    context.Request.Headers.Origin is [var origin] && !string.IsNullOrEmpty(origin))
                {
                    var expected = $"{context.Request.Scheme}://{context.Request.Host}";
                    if (!string.Equals(origin, expected, StringComparison.OrdinalIgnoreCase))
                    {
                        context.Response.StatusCode = 403;
                        await context.Response.WriteAsJsonAsync(new { code = "invalid_origin", path = (string?)null });
                        return;
                    }
                }
            }
            await next();
        });

        var auth = app.MapGroup("/api/auth");
        auth.MapGet("/status", (IdentityService w) => w.AuthStatus());
        auth.MapGet("/me", async (IdentityService w) =>
            (await w.AuthStatus()).User ?? throw new Fault("unauthorized", 401));
        auth.MapPost("/setup", async (SetupRequest input, IdentityService w, HttpContext ctx) =>
        {
            var user = await w.Setup(input);
            await SignIn(ctx, user);
            return Results.Created("/api/auth/me", user);
        });
        auth.MapPost("/login", async (LoginRequest input, IdentityService w, HttpContext ctx) =>
        {
            var user = await w.Login(input) ?? throw new Fault("invalid_credentials", 401);
            await SignIn(ctx, user);
            return user;
        });
        auth.MapPost("/logout", async (HttpContext ctx) =>
        {
            await ctx.SignOutAsync(Scheme);
            return Results.NoContent();
        });

        app.MapGet("/api/users", (string? search, IdentityService w) => w.ListUsers(search));
        app.MapPost("/api/users", async (NewUserRequest input, IdentityService w) =>
            TypedResults.Created("/api/users", await w.CreateUser(input)));

        app.MapGet("/api/admin/capabilities", (IdentityService w) => w.AdminCapabilities());

        var tokens = app.MapGroup("/api/tokens");
        tokens.MapGet("/", (IdentityService w) => w.ListToolTokens());
        tokens.MapPost("/", async (NewToolTokenRequest input, IdentityService w) =>
        {
            var issued = await w.IssueToolToken(input);
            return TypedResults.Created($"/api/tokens/{issued.Id}", issued);
        });
        tokens.MapDelete("/{id:guid}", (Guid id, IdentityService w) => w.RevokeToolToken(id));

        app.MapPost("/api/webhooks/{projectId:guid}/{source}", async (Guid projectId, string source,
            HttpContext ctx, IntegrationService w) =>
        {
            var body = await new StreamReader(ctx.Request.Body, System.Text.Encoding.UTF8)
                .ReadToEndAsync(ctx.RequestAborted);
            return await w.HandleExternalWebhook(projectId, source, ctx.Request.Headers.ToDictionary(h => h.Key, h => h.Value.ToString(), StringComparer.OrdinalIgnoreCase), body);
        });

        app.MapMcp();

        app.MapHealthChecks("/health", new HealthCheckOptions
        {
            ResponseWriter = async (ctx, report) =>
            {
                ctx.Response.ContentType = "application/json; charset=utf-8";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    status = report.Status.ToString(),
                    checks = report.Entries.ToDictionary(e => e.Key, e => new
                    {
                        status = e.Value.Status.ToString(), description = e.Value.Description
                    })
                }));
            }
        });

        var projects = app.MapGroup("/api/projects");
        projects.MapGet("/", (ProjectService w, bool archived = false) => w.List(archived));
        projects.MapPost("/", async (NewProject input, ProjectService w) =>
        {
            var p = await w.Create(input);
            return TypedResults.Created($"/api/projects/{p.Id}", p);
        });
        var project = projects.MapGroup("/{projectId:guid}");
        project.MapGet("/", (Guid projectId, ProjectService w) => w.Detail(projectId)).Produces(404);
        project.MapPatch("/", (Guid projectId, ProjectPatch patch, ProjectService w) => w.Edit(projectId, patch))
            .Produces(400).Produces(404).Produces(409);
        project.MapPost("/archive", (Guid projectId, ProjectService w) => w.Archive(projectId, true));
        project.MapPost("/restore", (Guid projectId, ProjectService w) => w.Archive(projectId, false));

        var members = project.MapGroup("/members");
        members.MapGet("/", (Guid projectId, ProjectService w) => w.ListMembers(projectId));
        members.MapPost("/", async (Guid projectId, AddMemberRequest input, ProjectService w) =>
            TypedResults.Created($"/api/projects/{projectId}/members", await w.AddMember(projectId, input)));
        members.MapPatch("/{userId:guid}", (Guid projectId, Guid userId, MemberPatch patch, ProjectService w) =>
            w.UpdateMember(projectId, userId, patch));
        members.MapDelete("/{userId:guid}", async (Guid projectId, Guid userId, ProjectService w) =>
        {
            await w.RemoveMember(projectId, userId);
            return Results.NoContent();
        });

        project.MapGet("/events", async (Guid projectId, HttpContext ctx, ProjectAccess w, ProjectEventBus bus, CurrentUser current) =>
        {
            await w.RequireProjectRole(projectId, "Viewer");
            using var subscription = bus.Subscribe(projectId);
            // Membership may have changed between authorization and subscription.
            await w.RequireProjectRole(projectId, "Viewer");
            var userId = current.UserId!.Value;
            ctx.Response.Headers.ContentType = "text/event-stream";
            ctx.Response.Headers.CacheControl = "no-cache";
            ctx.Response.Headers.Connection = "keep-alive";
            await ctx.Response.WriteAsync(": connected\n\n");
            await ctx.Response.Body.FlushAsync(ctx.RequestAborted);
            try
            {
                await foreach (var ev in subscription.Reader.ReadAllAsync(ctx.RequestAborted))
                {
                    if (!await w.IsMember(projectId, userId))
                    {
                        await WriteSse(ctx, "access.revoked", new { type = "access.revoked", at = DateTime.UtcNow });
                        break;
                    }
                    await WriteSse(ctx, ev.Type, new
                    {
                        type = ev.Type, itemId = ev.ItemId, version = ev.Version, at = ev.At
                    });
                }
            }
            catch (OperationCanceledException) { }
            catch (IOException) { }
        });

        var views = project.MapGroup("/views");
        views.MapGet("/", (Guid projectId, QueryService w) => w.ListViews(projectId));
        views.MapPost("/", async (Guid projectId, NewView input, QueryService w) =>
            TypedResults.Created($"/api/projects/{projectId}/views", await w.CreateView(projectId, input)));
        views.MapGet("/{viewId:guid}", (Guid projectId, Guid viewId, QueryService w) => w.GetView(projectId, viewId));
        views.MapPatch("/{viewId:guid}", (Guid projectId, Guid viewId, ViewPatch patch, QueryService w) =>
            w.EditView(projectId, viewId, patch));
        views.MapPost("/{viewId:guid}/copy", async (Guid projectId, Guid viewId, CopyView input, QueryService w) =>
            TypedResults.Created($"/api/projects/{projectId}/views", await w.CopyView(projectId, viewId, input)));
        views.MapDelete("/{viewId:guid}", async (Guid projectId, Guid viewId, QueryService w) =>
        {
            await w.DeleteView(projectId, viewId);
            return Results.NoContent();
        });

        var integrations = project.MapGroup("/integrations");
        integrations.MapGet("/", (Guid projectId, IntegrationService w) => w.ListIntegrations(projectId));
        integrations.MapGet("/{source}", (Guid projectId, string source, IntegrationService w) => w.GetIntegration(projectId, source));
        integrations.MapPut("/{source}", (Guid projectId, string source, IntegrationConfigRequest input, IntegrationService w) =>
            w.SaveIntegration(projectId, source, input));
        integrations.MapDelete("/{source}", async (Guid projectId, string source, IntegrationService w) =>
        {
            await w.DeleteIntegration(projectId, source);
            return Results.NoContent();
        });

        var webhookEndpoints = project.MapGroup("/webhook-endpoints");
        webhookEndpoints.MapGet("/", (Guid projectId, IntegrationService w) => w.ListWebhookEndpoints(projectId));
        webhookEndpoints.MapPost("/", async (Guid projectId, WebhookEndpointRequest input, IntegrationService w) =>
            TypedResults.Created($"/api/projects/{projectId}/webhook-endpoints", await w.CreateWebhookEndpoint(projectId, input)));
        webhookEndpoints.MapPatch("/{id:guid}", (Guid projectId, Guid id, WebhookEndpointPatch patch, IntegrationService w) =>
            w.UpdateWebhookEndpoint(projectId, id, patch));
        webhookEndpoints.MapDelete("/{id:guid}", async (Guid projectId, Guid id, IntegrationService w) =>
        {
            await w.DeleteWebhookEndpoint(projectId, id);
            return Results.NoContent();
        });

        project.MapGet("/webhook-deliveries", (Guid projectId, IntegrationService w) => w.ListWebhookDeliveries(projectId));
        project.MapPost("/webhook-deliveries/{id:guid}/retry", (Guid projectId, Guid id, IntegrationService w) =>
            w.RetryWebhookDelivery(projectId, id));
        project.MapGet("/external-events", (Guid projectId, IntegrationService w) => w.ListExternalEvents(projectId));
        project.MapGet("/runs", (Guid projectId, IntegrationService w) => w.ListRuns(projectId));

        var fields = project.MapGroup("/fields");
        fields.MapGet("/", async (Guid projectId, ProjectService w) => (await w.Detail(projectId)).Fields);
        fields.MapPost("/", (Guid projectId, NewField input, FieldService w) => w.AddField(projectId, input));
        fields.MapPatch("/{id:guid}", (Guid projectId, Guid id, FieldPatch patch, FieldService w) =>
            w.EditField(projectId, id, patch));
        var choices = fields.MapGroup("/{id:guid}/choices");
        choices.MapPost("/", (Guid projectId, Guid id, ChoicePatch patch, FieldService w) =>
            w.EditChoice(projectId, id, null, patch));
        choices.MapPatch("/{choiceId:guid}", (Guid projectId, Guid id, Guid choiceId, ChoicePatch patch, FieldService w) =>
            w.EditChoice(projectId, id, choiceId, patch));
        choices.MapGet("/{choiceId:guid}/impact", (Guid projectId, Guid id, Guid choiceId, FieldService w) =>
            w.Impact(projectId, id, choiceId));
        choices.MapDelete("/{choiceId:guid}", (Guid projectId, Guid id, Guid choiceId, Guid? replacement, FieldService w) =>
            w.RemoveChoice(projectId, id, choiceId, replacement));

        var items = project.MapGroup("/items");
        items.MapPost("/query", (Guid projectId, ItemQuery query, QueryService w) => w.Query(projectId, query));
        items.MapGet("/", (Guid projectId, ItemService w, bool archived = false) => w.ListItems(projectId, archived));
        items.MapPost("/", async (Guid projectId, NewItem input, ItemService w, HttpContext ctx) =>
        {
            var i = Tagged(ctx, await w.CreateItem(projectId, input));
            return TypedResults.Created($"/api/projects/{projectId}/items/{i.Id}", i);
        });
        var item = items.MapGroup("/{id:guid}");
        item.MapGet("/", async (Guid projectId, Guid id, ItemService w, HttpContext ctx) =>
            Tagged(ctx, await w.GetItem(projectId, id)));
        item.MapPatch("/", async (Guid projectId, Guid id, ItemPatch patch, ItemService w, HttpContext ctx) =>
            Tagged(ctx, await w.EditItem(projectId, id, ctx.Request.Headers.IfMatch, patch)));
        foreach (var action in new[] { "archive", "restore" })
            item.MapPost("/" + action, async (Guid projectId, Guid id, ItemService w, HttpContext ctx) =>
                Tagged(ctx, await w.ArchiveItem(projectId, id, ctx.Request.Headers.IfMatch, action == "archive")));
        item.MapPost("/move", async (Guid projectId, Guid id, MoveRequest input, ItemService w, HttpContext ctx) =>
        {
            var tag = ctx.Request.Headers.IfMatch.ToString();
            if (string.IsNullOrWhiteSpace(tag) && input.Version is long version) tag = ApplicationRules.Tag(version);
            return Tagged(ctx, await w.Move(projectId, id, tag, input));
        });
        item.MapPut("/fields/{fieldId:guid}", async (Guid projectId, Guid id, Guid fieldId, FieldInput input,
            ItemService w, HttpContext ctx) =>
            Tagged(ctx, await w.Set(projectId, id, fieldId, ctx.Request.Headers.IfMatch, input.Read())));
        item.MapDelete("/fields/{fieldId:guid}", async (Guid projectId, Guid id, Guid fieldId, ItemService w, HttpContext ctx) =>
            Tagged(ctx, await w.Set(projectId, id, fieldId, ctx.Request.Headers.IfMatch, null)));
        item.MapGet("/comments", (Guid projectId, Guid id, ItemService w) => w.ListComments(projectId, id));
        item.MapPost("/comments", async (Guid projectId, Guid id, NewComment input, ItemService w) =>
            TypedResults.Created($"/api/projects/{projectId}/items/{id}/comments", await w.AddComment(projectId, id, input)));
        item.MapGet("/activity", (Guid projectId, Guid id, ItemService w) => w.ListActivities(projectId, id));
        item.MapGet("/runs", (Guid projectId, Guid id, IntegrationService w) => w.ListRuns(projectId, id));

        if (hasStatic)
        {
            app.MapFallback(async context =>
            {
                if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/health"))
                {
                    context.Response.StatusCode = 404;
                    return;
                }
                context.Response.ContentType = "text/html; charset=utf-8";
                await context.Response.SendFileAsync(Path.Combine(webRoot, "index.html"));
            });
        }
        return app;
    }

    static async Task SignIn(HttpContext ctx, UserDto user)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim("display_name", user.DisplayName)
        };
        await ctx.SignInAsync(Scheme, new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme)));
    }

    static async Task WriteSse(HttpContext ctx, string name, object payload)
    {
        await ctx.Response.WriteAsync($"event: {name}\ndata: {JsonSerializer.Serialize(payload, JsonSerializerOptions.Web)}\n\n");
        await ctx.Response.Body.FlushAsync();
    }

    static ItemDto Tagged(HttpContext ctx, ItemDto item)
    {
        ctx.Response.Headers.ETag = ApplicationRules.Tag(item.Version);
        return item;
    }

    public static int RunMigrations(string[] args)
    {
        try
        {
            var filtered = args.Where(a => a != "--migrate").ToArray();
            using var app = Build(filtered);
            using var scope = app.Services.CreateScope();
            scope.ServiceProvider.GetRequiredService<ProjectsDb>().Database.Migrate();
            scope.ServiceProvider.GetRequiredService<QueryService>().EnsureDefaultViews().GetAwaiter().GetResult();
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    public static int RunDatabaseTool(string[] args)
    {
        try
        {
            var backup = args.Contains("--backup");
            var mode = backup ? "--backup" : "--restore";
            var index = Array.IndexOf(args, mode);
            if (index < 0 || index + 2 >= args.Length)
            {
                Console.Error.WriteLine("usage: Projects.dll --backup <source.db> <backup.db> | --restore <backup.db> <target.db>");
                return 2;
            }
            var sourcePath = Path.GetFullPath(args[index + 1]);
            var targetPath = Path.GetFullPath(args[index + 2]);
            if (!File.Exists(sourcePath)) throw new FileNotFoundException("source database not found", sourcePath);
            var targetDir = Path.GetDirectoryName(targetPath);
            if (!string.IsNullOrEmpty(targetDir)) Directory.CreateDirectory(targetDir);
            using var source = new SqliteConnection($"Data Source={sourcePath};Pooling=False");
            source.Open();
            if (!backup)
            {
                using var check = source.CreateCommand();
                check.CommandText = "PRAGMA integrity_check";
                if (check.ExecuteScalar()?.ToString() != "ok")
                    throw new InvalidOperationException("backup integrity check failed");
            }
            using var target = new SqliteConnection($"Data Source={targetPath};Pooling=False");
            target.Open();
            source.BackupDatabase(target);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}

public sealed class ProjectsHealthCheck(ProjectsDb db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        try
        {
            if (!await db.Database.CanConnectAsync(cancellationToken))
                return HealthCheckResult.Unhealthy("database_unreachable");
            var pending = (await db.Database.GetPendingMigrationsAsync(cancellationToken)).ToList();
            if (pending.Count > 0)
                return HealthCheckResult.Unhealthy("pending_migrations: " + string.Join(",", pending));
            return HealthCheckResult.Healthy("ok");
        }
        catch (Exception error)
        {
            return HealthCheckResult.Unhealthy(error.Message);
        }
    }
}
