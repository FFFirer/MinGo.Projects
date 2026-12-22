using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public sealed class CurrentUser
{
    public Guid? UserId { get; set; }
    public string? Username { get; set; }
    public string? DisplayName { get; set; }
}

public record UserDto(Guid Id, string Username, string DisplayName);
public record SetupRequest(string Username, string DisplayName, string Password);
public record LoginRequest(string Username, string Password);
public record NewUserRequest(string Username, string DisplayName, string Password);
public record AuthStatus(bool Initialized, UserDto? User, bool IsAdmin);
public record AdminGroupDto(string Id, string Name);
public record AdminCapabilitiesDto(bool IsAdmin, AdminGroupDto[] Groups, UserDto Account);
public record MemberDto(Guid UserId, string Username, string DisplayName, string Role);
public record AddMemberRequest(string Username, string Role);
public record MemberPatch(string Role);

public static class Passwords
{
    const int Iterations = 100_000;
    public static (string Hash, string Salt) Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return (Convert.ToBase64String(hash), Convert.ToBase64String(salt));
    }
    public static bool Verify(string password, string hash, string salt)
    {
        try
        {
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, Convert.FromBase64String(salt),
                Iterations, HashAlgorithmName.SHA256, 32);
            return CryptographicOperations.FixedTimeEquals(actual, Convert.FromBase64String(hash));
        }
        catch (FormatException) { return false; }
    }
}

public partial class Workspace
{
    static readonly string[] Roles = ["Viewer", "Editor", "Owner"];
    static int RoleRank(string role) => role switch { "Owner" => 3, "Editor" => 2, "Viewer" => 1, _ => 0 };

    static string NormalizeUsername(string? value)
    {
        var username = value?.Trim() ?? "";
        if (username.Length is < 1 or > 100) throw new Fault("invalid_username");
        return username;
    }

    static string ValidatePassword(string? password) =>
        password is { Length: >= 1 and <= 200 } value ? value : throw new Fault("invalid_password");

    static string ValidateDisplayName(string? value, string fallback) =>
        (value?.Trim() is { Length: > 0 and <= 200 } name ? name : fallback);

    static string ValidateRole(string? role) =>
        Roles.Contains(role) ? role! : throw new Fault("invalid_role");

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

    async Task<HashSet<Guid>> MemberIds(Guid projectId) =>
        (await db.ProjectMembers.Where(m => m.ProjectId == projectId).Select(m => m.UserId).ToListAsync()).ToHashSet();

    public async Task<AuthStatus> AuthStatus()
    {
        var initialized = await db.Users.AnyAsync();
        UserDto? user = null;
        var isAdmin = false;
        if (current.UserId is Guid id)
        {
            var account = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == id);
            if (account != null)
            {
                user = new UserDto(account.Id, account.Username, account.DisplayName);
                isAdmin = account.IsAdmin;
            }
        }
        return new AuthStatus(initialized, user, isAdmin);
    }

    public async Task<AdminCapabilitiesDto> AdminCapabilities()
    {
        await RequireAdmin();
        var status = await AuthStatus();
        var account = status.User ?? throw new Fault("unauthorized", 401);
        return new AdminCapabilitiesDto(true,
            [new AdminGroupDto("overview", "系统概览")], account);
    }

    public async Task RequireAdmin()
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        if (!await db.Users.AnyAsync(u => u.Id == userId && u.IsAdmin))
            throw new Fault("forbidden", 403);
    }

    public async Task<UserDto> Setup(SetupRequest input)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (await db.Users.AnyAsync()) throw new Fault("already_initialized", 409);
        var username = NormalizeUsername(input.Username);
        var normalized = username.ToLowerInvariant();
        var password = ValidatePassword(input.Password);
        var account = new AppUser
        {
            IsAdmin = true, Username = username, NormalizedUsername = normalized,
            DisplayName = ValidateDisplayName(input.DisplayName, username)
        };
        (account.PasswordHash, account.PasswordSalt) = Passwords.Hash(password);
        db.Users.Add(account);
        var projects = await db.Projects.AsNoTracking().Select(p => p.Id).ToListAsync();
        foreach (var projectId in projects)
            db.ProjectMembers.Add(new ProjectMember { ProjectId = projectId, UserId = account.Id, Role = "Owner" });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return new UserDto(account.Id, account.Username, account.DisplayName);
    }

    public async Task<UserDto?> Login(LoginRequest input)
    {
        var normalized = input.Username?.Trim().ToLowerInvariant() ?? "";
        var account = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.NormalizedUsername == normalized);
        if (account == null || !Passwords.Verify(input.Password ?? "", account.PasswordHash, account.PasswordSalt))
            return null;
        return new UserDto(account.Id, account.Username, account.DisplayName);
    }

    public async Task<UserDto> CreateUser(NewUserRequest input)
    {
        if (current.UserId == null) throw new Fault("unauthorized", 401);
        if (!await db.Users.AnyAsync(u => u.Id == current.UserId && u.IsAdmin))
            throw new Fault("forbidden", 403);
        var username = NormalizeUsername(input.Username);
        var normalized = username.ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.NormalizedUsername == normalized)) throw new Fault("duplicate_username", 409);
        var account = new AppUser
        {
            Username = username, NormalizedUsername = normalized,
            DisplayName = ValidateDisplayName(input.DisplayName, username)
        };
        (account.PasswordHash, account.PasswordSalt) = Passwords.Hash(ValidatePassword(input.Password));
        db.Users.Add(account);
        await db.SaveChangesAsync();
        return new UserDto(account.Id, account.Username, account.DisplayName);
    }

    public async Task<MemberDto[]> ListMembers(Guid projectId)
    {
        await RequireProjectRole(projectId, "Viewer");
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
}
