using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Application;

public record NewToolTokenRequest(string? Name);
public record ToolTokenDto(Guid Id, string Name, string Prefix, DateTime CreatedAt, DateTime? RevokedAt);
public record IssuedToolTokenDto(Guid Id, string Name, string Prefix, DateTime CreatedAt, string Token);

public sealed class ToolRequestContext
{
    public Guid? TokenId { get; set; }
    public Guid? UserId { get; set; }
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
        var hash = ApplicationRules.HashToolToken(raw);
        var token = await db.ToolTokens.AsNoTracking().SingleOrDefaultAsync(t => t.TokenHash == hash);
        if (token == null) return new(ToolTokenStatus.Invalid, null);
        if (token.RevokedAt != null) return new(ToolTokenStatus.Revoked, token);
        return new(ToolTokenStatus.Valid, token);
    }
}
