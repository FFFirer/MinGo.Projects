using System.Text.RegularExpressions;
using MinGo.Projects.Domain;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Mcp;

public sealed class ToolAuditWriter(ProjectsDb db, ILogger<ToolAuditWriter> logger)
{
    static readonly Regex SecretPattern = new(@"mgt_[A-Za-z0-9_=-]+", RegexOptions.Compiled | RegexOptions.CultureInvariant);

    public static string Sanitize(string? value, string fallback, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value)) return fallback;
        var chars = value.Trim().Select(ch => char.IsControl(ch) ? ' ' : ch).ToArray();
        var clean = SecretPattern.Replace(new string(chars), "[redacted]");
        while (clean.Contains("  ", StringComparison.Ordinal)) clean = clean.Replace("  ", " ", StringComparison.Ordinal);
        return clean.Length <= maxLength ? clean : clean[..maxLength];
    }

    public async Task Record(Guid? userId, Guid? tokenId, Guid? projectId, string? tool, string? source,
        string? result, bool success)
    {
        var entry = new ToolInvocation
        {
            UserId = userId,
            TokenId = tokenId,
            ProjectId = projectId,
            Tool = Sanitize(tool, "unknown_tool", 100),
            Source = Sanitize(source, "unspecified", 120),
            Result = Sanitize(result, success ? "ok" : "error", 100),
            Success = success
        };
        db.ToolInvocations.Add(entry);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        logger.LogInformation(
            "tool_audit user={UserId} token={TokenId} project={ProjectId} tool={Tool} source={Source} result={Result}",
            entry.UserId, entry.TokenId, entry.ProjectId, entry.Tool, entry.Source, entry.Result);
    }
}
