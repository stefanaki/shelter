// The Kubernetes plugin's Cluster page and its alerts card, from its build.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("the cluster page, its tables scrolling inside their own area", async ({
  page,
}, info) => {
  await openShell(page, "/#/page/k8s.cluster", { cluster: true });
  const cluster = page.locator('[data-page="k8s.cluster"]');
  await expect(
    cluster.getByRole("cell", { name: "KubeProxyDown" }),
  ).toBeVisible();
  await expect(
    cluster.getByRole("cell", { name: "jellyfin-transcoder-6c9f0-x0k2p" }),
  ).toBeVisible();
  await expect(cluster.locator(".recharts-surface")).toHaveCount(2);
  const pods = cluster.locator("[data-radix-scroll-area-viewport]", {
    has: page.getByRole("cell", { name: "Pending" }).first(),
  });
  expect(await pods.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(
    true,
  );
  if (info.project.name === "phone")
    expect(await pods.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
      true,
    );
  await checkScreen(page, "cluster");
  await cluster
    .getByRole("heading", { name: "Health", exact: true })
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await checkScreen(page, "cluster-health");
});

test("a guest sees the cluster page", async ({ page }) => {
  await openShell(page, "/#/page/k8s.cluster", {
    cluster: true,
    role: "guest",
  });
  const cluster = page.locator('[data-page="k8s.cluster"]');
  await expect(cluster.getByText("Nodes")).toBeVisible();
  await expect(
    cluster.getByRole("cell", { name: "KubeProxyDown" }),
  ).toBeVisible();
});

test("the alerts card on the dashboard", async ({ page }) => {
  await openShell(page, "/#/", { cluster: true });
  const card = page.locator('[data-card="k8s.alerts"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByText("3 firing")).toBeVisible();
  await checkScreen(page, "alerts-card");
  await expect(card).toHaveScreenshot("alerts-card-only.png");
});
