import { describe, expect, it } from "vitest";
import { fieldLabel, labelOf } from "./labels";

describe("labelOf", () => {
  it.each([
    ["rain_prob", "Rain prob"],
    ["latest_at", "Latest at"],
    ["ca_cert", "CA cert"],
    ["latestAt", "Latest at"],
    ["ip-address", "IP address"],
    ["PC_name", "PC name"],
    ["Brightness", "Brightness"],
  ])("gives %s as %s", (key, label) => {
    expect(labelOf(key)).toBe(label);
  });
});

// As Pydantic writes a model's schema: a title on each field, generated from its key unless
// the model wrote one.
const WEATHER = {
  type: "object",
  title: "WeatherState",
  properties: {
    rain_prob: {
      type: "integer",
      title: "Rain probability",
      "x-shelter-unit": "%",
      description: "The chance of rain in the next hour",
    },
    latest_at: { type: "number", title: "Latest At" },
    current: { $ref: "#/$defs/Current" },
    days: { type: "array", items: { $ref: "#/$defs/Day" } },
    alert: {
      anyOf: [{ $ref: "#/$defs/Alert" }, { type: "null" }],
      title: "Weather alert",
    },
  },
  $defs: {
    Current: {
      type: "object",
      title: "Current",
      properties: {
        temperature: { type: "number", "x-shelter-unit": "°C" },
      },
    },
    Day: {
      type: "object",
      title: "Day",
      properties: {
        high: { type: "number", title: "High", "x-shelter-unit": "°C" },
      },
    },
    Alert: {
      type: "object",
      title: "Alert",
      properties: { level: { type: "string", title: "Level" } },
    },
  },
};

describe("fieldLabel", () => {
  it("takes a field's title, unit and description from its schema", () => {
    expect(fieldLabel(WEATHER, "rain_prob")).toEqual({
      label: "Rain probability",
      trail: ["Rain probability"],
      unit: "%",
      description: "The chance of rain in the next hour",
    });
  });

  it("puts the key's label in place of a title Pydantic generated from it", () => {
    expect(fieldLabel(WEATHER, "latest_at").label).toBe("Latest at");
  });

  it("follows references, lists and unions, and never names a field by its model", () => {
    expect(fieldLabel(WEATHER, "current.temperature")).toMatchObject({
      label: "Temperature",
      trail: ["Current", "Temperature"],
      unit: "°C",
    });
    expect(fieldLabel(WEATHER, "days.0.high")).toMatchObject({
      trail: ["Days", "High"],
      unit: "°C",
    });
    expect(fieldLabel(WEATHER, "alert").label).toBe("Weather alert");
    expect(fieldLabel(WEATHER, "alert.level").trail).toEqual([
      "Weather alert",
      "Level",
    ]);
  });

  it("labels a path the schema does not have, or with no schema, by its keys", () => {
    expect(fieldLabel(WEATHER, "wind.gust_speed")).toEqual({
      label: "Gust speed",
      trail: ["Wind", "Gust speed"],
      unit: null,
      description: null,
    });
    expect(fieldLabel(null, "rain_prob").label).toBe("Rain prob");
  });
});
