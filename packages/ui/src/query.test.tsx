import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useQuery } from "./query";
import { fakeHost } from "./testing";

const cpu = (value: number) => ({ cores: value });

/** A page that draws its cluster's CPU as text. */
function Cpu({
  connection,
  hours = 6,
  refresh,
}: {
  connection: string | null;
  hours?: number;
  refresh?: number;
}) {
  const { data, error, loading } = useQuery(
    connection,
    "k8s.cpu",
    { hours },
    { refresh },
  );
  if (loading) return <p>loading</p>;
  return (
    <p>
      {data ? `cpu ${(data as { cores: number }).cores}` : "no data"}
      {error ? ` (${error})` : ""}
    </p>
  );
}

let host: ReturnType<typeof fakeHost>;
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers();
  host = fakeHost();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a query is a call to its target with its args, made again on refresh", async () => {
  render(<Cpu connection="k8s" refresh={60} />);
  expect(screen.getByText("loading")).toBeTruthy();
  expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
    ["k8s", "k8s.cpu", { hours: 6 }],
  ]);

  host.calls[0]!.resolve(cpu(2));
  await flush();
  expect(screen.getByText("cpu 2")).toBeTruthy();

  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(host.calls).toHaveLength(2);
  host.calls[1]!.resolve(cpu(3));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();
});

test("a query without refresh is called once, also when the page shows again", async () => {
  render(<Cpu connection="k8s" />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  await act(() => vi.advanceTimersByTimeAsync(600_000));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(host.calls).toHaveLength(1);
});

test("a refresh comes at most every 5 seconds", async () => {
  render(<Cpu connection="k8s" refresh={1} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(host.calls).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(host.calls).toHaveLength(2);
});

test("a failed call keeps the last data, shows why, and tells nobody else", async () => {
  render(<Cpu connection="k8s" refresh={60} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  host.calls[1]!.reject("connection 'k8s' is not running");
  await flush();
  expect(
    screen.getByText("cpu 2 (connection 'k8s' is not running)"),
  ).toBeTruthy();
  expect(host.notices).toEqual([]);
});

const setOnline = (online: boolean) =>
  act(() => host.store.setState({ online }));

test("a failed query is called again when the hub is back, with its data kept", async () => {
  render(<Cpu connection="k8s" refresh={60} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  setOnline(false);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  host.calls[1]!.reject("not connected");
  await flush();

  setOnline(true);
  await flush();
  expect(screen.getByText("cpu 2")).toBeTruthy();
  host.calls[2]!.resolve(cpu(3));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();
});

test("after such a retry, new args still start over", async () => {
  const { rerender } = render(<Cpu connection="k8s" hours={6} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  setOnline(false);
  rerender(<Cpu connection="k8s" hours={12} />);
  host.calls[1]!.reject("not connected");
  await flush();
  setOnline(true);
  await flush();
  host.calls[2]!.resolve(cpu(3));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();

  rerender(<Cpu connection="k8s" hours={24} />);
  expect(screen.getByText("loading")).toBeTruthy();
  host.calls[3]!.reject("no such range");
  await flush();
  expect(screen.getByText("no data (no such range)")).toBeTruthy();
});

test("new args start over; equal ones do not", async () => {
  const { rerender } = render(<Cpu connection="k8s" hours={6} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  rerender(<Cpu connection="k8s" hours={6} />);
  await flush();
  expect(host.calls).toHaveLength(1);

  rerender(<Cpu connection="k8s" hours={24} />);
  expect(screen.getByText("loading")).toBeTruthy();
  expect(host.calls[1]?.args).toEqual({ hours: 24 });
});

test("no calls while the page is hidden; one when it shows again", () => {
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  render(<Cpu connection="k8s" />);
  expect(host.calls).toHaveLength(0);

  visibility.mockReturnValue("visible");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(host.calls).toHaveLength(1);
});

test("no call until the target is set", async () => {
  const { rerender } = render(<Cpu connection={null} />);
  await flush();
  expect(host.calls).toHaveLength(0);
  expect(screen.getByText("loading")).toBeTruthy();

  rerender(<Cpu connection="k8s" />);
  expect(host.calls.map((c) => c.target)).toEqual(["k8s"]);
});

test("an older reply never replaces a newer one", async () => {
  render(<Cpu connection="k8s" refresh={60} />);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(host.calls).toHaveLength(2);
  host.calls[1]!.resolve(cpu(3));
  await flush();
  host.calls[0]!.resolve(cpu(2));
  await flush();
  expect(screen.getByText("cpu 3")).toBeTruthy();

  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(host.calls).toHaveLength(3); // one refresh timer, not two
});

test("another query's data is never drawn, not even for one render", async () => {
  const drawn: string[] = [];
  function Seen({ hours }: { hours: number }) {
    const { data } = useQuery("k8s", "k8s.cpu", { hours });
    drawn.push(`${hours}:${data ? (data as { cores: number }).cores : "-"}`);
    return null;
  }
  const { rerender } = render(<Seen hours={6} />);
  host.calls[0]!.resolve(cpu(2));
  await flush();
  rerender(<Seen hours={24} />);
  await flush();

  expect(drawn).toContain("6:2");
  expect(drawn.filter((d) => d.startsWith("24:"))).not.toContain("24:2");
});

test("reload asks again, with the data kept until the answer", async () => {
  let reload = () => {};
  function Reloads() {
    const query = useQuery("k8s", "k8s.cpu", {});
    reload = query.reload;
    return <p>{query.data ? "has data" : "none"}</p>;
  }
  render(<Reloads />);
  host.calls[0]!.reject("timed out");
  await flush();
  act(() => reload());
  expect(host.calls).toHaveLength(2);
  host.calls[1]!.resolve(cpu(2));
  await flush();
  expect(screen.getByText("has data")).toBeTruthy();

  act(() => reload());
  expect(host.calls).toHaveLength(3);
  expect(screen.getByText("has data")).toBeTruthy();
});
