using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Application;
using MinGo.Projects.Infrastructure;

namespace MinGo.Projects.Mcp;

public static class McpEndpoint
{
    static readonly string[] SupportedVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
    const string LatestVersion = "2025-06-18";
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static void MapMcp(this WebApplication app)
    {
        app.MapPost("/mcp", HandlePostAsync);
        app.MapMethods("/mcp", ["GET", "DELETE", "PUT", "PATCH"], HandleOther);
    }

    static async Task<bool> EnsureOrigin(HttpContext ctx)
    {
        var origin = ctx.Request.Headers.Origin.ToString();
        if (origin.Length == 0) return true;
        var expected = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        if (string.Equals(origin, expected, StringComparison.OrdinalIgnoreCase)) return true;
        await WriteJson(ctx, new JsonObject { ["code"] = "invalid_origin" }, StatusCodes.Status403Forbidden);
        return false;
    }

    static async Task HandleOther(HttpContext ctx)
    {
        if (!await EnsureOrigin(ctx)) return;
        ctx.Response.Headers.Allow = "POST";
        ctx.Response.StatusCode = StatusCodes.Status405MethodNotAllowed;
        ctx.Response.ContentType = "application/json; charset=utf-8";
        await ctx.Response.WriteAsync(JsonSerializer.Serialize(new { code = "method_not_allowed" }, Json));
    }

    static JsonObject RpcErrorNode(JsonNode? id, int code, string message, string? errorCode = null)
    {
        var error = new JsonObject { ["code"] = code, ["message"] = message };
        if (errorCode != null) error["data"] = new JsonObject { ["code"] = errorCode };
        return new JsonObject { ["jsonrpc"] = "2.0", ["id"] = id?.DeepClone(), ["error"] = error };
    }

    static JsonObject RpcResultNode(JsonNode? id, JsonNode result) =>
        new() { ["jsonrpc"] = "2.0", ["id"] = id?.DeepClone(), ["result"] = result };

    static async Task WriteJson(HttpContext ctx, JsonNode node, int status)
    {
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/json; charset=utf-8";
        await ctx.Response.WriteAsync(node.ToJsonString(Json));
    }

    static async Task Unauthorized(HttpContext ctx, string code, string? challengeError = null)
    {
        ctx.Response.Headers.WWWAuthenticate = challengeError == null ? "Bearer" : $"Bearer error=\"{challengeError}\"";
        ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
        ctx.Response.ContentType = "application/json; charset=utf-8";
        await ctx.Response.WriteAsync(JsonSerializer.Serialize(new { code }, Json));
    }

    static (string? Tool, Guid? ProjectId) Peek(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Array)
            {
                if (root.GetArrayLength() == 0) return (null, null);
                root = root[0];
            }
            if (root.ValueKind != JsonValueKind.Object) return (null, null);
            string? tool = null;
            Guid? projectId = null;
            if (root.TryGetProperty("method", out var method) && method.ValueKind == JsonValueKind.String &&
                method.GetString() == "tools/call" && root.TryGetProperty("params", out var parameters) &&
                parameters.ValueKind == JsonValueKind.Object)
            {
                if (parameters.TryGetProperty("name", out var name) && name.ValueKind == JsonValueKind.String)
                    tool = name.GetString();
                if (parameters.TryGetProperty("arguments", out var args) && args.ValueKind == JsonValueKind.Object &&
                    args.TryGetProperty("projectId", out var project) && project.ValueKind == JsonValueKind.String &&
                    project.TryGetGuid(out var id))
                    projectId = id;
            }
            return (tool, projectId);
        }
        catch (JsonException) { return (null, null); }
    }

    static async Task HandlePostAsync(HttpContext ctx, ProjectsDb db, CurrentUser current, ToolRequestContext access,
        ToolTokenAuthenticator authenticator, ToolContract tools, ToolAuditWriter audit)
    {
        if (!await EnsureOrigin(ctx)) return;
        var source = ctx.Request.Headers["X-Mingo-Source"].ToString();
        string body;
        using (var reader = new StreamReader(ctx.Request.Body))
            body = await reader.ReadToEndAsync(ctx.RequestAborted);
        var (observedTool, observedProject) = Peek(body);

        var check = await authenticator.Authenticate(ctx.Request.Headers.Authorization.ToString());
        if (check.Status is ToolTokenStatus.Missing or ToolTokenStatus.Invalid)
        {
            await audit.Record(null, null, observedProject, observedTool ?? "(mcp)", source, "unauthorized", false);
            await Unauthorized(ctx, "unauthorized");
            return;
        }
        var token = check.Token!;
        if (check.Status == ToolTokenStatus.Revoked)
        {
            await audit.Record(token.UserId, token.Id, token.ProjectId,
                observedTool ?? "(mcp)", source, "token_revoked", false);
            await Unauthorized(ctx, "token_revoked", "invalid_token");
            return;
        }

        // Cookie identity is deliberately never consulted for MCP: only the bearer token authenticates.
        var account = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == token.UserId);
        if (account == null)
        {
            await audit.Record(token.UserId, token.Id, token.ProjectId,
                observedTool ?? "(mcp)", source, "unauthorized", false);
            await Unauthorized(ctx, "unauthorized");
            return;
        }
        current.UserId = account.Id;
        current.Username = account.Username;
        current.DisplayName = account.DisplayName;
        access.TokenId = token.Id;
        access.UserId = token.UserId;
        access.ProjectId = token.ProjectId;
        access.Scope = token.Scope;
        access.Source = source;

        var versionHeader = ctx.Request.Headers["MCP-Protocol-Version"].ToString().Trim();
        if (versionHeader.Length > 0 && !SupportedVersions.Contains(versionHeader))
        {
            await WriteJson(ctx, RpcErrorNode(null, -32600, "Unsupported MCP-Protocol-Version"), 400);
            return;
        }

        JsonDocument document;
        try
        {
            if (string.IsNullOrWhiteSpace(body)) throw new JsonException();
            document = JsonDocument.Parse(body);
        }
        catch (JsonException)
        {
            await WriteJson(ctx, RpcErrorNode(null, -32700, "Parse error"), 400);
            return;
        }

        using (document)
        {
            var root = document.RootElement;
            var isBatch = root.ValueKind == JsonValueKind.Array;
            if (!isBatch && root.ValueKind != JsonValueKind.Object)
            {
                await WriteJson(ctx, RpcErrorNode(null, -32600, "Invalid Request"), 400);
                return;
            }

            async Task<JsonNode?> ProcessMessage(JsonElement message)
            {
                if (message.ValueKind != JsonValueKind.Object)
                    return RpcErrorNode(null, -32600, "Invalid Request");
                var hasId = message.TryGetProperty("id", out var idElement);
                JsonNode? id = hasId ? JsonNode.Parse(idElement.GetRawText()) : null;
                if (!message.TryGetProperty("jsonrpc", out var jsonrpc) || jsonrpc.ValueKind != JsonValueKind.String ||
                    jsonrpc.GetString() != "2.0")
                    return RpcErrorNode(id, -32600, "Invalid Request");
                if (!message.TryGetProperty("method", out var methodElement))
                {
                    if (hasId && (message.TryGetProperty("result", out _) || message.TryGetProperty("error", out _)))
                        return null;
                    return RpcErrorNode(id, -32600, "Invalid Request");
                }
                if (methodElement.ValueKind != JsonValueKind.String)
                    return RpcErrorNode(id, -32600, "Invalid Request");
                var method = methodElement.GetString()!;
                JsonElement? parameters = null;
                if (message.TryGetProperty("params", out var paramsElement))
                {
                    if (paramsElement.ValueKind == JsonValueKind.Object) parameters = paramsElement.Clone();
                    else if (paramsElement.ValueKind != JsonValueKind.Null)
                        return RpcErrorNode(id, -32602, "Invalid params");
                }
                if (!hasId) return null;

                switch (method)
                {
                    case "initialize":
                    {
                        string? requested = null;
                        if (parameters is { } p && p.TryGetProperty("protocolVersion", out var pv) &&
                            pv.ValueKind == JsonValueKind.String)
                            requested = pv.GetString();
                        var version = requested != null && SupportedVersions.Contains(requested)
                            ? requested : LatestVersion;
                        var result = new JsonObject
                        {
                            ["protocolVersion"] = version,
                            ["capabilities"] = new JsonObject
                            {
                                ["tools"] = new JsonObject { ["listChanged"] = false }
                            },
                            ["serverInfo"] = new JsonObject
                            {
                                ["name"] = "mingo-projects",
                                ["version"] = "1.0.0"
                            },
                            ["instructions"] =
                                "Use a project-scoped read or write tool token. Call discover_fields first and use the returned field, choice and member IDs with current versions."
                        };
                        return RpcResultNode(id, result);
                    }
                    case "ping":
                        return RpcResultNode(id, new JsonObject());
                    case "tools/list":
                    {
                        var allowed = new HashSet<string>(StringComparer.Ordinal) { "list_projects" };
                        if (access.ProjectId is Guid projectId && access.UserId is Guid userId)
                        {
                            var membership = await db.ProjectMembers.AsNoTracking()
                                .Where(m => m.ProjectId == projectId && m.UserId == userId)
                                .Join(db.Projects.AsNoTracking(), m => m.ProjectId, p => p.Id,
                                    (m, p) => new { m.Role, p.ArchivedAt })
                                .SingleOrDefaultAsync();
                            if (membership != null)
                            {
                                allowed.Add("discover_fields");
                                var canWrite = access.Scope == "write" &&
                                    membership.Role is "Owner" or "Editor" && membership.ArchivedAt == null;
                                foreach (var operation in canWrite
                                    ? ToolContract.WriteOperations : ToolContract.ReadOperations)
                                    allowed.Add(operation);
                            }
                        }
                        var list = new JsonArray();
                        foreach (var definition in ToolContract.Tools.Where(t => allowed.Contains(t.Name)))
                        {
                            list.Add(new JsonObject
                            {
                                ["name"] = definition.Name,
                                ["description"] = ToolContract.Descriptions.GetValueOrDefault(definition.Name, ""),
                                ["inputSchema"] = definition.InputSchema.DeepClone(),
                                ["outputSchema"] = definition.OutputSchema.DeepClone()
                            });
                        }
                        return RpcResultNode(id, new JsonObject { ["tools"] = list });
                    }
                    case "tools/call":
                    {
                        if (parameters is not { } p || !p.TryGetProperty("name", out var nameElement) ||
                            nameElement.ValueKind != JsonValueKind.String)
                            return RpcErrorNode(id, -32602, "Invalid params", "invalid_input");
                        var name = nameElement.GetString()!;
                        JsonElement arguments;
                        if (p.TryGetProperty("arguments", out var argsElement) &&
                            argsElement.ValueKind != JsonValueKind.Null)
                        {
                            if (argsElement.ValueKind != JsonValueKind.Object)
                                return RpcErrorNode(id, -32602, "Invalid params", "invalid_input");
                            arguments = argsElement.Clone();
                        }
                        else
                        {
                            using var empty = JsonDocument.Parse("{}");
                            arguments = empty.RootElement.Clone();
                        }
                        if (!ToolContract.Tools.Any(t => t.Name == name))
                        {
                            Guid? requestedProject = null;
                            if (arguments.TryGetProperty("projectId", out var pid) &&
                                pid.ValueKind == JsonValueKind.String && pid.TryGetGuid(out var projectGuid))
                                requestedProject = projectGuid;
                            await audit.Record(access.UserId, access.TokenId, access.ProjectId,
                                name, source, "unknown_tool", false);
                            return RpcErrorNode(id, -32602, "Unknown tool", "unknown_tool");
                        }
                        JsonElement payload;
                        try
                        {
                            payload = await tools.Call(name, arguments);
                        }
                        catch (Fault fault)
                        {
                            return RpcErrorNode(id, -32603, fault.Code, fault.Code);
                        }
                        var payloadNode = JsonNode.Parse(payload.GetRawText())!;
                        var isError = payloadNode["error"] is not null;
                        var callResult = new JsonObject
                        {
                            ["content"] = new JsonArray(new JsonObject
                            {
                                ["type"] = "text",
                                ["text"] = payload.GetRawText()
                            }),
                            ["structuredContent"] = payloadNode,
                            ["isError"] = isError
                        };
                        return RpcResultNode(id, callResult);
                    }
                    default:
                        return RpcErrorNode(id, -32601, "Method not found");
                }
            }

            if (isBatch)
            {
                var responses = new JsonArray();
                foreach (var item in root.EnumerateArray())
                {
                    var response = await ProcessMessage(item);
                    if (response != null) responses.Add(response);
                }
                if (responses.Count == 0)
                {
                    ctx.Response.StatusCode = StatusCodes.Status202Accepted;
                    return;
                }
                await WriteJson(ctx, responses, 200);
            }
            else
            {
                var response = await ProcessMessage(root);
                if (response == null)
                {
                    ctx.Response.StatusCode = StatusCodes.Status202Accepted;
                    return;
                }
                await WriteJson(ctx, response, 200);
            }
        }
    }
}
