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
    public Guid UserId { get; init; }
    public Guid ProjectId { get; init; }
    public string Name { get; set; } = "";
    public string Scope { get; set; } = "read";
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
