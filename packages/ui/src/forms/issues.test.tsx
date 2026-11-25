import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { FormSpec, IssueOut } from "../wire.gen";
import { CallFailed } from "../errors";
import { fakeHost } from "../testing";
import {
  fieldOf,
  input,
  list,
  number,
  object,
  slot,
  spec,
  text,
  type,
} from "./fixtures";
import { SchemaForm } from "./index";
import { locate } from "./issues";

const issue = (
  loc: IssueOut["loc"],
  kind: string,
  ctx: IssueOut["ctx"] = {},
  message = `pydantic: ${kind}`,
): IssueOut => ({ loc, type: kind, message, ctx });

/** Draws `form`; each save is refused with `issues` and `message`. */
function refusing(
  form: FormSpec,
  issues: IssueOut[],
  message = "settings: refused",
) {
  const tries: unknown[] = [];
  render(
    <SchemaForm
      form={form}
      onSubmit={(values) => {
        tries.push(values);
        throw new CallFailed({ code: "invalid_arguments", message, issues });
      }}
    />,
  );
  return tries;
}
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
/** The form's alert; a field's error is an alert of its own. */
const alert = async () =>
  (await screen.findByText("Not saved")).closest<HTMLElement>(
    "[data-slot=alert]",
  )!;

const limit = object([
  slot("resource", text()),
  slot("amount", number(), { default: 1 }),
]);
const form = spec([
  slot("host", text({ help: "The address" }), { default: "" }),
  slot("port", number({ integer: true, maximum: 65535 }), { default: 80 }),
  slot("limit", limit, { default: { resource: "" } }),
  slot("hosts", list(text()), { default: [] }),
  slot(
    "kind",
    { kind: "const", label: null, help: null, nullable: false, value: "rtsp" },
    { default: "rtsp" },
  ),
]);

beforeEach(() => {
  fakeHost();
});

describe("locate", () => {
  it("follows names into objects, and stops at a kind not drawn in place", () => {
    expect(locate(form, ["limit", "resource"])).toEqual([
      { path: "$limit", rest: ["resource"] },
      { path: "$limit.draft.$resource", rest: [] },
    ]);
    expect(locate(form, ["hosts", 2])).toEqual([{ path: "$hosts", rest: [2] }]);
  });

  it("finds no field for the root, a name the form lacks, or a hidden const", () => {
    expect(locate(form, [])).toEqual([]);
    expect(locate(form, ["gone"])).toEqual([]);
    expect(locate(form, ["limit", "gone"])).toEqual([]);
    expect(locate(form, ["kind"])).toEqual([]);
  });
});

describe("SchemaForm refused by the hub", () => {
  it("shows each issue on its field in place of the muted line, and the rest in the alert", async () => {
    refusing(form, [
      issue(["host"], "string_too_short", { min_length: 3 }),
      issue(["limit", "resource"], "missing"),
      issue(["hosts", 1], "string_pattern_mismatch", { pattern: "^[a-z]+$" }),
      issue(["gone"], "extra_forbidden", {}, "Extra inputs are not permitted"),
      issue(
        [],
        "value_error",
        { error: "a host or a limit" },
        "Value error, a host or a limit",
      ),
    ]);
    save();
    const box = await alert();
    expect(box.textContent).toContain("Not saved");
    expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toEqual(
      ["gone: Extra inputs are not permitted", "a host or a limit"],
    );
    expect(fieldOf("host").getByText("Characters: at least 3")).toBeTruthy();
    expect(fieldOf("host").queryByText("The address")).toBeNull();
    expect(fieldOf("resource").getByText("Required")).toBeTruthy();
    expect(
      fieldOf("hosts").getByText("Item 2: Not in the expected form"),
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(input("host")));
  });

  it("says a bound from its type and ctx, in the person's language", async () => {
    fakeHost([], { locale: "el" });
    refusing(form, [issue(["port"], "less_than_equal", { le: 65535 })]);
    fireEvent.click(screen.getByRole("button", { name: "Αποθήκευση" }));
    expect(await screen.findByText("Το πολύ 65535")).toBeTruthy();
    expect(screen.queryByText("Δεν αποθηκεύτηκε")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(input("port")));
  });

  it("shows a plugin's own error as written, and pydantic's message for a type it does not know", async () => {
    refusing(form, [
      issue(["host"], "value_error", { error: "no such host" }),
      issue(["port"], "bool_parsing", {}, "Input should be a valid boolean"),
    ]);
    save();
    expect(await fieldOf("host").findByText("no such host")).toBeTruthy();
    expect(
      fieldOf("port").getByText("Input should be a valid boolean"),
    ).toBeTruthy();
  });

  it("says a value the entity does not offer is not one of the choices", async () => {
    refusing(form, [
      issue(
        ["host"],
        "not_offered",
        { entity: "tapo.strip", offered: ["a"] },
        "'b' is not offered by tapo.strip",
      ),
    ]);
    save();
    expect(
      await fieldOf("host").findByText("Not one of the choices"),
    ).toBeTruthy();
  });

  it("keeps the hub's errors on the fields a person did not edit", async () => {
    const advanced = { title: "Advanced", collapsed: true };
    refusing(
      spec([
        slot("host", text(), { default: "" }),
        slot("port", number(), { default: 80 }),
        slot("depth", number(), { default: 1, group: advanced }),
      ]),
      [
        issue(["host"], "value_error", { error: "no such host" }),
        issue(["port"], "value_error", { error: "port is taken" }),
        issue(["depth"], "value_error", { error: "too deep" }),
      ],
    );
    save();
    await waitFor(() => expect(document.activeElement).toBe(input("host")));
    expect(
      screen.getByRole("button", { name: /Advanced/ }).textContent,
    ).toContain("Errors: 1");
    type("host", "nas.home");
    await waitFor(() =>
      expect(fieldOf("host").queryByText("no such host")).toBeNull(),
    );
    expect(fieldOf("port").getByText("port is taken")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Advanced/ }).textContent,
    ).toContain("Errors: 1");
  });

  it("drops the hub's error on an object when one of its fields is edited", async () => {
    refusing(form, [
      issue(["limit"], "value_error", { error: "a resource or an amount" }),
      issue(["host"], "value_error", { error: "no such host" }),
    ]);
    save();
    expect(await screen.findByText("a resource or an amount")).toBeTruthy();
    type("resource", "cpu");
    await waitFor(() =>
      expect(screen.queryByText("a resource or an amount")).toBeNull(),
    );
    expect(fieldOf("host").getByText("no such host")).toBeTruthy();
  });

  it("opens a collapsed group inside another for the first error, and focuses it", async () => {
    const limits = object([
      slot("amount", number(), {
        default: 1,
        group: { title: "Amounts", collapsed: true },
      }),
    ]);
    refusing(
      spec([
        slot("url", text(), { default: "" }),
        slot("limit", limits, {
          default: {},
          group: { title: "Limits", collapsed: true },
        }),
      ]),
      [issue(["limit", "amount"], "greater_than_equal", { ge: 2 })],
    );
    save();
    await waitFor(() => expect(document.activeElement).toBe(input("amount")));
    expect(fieldOf("amount").getByText("At least 2")).toBeTruthy();
  });

  it("shows a refusal without issues in the alert", async () => {
    refusing(form, [], "connection id 'tapo' is taken");
    save();
    expect((await alert()).textContent).toContain(
      "connection id 'tapo' is taken",
    );
  });

  it("puts an issue inside a stored value it shows as JSON on that field", async () => {
    render(
      <SchemaForm
        form={form}
        stored={{ limit: [1] }}
        onSubmit={() =>
          Promise.reject(
            new CallFailed({
              code: "invalid_arguments",
              message: "bad",
              issues: [issue(["limit", "resource"], "missing")],
            }),
          )
        }
      />,
    );
    save();
    expect(
      await fieldOf("limit").findByText("resource: Required"),
    ).toBeTruthy();
  });

  it("opens the collapsed group of the first error and focuses it", async () => {
    const advanced = { title: "Advanced", collapsed: true };
    refusing(
      spec([
        slot("url", text(), { default: "" }),
        slot("poll", number(), { default: 10, group: advanced }),
        slot("depth", number(), { default: 1, group: advanced }),
      ]),
      [
        issue(["depth"], "greater_than_equal", { ge: 1 }),
        issue(["poll"], "greater_than_equal", { ge: 5 }),
      ],
    );
    expect(screen.queryByLabelText("poll")).toBeNull();
    save();
    await waitFor(() => expect(document.activeElement).toBe(input("poll")));
    expect(fieldOf("depth").getByText("At least 1")).toBeTruthy();
    expect(fieldOf("poll").getByText("At least 5")).toBeTruthy();

    const group = screen.getByRole("button", { name: /Advanced/ });
    fireEvent.click(group);
    expect(group.textContent).toContain("Errors: 2");
  });

  it("opens a collapsed group for an error the browser finds, and focuses it", async () => {
    const tries = refusing(
      spec([
        slot("url", text(), { default: "" }),
        slot("token", text({ min_length: 4 }), {
          group: { title: "Account", collapsed: true },
        }),
      ]),
      [],
    );
    save();
    await waitFor(() => expect(document.activeElement).toBe(input("token")));
    expect(fieldOf("token").getByText("Required")).toBeTruthy();
    expect(tries).toEqual([]);
  });

  it("shows the issues it opens with, until their field is edited", async () => {
    render(
      <SchemaForm
        form={form}
        issues={[
          issue(["port"], "less_than_equal", { le: 65535 }),
          issue(["kind"], "literal_error"),
        ]}
        onSubmit={() => undefined}
      />,
    );
    expect(await fieldOf("port").findByText("At most 65535")).toBeTruthy();
    expect((await alert()).textContent).toContain(
      "kind: Not one of the choices",
    );
    await waitFor(() => expect(document.activeElement).toBe(input("port")));
    type("port", "8080");
    expect(fieldOf("port").queryByText("At most 65535")).toBeNull();
  });
});
