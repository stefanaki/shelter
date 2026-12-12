import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("the Bluetooth page: the paired devices, then what the scan found", async ({
  page,
}) => {
  await openShell(page, "/#/page/pipewire.bluetooth", { bluetooth: true });
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "Bluetooth" }),
  ).toBeVisible();
  const bluetooth = page.locator('[data-page="pipewire.bluetooth"]');
  // One name: the page is Bluetooth, its parts what is paired and what is in range (B2).
  await expect(bluetooth.getByRole("heading")).toHaveText([
    "Paired",
    "In range",
  ]);
  // The headset on Home is listed, paired (B1).
  await expect(bluetooth.getByText("EDIFIER WH700NB Pro")).toBeVisible();
  await expect(bluetooth.getByText("Not connected")).toBeVisible();
  await expect(
    bluetooth.getByRole("button", { name: "Connect", exact: true }),
  ).toHaveCount(1);
  await expect(bluetooth.getByRole("button", { name: "Forget" })).toHaveCount(
    4,
  );
  await expect(bluetooth.getByText("Unknown device")).toBeVisible();
  await expect(bluetooth.getByText("Sony WH-1000XM5")).toBeVisible();
  await checkScreen(page, "bluetooth");

  await bluetooth.getByRole("button", { name: "Forget" }).nth(1).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Forget EDIFIER WH700NB Pro?");
});
