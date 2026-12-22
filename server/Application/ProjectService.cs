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

public sealed class ProjectService(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access) : ApplicationRules(db, current, events, externalOptions, access)
{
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
        await access.RequireProjectRole(id, "Viewer");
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
    public async Task<MemberDto[]> ListMembers(Guid projectId)
    {
        await access.RequireProjectRole(projectId, "Viewer");
        return await db.ProjectMembers.AsNoTracking()
            .Where(m => m.ProjectId == projectId)
            .Join(db.Users, m => m.UserId, u => u.Id, (m, u) => new { Member = m, User = u })
            .OrderBy(x => x.Member.Role).ThenBy(x => x.User.Username)
            .Select(x => new MemberDto(x.User.Id, x.User.Username, x.User.DisplayName, x.Member.Role))
            .ToArrayAsync();
    }

    public Task<MemberDto> AddMember(Guid projectId, AddMemberRequest input) =>
        Write(projectId, async p =>
        {
            var role = ValidateRole(input.Role);
            var normalized = input.Username?.Trim().ToLowerInvariant() ?? "";
            var account = await db.Users.SingleOrDefaultAsync(u => u.NormalizedUsername == normalized)
                ?? throw new Fault("user_not_found", 404);
            if (await db.ProjectMembers.AnyAsync(m => m.ProjectId == p.Id && m.UserId == account.Id))
                throw new Fault("member_exists", 409);
            var member = new ProjectMember { ProjectId = p.Id, UserId = account.Id, Role = role };
            db.ProjectMembers.Add(member);
            return new MemberDto(account.Id, account.Username, account.DisplayName, member.Role);
        }, requiredRole: "Owner", allowArchived: true);

    public Task<MemberDto> UpdateMember(Guid projectId, Guid userId, MemberPatch input) =>
        Write(projectId, async p =>
        {
            var role = ValidateRole(input.Role);
            var member = await db.ProjectMembers.SingleOrDefaultAsync(m => m.ProjectId == p.Id && m.UserId == userId)
                ?? throw new Fault("member_not_found", 404);
            if (member.Role == "Owner" && role != "Owner")
            {
                var owners = await db.ProjectMembers.CountAsync(m => m.ProjectId == p.Id && m.Role == "Owner");
                if (owners <= 1) throw new Fault("last_owner", 409);
            }
            member.Role = role;
            var account = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userId);
            return new MemberDto(account.Id, account.Username, account.DisplayName, role);
        }, requiredRole: "Owner", allowArchived: true);

    public async Task<bool> RemoveMember(Guid projectId, Guid userId)
    {
        var result = await Write(projectId, async p =>
        {
            var member = await db.ProjectMembers.SingleOrDefaultAsync(m => m.ProjectId == p.Id && m.UserId == userId)
                ?? throw new Fault("member_not_found", 404);
            if (member.Role == "Owner")
            {
                var owners = await db.ProjectMembers.CountAsync(m => m.ProjectId == p.Id && m.Role == "Owner");
                if (owners <= 1) throw new Fault("last_owner", 409);
            }
            foreach (var field in p.Fields.Where(f => f.Type == "User" && f.DefaultJson != null))
            {
                var ids = System.Text.Json.JsonSerializer.Deserialize<Guid[]>(field.DefaultJson!)!;
                if (!ids.Contains(userId)) continue;
                var remaining = ids.Where(id => id != userId).ToArray();
                field.DefaultJson = remaining.Length == 0 ? null : System.Text.Json.JsonSerializer.Serialize(remaining);
            }
            db.ProjectMembers.Remove(member);
            return true;
        }, requiredRole: "Owner", allowArchived: true);
        events.Publish(projectId, new ProjectEvent("member.changed", null, null, userId, DateTime.UtcNow));
        return result;
    }
    private static readonly string[] Roles = ["Viewer", "Editor", "Owner"];
    private static string ValidateRole(string? role) =>
        Roles.Contains(role) ? role! : throw new Fault("invalid_role");

}
