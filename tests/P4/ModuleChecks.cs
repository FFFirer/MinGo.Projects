using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using MinGo.Projects.Application;
using MinGo.Projects.Infrastructure;
using MinGo.Projects.Mcp;

static class ModuleChecks
{
    public static async Task Run(IServiceProvider services, string connection, Guid projectId, Guid itemId,
        Guid editorId, Guid fieldId, Guid choiceId)
    {
        using var scope = services.CreateScope();
        Type[] modules = [typeof(ProjectAccess), typeof(ProjectService), typeof(IdentityService), typeof(FieldService),
            typeof(ItemService), typeof(QueryService), typeof(IntegrationService), typeof(ToolContract)];
        foreach (var module in modules)
        {
            var instance = scope.ServiceProvider.GetRequiredService(module);
            if (!ReferenceEquals(instance, scope.ServiceProvider.GetRequiredService(module)))
                throw new Exception("Module must be scoped: " + module.Name);
        }
        var rules = typeof(ApplicationRules);
        foreach (var module in modules.Where(t => t.IsSubclassOf(rules)))
        {
            var instance = scope.ServiceProvider.GetRequiredService(module);
            foreach (var (name, dependency) in new[] {
                ("db", typeof(ProjectsDb)), ("current", typeof(CurrentUser)), ("access", typeof(ProjectAccess)) })
                if (!ReferenceEquals(rules.GetField(name, System.Reflection.BindingFlags.Instance |
                    System.Reflection.BindingFlags.NonPublic)!.GetValue(instance), scope.ServiceProvider.GetRequiredService(dependency)))
                    throw new Exception("Modules must share scoped " + name);
        }
        var assembly = typeof(ItemService).Assembly;
        if (assembly.GetType("MinGo.Projects.Application.Workspace") != null)
            throw new Exception("Legacy facade remains");
        foreach (var type in assembly.GetTypes().Where(t => t.Namespace == "MinGo.Projects.Application"))
        foreach (var method in type.GetMethods(System.Reflection.BindingFlags.DeclaredOnly |
            System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic |
            System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Static))
        foreach (var parameter in method.GetParameters())
            if (parameter.ParameterType.Namespace?.StartsWith("Microsoft.AspNetCore") == true ||
                parameter.ParameterType.Namespace == "MinGo.Projects.Mcp")
                throw new Exception("Application depends on transport: " + method.Name);

        var options = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(connection).Options;
        await using var verify = new ProjectsDb(options);
        var original = await verify.Items.AsNoTracking().SingleAsync(i => i.Id == itemId);
        var oldChoice = await verify.Set<MinGo.Projects.Domain.FieldValue>().AsNoTracking().Where(v => v.WorkItemId == itemId && v.FieldId == fieldId)
            .Select(v => v.ChoiceId).SingleAsync();
        var activities = await verify.Activities.CountAsync(a => a.WorkItemId == itemId);
        var bus = services.GetRequiredService<ProjectEventBus>();
        using var subscription = bus.Subscribe(projectId);
        var failingOptions = new DbContextOptionsBuilder<ProjectsDb>().UseSqlite(connection)
            .AddInterceptors(new FailAfterSave()).Options;
        await using var failing = new ProjectsDb(failingOptions);
        var items = new ItemService(failing, new CurrentUser { UserId = editorId }, bus,
            services.GetRequiredService<ExternalEventOptions>(), new ProjectAccess(failing, new CurrentUser { UserId = editorId }));
        try
        {
            await items.Move(projectId, itemId, ApplicationRules.Tag(original.Version),
                new MoveRequest(fieldId, choiceId, null, null));
            throw new Exception("Injected save failure was ignored");
        }
        catch (InjectedFailure) { }
        var unchanged = await verify.Items.AsNoTracking().SingleAsync(i => i.Id == itemId);
        if (unchanged.Rank != original.Rank || unchanged.Version != original.Version ||
            await verify.Set<MinGo.Projects.Domain.FieldValue>().Where(v => v.WorkItemId == itemId && v.FieldId == fieldId).Select(v => v.ChoiceId).SingleAsync() != oldChoice ||
            await verify.Activities.CountAsync(a => a.WorkItemId == itemId) != activities || subscription.Reader.TryRead(out _))
            throw new Exception("Failed move must roll back fields, ordering, version and activity without publishing success");
    }
    sealed class InjectedFailure : Exception;
    sealed class FailAfterSave : SaveChangesInterceptor
    {
        public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result,
            CancellationToken cancellationToken = default) => throw new InjectedFailure();
    }
}
