using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Application;
using MinGo.Projects.Infrastructure;

var app = ProjectsHost.Build(args);
app.Run();

public static class ProjectsHost
{
    public static WebApplication Build(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.Services.AddDbContext<ProjectsDb>(o =>
            o.UseSqlite(builder.Configuration.GetConnectionString("Projects") ?? "Data Source=projects.db"));
        builder.Services.AddScoped<Workspace>();
        builder.Services.AddScoped<MinGo.Projects.Mcp.ToolContract>();
        builder.Services.AddOpenApi();
        var app = builder.Build();
        if (app.Environment.IsDevelopment())
        {
            using var scope = app.Services.CreateScope();
            scope.ServiceProvider.GetRequiredService<ProjectsDb>().Database.Migrate();
            scope.ServiceProvider.GetRequiredService<Workspace>().EnsureDefaultViews().GetAwaiter().GetResult();
            app.MapOpenApi();
        }

        app.Use(async (context, next) =>
        {
            try { await next(); }
            catch (Fault error)
            {
                context.Response.StatusCode = error.Status;
                await context.Response.WriteAsJsonAsync(new { error.Code, error.Path });
            }
        });

        var projects = app.MapGroup("/api/projects");
        projects.MapGet("/", (Workspace w, bool archived = false) => w.List(archived));
        projects.MapPost("/", async (NewProject input, Workspace w) =>
        {
            var p = await w.Create(input);
            return TypedResults.Created($"/api/projects/{p.Id}", p);
        });
        var project = projects.MapGroup("/{projectId:guid}");
        project.MapGet("/", (Guid projectId, Workspace w) => w.Detail(projectId)).Produces(404);
        project.MapPatch("/", (Guid projectId, ProjectPatch patch, Workspace w) => w.Edit(projectId, patch))
            .Produces(400).Produces(404).Produces(409);
        project.MapPost("/archive", (Guid projectId, Workspace w) => w.Archive(projectId, true));
        project.MapPost("/restore", (Guid projectId, Workspace w) => w.Archive(projectId, false));

        var views = project.MapGroup("/views");
        views.MapGet("/", (Guid projectId, Workspace w) => w.ListViews(projectId));
        views.MapPost("/", async (Guid projectId, NewView input, Workspace w) =>
            TypedResults.Created($"/api/projects/{projectId}/views", await w.CreateView(projectId, input)));
        views.MapGet("/{viewId:guid}", (Guid projectId, Guid viewId, Workspace w) => w.GetView(projectId, viewId));
        views.MapPatch("/{viewId:guid}", (Guid projectId, Guid viewId, ViewPatch patch, Workspace w) =>
            w.EditView(projectId, viewId, patch));
        views.MapPost("/{viewId:guid}/copy", async (Guid projectId, Guid viewId, CopyView input, Workspace w) =>
            TypedResults.Created($"/api/projects/{projectId}/views", await w.CopyView(projectId, viewId, input)));
        views.MapDelete("/{viewId:guid}", async (Guid projectId, Guid viewId, Workspace w) =>
        {
            await w.DeleteView(projectId, viewId);
            return Results.NoContent();
        });

        var fields = project.MapGroup("/fields");
        fields.MapGet("/", async (Guid projectId, Workspace w) => (await w.Detail(projectId)).Fields);
        fields.MapPost("/", (Guid projectId, NewField input, Workspace w) => w.AddField(projectId, input));
        fields.MapPatch("/{id:guid}", (Guid projectId, Guid id, FieldPatch patch, Workspace w) =>
            w.EditField(projectId, id, patch));
        var choices = fields.MapGroup("/{id:guid}/choices");
        choices.MapPost("/", (Guid projectId, Guid id, ChoicePatch patch, Workspace w) =>
            w.EditChoice(projectId, id, null, patch));
        choices.MapPatch("/{choiceId:guid}", (Guid projectId, Guid id, Guid choiceId, ChoicePatch patch, Workspace w) =>
            w.EditChoice(projectId, id, choiceId, patch));
        choices.MapGet("/{choiceId:guid}/impact", (Guid projectId, Guid id, Guid choiceId, Workspace w) =>
            w.Impact(projectId, id, choiceId));
        choices.MapDelete("/{choiceId:guid}", (Guid projectId, Guid id, Guid choiceId, Guid? replacement, Workspace w) =>
            w.RemoveChoice(projectId, id, choiceId, replacement));

        var items = project.MapGroup("/items");
        items.MapPost("/query", (Guid projectId, ItemQuery query, Workspace w) => w.Query(projectId, query));
        items.MapGet("/", (Guid projectId, Workspace w, bool archived = false) => w.ListItems(projectId, archived));
        items.MapPost("/", async (Guid projectId, NewItem input, Workspace w, HttpContext ctx) =>
        {
            var i = Tagged(ctx, await w.CreateItem(projectId, input));
            return TypedResults.Created($"/api/projects/{projectId}/items/{i.Id}", i);
        });
        var item = items.MapGroup("/{id:guid}");
        item.MapGet("/", async (Guid projectId, Guid id, Workspace w, HttpContext ctx) =>
            Tagged(ctx, await w.GetItem(projectId, id)));
        item.MapPatch("/", async (Guid projectId, Guid id, ItemPatch patch, Workspace w, HttpContext ctx) =>
            Tagged(ctx, await w.EditItem(projectId, id, ctx.Request.Headers.IfMatch, patch)));
        foreach (var action in new[] { "archive", "restore" })
            item.MapPost("/" + action, async (Guid projectId, Guid id, Workspace w, HttpContext ctx) =>
                Tagged(ctx, await w.ArchiveItem(projectId, id, ctx.Request.Headers.IfMatch, action == "archive")));
        item.MapPost("/move", async (Guid projectId, Guid id, MoveRequest input, Workspace w, HttpContext ctx) =>
        {
            var tag = ctx.Request.Headers.IfMatch.ToString();
            if (string.IsNullOrWhiteSpace(tag) && input.Version is long version) tag = Workspace.Tag(version);
            return Tagged(ctx, await w.Move(projectId, id, tag, input));
        });
        item.MapPut("/fields/{fieldId:guid}", async (Guid projectId, Guid id, Guid fieldId, FieldInput input,
            Workspace w, HttpContext ctx) =>
            Tagged(ctx, await w.Set(projectId, id, fieldId, ctx.Request.Headers.IfMatch, input.Read())));
        item.MapDelete("/fields/{fieldId:guid}", async (Guid projectId, Guid id, Guid fieldId, Workspace w, HttpContext ctx) =>
            Tagged(ctx, await w.Set(projectId, id, fieldId, ctx.Request.Headers.IfMatch, null)));
        return app;
    }

    static ItemDto Tagged(HttpContext ctx, ItemDto item)
    {
        ctx.Response.Headers.ETag = Workspace.Tag(item.Version);
        return item;
    }
}
