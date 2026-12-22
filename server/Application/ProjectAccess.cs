using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public sealed class ProjectAccess(ProjectsDb db, CurrentUser current)
{
    public static int RoleRank(string role) => role switch { "Owner" => 3, "Editor" => 2, "Viewer" => 1, _ => 0 };

    public async Task<string> RequireProjectRole(Guid projectId, string minimum = "Viewer")
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var role = await db.ProjectMembers.AsNoTracking()
            .Where(m => m.ProjectId == projectId && m.UserId == userId)
            .Select(m => m.Role).SingleOrDefaultAsync();
        if (role == null) throw new Fault("project_not_found", 404);
        if (RoleRank(role) < RoleRank(minimum)) throw new Fault("forbidden", 403);
        return role;
    }

    public async Task<bool> IsMember(Guid projectId, Guid userId) =>
        await db.ProjectMembers.AnyAsync(m => m.ProjectId == projectId && m.UserId == userId);

    public async Task<HashSet<Guid>> MemberIds(Guid projectId) =>
        (await db.ProjectMembers.Where(m => m.ProjectId == projectId).Select(m => m.UserId).ToListAsync()).ToHashSet();

    public async Task RequireAdmin()
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        if (!await db.Users.AnyAsync(u => u.Id == userId && u.IsAdmin))
            throw new Fault("forbidden", 403);
    }

}
