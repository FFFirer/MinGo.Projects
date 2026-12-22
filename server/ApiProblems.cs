using Microsoft.AspNetCore.WebUtilities;

/// <summary>The REST v1 problem contract; MCP keeps its own protocol.</summary>
public static class ApiProblems
{
    public static Task Write(HttpContext context, int status, string? code = null,
        string? path = null, object? current = null)
    {
        code ??= status switch
        {
            400 => "invalid_input", 401 => "unauthorized", 403 => "forbidden",
            404 => "not_found", 405 => "method_not_allowed", 500 => "internal_error",
            _ => "request_failed"
        };
        var extensions = new Dictionary<string, object?>
        {
            ["code"] = code, ["traceId"] = context.TraceIdentifier
        };
        if (path != null) extensions["path"] = path;
        if (status == 412 && current != null) extensions["current"] = current;
        return Results.Problem(statusCode: status, title: ReasonPhrases.GetReasonPhrase(status),
            type: $"urn:mingo:problem:{code}", instance: context.Request.Path,
            extensions: extensions).ExecuteAsync(context);
    }
}
