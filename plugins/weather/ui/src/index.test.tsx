import { CloudRainIcon, MoonIcon, SunIcon } from "@phosphor-icons/react";
import type { CardSizes, EntityUi, PluginUi } from "@shelter/sdk";
import { render, screen } from "@testing-library/react";
import { Card, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { iconFor } from "./conditions";
import WeatherUi from "./index";
import type { ForecastState } from "./types.gen";

const ID = "weather.home";

const hours = Array.from({ length: 24 }, (_, i) => ({
  time: `2026-11-20T${String((14 + i) % 24).padStart(2, "0")}:00`,
  temperature: 18 - i / 4,
  code: 61,
  precip_prob: 40,
  precip_mm: 0.4,
  snow_cm: 0,
  gust: 18,
  is_day: i < 4,
}));

const value: ForecastState = {
  location: "Athens",
  temperature: 18.4,
  code: 2,
  rain_peak_mm: 0.4,
  rain_prob: 40,
  snow_cm: 0,
  gust_max: 18,
  thunder: false,
  alert: "Rain from 14:00, up to 0.4 mm/h (40%)",
  units: { temperature: "°C", wind_speed: "km/h" },
  current: {
    time: "2026-11-20T14:15",
    temperature: 18.4,
    apparent: 17,
    humidity: 61,
    code: 2,
    wind_speed: 11.2,
    is_day: true,
  },
  hourly: hours,
  daily: [
    {
      date: "2026-11-20",
      code: 2,
      max: 21,
      min: 11,
      precip_prob: 10,
      sunrise: "2026-11-20T07:05",
      sunset: "2026-11-20T17:10",
    },
    {
      date: "2026-11-21",
      code: 61,
      max: 19.5,
      min: 12.5,
      precip_prob: 80,
      sunrise: "2026-11-21T07:06",
      sunset: "2026-11-21T17:09",
    },
  ],
};

function forecast(state: ForecastState | null = value) {
  const host = fakeHost([entity(ID, "weather.forecast", { ...state })]);
  const home = host.entity(ID);
  return state ? home : { ...home, state: null };
}

const card = (size: keyof CardSizes) => {
  forecast();
  return render(<Card ui={WeatherUi} id={ID} size={size} />);
};

const hourLabels = () =>
  screen.getAllByText(/^\d\d$/).map((e) => e.textContent);

test("the card's least size shows now, today's range and the next three hours", () => {
  const { container } = card("min");
  expect(screen.getByRole("img", { name: "Partly cloudy" })).toBeTruthy();
  expect(container.textContent).toContain("18°");
  expect(container.textContent).toContain("Partly cloudy · 11° / 21°");
  // One "now": the reading's; the hours start after it (D13).
  expect(hourLabels()).toEqual(["15", "16", "17"]);
  expect(container.textContent).not.toContain("Now");
  expect(container.textContent).not.toContain("Feels");
  expect(screen.queryByRole("table")).toBeNull();
});

test("the default card shows six hours and today's facts, sunrise and sunset in words", () => {
  const { container } = card("default");
  expect(hourLabels()).toEqual(["15", "16", "17", "18", "19", "20"]);
  expect(container.textContent).toContain("Feels 17°");
  expect(screen.getByText("Sunrise 07:05")).toBeTruthy();
  expect(screen.getByText("Sunset 17:10")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("the card takes the sky's colour: gold on a clear day, blue in the rain or at night", () => {
  const tone = (code: number, is_day: boolean) =>
    WeatherUi.entities["weather.forecast"].tone(
      forecast({ ...value, current: { ...value.current, code, is_day } }),
    );
  expect(tone(0, true)).toEqual({ rgb: [255, 190, 80], level: 0.7 });
  expect(tone(61, true)?.rgb).toEqual([80, 135, 225]);
  expect(tone(0, false)?.rgb).toEqual([100, 120, 220]);
  expect(
    WeatherUi.entities["weather.forecast"].tone(forecast(null)),
  ).toBeNull();
});

test("the largest card adds the days", () => {
  const { container } = card("max");
  expect(container.textContent).toContain("Feels 17°");
  expect(container.textContent).toContain("Wind 11 km/h");
  expect(screen.getAllByRole("row").map((r) => r.textContent)).toEqual([
    "Today11°21°",
    "Sat13°20°",
  ]);
  // Each day's weather is named, not only drawn.
  expect(
    screen
      .getAllByRole("row")
      .map((r) => r.querySelector("[role=img]")?.getAttribute("aria-label")),
  ).toEqual(["Partly cloudy", "Light rain"]);
});

test("a clear night shows the moon", () => {
  expect(iconFor(0, false)).toBe(MoonIcon);
  expect(iconFor(0)).toBe(SunIcon);
  expect(iconFor(61, false)).toBe(CloudRainIcon);
});

test("an entity without a value draws nothing; the forecast has no detail and the UI no pages", () => {
  const entry = WeatherUi.entities["weather.forecast"];
  const { container } = render(
    <entry.card entity={forecast(null)} size={{ w: 4, h: 5 }} />,
  );
  expect(container.textContent).toBe("");
  expect((entry as EntityUi).detail).toBeUndefined();
  expect((WeatherUi as PluginUi).pages).toBeUndefined();
});
