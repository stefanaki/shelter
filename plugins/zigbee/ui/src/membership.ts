import { useEffect, useRef, useState } from "react";
import { zigbee } from "./calls";

const STATE_WAIT_MS = 3000;

export type Change = "add" | "remove";

interface Failure {
  member: string;
  change: Change;
}

export interface Membership {
  shown: readonly string[];
  changing: ReadonlyMap<string, Change>;
  failed: Failure | null;
  add(member: string): void;
  remove(member: string): void;
}

export function useMembership(
  connection: string,
  group: string,
  members: readonly string[],
): Membership {
  const [changing, setChanging] = useState<ReadonlyMap<string, Change>>(
    () => new Map(),
  );
  const [failed, setFailed] = useState<Failure | null>(null);
  // The waits for the state, which end with the group's card.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const waiting = timers.current;
    return () => {
      for (const timer of waiting) clearTimeout(timer);
    };
  }, []);

  // A later change of the same member is its own.
  const settle = (member: string, change: Change) =>
    setChanging((now) => {
      if (now.get(member) !== change) return now;
      const next = new Map(now);
      next.delete(member);
      return next;
    });

  // A change ends once the group's state shows it.
  useEffect(() => {
    setChanging((now) => {
      const done = [...now].filter(
        ([member, change]) => members.includes(member) === (change === "add"),
      );
      if (done.length === 0) return now;
      const next = new Map(now);
      for (const [member] of done) next.delete(member);
      return next;
    });
  }, [members]);

  const run = (member: string, change: Change) => {
    setFailed(null);
    setChanging((now) => new Map(now).set(member, change));
    const call =
      change === "add"
        ? zigbee.call(connection, "zigbee.add_to_group", { group, member })
        : zigbee.call(connection, "zigbee.remove_from_group", {
            group,
            member,
          });
    call.then(
      () => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          settle(member, change);
        }, STATE_WAIT_MS);
        timers.current.add(timer);
      },
      () => {
        settle(member, change);
        setFailed({ member, change });
      },
    );
  };

  const shown = [
    ...members,
    ...[...changing]
      .filter(
        ([member, change]) => change === "add" && !members.includes(member),
      )
      .map(([member]) => member),
  ];
  return {
    shown,
    changing,
    failed,
    add: (member) => run(member, "add"),
    remove: (member) => run(member, "remove"),
  };
}
