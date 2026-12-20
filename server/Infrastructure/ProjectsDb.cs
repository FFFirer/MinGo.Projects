using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Infrastructure;

public class ProjectsDb(DbContextOptions<ProjectsDb> options) : DbContext(options)
{
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<WorkItem> Items => Set<WorkItem>();
    public DbSet<Field> Fields => Set<Field>();
    public DbSet<ProjectView> Views => Set<ProjectView>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<ProjectMember> ProjectMembers => Set<ProjectMember>();
    public DbSet<Comment> Comments => Set<Comment>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<ToolToken> ToolTokens => Set<ToolToken>();
    public DbSet<ToolInvocation> ToolInvocations => Set<ToolInvocation>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<WorkItem>().Property(i => i.Version).IsConcurrencyToken();
        model.Entity<WorkItem>().HasIndex(i => new { i.ProjectId, i.Number }).IsUnique();
        model.Entity<WorkItem>().HasIndex(i => new { i.ProjectId, i.IsArchived, i.Rank, i.Id });
        model.Entity<FieldValue>().HasOne<Field>().WithMany().HasForeignKey(v => v.FieldId);
        model.Entity<SelectedChoice>().HasKey(s => new { s.WorkItemId, s.FieldId, s.ChoiceId });
        model.Entity<SelectedChoice>().HasOne<FieldValue>().WithMany(v => v.Selections)
            .HasForeignKey(s => new { s.WorkItemId, s.FieldId });
        model.Entity<SelectedChoice>().HasOne<Choice>().WithMany()
            .HasForeignKey(s => new { s.FieldId, s.ChoiceId })
            .HasPrincipalKey(c => new { c.FieldId, c.Id }).OnDelete(DeleteBehavior.Restrict);
        model.Entity<Field>().HasIndex(x => new { x.ProjectId, x.Key }).IsUnique();
        model.Entity<WorkItem>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        model.Entity<FieldValue>().HasKey(x => new { x.WorkItemId, x.FieldId });
        model.Entity<ProjectView>().ToTable("Views");
        model.Entity<ProjectView>().HasIndex(v => new { v.ProjectId, v.Name }).IsUnique();
        model.Entity<ProjectView>().HasOne<Project>().WithMany()
            .HasForeignKey(v => v.ProjectId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<SelectedUser>().HasKey(s => new { s.WorkItemId, s.FieldId, s.UserId });
        model.Entity<SelectedUser>().HasOne<FieldValue>().WithMany(v => v.Users)
            .HasForeignKey(s => new { s.WorkItemId, s.FieldId }).OnDelete(DeleteBehavior.Cascade);
        model.Entity<SelectedUser>().HasOne<AppUser>().WithMany()
            .HasForeignKey(s => s.UserId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<AppUser>().HasIndex(u => u.NormalizedUsername).IsUnique();
        model.Entity<ProjectMember>().HasKey(m => new { m.ProjectId, m.UserId });
        model.Entity<ProjectMember>().HasOne<Project>().WithMany()
            .HasForeignKey(m => m.ProjectId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<ProjectMember>().HasOne<AppUser>().WithMany()
            .HasForeignKey(m => m.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<ProjectMember>().HasIndex(m => m.UserId);
        model.Entity<Comment>().HasOne<WorkItem>().WithMany()
            .HasForeignKey(c => c.WorkItemId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Comment>().HasOne<AppUser>().WithMany()
            .HasForeignKey(c => c.AuthorId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<Comment>().HasIndex(c => new { c.WorkItemId, c.CreatedAt });
        model.Entity<Activity>().HasOne<WorkItem>().WithMany()
            .HasForeignKey(a => a.WorkItemId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Activity>().HasOne<AppUser>().WithMany()
            .HasForeignKey(a => a.ActorId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<Activity>().HasIndex(a => new { a.WorkItemId, a.CreatedAt });
        model.Entity<WorkItem>().HasOne<WorkItem>().WithMany()
            .HasForeignKey(i => i.ParentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<WorkItem>().HasIndex(i => i.ParentId);
        model.Entity<FieldValue>().HasOne<Choice>().WithMany()
            .HasForeignKey(x => new { x.FieldId, x.ChoiceId })
            .HasPrincipalKey(x => new { x.FieldId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        model.Entity<ToolToken>().HasIndex(t => t.TokenHash).IsUnique();
        model.Entity<ToolToken>().HasIndex(t => new { t.UserId, t.CreatedAt });
        model.Entity<ToolToken>().HasOne<AppUser>().WithMany()
            .HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<ToolToken>().HasOne<Project>().WithMany()
            .HasForeignKey(t => t.ProjectId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<ToolInvocation>().HasIndex(i => new { i.UserId, i.CreatedAt });
        model.Entity<ToolInvocation>().HasIndex(i => new { i.TokenId, i.CreatedAt });
        model.Entity<ToolInvocation>().HasIndex(i => new { i.ProjectId, i.CreatedAt });
    }
}
