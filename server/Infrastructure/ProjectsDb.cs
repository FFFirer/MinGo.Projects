using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Infrastructure;

public class ProjectsDb(DbContextOptions<ProjectsDb> options) : DbContext(options)
{
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<WorkItem> Items => Set<WorkItem>();
    public DbSet<Field> Fields => Set<Field>();
    public DbSet<ProjectView> Views => Set<ProjectView>();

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
        model.Entity<FieldValue>().HasOne<Choice>().WithMany()
            .HasForeignKey(x => new { x.FieldId, x.ChoiceId })
            .HasPrincipalKey(x => new { x.FieldId, x.Id }).OnDelete(DeleteBehavior.Restrict);
    }
}
