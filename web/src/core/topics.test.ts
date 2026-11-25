import { describe, expect, it } from "vitest";
import type { ChannelMessage } from "@shelter/sdk";
import { TopicWatches } from "./topics";

function setup() {
  const sent: object[] = [];
  const topics = new TopicWatches((msg) => {
    sent.push(msg);
    return true;
  });
  return { sent, topics };
}

const watch = (topic: string) => ({
  type: "channel",
  channel: "spotify.spectrum",
  do: "watch",
  topic,
});
const unwatch = (topic: string) => ({
  type: "channel",
  channel: "spotify.spectrum",
  do: "unwatch",
  topic,
});
const frame = (topic: string, n: number) =>
  ({
    type: "channel",
    channel: "spotify.spectrum",
    topic,
    bands: [n],
  }) as ChannelMessage;

describe("topic watches", () => {
  it("sends one watch for many views and one unwatch after the last", () => {
    const { sent, topics } = setup();
    const stopCard = topics.watch(
      "spotify.spectrum",
      "spotify.pc",
      () => undefined,
    );
    const stopDetail = topics.watch(
      "spotify.spectrum",
      "spotify.pc",
      () => undefined,
    );
    stopCard();
    expect(sent).toEqual([watch("spotify.pc")]);

    stopDetail();
    stopDetail();
    expect(sent).toEqual([watch("spotify.pc"), unwatch("spotify.pc")]);
  });

  it("gives a topic's messages to its listeners only", () => {
    const { topics } = setup();
    const pc: unknown[] = [];
    const desk: unknown[] = [];
    topics.watch("spotify.spectrum", "spotify.pc", (m) =>
      pc.push((m as { bands?: unknown }).bands),
    );
    topics.watch("spotify.spectrum", "spotify.desk", (m) => desk.push(m));

    topics.deliver(frame("spotify.pc", 7));
    topics.deliver({ type: "channel", channel: "pairing" });

    expect(pc).toEqual([[7]]);
    expect(desk).toEqual([]);
  });

  it("stops listening when a view stops watching", () => {
    const { topics } = setup();
    const got: unknown[] = [];
    const stop = topics.watch("spotify.spectrum", "spotify.pc", (m) =>
      got.push(m),
    );
    stop();

    topics.deliver(frame("spotify.pc", 1));

    expect(got).toEqual([]);
  });

  it("watches again on a new socket", () => {
    const { sent, topics } = setup();
    topics.watch("spotify.spectrum", "spotify.pc", () => undefined);

    topics.connected();

    expect(sent).toEqual([watch("spotify.pc"), watch("spotify.pc")]);
  });

  it("watches a connection's topics again when it runs anew", () => {
    const { sent, topics } = setup();
    topics.watch("spotify.spectrum", "spotify.pc", () => undefined);
    topics.watch("spotify_2.spectrum", "spotify_2.pc", () => undefined);
    sent.length = 0;

    topics.running("spotify");

    expect(sent).toEqual([watch("spotify.pc")]);
  });

  it("unwatches while the page is hidden and watches again when it shows", () => {
    const { sent, topics } = setup();
    topics.watch("spotify.spectrum", "spotify.pc", () => undefined);

    topics.setHidden(true);
    topics.connected();
    const stop = topics.watch(
      "spotify.spectrum",
      "spotify.desk",
      () => undefined,
    );
    stop();
    topics.setHidden(false);

    expect(sent).toEqual([
      watch("spotify.pc"),
      unwatch("spotify.pc"),
      watch("spotify.pc"),
    ]);
  });
});
