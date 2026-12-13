import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeHost, fakeScreen } from "../../testing";
import {
  GRAPH_RADIUS,
  GraphView,
  radiusOf,
  type GraphLink,
  type GraphNode,
} from "./GraphView";
import { layoutGraph, type GraphDirection } from "./graphLayout";
import { MD_UP } from "./media-query";

interface Data {
  title: string;
}

function node(id: string, width = 160, height = 48): GraphNode<Data> {
  return { id, data: { title: id }, width, height, label: `Node ${id}` };
}

const NODES = [node("hub"), node("plug"), node("lamp")];
const LINKS: GraphLink[] = [
  { id: "hub-plug", source: "hub", target: "plug" },
  { id: "plug-lamp", source: "plug", target: "lamp" },
];

function Mesh(props: {
  nodes?: readonly GraphNode<Data>[];
  onNodeClick?(node: GraphNode<Data>): void;
  phoneFit?: "middle" | "start";
  direction?: GraphDirection;
}) {
  return (
    <div style={{ width: 800, height: 600 }}>
      <GraphView
        label="Mesh"
        nodes={props.nodes ?? NODES}
        links={LINKS}
        phoneFit={props.phoneFit}
        direction={props.direction}
        view={(n, state) => (
          <span data-active={state.active}>{n.data.title}</span>
        )}
        onNodeClick={props.onNodeClick}
        info={(n) => <p>Facts of {n.data.title}</p>}
      />
    </div>
  );
}

/** A screen from `md` up: the graph shows a node's facts. */
function wideScreen() {
  fakeScreen((query) => query === MD_UP);
}

const wrapper = (label: string) =>
  screen.getByRole("group", { name: label }) as HTMLElement;

describe("GraphView", () => {
  beforeEach(() => {
    fakeHost();
  });
  afterEach(() => vi.restoreAllMocks());

  it("draws each node through its view, at its size, named by its label", () => {
    render(<Mesh />);

    expect(screen.getByRole("group", { name: "Mesh" })).toBeTruthy();
    const hub = wrapper("Node hub");
    expect(hub.textContent).toBe("hub");
    expect(hub.style.width).toBe("160px");
    expect(hub.style.height).toBe("48px");
  });

  it("rounds a node's focus ring by its radius, lg by default, as radiusOf gives it", () => {
    const round = { ...node("plug"), radius: "full" as const };
    render(<Mesh nodes={[node("hub"), round, node("lamp")]} />);

    expect(radiusOf(node("hub"))).toBe("lg");
    expect(radiusOf(round)).toBe("full");
    expect(wrapper("Node hub").classList).toContain(GRAPH_RADIUS.lg);
    expect(wrapper("Node plug").classList).toContain(GRAPH_RADIUS.full);
  });

  it("shows every node with no measure, also each one handed anew", () => {
    const { rerender } = render(<Mesh />);
    rerender(<Mesh nodes={NODES.map((n) => ({ ...n }))} />);

    for (const id of ["hub", "plug", "lamp"])
      expect(wrapper(`Node ${id}`).style.visibility).toBe("visible");
  });

  it("opens a node on a click, Enter or Space", () => {
    const opened = vi.fn();
    render(<Mesh onNodeClick={(n) => opened(n.id)} />);

    fireEvent.click(screen.getByText("plug"));
    fireEvent.keyDown(wrapper("Node lamp"), { key: "Enter" });
    fireEvent.keyDown(wrapper("Node hub"), { key: " " });
    fireEvent.keyDown(wrapper("Node hub"), { key: "a" });

    expect(opened.mock.calls).toEqual([["plug"], ["lamp"], ["hub"]]);
  });

  it("marks a focused node active: its links stand out, and its facts show", () => {
    wideScreen();
    const { container } = render(<Mesh />);

    fireEvent.focus(wrapper("Node lamp"));

    expect(screen.getByText("lamp").dataset.active).toBe("true");
    expect(screen.getByText("hub").dataset.active).toBe("false");
    const edge = (id: string) =>
      container.querySelector(`[data-id="${id}"]`) as Element;
    expect(edge("plug-lamp").classList).not.toContain("shelter-graph-faded");
    expect(edge("hub-plug").classList).toContain("shelter-graph-faded");
    expect(screen.getByText("Facts of lamp")).toBeTruthy();

    fireEvent.blur(wrapper("Node lamp"));

    expect(screen.getByText("lamp").dataset.active).toBe("false");
    expect(edge("hub-plug").classList).not.toContain("shelter-graph-faded");
    expect(screen.queryByText("Facts of lamp")).toBeNull();
  });

  it("marks a hovered node active", () => {
    wideScreen();
    render(<Mesh />);

    fireEvent.mouseEnter(wrapper("Node plug"));
    expect(screen.getByText("plug").dataset.active).toBe("true");
    expect(screen.getByText("Facts of plug")).toBeTruthy();

    fireEvent.mouseLeave(wrapper("Node plug"));
    expect(screen.getByText("plug").dataset.active).toBe("false");
  });

  it("starts a phone at the first node, near the edge its lanes leave from", async () => {
    // jsdom lays nothing out, and React Flow takes the view as 500 by 500. The first node
    // is 160 by 48, at 0.85.
    const viewport = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".react-flow__viewport")!.style
        .transform;

    const across = render(<Mesh phoneFit="start" />);
    await waitFor(() =>
      expect(viewport(across.container)).toBe(
        "translate(16px, 229.6px) scale(0.85)",
      ),
    );
    across.unmount();

    const down = render(<Mesh phoneFit="start" direction="TB" />);
    await waitFor(() =>
      expect(viewport(down.container)).toBe(
        "translate(182px, 16px) scale(0.85)",
      ),
    );
  });

  it("stays where the person zoomed it as nodes come, until Fit fits it again", async () => {
    wideScreen();
    const viewport = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".react-flow__viewport")!.style
        .transform;
    const { container, rerender } = render(<Mesh />);
    // React Flow starts at no zoom, then fits.
    await waitFor(() =>
      expect(viewport(container)).not.toBe("translate(0px) scale(1)"),
    );
    const fitted = viewport(container);

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    await waitFor(() => expect(viewport(container)).not.toBe(fitted));
    const zoomed = viewport(container);

    // A node comes: the view the person chose stays.
    rerender(<Mesh nodes={[...NODES, node("fan")]} />);
    await waitFor(() => expect(wrapper("Node fan")).toBeTruthy());
    // Time for a fit to land, were one asked for.
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(viewport(container)).toBe(zoomed);

    fireEvent.click(screen.getByRole("button", { name: "Fit to the screen" }));
    await waitFor(() => expect(viewport(container)).not.toBe(zoomed));
  });

  it("fits again as nodes come while nobody has moved it", async () => {
    wideScreen();
    const viewport = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".react-flow__viewport")!.style
        .transform;
    const wide = [node("hub", 600), node("plug", 600), node("lamp", 600)];
    const { container, rerender } = render(<Mesh nodes={[node("hub")]} />);
    await waitFor(() =>
      expect(viewport(container)).not.toBe("translate(0px) scale(1)"),
    );
    const one = viewport(container);

    rerender(<Mesh nodes={wide} />);
    await waitFor(() => expect(viewport(container)).not.toBe(one));
  });

  it("shows no facts on a phone, where they would cover the view", () => {
    render(<Mesh />);

    fireEvent.mouseEnter(wrapper("Node plug"));

    expect(screen.getByText("plug").dataset.active).toBe("true");
    expect(screen.queryByText("Facts of plug")).toBeNull();
  });
});

describe("layoutGraph", () => {
  const boxes = [node("a"), node("b"), node("c"), node("d")];

  it("puts a lane's target in a lane after its source's", () => {
    const lanes = [
      { source: "a", target: "b" },
      { source: "b", target: "c" },
    ];

    const across = layoutGraph(boxes, lanes, "LR");
    expect(across.get("b")!.x - across.get("a")!.x).toBeGreaterThan(160);
    expect(across.get("c")!.x - across.get("b")!.x).toBeGreaterThan(160);
    const down = layoutGraph(boxes, lanes, "TB");
    expect(down.get("b")!.y - down.get("a")!.y).toBeGreaterThan(48);
  });

  it("lets no two nodes overlap", () => {
    const many = Array.from({ length: 30 }, (_, i) => node(`n${i}`, 200, 60));
    const lanes = many.slice(1).map((n) => ({ source: "n0", target: n.id }));

    const places = layoutGraph(many, lanes, "TB");

    for (const [i, a] of many.entries())
      for (const b of many.slice(i + 1)) {
        const p = places.get(a.id)!;
        const q = places.get(b.id)!;
        const apart = Math.abs(p.x - q.x) >= 200 || Math.abs(p.y - q.y) >= 60;
        expect(apart, `${a.id} and ${b.id}`).toBe(true);
      }
  });
});
