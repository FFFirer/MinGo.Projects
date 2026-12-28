namespace MinGo.Projects.Domain;

public class Project
{
    public string Description { get; set; } = "";
    public DateTime? ArchivedAt { get; set; }
    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Name { get; set; }
    public List<Field> Fields { get; } = [];
}

public class Field
{
    public string Type { get; init; } = "SingleSelect";
    public string? DefaultJson { get; set; }
    public int Position { get; set; }
    public bool Disabled { get; set; }
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Name { get; set; }
    public required string Key { get; init; }
    public List<Choice> Choices { get; } = [];
}

public class Choice
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid FieldId { get; init; }
    public required string Name { get; set; }
    public int Position { get; set; }
    public string? Color { get; set; }
}

public class WorkItem
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Title { get; set; }
    public string Body { get; set; } = "";
    public int Number { get; init; }
    public string Rank { get; set; } = "";
    public Guid? ParentId { get; set; }
    public bool IsArchived { get; set; }
    public DateTime? TrashedAt { get; set; }
    public Guid? TrashedById { get; set; }
    public long Version { get; set; } = 1;
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public List<FieldValue> Values { get; } = [];
}

public class FieldValue
{
    public Guid WorkItemId { get; init; }
    public Guid FieldId { get; init; }
    public Guid? ChoiceId { get; set; }
    public string? Text { get; set; }
    public double? Numeric { get; set; }
    public DateOnly? Date { get; set; }
    public bool? Flag { get; set; }
    public List<SelectedChoice> Selections { get; } = [];
    public List<SelectedUser> Users { get; } = [];
}

public class SelectedChoice
{
    public Guid WorkItemId { get; init; }
    public Guid FieldId { get; init; }
    public Guid ChoiceId { get; init; }
}

public class SelectedUser
{
    public Guid WorkItemId { get; init; }
    public Guid FieldId { get; init; }
    public Guid UserId { get; init; }
}

public class AppUser
{
    public bool IsAdmin { get; init; }
    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Username { get; init; }
    public string NormalizedUsername { get; init; } = "";
    public required string DisplayName { get; set; }
    public string PasswordHash { get; set; } = "";
    public string PasswordSalt { get; set; } = "";
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class ProjectMember
{
    public Guid ProjectId { get; init; }
    public Guid UserId { get; init; }
    public string Role { get; set; } = "Viewer";
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class Comment
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public Guid WorkItemId { get; init; }
    public Guid AuthorId { get; init; }
    public required string Body { get; set; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class Activity
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public Guid WorkItemId { get; init; }
    public Guid ActorId { get; init; }
    public required string Type { get; init; }
    public string? Field { get; init; }
    public Guid? FieldId { get; init; }
    public string? OldValueJson { get; init; }
    public string? NewValueJson { get; init; }
    public string? Summary { get; init; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class ProjectView
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Name { get; set; }
    public string ConfigJson { get; set; } = "{}";
    public bool IsDefault { get; set; }
    public int Position { get; set; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class ToolToken
{
    public Guid Id { get; init; } = Guid.NewGuid();
    /// <summary>签发账户。令牌不绑定项目与读写范围，权限等同于该账户的当前成员资格。</summary>
    public Guid UserId { get; init; }
    public string Name { get; set; } = "";
    /// <summary>SHA-256 digest of the issued plaintext token. Plaintext is never persisted.</summary>
    public string TokenHash { get; init; } = "";
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public DateTime? RevokedAt { get; set; }
}

public class ToolInvocation
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid? UserId { get; set; }
    public Guid? TokenId { get; set; }
    public Guid? ProjectId { get; set; }
    public string Tool { get; set; } = "";
    public string Source { get; set; } = "unspecified";
    public string Result { get; set; } = "ok";
    public bool Success { get; set; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
}

public class ExternalIntegration
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Source { get; init; }
    public string Secret { get; set; } = "";
    public string ConfigJson { get; set; } = "{}";
    public bool Enabled { get; set; } = true;
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class ExternalEvent
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Source { get; init; }
    public required string ExternalEventId { get; init; }
    public required string Type { get; init; }
    public string Outcome { get; set; } = "processing";
    public string PayloadJson { get; set; } = "{}";
    public string SourceChainJson { get; set; } = "[]";
    public DateTime ReceivedAt { get; init; } = DateTime.UtcNow;
}

public class IssueMapping
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Source { get; init; }
    public required string ExternalObjectId { get; init; }
    public string Repository { get; set; } = "";
    public int IssueNumber { get; set; }
    public Guid WorkItemId { get; init; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class ExternalRun
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public Guid WorkItemId { get; init; }
    public required string Source { get; init; }
    public required string ExternalRunId { get; init; }
    public required string Status { get; set; }
    public string? Summary { get; set; }
    public string? ResultJson { get; set; }
    public string? Reference { get; set; }
    public DateTime ReceivedAt { get; init; } = DateTime.UtcNow;
}

public class WebhookEndpoint
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public required string Name { get; set; }
    public required string Url { get; set; }
    public required string Secret { get; set; }
    public bool Enabled { get; set; } = true;
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class WebhookDelivery
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProjectId { get; init; }
    public Guid EndpointId { get; init; }
    public Guid EventId { get; init; }
    public required string EventType { get; init; }
    public string PayloadJson { get; set; } = "{}";
    public string Status { get; set; } = "pending";
    public int Attempts { get; set; }
    public int MaxAttempts { get; set; } = 5;
    public DateTime NextAttemptAt { get; set; } = DateTime.UtcNow;
    public int? LastStatusCode { get; set; }
    public string? LastError { get; set; }
    public string? LastResponse { get; set; }
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAt { get; set; }
}

public class WebhookDeliveryAttempt
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid DeliveryId { get; init; }
    public int Attempt { get; init; }
    public int? StatusCode { get; init; }
    public bool Success { get; init; }
    public string? Error { get; set; }
    public string? ResponseBody { get; set; }
    public DateTime AttemptedAt { get; init; } = DateTime.UtcNow;
}
