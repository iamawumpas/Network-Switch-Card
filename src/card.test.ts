// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NetworkSwitchCard } from "./network-switch-card";
import type { NetworkSwitchCardEditor } from "./network-switch-card-editor";
import type { NetworkSwitchCardEntityInput } from "./entity-input";
import type { NetworkSwitchCardConfig } from "./types";
import { parseRoute, routeSegments, type RoutePoint } from "./routing";

const routeLength = (points: RoutePoint[]): number => routeSegments(points).reduce((sum, { from, to }) =>
  sum + Math.abs(from.x - to.x) + Math.abs(from.y - to.y), 0);

const routesIntersect = (a: RoutePoint[], b: RoutePoint[]): boolean =>
  routeSegments(a).some((first) => routeSegments(b).some((second) => {
    const horizontal = first.from.y === first.to.y;
    const otherHorizontal = second.from.y === second.to.y;
    if (horizontal === otherHorizontal) {
      if (horizontal && first.from.y !== second.from.y) return false;
      if (!horizontal && first.from.x !== second.from.x) return false;
      const axis = horizontal ? "x" : "y";
      return Math.max(Math.min(first.from[axis], first.to[axis]), Math.min(second.from[axis], second.to[axis])) <=
        Math.min(Math.max(first.from[axis], first.to[axis]), Math.max(second.from[axis], second.to[axis]));
    }
    const h = horizontal ? first : second;
    const v = horizontal ? second : first;
    return v.from.x >= Math.min(h.from.x, h.to.x) && v.from.x <= Math.max(h.from.x, h.to.x) &&
      h.from.y >= Math.min(v.from.y, v.to.y) && h.from.y <= Math.max(v.from.y, v.to.y);
  }));

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function notifyResize(callback: ResizeObserverCallback): Promise<void> {
  callback([], {} as ResizeObserver);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

describe("Home Assistant custom card integration", () => {
  it("registers the card and exposes a functional editor contract", async () => {
    expect(customElements.get("network-switch-card")).toBe(NetworkSwitchCard);
    expect(window.customCards?.some((card) => card.type === "network-switch-card")).toBe(true);
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    const config: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card",
      title: "Original",
      devices: [{ id: "device-1", name: "First", type: "generic" }]
    };
    editor.setConfig(config);
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = editor.shadowRoot?.querySelector("input");
    expect(input).not.toBeNull();
    input!.value = "Updated";
    input!.dispatchEvent(new Event("input"));
    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0][0].detail.config).toEqual({ ...config, title: "Updated" });
    expect(config.title).toBe("Original");
  });

  it("hides legacy card dimensions while preserving them in editor changes", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({ type: "custom:network-switch-card", title: "Original", width: 1200, height: 360 });
    await editor.updateComplete;
    const settings = editor.shadowRoot!.querySelector(".section")!;
    expect([...settings.querySelectorAll("label span")].map((label) => label.textContent?.trim())).toEqual(["Title"]);
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = settings.querySelector<HTMLInputElement>("input")!;
    input.value = "Updated";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[0][0].detail.config).toMatchObject({ title: "Updated", width: 1200, height: 360 });
    expect(NetworkSwitchCard.getStubConfig()).not.toHaveProperty("height");
  });

  it("ignores legacy canvas dimensions and keeps device positions", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", width: 1200, height: 360,
      devices: [{ id: "s", name: "Switch", type: "managed_switch", x: 30, y: 40 }]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    const device = canvas.querySelector<HTMLElement>(".device")!;
    expect(canvas.style.width).toBe("");
    expect(canvas.style.minHeight).toBe("");
    expect(device.style.marginLeft).toBe("30px");
    expect(device.style.marginTop).toBe("40px");
  });

  it("automatically arranges unpositioned devices and preserves manual layouts", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const devices: NonNullable<NetworkSwitchCardConfig["devices"]> = [
      { id: "a", name: "Daribow", type: "managed_switch", ports: [{ id: "p" }] },
      { id: "b", name: "Konom", type: "managed_switch", ports: [{ id: "q" }] }
    ];
    card.setConfig({ type: "custom:network-switch-card", devices });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    expect(canvas.classList.contains("canvas-stacked")).toBe(true);
    expect(canvas.classList.contains("canvas-flow")).toBe(true);
    expect(canvas.classList.contains("canvas-connected")).toBe(false);
    expect(canvas.querySelectorAll(".switch-chassis")).toHaveLength(2);
    expect(canvas.querySelector(".connection-lines")).toBeNull();

    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ ...devices[0], x: 40, y: 40 }, { ...devices[1], x: 420, y: 80 }]
    });
    await card.updateComplete;
    expect(canvas.classList.contains("canvas-stacked")).toBe(false);
    expect(canvas.classList.contains("canvas-flow")).toBe(false);

    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ ...devices[0], x: 40, y: 40 }, devices[1]]
    });
    await card.updateComplete;
    expect(canvas.classList.contains("canvas-stacked")).toBe(true);
  });

  it("sizes chassis from physical layout slots and respects the full-width override", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const block = (columns: number) => [{ type: "ethernet" as const, rows: 1, columns, numbering: "row" as const }];
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "five", name: "Five", type: "managed_switch", port_layout: block(5), ports: [{ id: "p" }] },
        { id: "eight", name: "Eight", type: "managed_switch", port_layout: block(8) },
        { id: "sixteen", name: "Sixteen", type: "managed_switch", port_layout: block(16), ports: [{ id: "p" }] },
        { id: "default", name: "Default", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "override", name: "Override", type: "managed_switch", port_layout: block(5), full_width_chassis: true },
        { id: "twenty-four", name: "Twenty-four", type: "managed_switch", port_layout: block(24) },
        { id: "forty-eight", name: "Forty-eight", type: "managed_switch", port_layout: [{ ...block(24)[0], rows: 2 }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const devices = [...card.shadowRoot!.querySelectorAll<HTMLElement>(".device")];
    expect(devices.slice(0, 2).every((device) => device.classList.contains("half-width-chassis"))).toBe(true);
    expect(devices[3].classList.contains("half-width-chassis")).toBe(true);
    expect(devices[0].style.getPropertyValue("--chassis-width")).toBe(devices[1].style.getPropertyValue("--chassis-width"));
    expect(devices[2].style.getPropertyValue("--chassis-width")).not.toBe(devices[0].style.getPropertyValue("--chassis-width"));
    expect(devices.slice(5).every((device) =>
      device.style.getPropertyValue("--chassis-width") === devices[2].style.getPropertyValue("--chassis-width"))).toBe(true);
    expect(devices[4].classList.contains("full-width-chassis")).toBe(true);
    expect(devices[4].classList.contains("half-width-chassis")).toBe(false);
  });

  it("routes side-by-side and wrapped uplinks without losing external BOND paths", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", uplink: { device: "c", port: "r1" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q1" }, { id: "q2", bond_group: "external" }, { id: "q3", bond_group: "external" }
        ] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r1" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 800, height: 400 }));
    const boxes = [
      { x: 0, y: 40, width: 300, height: 100 },
      { x: 320, y: 40, width: 300, height: 100 },
      { x: 0, y: 200, width: 620, height: 100 }
    ];
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(boxes[index]));
    });
    const positions = [[20, 80], [100, 80], [340, 80], [420, 80], [500, 80], [20, 240]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect([...canvas.querySelectorAll(".connection-line")].map((line) => line.getAttribute("d"))).toEqual([
      "M 50 100 H 84 V 28 H 404 V 100 H 370",
      "M 130 100 H 164 V 16 H 642 V 176 H 84 V 260 H 50"
    ]);
    expect(canvas.querySelector(".external-bond-line")?.getAttribute("d")).toBe("M 490 100 V 4 H 800");
    expect(canvas.style.getPropertyValue("--flow-row-gap")).toBe("48px");

    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(400);
    await notifyResize(notify!);
    await card.updateComplete;
    const optimized = [...canvas.querySelectorAll(".connection-line")].map((line) => line.getAttribute("d")!);
    const wrapped = parseRoute(optimized[1]);
    expect(routeLength(wrapped)).toBeLessThan(700);
    expect(wrapped[0]).toEqual({ x: 130, y: 100 });
    expect(wrapped.at(-1)).toEqual({ x: 50, y: 260 });
    expect(routeSegments(wrapped).some(({ from, to }) => from.y === to.y
      ? from.y > 32.5 && from.y < 147.5 && Math.max(from.x, to.x) > 312.5 && Math.min(from.x, to.x) < 627.5
      : from.x > 312.5 && from.x < 627.5 && Math.max(from.y, to.y) > 32.5 && Math.min(from.y, to.y) < 147.5)).toBe(false);
    expect(parseRoute(canvas.querySelector(".external-bond-line")!.getAttribute("d")!).at(-1)?.x).toBe(800);
    await notifyResize(notify!);
    await card.updateComplete;
    expect([...canvas.querySelectorAll(".connection-line")].map((line) => line.getAttribute("d"))).toEqual(optimized);
  });

  it.each([false, true])("leaves a port near its socket instead of crossing its chassis (reverse: %s)", async (reverse) => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p10", ...(!reverse ? { uplink: { device: "b", port: "q7" } } : {}) }, { id: "p1" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q7", ...(reverse ? { uplink: { device: "a", port: "p10" } } : {}) }
        ] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 1000, height: 700 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(700);
    const boxes = [
      { x: 120, y: 135, width: 820, height: 225 },
      { x: 20, y: 450, width: 940, height: 150 }
    ];
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(boxes[index]));
    });
    const positions = [[860, 280], [150, 200], [80, 500]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const path = parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!);
    if (reverse) path.reverse();
    expect(path[0]).toEqual({ x: 890, y: 300 });
    expect(path.at(-1)).toEqual({ x: 110, y: 520 });
    const sourceSegments = routeSegments(path).filter(({ from, to }) =>
      from.y === to.y && from.y > 135 && from.y < 360);
    expect(sourceSegments.every(({ from, to }) => Math.min(from.x, to.x) >= 856)).toBe(true);
    expect(path.some((point) => point.y >= 360 && point.y <= 450)).toBe(true);
    expect(routeLength(path)).toBeLessThan(1050);
  });

  it("allocates separate lanes for adjacent links without a long detour", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", uplink: { device: "b", port: "q2" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q1" }, { id: "q2" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 1000, height: 400 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(400);
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: 20, y: 40 + index * 200, width: 900, height: 100 })
      );
    });
    const positions = [[50, 80], [150, 80], [550, 280], [650, 280]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...canvas.querySelectorAll(".connection-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(paths).toHaveLength(2);
    expect(paths.every((path) => path.length <= 6)).toBe(true);
    const lanes = paths.map((path) => routeSegments(path).find(({ from, to }) =>
      from.y === to.y && from.y > 140 && from.y < 240)!);
    expect(lanes.every(Boolean)).toBe(true);
    expect(Math.abs(lanes[0].from.y - lanes[1].from.y)).toBeGreaterThanOrEqual(10);
  });

  it("keeps external BONDs on the same switch on separated similar paths", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", ports: [
        { id: "p1", bond_group: "one" }, { id: "p2", bond_group: "one" },
        { id: "p3", bond_group: "two" }, { id: "p4", bond_group: "two" }
      ] }]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 800, height: 350 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(350);
    vi.spyOn(canvas.querySelector<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 20, y: 100, width: 600, height: 150 }));
    const positions = [150, 220, 360, 430];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const rect = DOMRect.fromRect({ x: positions[index], y: 160, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...canvas.querySelectorAll(".external-bond-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(paths).toHaveLength(2);
    const lanes = paths.map((path) => routeSegments(path).find(({ from, to }) => from.y === to.y && to.x === 800)!);
    expect(lanes.every(Boolean)).toBe(true);
    expect((lanes[0].from.y < 100) === (lanes[1].from.y < 100), JSON.stringify(paths)).toBe(true);
    expect(Math.abs(lanes[0].from.y - lanes[1].from.y)).toBeGreaterThanOrEqual(10);
    expect(routesIntersect(paths[0], paths[1]), JSON.stringify(paths)).toBe(false);
  });

  it("prioritizes the shortest switch link over external BOND routes", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "Konom", type: "managed_switch", ports: [
          { id: "p5", bond_group: "blue" }, { id: "p6", bond_group: "blue" },
          { id: "p7", bond_group: "orange" }, { id: "p8", bond_group: "orange" },
          { id: "p9", uplink: { device: "b", port: "q9" } }
        ] },
        { id: "b", name: "Daribow", type: "managed_switch", ports: [
          { id: "q9" }, { id: "q10", uplink: { device: "c", port: "r7" } }
        ] },
        { id: "c", name: "TP-Link", type: "managed_switch", ports: [{ id: "r7" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 1800, height: 900 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(1800);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(900);
    const boxes = [
      { x: 44, y: 28, width: 917, height: 249 },
      { x: 44, y: 317, width: 917, height: 250 },
      { x: 44, y: 604, width: 1692, height: 246 }
    ];
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(boxes[index]));
    });
    const positions = [[445, 150], [540, 150], [635, 150], [730, 150], [877, 150],
      [877, 380], [877, 479], [977, 667]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const socket = DOMRect.fromRect({ x, y, width: 60, height: 46 });
      const cell = index >= 4 && index <= 6
        ? DOMRect.fromRect({ x: x - 2, y, width: 79, height: 46 })
        : DOMRect.fromRect({ x: x - 14, y, width: 87, height: 46 });
      vi.spyOn(button, "getBoundingClientRect").mockReturnValue(socket);
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(cell);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(socket);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const links = [...canvas.querySelectorAll(".connection-line")].map((line) => parseRoute(line.getAttribute("d")!));
    const bonds = [...canvas.querySelectorAll(".external-bond-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(links).toHaveLength(2);
    expect(bonds).toHaveLength(2);
    expect(links[0][0]).toEqual({ x: 907, y: 173 });
    expect(links[0].at(-1)).toEqual({ x: 907, y: 403 });
    expect(links[0][1].x).toBeGreaterThan(links[0][0].x);
    expect(links[0].at(-2)!.x).toBeGreaterThan(links[0].at(-1)!.x);
    expect(links[1][1].x).toBeGreaterThan(links[1][0].x);
    expect(routeLength(links[0]), JSON.stringify(links[0])).toBeLessThanOrEqual(353);
    expect(links[0].every((point) => point.y >= 173 && point.y <= 403)).toBe(true);
    expect(bonds.every((path) => path.at(-1)?.x === 1800)).toBe(true);
    const lanes = bonds.map((path) => routeSegments(path).find(({ from, to }) => from.y === to.y && to.x === 1800)!);
    expect(lanes.every(Boolean)).toBe(true);
    expect(lanes.every((lane) => lane.from.y < 28), JSON.stringify(bonds)).toBe(true);
    expect(Math.abs(lanes[0].from.y - lanes[1].from.y)).toBeGreaterThanOrEqual(10);
    expect(bonds.some((bond) => links.some((link) => routesIntersect(bond, link))), JSON.stringify({ links, bonds })).toBe(false);
    await notifyResize(notify!);
    await card.updateComplete;
    expect([...canvas.querySelectorAll(".connection-line")].map((line) => parseRoute(line.getAttribute("d")!))).toEqual(links);
  });

  it("keeps same-switch BOND lanes from crossing in a wrapped layout", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "Konom", type: "managed_switch", ports: [
          { id: "p5", bond_group: "blue" }, { id: "p6", bond_group: "blue" },
          { id: "p7", bond_group: "orange" }, { id: "p8", bond_group: "orange" },
          { id: "p9", uplink: { device: "b", port: "q9" } }
        ] },
        { id: "b", name: "Daribow", type: "managed_switch", ports: [
          { id: "q9" }, { id: "q10", uplink: { device: "c", port: "r7" } }
        ] },
        { id: "c", name: "TP-Link", type: "managed_switch", ports: [{ id: "r7" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 1800, height: 700 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(1800);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(700);
    const boxes = [
      { x: 20, y: 80, width: 694, height: 173.6 },
      { x: 758, y: 80, width: 694, height: 173.6 },
      { x: 20, y: 333.6, width: 1748, height: 173.6 }
    ];
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(boxes[index]));
    });
    const positions = [[332.8, 140.1], [408.8, 140.1], [484.8, 140.1], [560.8, 140.1],
      [636.8, 103.2], [1374.8, 103.2], [1374.8, 177], [484.8, 356.8]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const cell = DOMRect.fromRect({ x, y, width: 68, height: 71.8 });
      const socket = DOMRect.fromRect({ x: x + 4, y: y + 14.8, width: 60, height: 45 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(cell);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(socket);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const bonds = [...canvas.querySelectorAll(".external-bond-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(bonds).toHaveLength(2);
    expect(routesIntersect(bonds[0], bonds[1]), JSON.stringify(bonds)).toBe(false);
    const sides = bonds.map((path) => path.find((point) => point.y < 80 || point.y > 253.6)?.y);
    expect(sides.every((side) => side !== undefined)).toBe(true);
    expect(sides.every((side) => side! < 80), JSON.stringify(bonds)).toBe(true);
    expect(bonds.map((path) => path.length), JSON.stringify(bonds)).toEqual([3, 3]);
  });

  it("keeps adjacent links to the same switch on similar paths", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", uplink: { device: "b", port: "q2" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q1" }, { id: "q2" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 800, height: 350 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(350);
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: 20 + index * 380, y: 100, width: 300, height: 150 })
      );
    });
    const positions = [[100, 160], [170, 160], [500, 110], [500, 200]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...canvas.querySelectorAll(".connection-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(paths).toHaveLength(2);
    const sides = paths.map((path) => path.find((point) => point.y < 100 || point.y > 250)?.y);
    expect(sides.every((side) => side !== undefined), JSON.stringify(paths)).toBe(true);
    expect((sides[0]! < 100) === (sides[1]! < 100), JSON.stringify(paths)).toBe(true);
    const lanes = paths.map((path) => routeSegments(path).find(({ from, to }) =>
      from.y === to.y && (from.y < 100 || from.y > 250))!);
    expect(lanes.every(Boolean)).toBe(true);
    expect(Math.abs(lanes[0].from.y - lanes[1].from.y)).toBeGreaterThanOrEqual(10);
    expect(routesIntersect(paths[0], paths[1]), JSON.stringify(paths)).toBe(false);
  });

  it("prefers the right side for edge uplinks and falls back when it is unavailable", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p", speed_group: "uplink", uplink: { device: "b", port: "q" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q", speed_group: "uplink" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    const canvasRect = vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 500, height: 350 }));
    const canvasWidth = vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(500);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(350);
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 20, y: 40 + index * 160, width: 300, height: 100 }));
    });
    const moveInside: Array<() => void> = [];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const cell = DOMRect.fromRect({ x: 260, y: 80 + index * 160, width: 60, height: 40 });
      const cellSpy = vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(cell);
      const socketSpy = vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(cell);
      moveInside.push(() => {
        const interior = DOMRect.fromRect({ x: 200, y: 80 + index * 160, width: 60, height: 40 });
        cellSpy.mockReturnValue(interior);
        socketSpy.mockReturnValue(interior);
      });
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const path = parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!);
    expect(path[1].x).toBeGreaterThanOrEqual(327.5);
    expect(path.at(-2)!.x).toBeGreaterThanOrEqual(327.5);

    canvasRect.mockReturnValue(DOMRect.fromRect({ width: 325, height: 350 }));
    canvasWidth.mockReturnValue(325);
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")).not.toBeNull();
    expect(parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!)[1].x).toBeLessThan(290);

    canvasRect.mockReturnValue(DOMRect.fromRect({ width: 500, height: 350 }));
    canvasWidth.mockReturnValue(500);
    moveInside.forEach((move) => move());
    await notifyResize(notify!);
    await card.updateComplete;
    const interior = parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!);
    expect(interior[1].x).toBeGreaterThan(interior[0].x);
  });

  it("keeps a port exit at least 5 visible pixels from a chassis edge", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink: { device: "b", port: "q" } }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 520, height: 400 }));
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(520);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(400);
    const boxes = [
      { x: 0, y: 40, width: 300, height: 100 },
      { x: 0, y: 220, width: 480, height: 100 }
    ];
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(boxes[index]));
    });
    const positions = [[230, 80], [350, 260]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const path = parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!);
    const verticalNearSource = routeSegments(path).filter(({ from, to }) => from.x === to.x &&
      Math.min(from.y, to.y) < 140 && Math.max(from.y, to.y) > 40);
    expect(verticalNearSource.length).toBeGreaterThan(0);
    expect(verticalNearSource.every(({ from }) => from.x <= 292.5 || from.x >= 307.5)).toBe(true);
  });

  it("separates overlapping port exit lanes in side-by-side layouts", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", uplink: { device: "b", port: "q2" } }, { id: "p3" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q1" }, { id: "q2" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 800, height: 300 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: index * 380, y: 40, width: 300, height: 160 })
      );
    });
    const positions = [[100, 80], [100, 140], [168, 80], [480, 80], [480, 140]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...canvas.querySelectorAll(".connection-line")].map((line) => line.getAttribute("d")!);
    const exits = paths.map((path) => [...path.matchAll(/H ([\d.]+) V/g)].map((match) => Number(match[1])));
    expect(exits).toHaveLength(2);
    expect(Math.abs(exits[0][0] - exits[1][0])).toBeGreaterThanOrEqual(12);
    expect(Math.abs(exits[0][1] - exits[1][1])).toBeGreaterThanOrEqual(12);
    expect(exits[1][0]).toBeGreaterThanOrEqual(310);
  });

  it("separates an external BOND stem from an overlapping uplink", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", bond_group: "external" }, { id: "p3", bond_group: "external" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q1" }, { id: "q2", bond_group: "other" }, { id: "q3", bond_group: "other" }
        ] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 800, height: 300 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: index * 380, y: 40, width: 300, height: 160 })
      );
    });
    const positions = [[100, 140], [60, 80], [208, 80], [480, 140], [420, 80], [568, 80]];
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toContain("H 164 V 28");
    expect([...canvas.querySelectorAll(".external-bond-line")].map((line) => line.getAttribute("d"))).toEqual([
      "M 164 100 H 176 V 4 H 800", "M 524 100 V 16 H 800"
    ]);
  });

  it("independently collapses device settings without losing their state", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    const config: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "First", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "b", name: "Second", type: "generic" }
      ]
    };
    editor.setConfig(config);
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const details = editor.shadowRoot!.querySelectorAll<HTMLDetailsElement>(".device-details");
    expect([...details].map((element) => element.open)).toEqual([true, true]);
    details[0].open = false;
    expect(details[1].open).toBe(true);
    expect(changed).not.toHaveBeenCalled();
    editor.setConfig({ ...config, title: "Updated" });
    await editor.updateComplete;
    expect(details[0].open).toBe(false);
    details[0].open = true;
    expect(details[0].querySelector(".port-details")).not.toBeNull();
  });

  it("edits and clears a port's BOND group", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] }]
    });
    editor.addEventListener("config-changed", (event) => editor.setConfig(
      (event as CustomEvent<{ config: NetworkSwitchCardConfig }>).detail.config
    ));
    await editor.updateComplete;
    const input = editor.shadowRoot!.querySelector<HTMLInputElement>(".bond-group")!;
    input.value = " bond1 ";
    input.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(editor.config?.devices?.[0].ports?.[0].bond_group).toBe("bond1");
    input.value = "";
    input.dispatchEvent(new Event("change"));
    expect(editor.config?.devices?.[0].ports?.[0].bond_group).toBeUndefined();
  });

  it("matches switch heights and shrinks them when content needs less space", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch" },
        { id: "b", name: "B", type: "managed_switch" }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const chassis = card.shadowRoot!.querySelectorAll<HTMLElement>(".switch-chassis");
    const first = vi.spyOn(chassis[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ height: 220 }));
    vi.spyOn(chassis[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ height: 180 }));
    await notifyResize(notify!);
    expect([...chassis].map((element) => element.style.getPropertyValue("--switch-unit-height"))).toEqual(["220px", "220px"]);
    first.mockReturnValue(DOMRect.fromRect({ height: 180 }));
    await notifyResize(notify!);
    expect([...chassis].map((element) => element.style.getPropertyValue("--switch-unit-height"))).toEqual(["180px", "180px"]);
  });

  it("generates an unused device ID after another device is removed", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "device-2", name: "Existing", type: "generic" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".heading button")!.click();
    expect(changed.mock.calls[0][0].detail.config.devices.map((device: { id: string }) => device.id))
      .toEqual(["device-2", "device-1"]);
  });

  it("edits and clears the optional device model", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "switch", name: "Daribow", type: "managed_switch" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = editor.shadowRoot!.querySelector<HTMLInputElement>('input[placeholder="e.g. EdgeSwitch 8 150W PoE"]')!;
    input.value = "EdgeSwitch 8 150W PoE";
    input.dispatchEvent(new Event("input"));
    const config = changed.mock.calls[0][0].detail.config;
    expect(config.devices[0]).toMatchObject({ name: "Daribow", type: "managed_switch", model: input.value });
    editor.setConfig(config);
    await editor.updateComplete;
    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[1][0].detail.config.devices[0].model).toBeUndefined();
  });

  it("hides the legacy uplink entity while preserving it in editor changes", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", uplink_entity: "sensor.uplink" }]
    });
    await editor.updateComplete;
    const inputs = editor.shadowRoot!.querySelectorAll<NetworkSwitchCardEntityInput>("network-switch-card-entity-input");
    expect([...inputs].some((input) => input.label === "Uplink entity")).toBe(false);
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const name = editor.shadowRoot!.querySelector<HTMLInputElement>(".device-editor input")!;
    name.value = "Renamed";
    name.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[0][0].detail.config.devices[0]).toMatchObject({
      name: "Renamed", uplink_entity: "sensor.uplink"
    });
  });

  it("shows a managed switch model with its name and preserves the existing fallback", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "Daribow", type: "managed_switch", model: "EdgeSwitch 8 150W PoE" },
        { id: "b", name: "Other", type: "generic", template: "Existing template" }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const devices = card.shadowRoot!.querySelectorAll(".device");
    expect(devices[0].querySelector("strong")?.textContent).toBe("Daribow");
    expect(devices[0].querySelector(".device-kind")?.textContent).toBe("EdgeSwitch 8 150W PoE");
    expect(devices[1].querySelector(".device-kind")?.textContent).toBe("Existing template");
  });

  it.each([false, true])("shows a dumb switch model when controllable is %s", async (controllable) => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "rack", name: "Rack", type: "dumb_switch", model: "Generic switch",
        state_entity: "input_boolean.rack", action_entity: "input_boolean.rack"
      }]
    });
    card.hass = {
      states: { "input_boolean.rack": { state: controllable ? "on" : "unavailable", attributes: {} } },
      callService: vi.fn()
    };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot?.querySelector(controllable ? ".toggle-model" : ".device-kind")?.textContent)
      .toBe("Generic switch");
  });

  it("adds a port and edits its entity mappings without dropping existing configuration", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "switch", name: "Switch", type: "managed_switch", ports: [{ id: "port-2", name: "2" }] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".add-port")!.click();
    await editor.updateComplete;
    expect(changed).not.toHaveBeenCalled();
    expect(editor.shadowRoot!.activeElement).toBe(editor.shadowRoot!.querySelector(".add-ports-form input"));
    editor.shadowRoot!.querySelector<HTMLFormElement>(".add-ports-form")!
      .dispatchEvent(new Event("submit", { cancelable: true }));
    const config = changed.mock.calls[0][0].detail.config;
    expect(config.devices[0].ports).toEqual([{ id: "port-2", name: "2" }, { id: "port-1" }]);
    editor.setConfig(config);
    await editor.updateComplete;
    const entityInput = [...editor.shadowRoot!.querySelectorAll(".port")[1].querySelectorAll<NetworkSwitchCardEntityInput>("network-switch-card-entity-input")]
      .find((element) => element.label === "Link status entity")!;
    await entityInput.updateComplete;
    const input = entityInput.shadowRoot!.querySelector("input")!;
    input.value = "binary_sensor.port_1";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[1][0].detail.config.devices[0].ports[1]).toEqual({
      id: "port-1", status_entity: "binary_sensor.port_1"
    });
    expect(config.devices[0].ports[1].status_entity).toBeUndefined();
  });

  it("edits and clears the per-port manual connection status", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p" }, { id: "q" }] }]
    });
    document.body.append(editor);
    editor.addEventListener("config-changed", (event) => {
      editor.setConfig((event as CustomEvent<{ config: NetworkSwitchCardConfig }>).detail.config);
    });
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    const checkbox = root.querySelector<HTMLInputElement>(".port-connected")!;
    expect(checkbox.indeterminate).toBe(true);
    expect(root.querySelector(".port-content")?.textContent).toContain("Manual status: Not set");
    checkbox.click();
    await editor.updateComplete;
    expect(editor.config?.devices?.[0].ports?.[0].port_connected).toBe(true);
    expect(editor.config?.devices?.[0].ports?.[1].port_connected).toBeUndefined();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.indeterminate).toBe(false);
    checkbox.click();
    await editor.updateComplete;
    expect(editor.config?.devices?.[0].ports?.[0].port_connected).toBe(false);
    expect(root.querySelector(".port-content")?.textContent).toContain("Manual status: Disconnected");
    root.querySelector<HTMLButtonElement>(".clear-port-connected")!.click();
    await editor.updateComplete;
    expect(editor.config?.devices?.[0].ports?.[0].port_connected).toBeUndefined();
    expect(checkbox.indeterminate).toBe(true);
  });

  it("finds and selects entities by port number or device name without filtering by sensor type", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.hass = { states: {
      "sensor.daribow_port_1_speed": { attributes: { friendly_name: "Daribow Port 1 Speed" } },
      "binary_sensor.daribow_port_1_link": { attributes: { friendly_name: "Daribow Port 1 Link" } },
      "sensor.daribow_port_10_speed": { attributes: { friendly_name: "Daribow Port 10 Speed" } },
      "sensor.other_port_1_speed": { attributes: {} }
    } };
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p" }] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const field = [...editor.shadowRoot!.querySelectorAll<NetworkSwitchCardEntityInput>(".port network-switch-card-entity-input")]
      .find((element) => element.label === "Speed entity")!;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    input.focus();
    input.value = "port 1";
    input.dispatchEvent(new Event("input"));
    await field.updateComplete;
    const options = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options).toHaveLength(3);
    expect(options.map((option) => option.textContent).join(" ")).not.toContain("port_10");
    expect(changed).not.toHaveBeenCalled();
    options.find((option) => option.textContent?.includes("binary_sensor.daribow_port_1_link"))!.click();
    expect(changed.mock.calls[0][0].detail.config.devices[0].ports[0].speed_entity).toBe("binary_sensor.daribow_port_1_link");
    editor.setConfig(changed.mock.calls[0][0].detail.config);
    await editor.updateComplete;
    await field.updateComplete;
    expect(input.value).toBe("binary_sensor.daribow_port_1_link");
    input.value = "daribow";
    input.dispatchEvent(new Event("input"));
    await field.updateComplete;
    expect(field.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(3);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await field.updateComplete;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed.mock.calls[1][0].detail.config.devices[0].ports[0].speed_entity)
      .toBe("binary_sensor.daribow_port_1_link");
  });

  it("keeps unmatched search text visible without saving it and supports manual IDs", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.hass = { states: {} };
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p" }] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const field = [...editor.shadowRoot!.querySelectorAll<NetworkSwitchCardEntityInput>(".port network-switch-card-entity-input")]
      .find((element) => element.label === "Link status entity")!;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    input.focus();
    input.value = "missing name";
    input.dispatchEvent(new Event("input"));
    await field.updateComplete;
    expect(field.shadowRoot!.textContent).toContain("No matching entities");
    expect(changed).not.toHaveBeenCalled();
    input.blur();
    await field.updateComplete;
    expect(input.value).toBe("missing name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    input.value = "sensor.custom_entity";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[0][0].detail.config.devices[0].ports[0].status_entity).toBe("sensor.custom_entity");
  });

  it.each([1, 8, 48])("adds %i ports in one operation without ID collisions", async (count) => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    const original: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "First", type: "managed_switch", ports: [{ id: "port-2", name: "Router" }] },
        { id: "b", name: "Second", type: "managed_switch", ports: [{ id: "keep" }] }
      ]
    };
    editor.setConfig(original);
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".add-port")!.click();
    await editor.updateComplete;
    const form = editor.shadowRoot!.querySelector<HTMLFormElement>(".add-ports-form")!;
    const input = form.querySelector<HTMLInputElement>("input")!;
    input.value = String(count);
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(changed).toHaveBeenCalledOnce();
    const devices = changed.mock.calls[0][0].detail.config.devices;
    expect(devices[0].ports).toHaveLength(count + 1);
    expect(devices[0].ports[0]).toEqual({ id: "port-2", name: "Router" });
    expect(new Set(devices[0].ports.map((port: { id: string }) => port.id)).size).toBe(count + 1);
    expect(devices[1]).toEqual(original.devices![1]);
    expect(original.devices![0].ports).toHaveLength(1);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector(".add-ports-form")).toBeNull();
  });

  it.each(["", "0", "1.5", "49"])("rejects invalid port count %s", async (value) => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".add-port")!.click();
    await editor.updateComplete;
    const form = editor.shadowRoot!.querySelector<HTMLFormElement>(".add-ports-form")!;
    const input = form.querySelector<HTMLInputElement>("input")!;
    input.value = value;
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(input.validity.valid).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    expect(form.textContent).toContain("whole number from 1 to 48");
  });

  it("cancels adding ports without changing the configuration", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".add-port")!.click();
    await editor.updateComplete;
    editor.shadowRoot!.querySelector<HTMLButtonElement>('.add-ports-form button[type="button"]')!.click();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector(".add-ports-form")).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it("keeps the correct port expanded and editable when another port is removed", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [
        { id: "a", name: "Router" }, { id: "b", name: "Server" }
      ] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const ports = editor.shadowRoot!.querySelectorAll(".port");
    const expanded = ports[1].querySelector<HTMLDetailsElement>("details")!;
    expect(ports[0].querySelector("details")!.open).toBe(false);
    expect(expanded.open).toBe(false);
    expanded.open = true;
    ports[0].querySelector<HTMLButtonElement>(".remove-port")!.click();
    editor.setConfig(changed.mock.calls[0][0].detail.config);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector(".port details")).toBe(expanded);
    expect(expanded.open).toBe(true);
    expect(expanded.querySelector("summary")?.textContent).toContain("Port 1 - Server");
    const input = expanded.querySelector<HTMLInputElement>("input[maxlength]")!;
    input.value = "Printer";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[1][0].detail.config.devices[0].ports).toEqual([{ id: "b", name: "Printer" }]);
  });

  it("edits a dumb switch manual state alongside its state entity", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "d", name: "Switch", type: "dumb_switch", boolean_value: false, state_entity: "input_boolean.switch" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const labels = [...editor.shadowRoot!.querySelectorAll("label")];
    const state = labels.find((label) => label.textContent?.includes("Manual state"))!.querySelector("select")!;
    const entity = [...editor.shadowRoot!.querySelectorAll<NetworkSwitchCardEntityInput>("network-switch-card-entity-input")]
      .find((element) => element.label === "State or input_boolean entity")!;
    expect(state.value).toBe("off");
    expect(entity.closest(".field-grid")).toBe(state.closest(".field-grid"));
    state.value = "on";
    state.dispatchEvent(new Event("change"));
    expect(changed.mock.calls[0][0].detail.config.devices[0]).toMatchObject({
      boolean_value: true, state_entity: "input_boolean.switch"
    });
  });

  it("limits the editor port name and flags domain-qualified input without saving it", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", name: "Printer" }] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = editor.shadowRoot!.querySelector<HTMLInputElement>('.port input[maxlength]')!;
    expect(input.maxLength).toBe(15);
    input.value = "printer.local";
    input.dispatchEvent(new Event("input"));
    expect(input.validity.patternMismatch).toBe(true);
    expect(changed).not.toHaveBeenCalled();
    input.value = "1234567890123456";
    input.dispatchEvent(new Event("input"));
    expect(changed).not.toHaveBeenCalled();
    input.value = "123456789012345";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[0][0].detail.config.devices[0].ports[0].name).toBe("123456789012345");
  });

  it("leaves all unnamed port labels blank regardless of their IDs", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [
        { id: "long-port-identifier" }, { id: "printer.local" }, { id: "short-id" }
      ] }]
    });
    document.body.append(card);
    await card.updateComplete;
    const labels = [...card.shadowRoot!.querySelectorAll(".port-name")].map((element) => element.textContent?.trim());
    expect(labels.slice(0, 3)).toEqual(["", "", ""]);
  });

  it("prevents removing a port referenced by a connection", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "b", name: "B", type: "generic", ports: [{ id: "p" }] }
      ],
      connections: [{ id: "c", from: { device: "a", port: "p" }, to: { device: "b", port: "p" } }]
    });
    await editor.updateComplete;
    expect(editor.shadowRoot?.querySelector<HTMLButtonElement>(".remove-port")?.disabled).toBe(true);
  });

  it("configures and clears an uplink and protects its target", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q", name: "Server" }] }
      ]
    });
    const changed = vi.fn((event: CustomEvent<{ config: NetworkSwitchCardConfig }>) => editor.setConfig(event.detail.config));
    editor.addEventListener("config-changed", (event) => changed(event as CustomEvent<{ config: NetworkSwitchCardConfig }>));
    await editor.updateComplete;
    const checkbox = editor.shadowRoot!.querySelector<HTMLInputElement>(".uplink-enabled")!;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(changed.mock.calls.at(-1)?.[0].detail.config.devices?.[0].ports?.[0].uplink).toEqual({});
    const target = editor.shadowRoot!.querySelector<HTMLSelectElement>(".uplink-target-device")!;
    target.value = "b";
    target.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    const port = editor.shadowRoot!.querySelector<HTMLSelectElement>(".uplink-target-port")!;
    expect(port.textContent).toContain("Port 1 - Server");
    port.value = "q";
    port.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(changed.mock.calls.at(-1)?.[0].detail.config.devices?.[0].ports?.[0].uplink)
      .toEqual({ device: "b", port: "q" });
    const devices = editor.shadowRoot!.querySelectorAll(".device-editor");
    expect(devices[1].querySelector<HTMLButtonElement>(".remove")?.disabled).toBe(true);
    expect(devices[1].querySelector<HTMLButtonElement>(".remove-port")?.disabled).toBe(true);
    for (const device of devices) {
      expect(device.querySelector<HTMLOptionElement>('option[value="generic"]')?.disabled).toBe(true);
    }
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(changed.mock.calls.at(-1)?.[0].detail.config.devices?.[0].ports?.[0].uplink).toBeUndefined();
    expect(editor.shadowRoot!.querySelectorAll(".device-editor")[1].querySelector<HTMLButtonElement>(".remove-port")?.disabled).toBe(false);
  });

  it("draws unlinked BOND members without stacking manually positioned devices", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", x: 10, ports: [
          { id: "p1", bond_group: "bond1" }, { id: "p2", bond_group: "bond1" },
          { id: "p3", bond_group: "incomplete" }
        ] },
        { id: "b", name: "B", type: "generic", x: 400 }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    expect(canvas.classList.contains("canvas-stacked")).toBe(false);
    expect(canvas.classList.contains("canvas-connected")).toBe(false);
    const sockets = [...canvas.querySelectorAll<SVGElement>(".port-socket")];
    vi.spyOn(sockets[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 20, y: 40, width: 60, height: 40 }));
    const second = vi.spyOn(sockets[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 100, y: 120, width: 60, height: 40 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".bond-line")).toHaveLength(1);
    expect(canvas.querySelector(".bond-line")?.getAttribute("d")).toBe("M 50 60 V 100 H 90 M 130 140 V 100 H 90");
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(0);
    expect(canvas.querySelectorAll(".external-bond-line")).toHaveLength(1);
    expect(canvas.querySelector('[aria-label="BOND groups"]')?.textContent).toContain("bond1 BOND: A, port 1, A, port 2");
    second.mockReturnValue(DOMRect.fromRect({ x: 140, y: 40, width: 60, height: 40 }));
    canvas.querySelector(".ports-scroll")!.dispatchEvent(new Event("scroll"));
    await card.updateComplete;
    expect(canvas.querySelector(".bond-line")?.getAttribute("d")).toBe("M 50 60 V 60 H 110 M 170 60 V 60 H 110");
  });

  it("routes external BONDs to the card edge on separate responsive lanes", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", x: 10, ports: [
        { id: "p1", bond_group: "one" }, { id: "p2", bond_group: "one" },
        { id: "p3", bond_group: "two" }, { id: "p4", bond_group: "two" }
      ] }]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    const canvasBox = vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 400, height: 300 }));
    vi.spyOn(canvas.querySelector<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 10, y: 100, width: 350, height: 180 }));
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect")
        .mockReturnValue(DOMRect.fromRect({ x: 20 + index * 80, y: 120, width: 60, height: 40 }));
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.classList.contains("canvas-stacked")).toBe(false);
    expect(canvas.classList.contains("canvas-connected")).toBe(false);
    expect([...canvas.querySelectorAll(".external-bond-line")].map((line) => line.getAttribute("d"))).toEqual([
      "M 90 140 V 76 H 400", "M 250 140 V 88 H 400"
    ]);
    expect(canvas.querySelector('[aria-label="BOND groups"]')?.textContent).toContain("connection extends outside the card");
    expect(canvas.style.getPropertyValue("--external-top-gap")).toBe("36px");
    canvasBox.mockReturnValue(DOMRect.fromRect({ width: 300, height: 300 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".external-bond-line")?.getAttribute("d")).toBe("M 90 140 V 76 H 300");
  });

  it("outlines adjacent BOND sockets in their connection color and updates on scroll", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", ports: [
        { id: "p1", bond_group: "one" }, { id: "p2", bond_group: "one" },
        { id: "p3" }, { id: "p4", bond_group: "one" },
        { id: "p5", bond_group: "two" }, { id: "p6", bond_group: "two" },
        { id: "p7", bond_group: "incomplete" }
      ] }]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    const viewport = canvas.querySelector<HTMLElement>(".ports-scroll")!;
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 10, y: 30, width: 400, height: 200 }));
    const sockets = [...canvas.querySelectorAll<SVGElement>(".port-socket")];
    sockets.forEach((socket, index) => {
      vi.spyOn(socket, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({
        x: 20 + (index < 5 ? index : index - 5) * 80,
        y: index < 5 ? 50 : 130, width: 60, height: 40
      }));
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const outlines = [...canvas.querySelectorAll<SVGRectElement>(".bond-outline")];
    expect(outlines).toHaveLength(4);
    const bounds = (outline: SVGRectElement): number[] =>
      ["x", "y", "width", "height"].map((attribute) => Number(outline.getAttribute(attribute)));
    [
      [22.5, 51.333, 135, 36], [262.5, 51.333, 55, 36],
      [342.5, 51.333, 55, 36], [22.5, 131.333, 55, 36]
    ].forEach((expected, index) => bounds(outlines[index]).forEach((value, dimension) =>
      expect(value).toBeCloseTo(expected[dimension], 2)));
    const bondLines = [...canvas.querySelectorAll<SVGPathElement>(".bond-line")];
    expect(outlines[0].parentElement).toBe(bondLines[0].parentElement);
    expect(outlines[2].parentElement).toBe(bondLines[1].parentElement);
    expect(outlines[0].getAttribute("clip-path")).toBe("url(#bond-clip-0-0)");
    expect(canvas.querySelector("#bond-clip-0-0 rect")?.getAttribute("width")).toBe("400");
    expect(canvas.querySelector(".connection-lines")?.getAttribute("aria-hidden")).toBe("true");

    vi.mocked(sockets[0].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 0, y: 50, width: 60, height: 40 }));
    vi.mocked(sockets[1].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 80, y: 50, width: 60, height: 40 }));
    viewport.dispatchEvent(new Event("scroll"));
    await card.updateComplete;
    bounds(canvas.querySelector<SVGRectElement>(".bond-outline")!).forEach((value, index) =>
      expect(value).toBeCloseTo([2.5, 51.333, 135, 36][index], 2));
    vi.mocked(sockets[0].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 20, y: 50, width: 30, height: 20 }));
    vi.mocked(sockets[1].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 60, y: 50, width: 30, height: 20 }));
    await notifyResize(notify!);
    await card.updateComplete;
    bounds(canvas.querySelector<SVGRectElement>(".bond-outline")!).forEach((value, index) =>
      expect(value).toBeCloseTo([21.25, 50.667, 67.5, 18][index], 2));
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", ports: [{ id: "p1", bond_group: "one" }, { id: "p2" }] }]
    });
    await card.updateComplete;
    await card.updateComplete;
    expect(canvas.querySelectorAll(".bond-outline")).toHaveLength(0);
  });

  it("keeps switch uplinks and external BOND paths on separate turns", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", bond_group: "one", uplink: { device: "b", port: "q1" } },
          { id: "p2", bond_group: "one" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q1", bond_group: "two" }, { id: "q2", bond_group: "two" },
          { id: "q3", bond_group: "three" }, { id: "q4", bond_group: "three" }
        ] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 400, height: 300 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ y: 40 + index * 160, width: 300, height: 100 }));
    });
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const rect = DOMRect.fromRect({ x: 20 + (index < 2 ? index : index - 2) * 80, y: index < 2 ? 80 : 240, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d"))
      .toBe("M 90 100 V 155 H 310 V 170 H 90 V 260");
    expect(canvas.querySelector(".external-bond-line")?.getAttribute("d"))
      .toBe("M 250 260 V 185 H 400");
    expect(canvas.style.getPropertyValue("--connection-row-gap")).toBe("48px");
    const color = (selector: string): string | undefined =>
      canvas.querySelector<HTMLElement>(selector)?.parentElement?.style.getPropertyValue("--connection-color");
    expect(color(".connection-line")).not.toBe(color(".external-bond-line"));
    expect([...canvas.querySelectorAll<HTMLElement>(".bond-line")]
      .map((line) => line.parentElement!.style.getPropertyValue("--connection-color")))
      .toEqual([color(".connection-line"), color(".connection-line"), color(".external-bond-line")]);
    expect([...canvas.querySelectorAll<HTMLElement>(".bond-outline")]
      .map((outline) => outline.parentElement!.style.getPropertyValue("--connection-color")))
      .toEqual([color(".connection-line"), color(".connection-line"), color(".external-bond-line")]);

    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(400);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(300);
    await notifyResize(notify!);
    await card.updateComplete;
    const path = parseRoute(canvas.querySelector(".connection-line")!.getAttribute("d")!);
    expect(path[0]).toEqual({ x: 90, y: 100 });
    expect(path.at(-1)).toEqual({ x: 90, y: 260 });
    expect(routeLength(path)).toBeLessThan(250);
    expect(parseRoute(canvas.querySelector(".external-bond-line")!.getAttribute("d")!).at(-1)?.x).toBe(400);
  });

  it("automatically switches between external paths and configured switch links", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const devices: NonNullable<NetworkSwitchCardConfig["devices"]> = [
      { id: "a", name: "A", type: "managed_switch", ports: [
        { id: "p1", bond_group: "bond", uplink: { device: "b" } }, { id: "p2", bond_group: "bond" }
      ] },
      { id: "b", name: "B", type: "managed_switch", ports: [
        { id: "q1", bond_group: "bond" }, { id: "q2", bond_group: "bond" }
      ] }
    ];
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({ type: "custom:network-switch-card", devices });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 400, height: 400 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ y: 40 + index * 160, width: 300, height: 100 }));
    });
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const rect = DOMRect.fromRect({ x: 20 + index % 2 * 80, y: index < 2 ? 80 : 240, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".external-bond-line")).toHaveLength(2);
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(0);

    card.setConfig({
      type: "custom:network-switch-card", devices,
      connections: [{ id: "link", from: { device: "a", port: "p1" }, to: { device: "b", port: "q1" } }]
    });
    await card.updateComplete;
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".external-bond-line")).toHaveLength(0);
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(1);

    const linked = [
      { ...devices[0], ports: [{ ...devices[0].ports![0], uplink: { device: "b", port: "q1" } }, devices[0].ports![1]] },
      devices[1]
    ];
    card.setConfig({ type: "custom:network-switch-card", devices: linked });
    await card.updateComplete;
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".external-bond-line")).toHaveLength(0);
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(1);

    card.setConfig({ type: "custom:network-switch-card", devices });
    await card.updateComplete;
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".external-bond-line")).toHaveLength(2);
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(0);
  });

  it("uses different colors for independent BONDs and ordinary uplinks beyond the initial palette", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const ports = Array.from({ length: 18 }, (_, index) => [
      { id: `p${index}-1`, bond_group: `bond${index}` },
      { id: `p${index}-2`, bond_group: `bond${index}` }
    ]).flat();
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          ...ports, { id: "uplink", uplink: { device: "b", port: "q" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 3200, height: 500 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect")
        .mockReturnValue(DOMRect.fromRect({ y: 200 + index * 160, width: 3000, height: 100 }));
    });
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const rect = DOMRect.fromRect({ x: (index % 37) * 70, y: index < 37 ? 220 : 380, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const colors = [...canvas.querySelectorAll<HTMLElement>(".bond-line, .connection-line")]
      .map((line) => line.parentElement!.style.getPropertyValue("--connection-color"));
    expect(colors).toHaveLength(19);
    expect(new Set(colors).size).toBe(19);
    const externalColors = [...canvas.querySelectorAll<HTMLElement>(".external-bond-line")]
      .map((line) => line.parentElement!.style.getPropertyValue("--connection-color"));
    expect(externalColors).toEqual(colors.slice(0, 18));
  });

  it("merges BOND uplinks to the same target and keeps different targets", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", bond_group: "bond1", uplink: { device: "b", port: "q1" } },
          { id: "p2", bond_group: "bond1", uplink: { device: "b", port: "q2" } },
          { id: "p3", bond_group: "bond1", uplink: { device: "c", port: "r" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q1", bond_group: "bond2" },
          { id: "q2", bond_group: "bond2", uplink: { device: "a", port: "p2" } }
        ] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 340, height: 440 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ y: index * 160, width: 300, height: 100 }));
    });
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const positions = [[20, 40], [100, 40], [180, 40], [20, 200], [100, 200], [180, 360]];
      const [x, y] = positions[index];
      const rect = DOMRect.fromRect({ x, y, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(rect);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".bond-line")).toHaveLength(2);
    const paths = [...canvas.querySelectorAll(".connection-line")].map((path) => path.getAttribute("d"));
    expect(paths).toHaveLength(2);
    expect(paths[0]).toBe("M 130 60 V 115 H 322 V 145 H 90 V 220");
    expect(paths[1]).toBe("M 130 60 V 130 H 310 V 380 H 210");
    expect(canvas.querySelector('[aria-label="Switch connections"]')?.querySelectorAll("li")).toHaveLength(2);
    expect(canvas.querySelector('[aria-label="Switch connections"]')?.textContent).toContain("bond2 BOND");
    expect(canvas.style.getPropertyValue("--connection-gutter")).not.toBe("");

    const clientWidth = vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(340);
    const clientHeight = vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(440);
    await notifyResize(notify!);
    await card.updateComplete;
    const routed = [...canvas.querySelectorAll(".connection-line")].map((line) => parseRoute(line.getAttribute("d")!));
    expect(routed).toHaveLength(2);
    expect(routed.every((path) => path[0].x === 130 && path[0].y === 60)).toBe(true);
    expect(routed.map((path) => path.at(-1))).toEqual([{ x: 90, y: 220 }, { x: 210, y: 380 }]);
    clientWidth.mockRestore();
    clientHeight.mockRestore();

    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", bond_group: "bond1" }, { id: "p2", bond_group: "bond1" }, { id: "p3", bond_group: "bond1" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [
          { id: "q1", bond_group: "bond2", uplink: { device: "a", port: "p1" } },
          { id: "q2", bond_group: "bond2" }
        ] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r" }] }
      ]
    });
    await card.updateComplete;
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d"))
      .toBe("M 90 220 V 140 H 310 V 120 H 130 V 60");
  });

  it("draws one responsive connection for reciprocal uplinks", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink: { device: "b", port: "q" } }] },
        { id: "middle", name: "Middle", type: "generic" },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q", uplink: { device: "a", port: "p" } }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas-connected")!;
    const buttons = canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 10, y: 20, width: 400, height: 300 }));
    const sockets = [...buttons].map((button) => button.querySelector<SVGElement>(".port-socket")!);
    vi.spyOn(sockets[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 30, y: 40, width: 60, height: 40 }));
    vi.spyOn(sockets[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 130, y: 195, width: 60, height: 40 }));
    vi.spyOn(buttons[0].closest<HTMLElement>(".port-cell")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 26, y: 20, width: 68, height: 80 }));
    const targetCell = buttons[1].closest<HTMLElement>(".port-cell")!;
    vi.spyOn(targetCell, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 126, y: 180, width: 68, height: 80 }));
    vi.spyOn(buttons[0].closest<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 10, y: 20, width: 300, height: 80 }));
    vi.spyOn(buttons[1].closest<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 10, y: 180, width: 300, height: 100 }));
    vi.spyOn(canvas.querySelector<HTMLElement>('[data-device-id="middle"]')!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 100, y: 120, width: 200, height: 40 }));
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = canvas.querySelectorAll(".connection-line");
    expect(paths).toHaveLength(1);
    expect(paths[0].getAttribute("d")).toBe("M 50 40 H 88 V 90 H 188 V 195 H 150");
    expect(canvas.querySelector(".connection-traffic")?.getAttribute("d")).toBe(paths[0].getAttribute("d"));
    const mask = canvas.querySelector('mask rect[fill="black"]')!;
    expect([mask.getAttribute("x"), mask.getAttribute("y"), mask.getAttribute("width"), mask.getAttribute("height")])
      .toEqual(["90", "100", "200", "40"]);
    expect(canvas.querySelector(".connection-lines g")?.getAttribute("mask")).toBe("url(#connection-mask-0)");
    expect(canvas.querySelector(".visually-hidden")?.textContent).toContain("A, port 1 connected to B, port 1");
    vi.mocked(sockets[1].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 180, y: 195, width: 60, height: 40 }));
    vi.mocked(targetCell.getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 176, y: 180, width: 68, height: 80 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toBe("M 50 40 H 88 V 90 H 238 V 195 H 200");
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "middle", name: "Middle", type: "generic" },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q", uplink: { device: "a", port: "p" } }] }
      ]
    });
    await card.updateComplete;
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toBe("M 200 195 H 238 V 150 H 88 V 40 H 50");
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink: { device: "b" } }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    });
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector(".canvas-connected")).toBeNull();
    expect(card.shadowRoot!.querySelector(".connection-lines")).toBeNull();
  });

  it("routes edge ports outside the chassis while keeping interior routes close", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink: { device: "b", port: "q" } }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas-connected")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 10, y: 20, width: 340, height: 300 }));
    const buttons = canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]");
    const sockets = [...buttons].map((button) => button.querySelector<SVGElement>(".port-socket")!);
    vi.spyOn(sockets[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 240, y: 40, width: 60, height: 40 }));
    const targetSocket = vi.spyOn(sockets[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 130, y: 195, width: 60, height: 40 }));
    vi.spyOn(buttons[0].closest<HTMLElement>(".port-cell")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 236, y: 20, width: 68, height: 80 }));
    const targetCell = vi.spyOn(buttons[1].closest<HTMLElement>(".port-cell")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 126, y: 180, width: 68, height: 80 }));
    vi.spyOn(buttons[0].closest<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 10, y: 20, width: 300, height: 80 }));
    vi.spyOn(buttons[1].closest<HTMLElement>(".switch-chassis")!, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 10, y: 180, width: 300, height: 100 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toBe("M 260 40 H 310 V 120 H 188 V 195 H 150");

    targetSocket.mockReturnValue(DOMRect.fromRect({ x: 240, y: 195, width: 60, height: 40 }));
    targetCell.mockReturnValue(DOMRect.fromRect({ x: 236, y: 180, width: 68, height: 80 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toBe("M 260 40 H 310 V 120 H 310 V 195 H 260");
  });

  it("separates overlapping vertical routes and reserves room outside the chassis", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q" } },
          { id: "p2", uplink: { device: "c", port: "r" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas-connected")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 340, height: 440 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: index * 160, width: 300, height: 100 }));
    });
    const sockets = [...canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]")].map((button, index) => {
      const box = DOMRect.fromRect({ x: 240, y: [20, 65, 200, 360][index], width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(box);
      const socket = button.querySelector<SVGElement>(".port-socket")!;
      vi.spyOn(socket, "getBoundingClientRect").mockReturnValue(box);
      return socket;
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...canvas.querySelectorAll(".connection-line")].map((path) => path.getAttribute("d"));
    expect(paths).toEqual([
      "M 270 40 H 322 V 120 H 322 V 220 H 270",
      "M 270 85 H 310 V 140 H 310 V 380 H 270"
    ]);
    expect(canvas.style.getPropertyValue("--connection-gutter")).toBe("32px");
    expect(canvas.style.getPropertyValue("--connection-row-gap")).toBe("36px");

    vi.mocked(sockets[0].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 240, y: 30, width: 60, height: 40 }));
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelector(".connection-line")?.getAttribute("d")).toBe("M 270 50 H 322 V 120 H 322 V 220 H 270");
    expect(canvas.querySelectorAll(".connection-line")[1].getAttribute("d")).toContain("H 310");

    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q" } }, { id: "p2" }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r" }] }
      ]
    });
    await card.updateComplete;
    await notifyResize(notify!);
    await card.updateComplete;
    expect(canvas.querySelectorAll(".connection-line")).toHaveLength(1);
    expect(canvas.style.getPropertyValue("--connection-gutter")).toBe("20px");
    expect(canvas.style.getPropertyValue("--connection-row-gap")).toBe("12px");
  });

  it("reuses a lane for disjoint routes, including an upward connection", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink: { device: "b", port: "q" } }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] },
        { id: "c", name: "C", type: "managed_switch", ports: [{ id: "r" }] },
        { id: "d", name: "D", type: "managed_switch", ports: [{ id: "s", uplink: { device: "c", port: "r" } }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector<HTMLElement>(".canvas-connected")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 340, height: 600 }));
    canvas.querySelectorAll<HTMLElement>(".switch-chassis").forEach((chassis, index) => {
      vi.spyOn(chassis, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ y: index * 160, width: 300, height: 100 }));
    });
    canvas.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const box = DOMRect.fromRect({ x: 240, y: 20 + index * 160, width: 60, height: 40 });
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(box);
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(box);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    expect([...canvas.querySelectorAll(".connection-line")].map((path) => path.getAttribute("d"))).toEqual([
      "M 270 40 H 310 V 130 H 310 V 200 H 270",
      "M 270 520 H 310 V 450 H 310 V 360 H 270"
    ]);
    expect(canvas.style.getPropertyValue("--connection-gutter")).toBe("32px");
    expect(canvas.style.getPropertyValue("--connection-row-gap")).toBe("12px");
  });

  it("uses separate lanes for connections turning in the same gap", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: { device: "b", port: "q1" } },
          { id: "p2", uplink: { device: "b", port: "q2" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q1" }, { id: "q2" }] }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const root = card.shadowRoot!;
    const chassis = root.querySelectorAll<HTMLElement>(".switch-chassis");
    vi.spyOn(chassis[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 100 }));
    vi.spyOn(chassis[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 160, width: 300, height: 100 }));
    root.querySelectorAll<HTMLElement>(".port-button[data-port-id]").forEach((button, index) => {
      const box = DOMRect.fromRect({ x: 20 + index % 2 * 80, y: index < 2 ? 40 : 200, width: 60, height: 40 });
      vi.spyOn(button.querySelector<SVGElement>(".port-socket")!, "getBoundingClientRect").mockReturnValue(box);
      vi.spyOn(button.closest<HTMLElement>(".port-cell")!, "getBoundingClientRect").mockReturnValue(box);
    });
    await notifyResize(notify!);
    await card.updateComplete;
    const paths = [...root.querySelectorAll(".connection-line")].map((path) => path.getAttribute("d"));
    expect(paths[0]).toContain(" V 120 ");
    expect(paths[1]).toContain(" V 140 ");
  });

  it("renders existing YAML connections between managed ports", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ],
      connections: [{ id: "c", from: { device: "a", port: "p" }, to: { device: "b", port: "q" } }]
    });
    document.body.append(card);
    await card.updateComplete;
    const canvas = card.shadowRoot!.querySelector(".canvas-connected")!;
    expect(canvas.querySelector(".visually-hidden")?.textContent).toContain("A, port 1 connected to B, port 1");
    expect(canvas.querySelector(".connection-lines")).not.toBeNull();

    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ],
      connections: [{ id: "c", from: { device: "a", port: "p" }, to: { device: "b", port: "q" } }]
    });
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector<HTMLOptionElement>('option[value="generic"]')?.disabled).toBe(false);
  });

  it("does not stack a switch for a same-device YAML connection", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "managed_switch", ports: [{ id: "p" }, { id: "q" }] }],
      connections: [{ id: "c", from: { device: "a", port: "p" }, to: { device: "a", port: "q" } }]
    });
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector(".canvas-connected")).toBeNull();
    expect(card.shadowRoot!.querySelector(".connection-lines")).toBeNull();
  });

  it("draws eight ports with each port's details inside the switch chassis", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "switch", name: "Switch", type: "managed_switch", uplink_entity: "sensor.uplink",
        ports: [
          { id: "p1", name: "1", status_entity: "binary_sensor.link1", speed_entity: "sensor.speed1", poe_power_entity: "sensor.poe1" },
          { id: "p2", name: "2", status_entity: "binary_sensor.link2", vlan_entity: "sensor.vlan2", traffic_entity: "sensor.traffic2" }
        ]
      }]
    });
    card.hass = {
      states: {
        "binary_sensor.link1": { state: "on", attributes: {} },
        "sensor.speed1": { state: "1000", attributes: { unit_of_measurement: "Mbit/s" } },
        "sensor.poe1": { state: "unavailable", attributes: {} },
        "binary_sensor.link2": { state: "unknown", attributes: {} },
        "sensor.vlan2": { state: "10", attributes: {} },
        "sensor.traffic2": { state: "5", attributes: { unit_of_measurement: "Mbit/s" } },
        "sensor.uplink": { state: "Port 8", attributes: {} }
      },
      callService: vi.fn()
    };
    document.body.append(card);
    await card.updateComplete;
    const chassis = card.shadowRoot!.querySelector(".switch-chassis")!;
    const ports = chassis.querySelectorAll(".port-cell");
    expect(ports).toHaveLength(8);
    expect(chassis.querySelector("strong")?.textContent).toBe("Switch");
    expect(card.shadowRoot!.querySelector(".connected")).not.toBeNull();
    expect(ports[0].querySelector("svg")?.getAttribute("aria-label")).toContain("speed: 1 Gbs");
    expect(ports[0].querySelector(".port-values")?.textContent).toContain("1 Gbs");
    expect(ports[2].querySelector(".port-name")?.textContent).toBe("");
    expect(ports[0].querySelector(".port-status")).toBeNull();
    expect(ports[0].textContent).toContain("Unavailable");
    expect(chassis.textContent).not.toContain("Uplink: Port 8");
    expect(ports[1].querySelector("svg")?.getAttribute("aria-label")).toContain("Unknown");
    expect(ports[1].textContent).toContain("10");
    expect(ports[1].textContent).toContain("5 Mbit/s");
    card.hass = { ...card.hass!, states: { ...card.hass!.states, "binary_sensor.link2": { state: "off", attributes: {} } } };
    await card.updateComplete;
    expect(ports[1].querySelector("svg")?.getAttribute("aria-label")).toContain("Disconnected");
  });

  it("uses manual port status only when no link entity is configured", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", ports: [
          { id: "unset" },
          { id: "on", port_connected: true, speed_mbps: 1000 },
          { id: "off", port_connected: false, speed_mbps: 1000 },
          { id: "entity-off", port_connected: true, status_entity: "binary_sensor.off" },
          { id: "entity-on", port_connected: false, status_entity: "binary_sensor.on" },
          { id: "entity-unavailable", port_connected: true, status_entity: "binary_sensor.unavailable" },
          { id: "entity-missing", port_connected: true, status_entity: "binary_sensor.missing" }
        ]
      }]
    });
    card.hass = { states: {
      "binary_sensor.off": { state: "off", attributes: {} },
      "binary_sensor.on": { state: "on", attributes: {} },
      "binary_sensor.unavailable": { state: "unavailable", attributes: {} }
    }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const ports = card.shadowRoot!.querySelectorAll(".port-cell");
    expect(ports[0].querySelector(".port-led.unknown")).not.toBeNull();
    expect(ports[0].querySelector(".port-values")?.textContent).toContain("Link: Not configured");
    expect(ports[1].querySelector(".port-led.connected")).not.toBeNull();
    expect(ports[1].querySelector(".port-values")?.textContent).toContain("Speed: 1 Gbs");
    expect(ports[2].querySelector(".port-led.disconnected")).not.toBeNull();
    expect(ports[2].querySelector(".port-values")?.textContent).toContain("Speed: Unavailable (link down)");
    expect(ports[3].querySelector(".port-led.disconnected")).not.toBeNull();
    expect(ports[4].querySelector(".port-led.connected")).not.toBeNull();
    expect(ports[5].querySelector(".port-values")?.textContent).toContain("Link: Unavailable");
    expect(ports[6].querySelector(".port-values")?.textContent).toContain("Link: Not found");
  });

  it("opens only the selected port's details and keeps them live", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [
        { id: "a", name: "Router", rx_entity: "sensor.rx" },
        { id: "b", name: "Server", tx_entity: "sensor.tx" }
      ] }]
    });
    card.hass = { states: {
      "sensor.rx": { state: "2", attributes: {} },
      "sensor.tx": { state: "3", attributes: {} }
    }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const ports = card.shadowRoot!.querySelectorAll(".port-cell");
    const dialog = ports[0].querySelector("dialog")!;
    const otherDialog = ports[1].querySelector("dialog")!;
    expect(ports[0].querySelector(".port-name")?.textContent).toBe("Router");
    expect(dialog.open).toBe(false);
    expect(otherDialog.open).toBe(false);
    expect(dialog.getAttribute("aria-label")).toBe("Port 1 (Router) details");
    dialog.showModal = vi.fn(() => { dialog.open = true; });
    ports[0].querySelector<HTMLButtonElement>(".port-button")!.click();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(dialog.open).toBe(true);
    expect(otherDialog.open).toBe(false);
    expect(dialog.textContent).toContain("RX: 2");
    expect(dialog.textContent).not.toContain("TX: 3");
    expect(dialog.querySelector("form")?.getAttribute("method")).toBe("dialog");
    card.hass = { ...card.hass!, states: { ...card.hass!.states, "sensor.rx": { state: "8", attributes: {} } } };
    await card.updateComplete;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("RX: 8");
    dialog.close = vi.fn(() => { dialog.open = false; });
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(dialog.open).toBe(false);
  });

  it("renders additional ports and does not treat an unrecognized link state as disconnected", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "switch", name: "Switch", type: "managed_switch",
        ports: Array.from({ length: 9 }, (_, index) => ({
          id: `p${index + 1}`,
          status_entity: index === 0 ? "sensor.link" : undefined
        }))
      }]
    });
    card.hass = { states: { "sensor.link": { state: "negotiating", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelectorAll(".port-cell")).toHaveLength(9);
    expect(card.shadowRoot!.querySelector(".port-led.unknown")).not.toBeNull();
    expect(card.shadowRoot!.querySelector(".port-socket")?.getAttribute("aria-label")).toContain("Unknown (negotiating)");
  });

  it("sizes the chassis for the number of displayed ports", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    document.body.append(card);
    for (const [configured, displayed] of [[2, 8], [10, 10], [16, 16]]) {
      card.setConfig({
        type: "custom:network-switch-card", width: 1200, devices: [{
          id: "s", name: "Switch", type: "managed_switch",
          ports: Array.from({ length: configured }, (_, index) => ({ id: `p${index}` }))
        }]
      });
      await card.updateComplete;
      const device = card.shadowRoot!.querySelector<HTMLElement>(".managed_switch")!;
      expect(device.style.getPropertyValue("--port-count")).toBe(String(displayed));
      expect(device.querySelectorAll(".port-cell")).toHaveLength(displayed);
    }
  });

  it("enables full-width chassis per managed switch in the editor and card", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    const config: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch" },
        { id: "b", name: "B", type: "managed_switch", port_layout: [
          { type: "ethernet", rows: 1, columns: 8, numbering: "row", gap_before: 0 }
        ] }
      ]
    };
    document.body.append(editor);
    editor.setConfig(config);
    await editor.updateComplete;
    const checkboxes = editor.shadowRoot!.querySelectorAll<HTMLInputElement>(".full-width-chassis");
    expect([...checkboxes].map((checkbox) => checkbox.checked)).toEqual([false, false]);
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    checkboxes[1].click();
    const updated = changed.mock.calls[0][0].detail.config as NetworkSwitchCardConfig;
    expect(updated.devices?.map((device) => device.full_width_chassis)).toEqual([undefined, true]);
    editor.setConfig(updated);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelectorAll<HTMLInputElement>(".full-width-chassis")[1].checked).toBe(true);

    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig(updated);
    document.body.append(card);
    await card.updateComplete;
    const devices = card.shadowRoot!.querySelectorAll(".managed_switch");
    expect(devices[0].classList.contains("full-width-chassis")).toBe(false);
    expect(devices[1].classList.contains("full-width-chassis")).toBe(true);
    checkboxes[1].click();
    expect(changed.mock.calls[1][0].detail.config.devices[1].full_width_chassis).toBe(false);
  });

  it("renders grouped layouts in the requested order without losing unmapped ports", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch",
        ports: Array.from({ length: 10 }, (_, index) => ({ id: `p${index}`, name: `Port${index + 1}` })),
        port_layout: [
          { type: "ethernet", rows: 2, columns: 2, numbering: "row", gap_before: 0 },
          { type: "sfp", rows: 2, columns: 2, numbering: "column", gap_before: 24 }
        ]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const blocks = card.shadowRoot!.querySelectorAll<HTMLElement>(".layout-block");
    expect(blocks).toHaveLength(2);
    expect(blocks[1].style.marginLeft).toBe("24px");
    const slots = blocks[1].querySelectorAll<HTMLElement>(".port-cell");
    expect([...slots].map((slot) => slot.querySelector(".port-number")?.textContent?.trim())).toEqual(["5", "6", "7", "8"]);
    expect([...slots].map((slot) => [slot.style.gridRow, slot.style.gridColumn]))
      .toEqual([["1 / span 2", "1"], ["3 / span 2", "1"], ["1 / span 2", "2"], ["3 / span 2", "2"]]);
    expect(slots[0].querySelector(".port-inner")?.getAttribute("d")).toContain("M17 17");
    expect(slots[0].querySelector(".sfp-detail")).not.toBeNull();
    expect(card.shadowRoot!.querySelector(".layout-warning")?.textContent).toContain("Ports 9-10");
    expect(card.shadowRoot!.querySelectorAll(".port-cell")).toHaveLength(10);
    expect(card.shadowRoot!.querySelectorAll(".port-name")[9].textContent).toBe("Port10");
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p" }],
        port_layout: [{ type: "ethernet", rows: 1, columns: 5, numbering: "row", gap_before: 0 }]
      }]
    });
    await card.updateComplete;
    expect(card.shadowRoot!.querySelectorAll(".port-cell")).toHaveLength(5);
    expect(card.shadowRoot!.querySelector(".layout-warning")).toBeNull();
  });

  it("centers single-row blocks alongside two-row blocks and places the speed key below all ports", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const device = {
      id: "s", name: "Switch", type: "managed_switch" as const,
      main_supported_speeds_mbps: [1000],
      ports: Array.from({ length: 4 }, (_, index) => ({ id: `p${index}` })),
      port_layout: [
        { type: "ethernet" as const, rows: 1, columns: 1, numbering: "row" as const, gap_before: 0 },
        { type: "sfp" as const, rows: 2, columns: 1, numbering: "row" as const, gap_before: 16 }
      ]
    };
    card.setConfig({ type: "custom:network-switch-card", devices: [device] });
    document.body.append(card);
    await card.updateComplete;
    const chassis = card.shadowRoot!.querySelector(".switch-chassis")!;
    const blocks = chassis.querySelectorAll(".layout-block");
    expect(blocks[0].classList.contains("layout-block-centered")).toBe(true);
    expect(blocks[1].classList.contains("layout-block-centered")).toBe(false);
    expect(chassis.lastElementChild?.classList.contains("speed-legend")).toBe(true);
    expect(chassis.lastElementChild?.previousElementSibling?.classList.contains("ports-grid")).toBe(true);

    card.setConfig({ type: "custom:network-switch-card", devices: [{ ...device, port_layout: [device.port_layout[0]] }] });
    await card.updateComplete;
    expect(chassis.querySelector(".layout-block-centered")).toBeNull();
  });

  it("uses space beside the lower port row for the key only when it fits", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", main_supported_speeds_mbps: [1000], ports: [{ id: "p1" }],
        port_layout: [
          { type: "ethernet", rows: 1, columns: 1, numbering: "row", gap_before: 0 },
          { type: "sfp", rows: 2, columns: 1, numbering: "row", gap_before: 16 }
        ]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const viewport = card.shadowRoot!.querySelector<HTMLElement>(".ports-scroll")!;
    const legend = card.shadowRoot!.querySelector<HTMLElement>(".speed-legend")!;
    const ports = viewport.querySelectorAll<HTMLElement>(".port-cell");
    Object.defineProperty(viewport, "clientWidth", { value: 320 });
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 100 }));
    vi.spyOn(viewport.parentElement!, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 110 }));
    vi.spyOn(legend, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 90, width: 150, height: 12 }));
    vi.spyOn(ports[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 20, width: 68, height: 50 }));
    vi.spyOn(ports[2], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 250, y: 60, width: 68, height: 30 }));
    await notifyResize(notify!);
    expect(legend.classList.contains("speed-legend-overlay")).toBe(true);

    vi.mocked(ports[2].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 250, y: 60, width: 68, height: 40 }));
    await notifyResize(notify!);
    expect(legend.classList.contains("speed-legend-overlay")).toBe(false);

    vi.mocked(ports[2].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 100, y: 60, width: 68, height: 40 }));
    await notifyResize(notify!);
    expect(legend.classList.contains("speed-legend-overlay")).toBe(false);
  });

  it("places the switch heading beside the upper row only when it does not cover ports", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch",
        port_layout: [
          { type: "ethernet", rows: 1, columns: 1, numbering: "row", gap_before: 0 },
          { type: "sfp", rows: 2, columns: 1, numbering: "row", gap_before: 16 }
        ]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const viewport = card.shadowRoot!.querySelector<HTMLElement>(".ports-scroll")!;
    const heading = card.shadowRoot!.querySelector<HTMLElement>(".switch-heading")!;
    const ports = viewport.querySelectorAll<HTMLElement>(".port-cell");
    Object.defineProperty(viewport, "clientWidth", { value: 320 });
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 100 }));
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 150, height: 30 }));
    vi.spyOn(ports[0], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 40, width: 68, height: 50 }));
    vi.spyOn(ports[1], "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 250, y: 30, width: 68, height: 40 }));
    await notifyResize(notify!);
    expect(heading.classList.contains("switch-heading-overlay")).toBe(true);
    expect(viewport.classList.contains("ports-scroll-heading")).toBe(true);

    vi.mocked(ports[1].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 250, y: 12, width: 68, height: 40 }));
    await notifyResize(notify!);
    expect(heading.classList.contains("switch-heading-overlay")).toBe(false);

    vi.mocked(ports[1].getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 100, y: 12, width: 68, height: 40 }));
    await notifyResize(notify!);
    expect(heading.classList.contains("switch-heading-overlay")).toBe(false);
    expect(viewport.classList.contains("ports-scroll-heading")).toBe(false);
  });

  it("scales custom layouts as their available width changes and cleans up the observer", async () => {
    let notify: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch",
        port_layout: [{ type: "ethernet", rows: 2, columns: 4, numbering: "row", gap_before: 0 }]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const viewport = card.shadowRoot!.querySelector<HTMLElement>(".ports-scroll")!;
    const layout = viewport.querySelector<HTMLElement>(".layout-blocks")!;
    let width = 156;
    Object.defineProperty(viewport, "clientWidth", { get: () => width });
    expect(observe).toHaveBeenCalledWith(viewport);
    await notifyResize(notify!);
    expect(Number(layout.style.getPropertyValue("--layout-zoom"))).toBeCloseTo(0.5);
    expect(Number(layout.style.getPropertyValue("--dialog-zoom"))).toBeCloseTo(2);
    width = 1000;
    await notifyResize(notify!);
    expect(layout.style.getPropertyValue("--layout-zoom")).toBe("1");
    card.remove();
    expect(disconnect).toHaveBeenCalled();
    observe.mockClear();
    document.body.append(card);
    expect(observe).toHaveBeenCalledWith(viewport);
  });

  it("edits and previews blocks after the port list without changing port mappings", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    const config: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch",
        ports: [{ id: "p", name: "Router", rx_entity: "sensor.rx" }]
      }]
    };
    editor.setConfig(config);
    document.body.append(editor);
    editor.addEventListener("config-changed", (event) => {
      editor.setConfig((event as CustomEvent<{ config: NetworkSwitchCardConfig }>).detail.config);
    });
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    expect(root.querySelector(".port")!.compareDocumentPosition(root.querySelector(".port-layout")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    root.querySelector<HTMLButtonElement>(".custom-layout")!.click();
    await editor.updateComplete;
    expect(root.querySelectorAll(".preview-slot")).toHaveLength(8);
    const settings = root.querySelector(".layout-settings")!;
    const rows = [...settings.querySelectorAll<HTMLSelectElement>("select")][1];
    rows.value = "2";
    rows.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(root.querySelectorAll(".preview-slot")).toHaveLength(16);
    root.querySelector<HTMLButtonElement>(".add-block")!.click();
    await editor.updateComplete;
    expect(root.querySelectorAll(".preview-block")).toHaveLength(2);
    const type = root.querySelectorAll(".layout-settings")[1].querySelector<HTMLSelectElement>("select")!;
    type.value = "sfp";
    type.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(root.querySelectorAll(".preview-block")[1].classList.contains("sfp")).toBe(true);
    expect(editor.config?.devices?.[0].ports).toEqual(config.devices?.[0].ports);
    root.querySelector<HTMLButtonElement>('[aria-label="Move block 2 left"]')!.click();
    await editor.updateComplete;
    expect(root.querySelector(".preview-block")?.classList.contains("sfp")).toBe(true);
  });

  it("edits both outer gaps and includes them in the preview and chassis width", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    editor.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", port_layout: [
          { type: "ethernet", rows: 1, columns: 1, numbering: "row", gap_before: 0 },
          { type: "sfp", rows: 1, columns: 1, numbering: "row", gap_before: 0 }
        ]
      }]
    });
    document.body.append(editor);
    editor.addEventListener("config-changed", (event) => {
      editor.setConfig((event as CustomEvent<{ config: NetworkSwitchCardConfig }>).detail.config);
    });
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    const gapInputs = () => [...root.querySelectorAll(".layout-settings")].flatMap((settings) =>
      [...settings.querySelectorAll<HTMLInputElement>('input[type="number"]')].slice(1));
    expect(gapInputs().map((input) => input.value)).toEqual(["0", "0", "0", "0"]);
    for (const [index, value] of [150, 350, 240, 250].entries()) {
      const input = gapInputs()[index];
      input.value = String(value);
      input.dispatchEvent(new Event("change"));
      await editor.updateComplete;
    }
    expect(editor.config?.devices?.[0].port_layout).toMatchObject([
      { gap_before: 150, gap_after: 350 }, { gap_before: 240, gap_after: 250 }
    ]);
    const preview = root.querySelectorAll<HTMLElement>(".preview-block");
    expect(parseFloat(preview[0].style.marginLeft)).toBeCloseTo(150 * 32 / 68);
    expect(parseFloat(preview[0].style.marginRight)).toBeCloseTo(350 * 32 / 68);
    expect(parseFloat(preview[1].style.marginLeft)).toBeCloseTo(240 * 32 / 68);
    expect(parseFloat(preview[1].style.marginRight)).toBeCloseTo(250 * 32 / 68);

    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig(editor.config!);
    document.body.append(card);
    await card.updateComplete;
    const blocks = card.shadowRoot!.querySelectorAll<HTMLElement>(".layout-block");
    expect([...blocks].map((block) => [block.style.marginLeft, block.style.marginRight]))
      .toEqual([["150px", "350px"], ["240px", "250px"]]);
    expect(card.shadowRoot!.querySelector<HTMLElement>(".ports-scroll")!.dataset.layoutWidth).toBe("1150");
  });

  it("scales large gaps together with all port groups", async () => {
    let notify: ResizeObserverCallback | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", full_width_chassis: true,
        port_layout: [
          { type: "ethernet", rows: 2, columns: 4, numbering: "column", gap_before: 150 },
          { type: "ethernet", rows: 2, columns: 4, numbering: "column", gap_before: 570 }
        ]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const viewport = card.shadowRoot!.querySelector<HTMLElement>(".ports-scroll")!;
    const layout = viewport.querySelector<HTMLElement>(".layout-blocks")!;
    expect(viewport.dataset.layoutWidth).toBe("1336");
    Object.defineProperty(viewport, "clientWidth", { value: 668 });
    await notifyResize(notify!);
    expect(Number(layout.style.getPropertyValue("--layout-zoom"))).toBeCloseTo(0.5);
  });

  it("places names above ports and updates link and PoE indicators", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{
        id: "p", name: "Router", status_entity: "binary_sensor.link", poe_status_entity: "binary_sensor.poe"
      }] }]
    });
    card.hass = { states: {
      "binary_sensor.link": { state: "on", attributes: {} },
      "binary_sensor.poe": { state: "on", attributes: {} }
    }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const port = card.shadowRoot!.querySelector(".port-cell")!;
    expect(port.firstElementChild?.classList.contains("port-name")).toBe(true);
    expect(port.children[1].classList.contains("port-button")).toBe(true);
    expect(port.querySelector(".port-led.connected")).not.toBeNull();
    expect(port.querySelector(".poe-led")).toBeNull();
    expect(port.querySelector(".poe-symbol.active")?.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(port.querySelector("svg")?.getAttribute("aria-label")).toContain("PoE: Active");
    expect(port.querySelector(".port-values")?.textContent).toContain("PoE: Active");

    card.hass = { ...card.hass!, states: {
      "binary_sensor.link": { state: "off", attributes: {} },
      "binary_sensor.poe": { state: "off", attributes: {} }
    } };
    await card.updateComplete;
    expect(port.querySelector(".port-led.disconnected")).not.toBeNull();
    expect(port.querySelector(".poe-led")).toBeNull();
    expect(port.querySelector(".poe-symbol")).toBeNull();
    expect(port.querySelector("svg")?.getAttribute("aria-label")).toContain("PoE: Inactive");

    card.hass = { ...card.hass!, states: {
      "binary_sensor.link": { state: "unavailable", attributes: {} },
      "binary_sensor.poe": { state: "unavailable", attributes: {} }
    } };
    await card.updateComplete;
    expect(port.querySelector(".port-led.unknown")).not.toBeNull();
    expect(port.querySelector(".poe-symbol")).toBeNull();
    expect(port.querySelector("svg")?.getAttribute("aria-label")).toContain("PoE: Unavailable");
  });

  it("only shows PoE when its entity is mapped and active", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", ports: [
          { id: "a" }, { id: "b", poe_status_entity: "binary_sensor.poe", show_poe: false },
          { id: "c", poe_status_entity: "binary_sensor.missing" }
        ]
      }]
    });
    card.hass = { states: { "binary_sensor.poe": { state: "on", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const ports = card.shadowRoot!.querySelectorAll(".port-cell");
    expect(ports[0].querySelector(".poe-symbol")).toBeNull();
    expect(ports[1].querySelector(".poe-symbol.active")).not.toBeNull();
    expect(ports[2].querySelector(".poe-symbol")).toBeNull();
    expect(ports[2].querySelector("svg")?.getAttribute("aria-label")).toContain("PoE: Not found");
  });

  it("colours speed LEDs and shows only supported speeds across all ports", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [
        { id: "a", status_entity: "binary_sensor.a", speed_entity: "sensor.speed",
          supported_speeds_mbps: [10, 100, 1000] },
        { id: "b", status_entity: "binary_sensor.b", speed_mbps: 2500, supported_speeds_mbps: [2500] }
      ] }]
    });
    card.hass = { states: {
      "binary_sensor.a": { state: "on", attributes: {} },
      "binary_sensor.b": { state: "on", attributes: {} },
      "sensor.speed": { state: "1000", attributes: { unit_of_measurement: "Mbit/s" } }
    }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const ports = card.shadowRoot!.querySelectorAll(".port-cell");
    expect(ports[0].querySelector(".speed-led.known")?.getAttribute("style")).toContain("#38c172");
    expect(ports[1].querySelector(".speed-led.known")?.getAttribute("style")).toContain("#20d7dc");
    expect(ports[1].querySelector(".port-values")?.textContent).toContain("Speed: 2.5 Gbs");
    expect(ports[1].querySelector("svg")?.getAttribute("aria-label")).toContain("speed: 2.5 Gbs");
    const legend = card.shadowRoot!.querySelector(".speed-legend")!;
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim()))
      .toEqual(["10 Mbs", "100 Mbs", "1 Gbs", "2.5 Gbs"]);
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim())).not.toContain("5 Gbs");

    card.hass = { ...card.hass!, states: { ...card.hass!.states,
      "binary_sensor.a": { state: "off", attributes: {} } } };
    await card.updateComplete;
    expect(ports[0].querySelector(".port-led.disconnected")).not.toBeNull();
    expect(ports[0].querySelector(".speed-led.unknown")).not.toBeNull();
    expect(ports[0].querySelector("svg")?.getAttribute("aria-label")).toContain("link down");
  });

  it("uses supported-speed entities and falls back to manual capabilities", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", uplink_supported_speeds_mbps: [1000], ports: [
        { id: "p", name: "Uplink", speed_group: "uplink", supported_speeds_entity: "sensor.capabilities" }
      ] }]
    });
    card.hass = { states: { "sensor.capabilities": { state: "ready", attributes: {
      supported_speeds: [10, 100, 1000], unit_of_measurement: "Mbit/s"
    } } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const legend = card.shadowRoot!.querySelector(".speed-legend")!;
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim()))
      .toEqual(["10 Mbs", "100 Mbs", "1 Gbs"]);
    card.hass = { ...card.hass!, states: { "sensor.capabilities": { state: "unavailable", attributes: {} } } };
    await card.updateComplete;
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim())).toEqual(["1 Gbs"]);
    expect(legend.querySelector("details")).toBeNull();
  });

  it("does not infer capabilities or fall back to a stale manual rate when a speed entity is unavailable", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{ id: "s", name: "Switch", type: "managed_switch",
        ports: [{ id: "p", speed_entity: "sensor.speed", speed_mbps: 1000 }] }]
    });
    card.hass = { states: { "sensor.speed": { state: "unavailable", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector(".speed-led.unknown")).not.toBeNull();
    expect(card.shadowRoot!.querySelectorAll(".legend-item")).toHaveLength(0);
    expect(card.shadowRoot!.querySelector(".speed-legend details")).toBeNull();
    expect(card.shadowRoot!.querySelector(".port-cell svg")?.getAttribute("aria-label")).toContain("speed: Unavailable");
  });

  it("does not display capability warnings for inconsistent speeds", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{ id: "s", name: "Switch", type: "managed_switch",
        ports: [{ id: "p", speed_mbps: 2500, supported_speeds_mbps: [1000] }] }]
    });
    document.body.append(card);
    await card.updateComplete;
    const legend = card.shadowRoot!.querySelector(".speed-legend")!;
    expect(legend.querySelector("details")).toBeNull();
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim())).toEqual(["1 Gbs"]);
  });

  it("uses each port's switch-level speed group for the key", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch",
        main_supported_speeds_mbps: [10, 100, 1000], uplink_supported_speeds_mbps: [1000, 10000],
        ports: [
          { id: "a", speed_mbps: 10000 }, { id: "b", speed_group: "uplink", speed_mbps: 10000 }
        ]
      }]
    });
    document.body.append(card);
    await card.updateComplete;
    const legend = card.shadowRoot!.querySelector(".speed-legend")!;
    expect([...legend.querySelectorAll(".legend-item")].map((item) => item.textContent?.trim()))
      .toEqual(["10 Mbs", "100 Mbs", "1 Gbs", "10 Gbs"]);
  });

  it("preserves legacy port capabilities unless a switch-level group is configured", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const device = {
      id: "s", name: "Switch", type: "managed_switch" as const,
      ports: [{ id: "p", supported_speeds_mbps: [1000] }]
    };
    card.setConfig({ type: "custom:network-switch-card", devices: [device] });
    document.body.append(card);
    await card.updateComplete;
    const legend = card.shadowRoot!.querySelector(".speed-legend")!;
    expect(legend.querySelector(".legend-item")?.textContent?.trim()).toBe("1 Gbs");
    card.setConfig({ type: "custom:network-switch-card", devices: [{ ...device, main_supported_speeds_mbps: [] }] });
    await card.updateComplete;
    expect(legend.querySelectorAll(".legend-item")).toHaveLength(0);
  });

  it("allows manual speed and capability selection in the editor", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", speed_mbps: 1000 }] }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const labels = [...editor.shadowRoot!.querySelectorAll(".port label")];
    const manual = labels.find((label) => label.textContent?.includes("Manual link speed"))!.querySelector("select")!;
    expect(manual.value).toBe("1000");
    manual.value = "2500";
    manual.dispatchEvent(new Event("change"));
    expect(changed.mock.calls[0][0].detail.config.devices[0].ports[0].speed_mbps).toBe(2500);
    editor.setConfig(changed.mock.calls[0][0].detail.config);
    await editor.updateComplete;
    expect(manual.value).toBe("2500");
    const groups = editor.shadowRoot!.querySelectorAll(".speed-choices");
    expect(groups).toHaveLength(2);
    const checkbox = [...groups[0].querySelectorAll("label")]
      .find((label) => label.textContent?.includes("1 Gbs"))!.querySelector<HTMLInputElement>("input")!;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(changed.mock.calls[1][0].detail.config.devices[0].main_supported_speeds_mbps).toEqual([1000]);
    editor.setConfig(changed.mock.calls[1][0].detail.config);
    await editor.updateComplete;
    const group = labels.find((label) => label.textContent?.includes("Port speed group"))!.querySelector("select")!;
    expect(group.value).toBe("main");
    group.value = "uplink";
    group.dispatchEvent(new Event("change"));
    expect(changed.mock.calls[2][0].detail.config.devices[0]).toMatchObject({
      main_supported_speeds_mbps: [1000], ports: [{ id: "p", speed_mbps: 2500, speed_group: "uplink" }]
    });
    editor.setConfig(changed.mock.calls[2][0].detail.config);
    await editor.updateComplete;
    const uplinkCheckbox = [...groups[1].querySelectorAll("label")]
      .find((label) => label.textContent?.trim() === "10 Gbs")!.querySelector<HTMLInputElement>("input")!;
    uplinkCheckbox.checked = true;
    uplinkCheckbox.dispatchEvent(new Event("change"));
    expect(changed.mock.calls[3][0].detail.config.devices[0]).toMatchObject({
      main_supported_speeds_mbps: [1000], uplink_supported_speeds_mbps: [10000]
    });
  });

  it("uses Home Assistant formatting for mapped sensor values and shows missing entities", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "switch", name: "Switch", type: "managed_switch",
        ports: [{ id: "p1", speed_entity: "sensor.speed", poe_status_entity: "binary_sensor.missing" }]
      }]
    });
    card.hass = {
      states: { "sensor.speed": { state: "1000", attributes: {} } },
      formatEntityState: () => "1 Gbit/s",
      callService: vi.fn()
    };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.textContent).toContain("1 Gbit/s");
    expect(card.shadowRoot!.textContent).toContain("Not found");
  });

  it("uses available hostname and model entities, falling back to manually configured text", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", title: "Network",
      devices: [{ id: "s", name: "Manual name", name_entity: "sensor.name", model: "Manual model",
        model_entity: "sensor.model", type: "managed_switch" }]
    });
    card.hass = { states: { "sensor.name": { state: "Hostname", attributes: {} },
      "sensor.model": { state: "Model A", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const chassis = card.shadowRoot!.querySelector(".switch-chassis")!;
    expect(chassis.querySelector("strong")?.textContent).toBe("Hostname");
    expect(chassis.querySelector(".device-kind")?.textContent).toBe("Model A");
    expect(card.shadowRoot!.querySelector("h2")?.textContent).toBe("Network");
    card.hass = { ...card.hass!, states: { "sensor.name": { state: "unavailable", attributes: {} },
      "sensor.model": { state: "unknown", attributes: {} } } };
    await card.updateComplete;
    expect(chassis.querySelector("strong")?.textContent).toBe("Manual name");
    expect(chassis.querySelector(".device-kind")?.textContent).toBe("Manual model");
  });

  it("shows mapped metrics and omits unmapped ones regardless of legacy visibility settings", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card", devices: [{
        id: "s", name: "Switch", type: "managed_switch", ports: [
          { id: "a", name: "Router", speed_entity: "sensor.speed", show_speed: false,
            rx_entity: "sensor.rx", tx_entity: "sensor.tx", show_traffic: false,
            rx_packets_entity: "sensor.rx_packets", tx_packets_entity: "sensor.tx_packets", show_packets: false,
            poe_power_entity: "sensor.poe", show_poe: false, vlan_entity: "sensor.vlan", show_vlan: false },
          { id: "b", name: "Server", speed_entity: "sensor.speed", rx_entity: "sensor.rx" }
        ]
      }]
    });
    card.hass = { states: Object.fromEntries([
      ["sensor.speed", "1000"], ["sensor.rx", "2"], ["sensor.tx", "3"],
      ["sensor.rx_packets", "4"], ["sensor.tx_packets", "5"], ["sensor.poe", "6"], ["sensor.vlan", "7"]
    ].map(([id, state]) => [id, { state, attributes: {} }])), callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    const ports = card.shadowRoot!.querySelectorAll(".port-cell");
    expect(ports[0].textContent).toContain("Router");
    expect(ports[0].querySelector(".port-values")?.textContent).toContain("Speed:");
    expect(ports[0].textContent).toContain("RX: 2");
    expect(ports[0].textContent).toContain("TX: 3");
    expect(ports[0].textContent).toContain("RX pkt: 4");
    expect(ports[0].textContent).toContain("TX pkt: 5");
    expect(ports[0].textContent).toContain("PoE power: 6");
    expect(ports[0].textContent).toContain("VLAN: 7");
    expect(ports[1].querySelector(".port-values")?.textContent).toContain("Speed: 1000");
    expect(ports[1].querySelector(".port-values")?.textContent).toContain("RX: 2");
    expect(ports[1].querySelector(".port-values")?.textContent).not.toContain("TX:");
    expect(ports[1].querySelector(".port-values")?.textContent).not.toContain("VLAN:");
  });

  it.each([
    ["10", "Mbit/s", "10 Mbs"],
    ["100", "Mbit/s", "100 Mbs"],
    ["1000", "Mbit/s", "1 Gbs"],
    ["2500", "Mbit/s", "2.5 Gbs"],
    ["5000", "Mbit/s", "5 Gbs"],
    ["10000", "Mbit/s", "10 Gbs"],
    ["1000000000", "bps", "1 Gbs"],
    ["0.1", "Gbit/s", "100 Mbs"],
    ["0", "Mbit/s", "0 Mbs"],
    ["1.25 Gbps", undefined, "1.25 Gbs"],
    ["1000", "MB/s", "1000 MB/s"],
    ["1000", undefined, "1000"],
    ["unknown", "Mbit/s", "Unknown"]
  ])("reports port speed %s %s as %s to assistive technology", async (state, unit, expected) => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", speed_entity: "sensor.speed" }] }]
    });
    card.hass = {
      states: { "sensor.speed": { state, attributes: unit ? { unit_of_measurement: unit } : {} } },
      callService: vi.fn()
    };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector(".port-cell svg")?.getAttribute("aria-label")).toContain(`speed: ${expected}`);
    expect(card.shadowRoot!.querySelector(".port-values")?.textContent).toContain(`Speed: ${expected}`);
  });

  it("does not show per-port visibility controls in the editor", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", speed_entity: "sensor.speed" }] }]
    });
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector(".display-options")).toBeNull();
    expect(editor.shadowRoot!.textContent).not.toContain("Visible port details");
    expect([...editor.shadowRoot!.querySelectorAll<NetworkSwitchCardEntityInput>("network-switch-card-entity-input")]
      .some((element) => element.label === "RX throughput entity")).toBe(true);
  });

  it("prevents removing a device while a connection references it", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "generic" }, { id: "b", name: "B", type: "generic" }],
      connections: [{ id: "c", from: { device: "a", port: "1" }, to: { device: "b", port: "1" } }]
    });
    await editor.updateComplete;
    expect(editor.shadowRoot?.querySelector<HTMLButtonElement>(".remove")?.disabled).toBe(true);
    expect(editor.shadowRoot?.textContent).toContain("Remove this device's connections");
  });

  it("throws configuration errors for Home Assistant to display", () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    expect(() => card.setConfig({ type: "custom:network-switch-card", width: 0 })).toThrow("card.width");
  });

  it("shows missing and unavailable states as read-only rather than off", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", state_entity: "input_boolean.rack", action_entity: "input_boolean.rack" }]
    });
    document.body.append(card);
    card.hass = { states: { "input_boolean.rack": { state: "unavailable", attributes: {} } }, callService: vi.fn() };
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("Unknown or unavailable");
    expect(card.shadowRoot?.querySelector("button")).toBeNull();
    card.hass = { states: {}, callService: vi.fn() };
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("Unknown or unavailable");
  });

  it("does not present a static configuration value as a working control", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", boolean_value: true, action_entity: "input_boolean.rack" }]
    });
    card.hass = { states: { "input_boolean.rack": { state: "on", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("On (read-only)");
    expect(card.shadowRoot?.querySelector("button")).toBeNull();
  });

  it("calls the configured service and displays failures", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const callService = vi.fn().mockRejectedValue(new Error("Service failed"));
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", state_entity: "input_boolean.rack", action_entity: "input_boolean.rack" }]
    });
    card.hass = { states: { "input_boolean.rack": { state: "on", attributes: {} } }, callService };
    document.body.append(card);
    await card.updateComplete;
    card.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await vi.waitFor(() => expect(card.shadowRoot?.querySelector('[role="alert"]')?.textContent).toContain("Service failed"));
    expect(callService).toHaveBeenCalledWith("input_boolean", "toggle", { entity_id: "input_boolean.rack" });
  });
});
