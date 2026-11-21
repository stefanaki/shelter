import { CloudRain, Moon, Sun } from "@phosphor-icons/react";
import type { CardSizes, PluginUi } from "@shelter/sdk";
import { render, screen } from "@testing-library/react";
import { Card, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { iconFor } from "./conditions";
import WeatherUi from "./index";
import type { Forecast } from "./types.gen";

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

const value: Forecast = {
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
  current: { time: "2026-11-20T14:15", temperature: 18.4, apparent: 17, humidity: 61, code: 2, wind_speed: 11.2, is_day: true },
  hourly: hours,
  daily: [
    { date: "2026-11-20", code: 2, max: 21, min: 11, precip_prob: 10, sunrise: "2026-11-20T07:05", sunset: "2026-11-20T17:10" },
    { date: "2026-11-21", code: 61, max: 19.5, min: 12.5, precip_prob: 80, sunrise: "2026-11-21T07:06", sunset: "2026-11-21T17:09" },
  ],
};

function forecast(state: Forecast | null = value) {
  const host = fakeHost([entity(ID, "weather.forecast", { ...state })]);
  const home = host.entity(ID);
  return state ? home : { ...home, state: null };
}

const card = (size: keyof CardSizes) => {
  forecast();
  return render(<Card ui={WeatherUi} id={ID} size={size} />);
};

test("the card's least size shows now, today's range and three hours", () => {
  const { container } = card("min");
  expect(screen.getByRole("img", { name: "Partly cloudy" })).toBeTruthy();
  expect(container.textContent).toContain("18°");
  expect(container.textContent).toContain("Partly cloudy · 11° / 21°");
  expect(screen.getAllByText(/^(Now|\d\d)$/)).toHaveLength(3);
  expect(container.textContent).not.toContain("Feels");
  expect(screen.queryByRole("table")).toBeNull();
});

test("the default card shows six hours", () => {
  card("default");
  expect(screen.getAllByText(/^(Now|\d\d)$/).map((e) => e.textContent)).toEqual(["Now", "15", "16", "17", "18", "19"]);
});

test("the largest card adds the details and the days", () => {
  const { container } = card("max");
  expect(container.textContent).toContain("Feels 17°");
  expect(container.textContent).toContain("Wind 11 km/h");
  expect(screen.getByRole("img", { name: "Sunrise" })).toBeTruthy();
  expect(screen.getAllByRole("row").map((r) => r.textContent)).toEqual(["Today11°21°", "Sat13°20°"]);
});

test("a clear night shows the moon", () => {
  expect(iconFor(0, false)).toBe(Moon);
  expect(iconFor(0)).toBe(Sun);
  expect(iconFor(61, false)).toBe(CloudRain);
});

test("the idle screen shows the place, now, the details, the next hours and the days", () => {
  const { container } = render(<>{WeatherUi.idle({ entity: forecast() })}</>);
  expect(container.textContent).toContain("Athens");
  expect(container.textContent).toContain("Feels 17°");
  expect(screen.getAllByText(/^(Now|\d\d)$/)).toHaveLength(8);
  expect(screen.getAllByRole("row")[0]?.textContent).toBe("Today11°21°");
});

test("an entity without a value draws nothing; pages and details are not drawn", () => {
  const { container } = render(<>{WeatherUi.idle({ entity: forecast(null) })}</>);
  expect(container.textContent).toBe("");
  expect((WeatherUi as PluginUi).page).toBeUndefined();
  expect((WeatherUi as PluginUi).detail).toBeUndefined();
});
