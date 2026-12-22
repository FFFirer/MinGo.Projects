using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public sealed class Fault(string code, int status = 400, string? path = null) : Exception(code)
{
    public string Code => Message;
    public int Status => status;
    public string? Path => path;
    public object? Detail { get; init; }
}

public record NewProject(string Name, string?[]? Statuses, string Description = "");
public record ProjectPatch(string? Name, string? Description);
public record ProjectDto(Guid Id, string Name, string Description, DateTime? ArchivedAt, FieldDto[] Fields);
public record FieldDto(Guid Id, Guid ProjectId, string Key, string Name, string Type, int Position,
    bool Disabled, JsonElement? DefaultValue, ChoiceDto[] Choices);
public record ChoiceDto(Guid Id, Guid FieldId, string Name, int Position, string? Color);

public partial class Workspace(ProjectsDb db, CurrentUser current, ProjectEventBus events,
    ExternalEventOptions externalOptions)
{
    static string Name(string? value) => value?.Trim() is { Length: > 0 and <= 200 } name
        ? name : throw new Fault("invalid_name");

    static FieldDto Map(Field f) => new(f.Id, f.ProjectId, f.Key, f.Name, f.Type, f.Position,
        f.Disabled, f.DefaultJson == null ? null : JsonSerializer.Deserialize<JsonElement>(f.DefaultJson),
        f.Choices.OrderBy(c => c.Position).ThenBy(c => c.Id)
            .Select(c => new ChoiceDto(c.Id, c.FieldId, c.Name, c.Position, c.Color)).ToArray());

    static ProjectDto Map(Project p) => new(p.Id, p.Name, p.Description, p.ArchivedAt,
        p.Fields.OrderBy(f => f.Position).ThenBy(f => f.Id).Select(Map).ToArray());

    IQueryable<Project> Projects => db.Projects.Include(p => p.Fields).ThenInclude(f => f.Choices);

    async Task<Project> Load(Guid id)
    {
        await RequireProjectRole(id, "Viewer");
        return await Projects.SingleOrDefaultAsync(p => p.Id == id) ?? throw new Fault("project_not_found", 404);
    }

    public async Task<ProjectDto[]> List(bool archived = false)
    {
        if (current.UserId is not Guid uid) throw new Fault("unauthorized", 401);
        return (await Projects.AsNoTracking()
            .Where(p => (p.ArchivedAt != null) == archived &&
                db.ProjectMembers.Any(m => m.ProjectId == p.Id && m.UserId == uid))
            .OrderBy(p => p.Name).ToListAsync()).Select(Map).ToArray();
    }

    public async Task<ProjectDto> Detail(Guid id)
    {
        await RequireProjectRole(id, "Viewer");
        return Map(await Projects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == id)
            ?? throw new Fault("project_not_found", 404));
    }

    public async Task<ProjectDto> Create(NewProject input)
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var project = new Project { Name = Name(input.Name), Description = input.Description ?? "" };
        var status = new Field { Key = "status", Name = "状态" };
        AddChoices(status, input.Statuses ?? ["待处理", "进行中", "已完成"]);
        status.DefaultJson = JsonSerializer.Serialize(status.Choices.First().Id);
        project.Fields.Add(status);
        db.Projects.Add(project);
        db.Views.AddRange(DefaultViews(project));
        db.ProjectMembers.Add(new ProjectMember { ProjectId = project.Id, UserId = userId, Role = "Owner" });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        return Map(project);
    }

    // SQLite's immediate transaction serializes number allocation, archive checks and writes.
    async Task<T> Write<T>(Guid projectId, Func<Project, Task<T>> change,
        string requiredRole = "Editor", bool allowArchived = false)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        try
        {
            await RequireProjectRole(projectId, requiredRole);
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

    public Task<ProjectDto> Edit(Guid id, ProjectPatch patch) => Write(id, p =>
    {
        if (patch.Name != null) p.Name = Name(patch.Name);
        if (patch.Description != null) p.Description = patch.Description;
        return Task.FromResult(Map(p));
    }, requiredRole: "Owner");

    public Task<ProjectDto> Archive(Guid id, bool archive) => Write(id, p =>
    {
        p.ArchivedAt = archive ? p.ArchivedAt ?? DateTime.UtcNow : null;
        return Task.FromResult(Map(p));
    }, requiredRole: "Owner", allowArchived: true);
}
