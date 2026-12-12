import type { ChannelMessage } from "@shelter/sdk";

type TopicListener = (msg: ChannelMessage) => void;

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

  deliver(msg: ChannelMessage): void {
    const topic = msg.topic;
    if (typeof topic !== "string") return;
    for (const { listener } of this.watches.get(keyOf(msg.channel, topic))
      ?.listeners ?? []) {
      try {
        listener(msg);
      } catch (err) {
        console.error("topic listener failed", err);
      }
    }
  }

  connected(): void {
    if (!this.hidden)
      for (const w of this.watches.values()) this.tell(w, "watch");
  }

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
