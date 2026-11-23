import { usePageRoute, type PageOut, type PluginUi } from "@shelter/sdk";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { useRoute } from "../core/router";
import { connection } from "../core/testing";
import { resetDashboard } from "../dashboard/store";
import { setLocalUis } from "../host/loader";
import { Shell } from "./App";

const CLUSTER: PageOut = { id: "k8s.cluster", title: "Cluster", icon: "chart-line", connection: "k8s", entities: [], queries: [] };

/** A page that shows where it is, opens a pod, sorts in place, and goes Back to the pods. */
function Places() {
  const route = usePageRoute();
  return (
    <div>
      <p data-testid="at">{route.path.join("/") || "top"}</p>
      <button onClick={() => route.navigate(["pod", "web"])}>Open</button>
      <button onClick={() => route.replace([...route.path, "sorted"])}>Sort</button>
      <button onClick={() => route.back(["pods"])}>Back</button>
    </div>
  );
}

const K8s: PluginUi = { page: () => <Places /> };

function App() {
  return <Shell route={useRoute()} />;
}

const at = () => screen.getByTestId("at").textContent;

/** A tab opened at `hash`, with no history of its own. */
function arrive(hash: string) {
  history.replaceState(null, "", hash);
  return render(<App />);
}

beforeEach(() => {
  localStorage.clear();
  resetDashboard();
  setLocalUis({ k8s: () => Promise.resolve({ default: K8s }) });
  act(() => {
    useHub.getState().handle({ type: "hello", client: { id: "c1", name: "phone", role: "owner", created_at: 0, last_seen_at: null }, version: "1", locale: "en" });
    useHub.getState().handle({ type: "sync", entities: [], connections: [connection("k8s")], pages: [CLUSTER] });
  });
});

test("Back goes to the previous place in the page, also after a reload", async () => {
  const { unmount } = arrive("#/page/k8s.cluster");
  await waitFor(() => expect(at()).toBe("top"));
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(at()).toBe("pod/web"));
  const entries = history.length;

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("top"));

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(at()).toBe("pod/web"));
  unmount();
  render(<App />); // a reload keeps the entries and their marks
  await waitFor(() => expect(at()).toBe("pod/web"));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("top"));
  expect(history.length).toBe(entries);
});

test("a place replaced in the page takes the entry's place: Back skips it", async () => {
  arrive("#/page/k8s.cluster");
  await waitFor(() => expect(at()).toBe("top"));
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(at()).toBe("pod/web"));
  const entries = history.length;

  fireEvent.click(screen.getByRole("button", { name: "Sort" }));
  await waitFor(() => expect(at()).toBe("pod/web/sorted"));
  fireEvent.click(screen.getByRole("button", { name: "Sort" }));
  await waitFor(() => expect(at()).toBe("pod/web/sorted/sorted"));
  expect(history.length).toBe(entries);

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("top"));
  expect(location.hash).toBe("#/page/k8s.cluster");
});

test("a second Back before the first lands does not leave the page", async () => {
  arrive("#/settings");
  location.hash = "#/page/k8s.cluster";
  await waitFor(() => expect(at()).toBe("top"));
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(at()).toBe("pod/web"));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("top"));
  await new Promise((done) => setTimeout(done, 50));
  expect(location.hash).toBe("#/page/k8s.cluster");
});

test("Back from a place linked from outside goes to its fallback, in place of the entry", async () => {
  arrive("#/page/k8s.cluster/pod/web");
  await waitFor(() => expect(at()).toBe("pod/web"));
  const entries = history.length;
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("pods"));
  expect(location.hash).toBe("#/page/k8s.cluster/pods");
  expect(history.length).toBe(entries);
});

test("Back from another view's entry does not leave the page", async () => {
  arrive("#/settings");
  location.hash = "#/page/k8s.cluster/pod/web";
  await waitFor(() => expect(at()).toBe("pod/web"));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("pods"));
});

test("the main column's scroll is kept per entry and put back after Back", async () => {
  const { container } = arrive("#/page/k8s.cluster");
  await waitFor(() => expect(at()).toBe("top"));
  const main = container.querySelector<HTMLElement>("[data-scroll='main'] [data-radix-scroll-area-viewport]")!;
  Object.defineProperty(main, "scrollHeight", { configurable: true, value: 3000 });
  Object.defineProperty(main, "clientHeight", { configurable: true, value: 800 });
  main.scrollTop = 1200;
  fireEvent.scroll(main);

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(at()).toBe("pod/web"));
  expect(main.scrollTop).toBe(0);

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe("top"));
  expect(main.scrollTop).toBe(1200);
});

test("a replaced place keeps the main column's scroll position", async () => {
  const { container } = arrive("#/page/k8s.cluster");
  await waitFor(() => expect(at()).toBe("top"));
  const main = container.querySelector<HTMLElement>("[data-scroll='main'] [data-radix-scroll-area-viewport]")!;
  Object.defineProperty(main, "scrollHeight", { configurable: true, value: 3000 });
  Object.defineProperty(main, "clientHeight", { configurable: true, value: 800 });
  main.scrollTop = 900;
  fireEvent.scroll(main);

  fireEvent.click(screen.getByRole("button", { name: "Sort" }));
  await waitFor(() => expect(at()).toBe("sorted"));
  expect(main.scrollTop).toBe(900);
});
