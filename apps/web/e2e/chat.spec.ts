import { expect, test } from "@playwright/test";
import type { AgentRunOut, Step } from "../src/core/agent.gen";
import { NOW } from "./admin";
import { DROP, savedRun } from "./agent";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const step = (
  call: string,
  target: string | null,
  op: string,
  args: Step["args"],
  result: string,
): Step => ({
  call,
  target,
  op,
  args,
  status: "ok",
  error: null,
  duration: 0.4,
  result,
});

const TABLE = [
  "| Namespace | Pod | Status | Restarts | Node | Image |",
  "|---|---|---|---:|---|---|",
  "| media | jellyfin-transcoder-6c9f0-x0k2p | CrashLoopBackOff | 37 | node-a.lan | ghcr.io/jellyfin/jellyfin:10.11.2 |",
  "| monitoring | prometheus-node-exporter-6c9f1-x1k2p | Pending | 0 | node-b.lan | quay.io/prometheus/node-exporter:v1.9.1 |",
  "| home | zigbee2mqtt-bridge-6c9f2-x2k2p | ImagePullBackOff | 12 | node-c.lan | koenkk/zigbee2mqtt:2.6.0 |",
].join("\n");

const CODE = [
  "```",
  "kubectl -n media logs deploy/jellyfin-transcoder --previous --tail=50 | grep -E 'ffmpeg exited with code [0-9]+' --color=never",
  "```",
].join("\n");

const REPLY = [
  "Three pods are unhealthy. The transcoder restarts every few minutes; its previous log ends with an ffmpeg exit, which points at the hardware decoder.",
  "",
  TABLE,
  "",
  "To read the last lines before the crash:",
  "",
  CODE,
  "",
  "The desk lamp is on, as you left it.",
].join("\n");

const RUNS: AgentRunOut[] = [
  savedRun("r0", "Dim the lights for a film", {
    started_at: NOW - 600,
    duration: 2,
    reply: "Done: the desk lamp is at 20%.",
    steps: [
      step(
        "c0",
        "fixture.desk",
        "fixture.light.set",
        { brightness: 20 },
        '{"ok": true}',
      ),
    ],
  }),
  savedRun(
    "r1",
    "Is anything broken in the cluster? Show me the desk lamp too.",
    {
      duration: 9,
      reply: REPLY,
      steps: [
        step("c1", null, "load_tools", { plugin: "k8s" }, "loaded k8s"),
        step(
          "c2",
          "k8s",
          "k8s.unhealthy_pods",
          {},
          '{"kind": "table", "rows": 3}',
        ),
        step(
          "c3",
          null,
          "state",
          { entities: ["k8s.alerts"] },
          '{"k8s.alerts": {"status": "live", "value": {"alerts": []}}}',
        ),
        step("c4", null, "show", { entities: ["fixture.desk"] }, "shown"),
      ],
      shown: [{ entities: ["fixture.desk"] }],
    },
  ),
];

test("a long run with a wide table and a code block stays in its column", async ({
  page,
}, info) => {
  await openShell(page, "/#/chat", {
    agent: true,
    runs: RUNS,
    runningClock: true,
  });
  const chat = page.locator(
    '[data-scroll="chat"] > [data-slot="scroll-area"] > [data-radix-scroll-area-viewport]',
  );
  await expect(
    page.getByRole("cell", { name: "CrashLoopBackOff" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "k8s.unhealthy_pods · k8s" }),
  ).toBeVisible();
  // Stuck to the bottom: the last line of the answer is in view.
  await expect(
    page.getByText("The desk lamp is on, as you left it."),
  ).toBeInViewport();
  expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  // The table scrolls sideways inside the message on a phone; the code wraps.
  const table = page
    .locator("table")
    .locator("xpath=ancestor::*[@data-radix-scroll-area-viewport][1]");
  if (info.project.name === "phone")
    expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
      true,
    );
  const code = page.locator("pre", { hasText: "kubectl" });
  expect(await code.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  if (info.project.name === "desktop")
    await expect(
      page.getByRole("complementary", { name: "Conversations" }),
    ).toBeVisible();
  // The shown card is no taller than what it shows, not its two cells (11rem): no hollow under it,
  // and nothing of it cut: past its cells' height its body would scroll.
  const shown = page.locator('[data-shown-card="fixture.desk"] [data-card]');
  await expect
    .poll(() => shown.evaluate((el) => el.getBoundingClientRect().height))
    .toBeLessThan(11 * 16);
  expect(
    await shown.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  ).toBe(true);
  // The dashboard's rule: capped at its cells, its body scrolls past them.
  await expect(shown.locator('[data-scroll="card"]')).toBeVisible();
  expect(
    await page
      .locator('[data-shown-card="fixture.desk"]')
      .evaluate((el) => getComputedStyle(el).maxHeight),
  ).not.toBe("none");
  await checkScreen(page, "chat-long");

  await page.getByRole("button", { name: "state · k8s.alerts" }).click();
  await expect(page.getByText("Result").first()).toBeVisible();
  // The wheel unsticks the conversation from its end, as a person scrolling up does.
  await chat.hover();
  await page.mouse.wheel(0, -400);
  await expect(
    page.getByRole("button", { name: "Go to the latest" }),
  ).toBeVisible();
  await page
    .getByText("Is anything broken in the cluster?")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await checkScreen(page, "chat-step-open");
});

test("an empty chat offers starters", async ({ page }) => {
  await openShell(page, "/#/chat", { agent: true, runningClock: true });
  await expect(
    page.getByRole("button", { name: "Dim the lights" }),
  ).toBeVisible();
  await checkScreen(page, "chat-empty");
});

test("a request asks before it acts, over the agent connection's channel", async ({
  page,
}) => {
  await openShell(page, "/#/chat", { agent: true, runningClock: true });
  await page.getByLabel("Ask Shelter…").fill("Turn off the desk lamp");
  await page.getByRole("button", { name: "Send" }).click();
  // The hub's request carries its id; the answer names it.
  const card = page.getByRole("alertdialog", { name: "Allow this?" });
  await expect(
    card.getByText('fixture.light.set fixture.desk {"on":false}'),
  ).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("The desk lamp is off.")).toBeVisible();
  await expect(page.locator('[data-step="c1"]')).toHaveAttribute(
    "data-status",
    "ok",
  );
  // A message on another connection's channel is not the agent's.
  await expect(page.getByText("Not for the chat.")).toHaveCount(0);
});

test("a socket lost mid-run ends the run, and the next one reopens the channel", async ({
  page,
}) => {
  await openShell(page, "/#/chat", { agent: true, runningClock: true });
  await page.getByLabel("Ask Shelter…").fill(DROP);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.locator("[data-run]").last().getByText("Not connected to the hub"),
  ).toBeVisible();
  // The new socket's hello opens the channel again; its status has the saved run.
  await expect(
    page.locator("[data-run]").last().getByText("Stopped."),
  ).toBeVisible();
  await expect(page.getByLabel("Ask Shelter…")).toBeEnabled();
});

test("a camera in an answer keeps its cells' height; a light stays as tall as it shows", async ({
  page,
}) => {
  await openShell(page, "/#/chat", {
    agent: true,
    cards: true,
    runs: [
      savedRun("r0", "Show me the camera and the desk lamp", {
        reply: "Here they are.",
        steps: [
          step(
            "c0",
            null,
            "show",
            { entities: ["webcam.camera_default", "fixture.desk"] },
            "shown",
          ),
        ],
        shown: [{ entities: ["webcam.camera_default", "fixture.desk"] }],
      }),
    ],
  });
  const height = (id: string) =>
    page
      .locator(`[data-shown-card="${id}"] [data-card]`)
      .evaluate((el) => el.getBoundingClientRect().height);
  // The camera's default size is 3 cells tall: 3 × 5rem and 2 gaps of 1rem.
  await expect
    .poll(() => height("webcam.camera_default"))
    .toBeGreaterThanOrEqual(17 * 16 - 1);
  await expect.poll(() => height("fixture.desk")).toBeLessThan(11 * 16);
});
