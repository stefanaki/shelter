import type { ConnectionOut, PendingOut } from "@shelter/sdk";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useHub } from "../core/hub";
import { parseRoute } from "../core/router";
import { connection } from "../core/testing";
import { shownPages } from "../core/view";
import { Frame } from "./Frame";
import { useNav } from "./nav";

const K8S = connection("k8s", {
  ui: {
    entry: "/plugins/k8s/ui/index.js",
    css: [],
    pages: [
      { id: "cluster", title: "Cluster", icon: "hard-drives", guests: true },
    ],
  },
});
const AGENT = connection("agent");
const PENDING: PendingOut[] = [
  { code: "123456", name: "TV", created_at: 0, expires_at: 9e9 },
  { code: "654321", name: "Tablet", created_at: 0, expires_at: 9e9 },
];

function signIn(
  role: "owner" | "guest",
  connections: ConnectionOut[] = [K8S, AGENT],
) {
  useHub.setState({
    client: {
      id: "c1",
      name: "phone",
      role,
      created_at: 0,
      last_seen_at: null,
    },
    connections,
    pages: shownPages(connections, role),
    pending: role === "owner" ? PENDING : null,
  });
}

function Shell() {
  const nav = useNav(parseRoute("#/"));
  return (
    <Frame nav={nav} title="Home">
      <p>content</p>
    </Frame>
  );
}

/** The labels each navigation (rail and tab bar) lists, in order. */
function navs(): string[][] {
  return screen.getAllByRole("navigation", { name: "Navigation" }).map((nav) =>
    within(nav)
      .getAllByRole("link")
      .map((a) => a.textContent ?? ""),
  );
}

beforeEach(() => useHub.getState().setLocale("en"));

test("an owner gets Home, Chat, the pages and Settings with the pending count", () => {
  signIn("owner");
  render(<Shell />);
  const [rail, tabs] = navs();
  expect(rail).toEqual(["Home", "Assistant", "Cluster", "Settings"]);
  // The tab bar puts the pages behind one Pages tab (a Sheet).
  expect(tabs).toEqual(["Home", "Assistant", "2Settings"]); // the badge sits on the icon
  expect(screen.getAllByLabelText("2")).toHaveLength(2); // the pending count, rail and tab
  expect(screen.getAllByRole("button", { name: /Pages/ })).toHaveLength(1);
});

test("Chat hides while no agent connection runs", () => {
  signIn("owner", [K8S, connection("agent", { status: "stopped" })]);
  render(<Shell />);
  const [rail] = navs();
  expect(rail).toEqual(["Home", "Cluster", "Settings"]);
});

test("a guest gets Home and the pages", () => {
  signIn("guest");
  render(<Shell />);
  const [rail, tabs] = navs();
  expect(rail).toEqual(["Home", "Cluster"]);
  expect(tabs).toEqual(["Home"]);
  expect(screen.getAllByRole("button", { name: /Pages/ })).toHaveLength(1);
});

test("the main column holds the view", () => {
  signIn("guest");
  const { container } = render(<Shell />);
  expect(
    within(container.querySelector('[data-scroll="main"]')!).getByText(
      "content",
    ),
  ).toBeTruthy();
});
