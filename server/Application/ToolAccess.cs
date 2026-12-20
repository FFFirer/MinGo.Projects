using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public record NewToolTokenRequest(Guid ProjectId, string? Scope, string? Name);
public record ToolTokenDto(Guid Id, Guid ProjectId, string ProjectName, string Scope, string Name,
    string Prefix, DateTime CreatedAt, DateTime? RevokedAt);
public record IssuedToolTokenDto(Guid Id, Guid ProjectId, string ProjectName, string Scope, string Name,
    string Prefix, DateTime CreatedAt, string Token);

public sealed class ToolRequestContext
{
    public Guid? TokenId { get; set; }
    public Guid? UserId { get; set; }
    public Guid? ProjectId { get; set; }
    public string Scope { get; set; } = "read";
    public string? Source { get; set; }
    public bool IsTokenRequest => TokenId != null;
}

public enum ToolTokenStatus { Missing, Invalid, Revoked, Valid }
public record ToolTokenCheck(ToolTokenStatus Status, ToolToken? Token);

public sealed class ToolTokenAuthenticator(ProjectsDb db)
{
    public async Task<ToolTokenCheck> Authenticate(string? authorization)
    {
        if (string.IsNullOrWhiteSpace(authorization)) return new(ToolTokenStatus.Missing, null);
        var header = authorization.Trim();
        if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return new(ToolTokenStatus.Invalid, null);
        var raw = header["Bearer ".Length..].Trim();
        if (raw.Length is < 20 or > 200 || !raw.StartsWith("mgt_", StringComparison.Ordinal))
            return new(ToolTokenStatus.Invalid, null);
        var hash = Workspace.HashToolToken(raw);
        var token = await db.ToolTokens.AsNoTracking().SingleOrDefaultAsync(t => t.TokenHash == hash);
        if (token == null) return new(ToolTokenStatus.Invalid, null);
        if (token.RevokedAt != null) return new(ToolTokenStatus.Revoked, token);
        return new(ToolTokenStatus.Valid, token);
    }
}

public partial class Workspace
{
    const int MaxTokenName = 100;

    public Guid? CurrentUserId => current.UserId;

    public static string HashToolToken(string raw) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();

    static string TokenPrefix(Guid id) => "mgt_" + id.ToString("N")[..8];

    static string NormalizeTokenScope(string? raw)
    {
        var scope = raw?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(scope)) return "read";
        return scope is "read" or "write" ? scope : throw new Fault("invalid_scope");
    }

    static string NormalizeTokenName(string? raw, string projectName, string scope)
    {
        var value = raw?.Trim();
        if (string.IsNullOrEmpty(value))
            value = $"{projectName} {scope}";
        if (value.Length > MaxTokenName) value = value[..MaxTokenName];
        return value;
    }

    public async Task<ToolTokenDto[]> ListToolTokens(Guid? projectId = null)
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        if (projectId is Guid pid) await RequireProjectRole(pid, "Viewer");
        var query = db.ToolTokens.AsNoTracking().Where(t => t.UserId == userId);
        if (projectId is Guid filter) query = query.Where(t => t.ProjectId == filter);
        var rows = await query
            .Join(db.Projects, t => t.ProjectId, p => p.Id, (t, p) => new { Token = t, ProjectName = p.Name })
            .OrderByDescending(x => x.Token.CreatedAt).ThenBy(x => x.Token.Id)
            .ToListAsync();
        return rows.Select(x => new ToolTokenDto(x.Token.Id, x.Token.ProjectId, x.ProjectName,
            x.Token.Scope, x.Token.Name, TokenPrefix(x.Token.Id), x.Token.CreatedAt, x.Token.RevokedAt)).ToArray();
    }

    public async Task<IssuedToolTokenDto> IssueToolToken(NewToolTokenRequest input)
    {
        if (current.UserId is not Guid userId) throw new Fault("unauthorized", 401);
        var scope = NormalizeTokenScope(input.Scope);
        await RequireProjectRole(input.ProjectId, "Viewer");
        var project = await db.Projects.AsNoTracking().SingleAsync(p => p.Id == input.ProjectId);
        var id = Guid.NewGuid();
        var createdAt = DateTime.UtcNow;
        var raw = $"mgt_{id:N}_{WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32))}";
        var token = new ToolToken
        {
            Id = id,
            UserId = userId,
            ProjectId = project.Id,
            Scope = scope,
            Name = NormalizeTokenName(input.Name, project.Name, scope),
            TokenHash = HashToolToken(raw),
            CreatedAt = createdAt
        };
        db.ToolTokens.Add(token);
        await db.SaveChangesAsync();
        return new IssuedToolTokenDto(token.Id, project.Id, project.Name, scope, token.Name,
            TokenPrefix(token.Id), token.CreatedAt, raw);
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
        var projectName = await db.Projects.AsNoTracking()
            .Where(p => p.Id == token.ProjectId).Select(p => p.Name).SingleOrDefaultAsync() ?? "";
        return new ToolTokenDto(token.Id, token.ProjectId, projectName, token.Scope, token.Name,
            TokenPrefix(token.Id), token.CreatedAt, token.RevokedAt);
    }
}
