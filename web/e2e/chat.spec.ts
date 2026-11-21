// The chat on AI Elements (slices 29, 37d4): a long run with a wide table and a code block.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const NOW = Date.UTC(2026, 10, 20, 10, 30) / 1000;

const step = (call: string, operation: string, args: Record<string, unknown>, result: string) => ({
  call, operation, args, status: "ok", error: null, duration: 0.4, result,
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

const RUNS = [
  {
    id: "r0", session: "s1", client: "c1", role: "owner", model: "qwen3:14b", started_at: NOW - 600, duration: 2,
    outcome: "ok", error: "", spoken: false, request: "Dim the lights for a film", reply: "Done: the desk lamp is at 20%.",
    steps: [step("c0", "light.set", { entity: "tapo_desk.light", brightness: 20 }, '{"ok": true}')],
    shown: [], input_tokens: 0, output_tokens: 0,
  },
  {
    id: "r1", session: "s1", client: "c1", role: "owner", model: "qwen3:14b", started_at: NOW - 60, duration: 9,
    outcome: "ok", error: "", spoken: false, request: "Is anything broken in the cluster? Show me the desk lamp too.",
    reply: REPLY,
    steps: [
      step("c1", "load_tools", { plugin: "k8s" }, "loaded k8s"),
      step("c2", "k8s.unhealthy_pods", {}, '{"kind": "table", "rows": 3}'),
      step("c3", "state", { entities: ["k8s.alerts"] }, '{"k8s.alerts": {"status": "live", "value": {"alerts": []}}}'),
      step("c4", "show", { entities: ["tapo_desk.light"] }, "shown"),
    ],
    shown: [{ entities: ["tapo_desk.light"] }],
    input_tokens: 0, output_tokens: 0,
  },
];

test("a long run with a wide table and a code block stays in its column", async ({ page }, info) => {
  await openShell(page, "/#/chat", { agent: true, runs: RUNS, runningClock: true });
  const chat = page.locator('[data-scroll="chat"] > [data-slot="scroll-area"] > [data-radix-scroll-area-viewport]');
  await expect(page.getByRole("cell", { name: "CrashLoopBackOff" })).toBeVisible();
  await expect(page.getByRole("button", { name: "k8s.unhealthy_pods" })).toBeVisible();
  // Stuck to the bottom: the last line of the answer is in view.
  await expect(page.getByText("The desk lamp is on, as you left it.")).toBeInViewport();
  expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The table scrolls sideways inside the message on a phone; the code wraps.
  const table = page.locator("table").locator("xpath=ancestor::*[@data-radix-scroll-area-viewport][1]");
  if (info.project.name === "phone") expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const code = page.locator("pre", { hasText: "kubectl" });
  expect(await code.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (info.project.name === "desktop") await expect(page.getByRole("complementary", { name: "Conversations" })).toBeVisible();
  await checkScreen(page, "chat-long");

  await page.getByRole("button", { name: "state · k8s.alerts" }).click();
  await expect(page.getByText("Result").first()).toBeVisible();
  // The wheel unsticks the conversation from its end, as a person scrolling up does.
  await chat.hover();
  await page.mouse.wheel(0, -400);
  await expect(page.getByRole("button", { name: "Go to the latest" })).toBeVisible();
  await page.getByText("Is anything broken in the cluster?").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await checkScreen(page, "chat-step-open");
});

test("an empty chat offers starters", async ({ page }) => {
  await openShell(page, "/#/chat", { agent: true, runningClock: true });
  await expect(page.getByRole("button", { name: "Dim the lights" })).toBeVisible();
  await checkScreen(page, "chat-empty");
});
