using System.Collections.Concurrent;
using System.Threading.Channels;

namespace MinGo.Projects.Application;

public record ProjectEvent(string Type, Guid? ItemId, long? Version, Guid? SubjectUserId, DateTime At);

public sealed class ProjectEventBus
{
    readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Channel<ProjectEvent>>> subscriptions = new();

    public Subscription Subscribe(Guid projectId)
    {
        var id = Guid.NewGuid();
        var channel = Channel.CreateUnbounded<ProjectEvent>(new UnboundedChannelOptions { SingleReader = true });
        var set = subscriptions.GetOrAdd(projectId, _ => new ConcurrentDictionary<Guid, Channel<ProjectEvent>>());
        set[id] = channel;
        return new Subscription(() => {
            if (subscriptions.TryGetValue(projectId, out var current)) current.TryRemove(id, out _);
            channel.Writer.TryComplete();
        }, channel.Reader);
    }

    public void Publish(Guid projectId, ProjectEvent item)
    {
        if (!subscriptions.TryGetValue(projectId, out var set)) return;
        foreach (var channel in set.Values) channel.Writer.TryWrite(item);
    }

    public sealed class Subscription : IDisposable
    {
        readonly Action dispose;
        public ChannelReader<ProjectEvent> Reader { get; }
        public Subscription(Action dispose, ChannelReader<ProjectEvent> reader)
        {
            this.dispose = dispose; Reader = reader;
        }
        public void Dispose() => dispose();
    }
}
