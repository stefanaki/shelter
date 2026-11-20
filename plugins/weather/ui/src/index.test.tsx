import { render } from "@testing-library/react";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import WeatherUi from "./index";
import type { Forecast } from "./types.gen";

const hours = Array.from({ length: 24 }, (_, i) => ({
  time: `2026-11-20T${String((14 + i) % 24).padStart(2, "0")}:00`,
  temperature: 18 - i / 4,
  code: 61,
  precip_prob: 40,
  is_day: i < 4,
}));

const value: Forecast = {
  location: "Athens",
  units: { temperature: "°C", wind_speed: "km/h" },
  current: { time: "2026-11-20T14:15", temperature: 18.4, apparent: 17, humidity: 61, code: 2, wind_speed: 11.2, is_day: true },
  hourly: hours,
  daily: [
    { date: "2026-11-20", code: 2, max: 21, min: 11, precip_prob: 10, sunrise: "2026-11-20T07:05", sunset: "2026-11-20T17:10" },
    { date: "2026-11-21", code: 61, max: 19.5, min: 12.5, precip_prob: 80, sunrise: "2026-11-21T07:06", sunset: "2026-11-21T17:09" },
  ],
};

function forecast(state: Forecast | null = value) {
  const host = fakeHost([entity("weather.home", "weather.forecast", { ...state })]);
  const home = host.entity("weather.home");
  return state ? home : { ...home, state: null };
}

test("the card shows the place, now, today's range and the next six hours", () => {
  const { container } = render(<>{WeatherUi({ slot: "card", entity: forecast(), surface: "mobile" })}</>);
  expect(container.textContent).toContain("Athens");
  expect(container.textContent).toContain("Partly cloudy");
  expect(container.textContent).toContain("18°");
  expect(container.textContent).toContain("11° / 21°");
  expect(container.querySelectorAll("svg")).toHaveLength(7);
});

test("the idle screen shows now beside the clock and the hours and days below it", () => {
  const { container } = render(<>{WeatherUi({ slot: "idle", entity: forecast(), surface: "tv" })}</>);
  expect(container.querySelector(".idle-sky.clear")).toBeTruthy();
  const side = container.querySelector(".idle-side");
  expect(side?.textContent).toContain("Feels 17°");
  expect(side?.textContent).toContain("Wind 11 km/h");
  const foot = container.querySelector(".idle-foot");
  expect(foot?.textContent).toContain("Today");
  expect(foot?.textContent).toContain("Today11°21°");
});

test("an entity without a value draws nothing; pages are not drawn", () => {
  const { container } = render(<>{WeatherUi({ slot: "idle", entity: forecast(null), surface: "tv" })}</>);
  expect(container.textContent).toBe("");
  expect(WeatherUi({ slot: "page", page: "weather.x", surface: "mobile" })).toBeNull();
});
