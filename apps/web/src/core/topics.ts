// Topics watched on connections' channels (architecture §4.5). Views of one topic share one
// watch. The hub forgets watches with the socket, and a connection's with each of its runs,
// so they are sent again on each hello and whenever a connection says it runs; a repeated
// watch counts once. While the page is hidden nobody sees the frames, so the hub is told to
// stop.
import type { ChannelMessage } from "@shelter/sdk";

export type TopicListener = (msg: ChannelMessage) => void;

interface Watch {
  channel: string;
  topic: string;
  listeners: Set<{ listener: TopicListener }>;
}

const keyOf = (channel: string, topic: string) => `${channel}\0${topic}`;

export class TopicWatches {
  private readonly watches = new Map<string, Watch>();
  private hidden = false;

  constructor(private readonly send: (msg: object) => boolean) {}

  watch(channel: string, topic: string, listener: TopicListener): () => void {
    const key = keyOf(channel, topic);
    let w = this.watches.get(key);
    if (!w) {
      w = { channel, topic, listeners: new Set() };
      this.watches.set(key, w);
      if (!this.hidden) this.tell(w, "watch");
    }
    const mine = { listener };
    const watch = w;
    watch.listeners.add(mine);
    return () => {
      if (!watch.listeners.delete(mine) || watch.listeners.size > 0) return;
      this.watches.delete(key);
      if (!this.hidden) this.tell(watch, "unwatch");
    };
  }

  /** A channel message from the hub: to the listeners of its topic, if it has one. */
  deliver(msg: ChannelMessage): void {
    const topic = msg.topic;
    if (typeof topic !== "string") return;
    for (const { listener } of this.watches.get(keyOf(msg.channel, topic))
      ?.listeners ?? [])
      listener(msg);
  }

  /** The hub said hello on a new socket: it knows no watches. */
  connected(): void {
    if (!this.hidden)
      for (const w of this.watches.values()) this.tell(w, "watch");
  }

  /** A connection runs, perhaps anew: its channels (`<connection>.<name>`) know no watches. */
  running(connection: string): void {
    if (this.hidden) return;
    for (const w of this.watches.values())
      if (w.channel.startsWith(`${connection}.`)) this.tell(w, "watch");
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    for (const w of this.watches.values())
      this.tell(w, hidden ? "unwatch" : "watch");
  }

  private tell(w: Watch, what: "watch" | "unwatch"): void {
    this.send({
      type: "channel",
      channel: w.channel,
      do: what,
      topic: w.topic,
    });
  }
}
