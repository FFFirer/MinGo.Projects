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

public sealed class IdentityService(ProjectsDb db, CurrentUser current, ProjectEventBus events, ExternalEventOptions externalOptions, ProjectAccess access) : ApplicationRules(db, current, events, externalOptions, access)
{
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
        await access.RequireAdmin();
        var status = await AuthStatus();
        var account = status.User ?? throw new Fault("unauthorized", 401);
        return new AdminCapabilitiesDto(true,
            [new AdminGroupDto("overview", "系统概览"), new AdminGroupDto("users", "用户管理")], account);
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

    public async Task<UserDto[]> ListUsers(string? search)
    {
        await access.RequireAdmin();
        var users = db.Users.AsNoTracking();
        var term = search?.Trim().ToLowerInvariant();
        if (!string.IsNullOrEmpty(term))
            users = users.Where(u => u.NormalizedUsername.Contains(term) || u.DisplayName.ToLower().Contains(term));
        return await users.OrderBy(u => u.NormalizedUsername).ThenBy(u => u.Id)
            .Select(u => new UserDto(u.Id, u.Username, u.DisplayName)).ToArrayAsync();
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

    public async Task<ToolTokenDto[]> ListToolTokens()
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var rows = await db.ToolTokens.AsNoTracking().Where(t => t.UserId == userId)
            .OrderByDescending(t => t.CreatedAt).ThenBy(t => t.Id)
            .ToListAsync();
        return rows.Select(t => new ToolTokenDto(t.Id, t.Name, TokenPrefix(t.Id), t.CreatedAt, t.RevokedAt)).ToArray();
    }

    public async Task<IssuedToolTokenDto> IssueToolToken(NewToolTokenRequest input)
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var id = Guid.NewGuid();
        var createdAt = DateTime.UtcNow;
        var raw = $"mgt_{id:N}_{System.Buffers.Text.Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32))}";
        var token = new ToolToken
        {
            Id = id,
            UserId = userId,
            Name = NormalizeTokenName(input.Name),
            TokenHash = HashToolToken(raw),
            CreatedAt = createdAt
        };
        db.ToolTokens.Add(token);
        await db.SaveChangesAsync();
        return new IssuedToolTokenDto(token.Id, token.Name, TokenPrefix(token.Id), token.CreatedAt, raw);
    }

    public async Task<ToolTokenDto> RevokeToolToken(Guid id)
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var token = await db.ToolTokens.SingleOrDefaultAsync(t => t.Id == id && t.UserId == userId)
            ?? throw new Fault("token_not_found", 404);
        if (token.RevokedAt == null)
        {
            token.RevokedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
        }
        return new ToolTokenDto(token.Id, token.Name, TokenPrefix(token.Id), token.CreatedAt, token.RevokedAt);
    }
    private static string NormalizeUsername(string? value)
    {
        var username = value?.Trim() ?? "";
        if (username.Length is < 1 or > 100) throw new Fault("invalid_username");
        return username;
    }

    private static string ValidatePassword(string? password) =>
        password is { Length: >= 1 and <= 200 } value ? value : throw new Fault("invalid_password");

    private static string ValidateDisplayName(string? value, string fallback) =>
        (value?.Trim() is { Length: > 0 and <= 200 } name ? name : fallback);

    private const int MaxTokenName = 100;

    private static string TokenPrefix(Guid id) => "mgt_" + id.ToString("N")[..8];

    private const string DefaultTokenName = "个人工具令牌";

    private static string NormalizeTokenName(string? raw)
    {
        var value = raw?.Trim();
        if (string.IsNullOrEmpty(value)) value = DefaultTokenName;
        if (value.Length > MaxTokenName) value = value[..MaxTokenName];
        return value;
    }

}
