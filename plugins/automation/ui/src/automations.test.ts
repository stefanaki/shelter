import { entity } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { stepTitle } from "./automations";
import { translate } from "./i18n";

const en = translate("en");

test("an argument naming an entity of a known connection that is gone reads as one; text of its shape stays", () => {
  const lamp = entity("tapo.lamp", "tapo.light", {}, { name: "Desk lamp" });
  const title = (args: Record<string, string>) =>
    stepTitle(
      { target: "tapo.lamp", op: "tapo.light.set", args },
      [],
      { "tapo.lamp": lamp },
      en,
    );

  expect(title({ follow: "tapo.strip" })).toContain("Unknown device");
  expect(title({ file: "song.mp3" })).toContain("song.mp3");
  expect(title({ file: "song.mp3" })).not.toContain("Unknown device");
});
