import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { validateAndNormalizeConfig } from "./config";
import { SPEEDS, formatPortSpeed, speedInMbps, supportedSpeeds } from "./speeds";
import { layoutSlots, layoutWidth } from "./port-layout";
import { bondConnections, bondForPort, externalBondGroups, switchBonds, switchConnections, type BondGroup } from "./connections";
import { CHASSIS_CLEARANCE, ROUTE_CLEARANCE, routeSegments, shortestRoute, type RouteAnchor, type RoutePoint, type RouteRect, type RouteSegment } from "./routing";
import type { NetworkDeviceConfig, NetworkPortConfig, NetworkSwitchCardConfig } from "./types";
import "./network-switch-card-editor";

interface EntityState {
  state: string;
  attributes: Record<string, unknown>;
}

interface HomeAssistant {
  states: Record<string, EntityState>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  formatEntityState?(state: EntityState): string;
}

interface ConnectionLine {
  path: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: string;
  maskWidth: number;
  maskHeight: number;
  occlusions: { x: number; y: number; width: number; height: number }[];
}

interface BondLine {
  path: string;
  color: string;
  points: { x: number; y: number }[];
  outlines: { x: number; y: number; width: number; height: number; clip?: { x: number; y: number; width: number; height: number } }[];
  x: number;
  y: number;
}

interface ExternalBondLine {
  path: string;
  color: string;
  maskWidth: number;
  maskHeight: number;
  occlusions: { x: number; y: number; width: number; height: number }[];
}

const CONNECTION_COLORS = [
  "#29b6f6", "#ffb300", "#ab47bc", "#26a69a",
  "#e91e63", "#8bc34a", "#ff7043", "#5c6bc0",
  "#fdd835", "#ec407a", "#66bb6a", "#7986cb",
  "#f57c00", "#00bcd4", "#f06292", "#9e9d24"
];
const CONNECTION_EDGE_CLEARANCE = 10;
const CONNECTION_LANE_GAP = 12;

function connectionColor(index: number): string {
  if (index < CONNECTION_COLORS.length) return CONNECTION_COLORS[index];
  const hue = ((index - CONNECTION_COLORS.length) * 137.508 + 17) % 360;
  return `hsl(${hue.toFixed(3)} 80% 45%)`;
}

@customElement("network-switch-card")
export class NetworkSwitchCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @state() private config?: NetworkSwitchCardConfig;
  @state() private actionError?: string;
  @state() private connectionLines: ConnectionLine[] = [];
  @state() private bondLines: BondLine[] = [];
  @state() private externalBondLines: ExternalBondLine[] = [];
  private layoutObserver?: ResizeObserver;
  private layoutFrame?: number;
  private routeWarnings = new Set<string>();

  public connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver !== "undefined") {
      this.layoutObserver = new ResizeObserver(this.scheduleResizeLayouts);
    } else {
      window.addEventListener("resize", this.scheduleResizeLayouts);
    }
    this.observeLayouts();
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.layoutObserver?.disconnect();
    this.layoutObserver = undefined;
    window.removeEventListener("resize", this.scheduleResizeLayouts);
    if (this.layoutFrame !== undefined) cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = undefined;
  }

  protected updated(): void {
    this.observeLayouts();
  }

  private scheduleResizeLayouts = (): void => {
    if (this.layoutFrame !== undefined) return;
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = undefined;
      this.resizeLayouts();
    });
  };

  private observeLayouts(): void {
    this.layoutObserver?.disconnect();
    this.renderRoot.querySelectorAll(".switch-heading-overlay, .ports-scroll-heading, .speed-legend-overlay").forEach((element) => {
      element.classList.remove("switch-heading-overlay", "ports-scroll-heading", "speed-legend-overlay");
    });
    this.renderRoot.querySelectorAll<HTMLElement>(".ports-scroll, .switch-heading, .speed-legend").forEach((element) => {
      this.layoutObserver?.observe(element);
    });
    this.renderRoot.querySelectorAll<HTMLElement>(".canvas-lines, .canvas-lines .device, .canvas-lines .ports-scroll").forEach((element) => {
      this.layoutObserver?.observe(element);
    });
    this.resizeLayouts();
  }

  private resizeLayouts = (): void => {
    const chassis = [...this.renderRoot.querySelectorAll<HTMLElement>(".switch-chassis")];
    chassis.forEach((element) => element.style.removeProperty("--switch-unit-height"));
    this.renderRoot.querySelectorAll<HTMLElement>(".ports-scroll[data-layout-width]").forEach((viewport) => {
      const width = Number(viewport.dataset.layoutWidth);
      const layout = viewport.querySelector<HTMLElement>(".layout-blocks");
      const heading = viewport.parentElement?.querySelector<HTMLElement>(".switch-heading");
      const legend = viewport.parentElement?.querySelector<HTMLElement>(".speed-legend");
      heading?.classList.remove("switch-heading-overlay");
      viewport.classList.remove("ports-scroll-heading");
      legend?.classList.remove("speed-legend-overlay");
      if (!layout || !width || !viewport.clientWidth) return;
      const scale = Math.min(1, viewport.clientWidth / width);
      layout.style.setProperty("--layout-zoom", String(scale));
      layout.style.setProperty("--dialog-zoom", String(1 / scale));

      if (!viewport.hasAttribute("data-legend-overlay")) return;
      const overlaps = (a: DOMRect, b: DOMRect): boolean =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const overlapsPort = (rect: DOMRect): boolean =>
        [...viewport.querySelectorAll<HTMLElement>(".port-cell")].some((port) => overlaps(rect, port.getBoundingClientRect()));
      const portRects = (): DOMRect[] => [...viewport.querySelectorAll<HTMLElement>(".port-cell")]
        .map((port) => port.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);

      if (heading) {
        heading.classList.add("switch-heading-overlay");
        viewport.classList.add("ports-scroll-heading");
        const area = viewport.getBoundingClientRect();
        const title = heading.getBoundingClientRect();
        if (title.left < area.left - 0.5 || title.right > area.right + 0.5 || title.bottom > area.bottom + 0.5 ||
            heading.scrollWidth > heading.clientWidth || overlapsPort(title) ||
            portRects().some((port) => port.top < title.bottom - 0.5)) {
          heading.classList.remove("switch-heading-overlay");
          viewport.classList.remove("ports-scroll-heading");
        }
      }

      if (!legend?.querySelector(".legend-item")) return;

      // Use the space beside the lower row only when the unscaled key fits without covering ports.
      legend.classList.add("speed-legend-overlay");
      const area = viewport.getBoundingClientRect();
      const chassisArea = viewport.parentElement!.getBoundingClientRect();
      const key = legend.getBoundingClientRect();
      if (key.top < area.top - 0.5 || key.bottom > chassisArea.bottom + 0.5 || key.left < area.left - 0.5 || key.right > area.right + 0.5 ||
          legend.scrollWidth > legend.clientWidth || overlapsPort(key) ||
          portRects().some((port) => port.bottom > key.top + 0.5) ||
          (heading?.classList.contains("switch-heading-overlay") && overlaps(key, heading.getBoundingClientRect()))) {
        legend.classList.remove("speed-legend-overlay");
      }
    });
    const height = Math.max(0, ...chassis.map((element) => element.getBoundingClientRect().height));
    if (height) chassis.forEach((element) => element.style.setProperty("--switch-unit-height", `${height}px`));
    this.updateConnectionLines();
  };

  private updateConnectionLines = (): void => {
    const canvas = this.renderRoot.querySelector<HTMLElement>(".canvas-lines");
    const bonds = this.config ? switchBonds(this.config) : [];
    const connections = this.config ? bondConnections(switchConnections(this.config), bonds) : [];
    if (!canvas || (!connections.length && !bonds.length)) {
      if (this.connectionLines.length) this.connectionLines = [];
      if (this.bondLines.length) this.bondLines = [];
      if (this.externalBondLines.length) this.externalBondLines = [];
      return;
    }

    const canvasRect = canvas.getBoundingClientRect();
    const devices = [...canvas.querySelectorAll<HTMLElement>(".device[data-device-id]")];
    const findPort = (deviceId: string, portId: string): HTMLElement | undefined => {
      const device = devices.find((candidate) => candidate.dataset.deviceId === deviceId);
      return [...(device?.querySelectorAll<HTMLElement>(".port-button[data-port-id]") ?? [])]
        .find((candidate) => candidate.dataset.portId === portId);
    };
    const x = (value: number): number => value - canvasRect.left + canvas.scrollLeft - canvas.clientLeft;
    const y = (value: number): number => value - canvasRect.top + canvas.scrollTop - canvas.clientTop;
    const colorIndexes = new Map(bonds.map((bond, index) => [bond, index]));
    // Connected BONDs share a color, including chains of switches.
    for (let pass = 0; pass < bonds.length; pass++) {
      for (const { from, to } of connections) {
        const a = bondForPort(bonds, from);
        const b = bondForPort(bonds, to);
        if (a && b) {
          const color = Math.min(colorIndexes.get(a)!, colorIndexes.get(b)!);
          colorIndexes.set(a, color);
          colorIndexes.set(b, color);
        }
      }
    }
    const componentColors = new Map<number, string>();
    let nextColor = 0;
    for (const bond of bonds) {
      const component = colorIndexes.get(bond)!;
      if (!componentColors.has(component)) componentColors.set(component, connectionColor(nextColor++));
    }
    const independentColors = new Map<number, string>();
    connections.forEach(({ from, to }, index) => {
      if (!bondForPort(bonds, from) && !bondForPort(bonds, to)) {
        independentColors.set(index, connectionColor(nextColor++));
      }
    });
    const geometry = new Map<BondGroup, BondLine>();
    for (const bond of bonds) {
      const device = devices.find((candidate) => candidate.dataset.deviceId === bond.device);
      const sockets = [...(device?.querySelectorAll<HTMLElement>(".port-button") ?? [])].flatMap((button) => {
        const rect = button.querySelector<SVGElement>(".port-socket")?.getBoundingClientRect();
        return rect?.width && rect.height ? [{ button, rect, viewport: button.closest<HTMLElement>(".ports-scroll") }] : [];
      });
      const members = sockets.filter(({ button }) => button.dataset.portId && bond.ports.includes(button.dataset.portId));
      const points = members.map(({ rect }) => ({ x: x(rect.left + rect.width / 2), y: y(rect.top + rect.height / 2) }));
      if (points.length !== bond.ports.length) continue;
      const centerX = (Math.min(...points.map((point) => point.x)) + Math.max(...points.map((point) => point.x))) / 2;
      const centerY = (Math.min(...points.map((point) => point.y)) + Math.max(...points.map((point) => point.y))) / 2;
      const outlines: BondLine["outlines"] = [];
      const remaining = [...sockets];
      while (remaining.length) {
        const first = remaining.shift()!;
        const row = [first, ...remaining.filter((socket) => socket.viewport === first.viewport &&
          Math.abs(socket.rect.top - first.rect.top) < 1 && Math.abs(socket.rect.height - first.rect.height) < 1)];
        for (const socket of row.slice(1)) remaining.splice(remaining.indexOf(socket), 1);
        row.sort((a, b) => a.rect.left - b.rect.left);
        let run: typeof row = [];
        const addOutline = (): void => {
          if (!run.length) return;
          // The socket frame occupies (6, 5) to (74, 53) in the 80 by 60 viewBox.
          const left = Math.min(...run.map(({ rect }) => rect.left + rect.width * 6 / 80));
          const top = Math.min(...run.map(({ rect }) => rect.top + rect.height * 5 / 60));
          const right = Math.max(...run.map(({ rect }) => rect.left + rect.width * 74 / 80));
          const bottom = Math.max(...run.map(({ rect }) => rect.top + rect.height * 53 / 60));
          const padding = Math.min(2, run[0].rect.width / 30);
          const viewport = run[0].viewport?.getBoundingClientRect();
          outlines.push({
            x: x(left - padding), y: y(top - padding), width: right - left + padding * 2, height: bottom - top + padding * 2,
            ...(viewport?.width && viewport.height ? { clip: { x: x(viewport.left), y: y(viewport.top), width: viewport.width, height: viewport.height } } : {})
          });
          run = [];
        };
        for (const socket of row) {
          if (members.includes(socket)) run.push(socket);
          else addOutline();
        }
        addOutline();
      }
      geometry.set(bond, {
        x: centerX, y: centerY, points,
        outlines,
        path: points.map((point) => `M ${point.x} ${point.y} V ${centerY} H ${centerX}`).join(" "),
        color: componentColors.get(colorIndexes.get(bond)!)!
      });
    }
    const bondLines = [...geometry.values()];
    if (JSON.stringify(bondLines) !== JSON.stringify(this.bondLines)) this.bondLines = bondLines;
    const externalBonds = externalBondGroups(bonds, connections);
    const externalByDevice = new Map<number, BondGroup[]>();
    for (const bond of externalBonds) {
      const deviceIndex = devices.findIndex((device) => device.dataset.deviceId === bond.device);
      if (deviceIndex < 0 || !geometry.has(bond)) continue;
      externalByDevice.set(deviceIndex, [...(externalByDevice.get(deviceIndex) ?? []), bond]);
    }
    for (const groups of externalByDevice.values()) {
      groups.sort((a, b) => geometry.get(a)!.x - geometry.get(b)!.x);
    }
    const deviceBoxes = devices.map((device) =>
      (device.querySelector<HTMLElement>(".switch-chassis") ?? device).getBoundingClientRect());
    const sideBySide = canvas.classList.contains("canvas-flow") && deviceBoxes.some((a, index) =>
      a.width > 0 && a.height > 0 && deviceBoxes.slice(index + 1).some((b) =>
        b.width > 0 && b.height > 0 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 0.5));
    const sameFlowRow = (a: DOMRect, b: DOMRect): boolean =>
      a.height > 0 && b.height > 0 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 0.5;
    const flowRowTop = (box: DOMRect): number =>
      Math.min(box.top, ...deviceBoxes.filter((other) => sameFlowRow(box, other)).map((other) => other.top));
    const flowExternalGroups = (box: DOMRect): BondGroup[] => [...externalByDevice]
      .filter(([index]) => sameFlowRow(box, deviceBoxes[index]))
      .flatMap(([, groups]) => groups);
    const gapRoutes = new Map<number, { index: number; side: "source" | "target" | "external"; deviceIndex: number }[]>();
    connections.forEach(({ from, to }, index) => {
      const sourceIndex = devices.findIndex((device) => device.dataset.deviceId === from.device);
      const targetIndex = devices.findIndex((device) => device.dataset.deviceId === to.device);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
      const gap = Math.min(sourceIndex, sourceIndex + Math.sign(targetIndex - sourceIndex));
      gapRoutes.set(gap, [...(gapRoutes.get(gap) ?? []), { index, side: "source", deviceIndex: sourceIndex }]);
      if (bondForPort(bonds, to)) {
        const targetGap = Math.min(targetIndex, targetIndex + Math.sign(sourceIndex - targetIndex));
        gapRoutes.set(targetGap, [...(gapRoutes.get(targetGap) ?? []), { index, side: "target", deviceIndex: targetIndex }]);
      }
    });
    if (canvas.classList.contains("canvas-stacked") && !sideBySide) {
      for (const [deviceIndex, groups] of externalByDevice) {
        if (deviceIndex === 0) continue;
        const gap = deviceIndex - 1;
        gapRoutes.set(gap, [...(gapRoutes.get(gap) ?? []), ...groups.map((bond) => ({
          index: bonds.indexOf(bond), side: "external" as const, deviceIndex
        }))]);
      }
    }
    for (const [gap, routes] of gapRoutes) {
      if (routes.some((route) => route.side !== "source")) {
        routes.sort((a, b) => {
          const deviceOrder = (a.deviceIndex === gap ? 0 : 1) - (b.deviceIndex === gap ? 0 : 1);
          if (deviceOrder) return deviceOrder;
          if (a.side === "external" && b.side === "external") {
            return geometry.get(bonds[a.index])!.x - geometry.get(bonds[b.index])!.x;
          }
          if (a.side === "external" || b.side === "external") return a.side === "external" ? 1 : -1;
          return a.index - b.index;
        });
      }
    }
    const maxTurns = Math.max(1, ...[...gapRoutes.values()].map((routes) => routes.length));
    const rowGap = maxTurns > 1 ? (maxTurns + 1) * CONNECTION_LANE_GAP : 12;
    const rightmostEdge = Math.max(...deviceBoxes.map((box) => box.right));
    const verticalSegments: { x: number; top: number; bottom: number; owner?: BondGroup }[] = [];
    const findLane = (preferred: number, start: number, end: number, owner?: BondGroup): number => {
      const top = Math.min(start, end);
      const bottom = Math.max(start, end);
      let lane = preferred;
      for (;;) {
        const conflict = verticalSegments.find((segment) =>
          (!owner || segment.owner !== owner) &&
          top <= segment.bottom + CONNECTION_LANE_GAP / 2 &&
          bottom >= segment.top - CONNECTION_LANE_GAP / 2 &&
          Math.abs(lane - segment.x) < CONNECTION_LANE_GAP - 0.001);
        if (!conflict) return lane;
        lane = conflict.x + CONNECTION_LANE_GAP;
      }
    };
    const reserveLane = (lane: number, start: number, end: number, owner?: BondGroup): void => {
      verticalSegments.push({ x: lane, top: Math.min(start, end), bottom: Math.max(start, end), owner });
    };
    const findPortLane = (preferred: number, start: number, end: number, device: HTMLElement, box: DOMRect, owner?: BondGroup): number => {
      const lane = findLane(preferred, start, end, owner);
      if (Math.abs(lane - preferred) < 0.001) return lane;
      const overlapsSocket = [...device.querySelectorAll<SVGElement>(".port-socket")].some((socket) => {
        const rect = socket.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && lane > x(rect.left) && lane < x(rect.right) &&
          Math.min(start, end) < y(rect.bottom) && Math.max(start, end) > y(rect.top);
      });
      return overlapsSocket ? findLane(Math.max(lane, x(box.right + CONNECTION_EDGE_CLEARANCE)), start, end, owner) : lane;
    };
    const lines = new Map<number, ConnectionLine>();
    const anchors = new Map<number, { starts: RouteAnchor[]; ends: RouteAnchor[] }>();
    const routeBounds: RouteRect = {
      left: 0, top: 0,
      right: Math.max(canvas.scrollWidth, canvasRect.width),
      bottom: Math.max(canvas.scrollHeight, canvasRect.height)
    };
    const routeObstacles = deviceBoxes.filter((box) => box.width > 0 && box.height > 0).map((box) => ({
      left: x(box.left) - CHASSIS_CLEARANCE, top: y(box.top) - CHASSIS_CLEARANCE,
      right: x(box.right) + CHASSIS_CLEARANCE, bottom: y(box.bottom) + CHASSIS_CLEARANCE
    }));
    const intersectsRect = (a: RoutePoint, b: RoutePoint, rect: RouteRect): boolean => a.y === b.y
      ? a.y > rect.top && a.y < rect.bottom && Math.max(a.x, b.x) > rect.left && Math.min(a.x, b.x) < rect.right
      : a.x > rect.left && a.x < rect.right && Math.max(a.y, b.y) > rect.top && Math.min(a.y, b.y) < rect.bottom;
    const portAnchors = (
      device: HTMLElement, box: DOMRect, point: RoutePoint, cell: HTMLElement, socket: DOMRect, bond?: BondGroup
    ): RouteAnchor[] => {
      const cells = [...device.querySelectorAll<HTMLElement>(".port-cell")].flatMap((element) => {
        const id = element.querySelector<HTMLElement>(".port-button")?.dataset.portId;
        const rect = element.getBoundingClientRect();
        return rect.width && rect.height ? [{ element, id, rect }] : [];
      });
      const ownCells = cells.filter(({ element, id }) => element === cell || (id && bond?.ports.includes(id)));
      const ownRects = ownCells.length ? ownCells.map(({ rect }) => rect) : [cell.getBoundingClientRect()];
      const left = x(Math.min(...ownRects.map((rect) => rect.left)));
      const right = x(Math.max(...ownRects.map((rect) => rect.right)));
      const clearance = CONNECTION_EDGE_CLEARANCE + 6;
      const escape = {
        box: { left: x(box.left), top: y(box.top), right: x(box.right), bottom: y(box.bottom) },
        left: left - clearance, right: right + clearance
      };
      const otherCells = cells.filter(({ element, id }) => element !== cell && !(id && bond?.ports.includes(id)))
        .map(({ rect }) => ({ left: x(rect.left), top: y(rect.top), right: x(rect.right), bottom: y(rect.bottom) }));
      const otherDevices = deviceBoxes.flatMap((other, index) => {
        if (devices[index] === device || !other.width || !other.height) return [];
        return [{ left: x(other.left) - CHASSIS_CLEARANCE, top: y(other.top) - CHASSIS_CLEARANCE,
          right: x(other.right) + CHASSIS_CLEARANCE, bottom: y(other.bottom) + CHASSIS_CLEARANCE }];
      });
      const gap = 4 * Math.min(1, socket.width / 60);
      const lanes = [left - gap, right + gap, ...(bond ? [point.x] : [])].map((lane) =>
        lane > escape.box.left - CHASSIS_CLEARANCE && lane < escape.box.left + CHASSIS_CLEARANCE
          ? escape.box.left - CHASSIS_CLEARANCE :
        lane > escape.box.right - CHASSIS_CLEARANCE && lane < escape.box.right + CHASSIS_CLEARANCE
          ? escape.box.right + CHASSIS_CLEARANCE : lane);
      const distances = Array.from({ length: connections.length + externalBonds.length + 2 },
        (_, index) => CHASSIS_CLEARANCE + index * ROUTE_CLEARANCE);
      const stubs: RoutePoint[][] = [
        ...lanes.flatMap((lane) => distances.flatMap((distance) => [
          [point, { x: lane, y: point.y }, { x: lane, y: y(box.top) - distance }],
          [point, { x: lane, y: point.y }, { x: lane, y: y(box.bottom) + distance }]
        ])),
        ...(escape.box.left >= escape.left ? [[point, { x: x(box.left) - CHASSIS_CLEARANCE, y: point.y }]] : []),
        ...(escape.box.right <= escape.right ? [[point, { x: x(box.right) + CHASSIS_CLEARANCE, y: point.y }]] : [])
      ];
      const valid = stubs.flatMap((stub) => {
        const anchor = stub[stub.length - 1];
        if (anchor.x < routeBounds.left || anchor.x > routeBounds.right ||
            anchor.y < routeBounds.top || anchor.y > routeBounds.bottom) return [];
        if (routeSegments(stub).some(({ from, to }) =>
          [...otherCells, ...otherDevices].some((rect) => intersectsRect(from, to, rect)))) return [];
        return [{ point: anchor, stub }];
      });
      return valid;
    };
    const orderedConnections = connections.map((connection, index) => {
      const sourceIndex = devices.findIndex((device) => device.dataset.deviceId === connection.from.device);
      const targetIndex = devices.findIndex((device) => device.dataset.deviceId === connection.to.device);
      const upper = sourceIndex >= 0 && targetIndex >= 0 && deviceBoxes[sourceIndex].top > deviceBoxes[targetIndex].top
        ? connection.to : connection.from;
      const upperX = findPort(upper.device, upper.port)?.getBoundingClientRect().left ?? 0;
      return { connection, index, span: Math.abs(targetIndex - sourceIndex), upperX };
    }).sort((a, b) => b.span - a.span || b.upperX - a.upperX || a.index - b.index);
    let rightmostLane = -Infinity;
    for (const { index, connection: { from, to } } of orderedConnections) {
      const source = findPort(from.device, from.port);
      const target = findPort(to.device, to.port);
      if (!source || !target) continue;
      const sourceSocket = source.querySelector<SVGElement>(".port-socket");
      const targetSocket = target.querySelector<SVGElement>(".port-socket");
      const sourceCell = source.closest<HTMLElement>(".port-cell");
      const targetCell = target.closest<HTMLElement>(".port-cell");
      const sourceDevice = source.closest<HTMLElement>(".device");
      const targetDevice = target.closest<HTMLElement>(".device");
      const sourceIndex = devices.findIndex((device) => device === sourceDevice);
      const targetIndex = devices.findIndex((device) => device === targetDevice);
      if (!sourceSocket || !targetSocket || !sourceCell || !targetCell || sourceIndex < 0 || targetIndex < 0) continue;
      const a = sourceSocket.getBoundingClientRect();
      const b = targetSocket.getBoundingClientRect();
      if (!a.width || !a.height || !b.width || !b.height) continue;
      const sourceBond = bondForPort(bonds, from);
      const targetBond = bondForPort(bonds, to);
      const sourceGroup = sourceBond ? geometry.get(sourceBond) : undefined;
      const targetGroup = targetBond ? geometry.get(targetBond) : undefined;
      if ((sourceBond && !sourceGroup) || (targetBond && !targetGroup)) continue;
      const startX = sourceGroup?.x ?? x(a.left + a.width / 2);
      const startY = sourceGroup?.y ?? y(a.top + a.height / 2);
      const endX = targetGroup?.x ?? x(b.left + b.width / 2);
      const endY = targetGroup?.y ?? y(b.top + b.height / 2);
      const downward = targetIndex > sourceIndex;
      const sourceBox = (devices[sourceIndex].querySelector<HTMLElement>(".switch-chassis") ?? devices[sourceIndex]).getBoundingClientRect();
      const targetBox = (devices[targetIndex].querySelector<HTMLElement>(".switch-chassis") ?? devices[targetIndex]).getBoundingClientRect();
      const routeGap = (cell: HTMLElement, socket: DOMRect, box: DOMRect): number => {
        const gap = cell.getBoundingClientRect().right + 4 * Math.min(1, socket.width / 60);
        return x(gap > box.right - CONNECTION_EDGE_CLEARANCE ? Math.max(gap, box.right + CONNECTION_EDGE_CLEARANCE) : gap);
      };
      if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
        const start = portAnchors(devices[sourceIndex], sourceBox, { x: startX, y: startY }, sourceCell, a, sourceBond);
        const end = portAnchors(devices[targetIndex], targetBox, { x: endX, y: endY }, targetCell, b, targetBond);
        anchors.set(index, { starts: start, ends: end });
      }
      const occlusions = devices
        .filter((device) => device.dataset.deviceId !== from.device && device.dataset.deviceId !== to.device)
        .map((device) => {
          const box = (device.querySelector<HTMLElement>(".switch-chassis") ?? device).getBoundingClientRect();
          return { x: x(box.left), y: y(box.top), width: box.width, height: box.height };
        });
      if (sideBySide) {
        const sameRow = sameFlowRow(sourceBox, targetBox);
        const sourceTurnY = y(flowRowTop(sourceBox) - (index + 1) * CONNECTION_LANE_GAP);
        const targetTurnY = sameRow ? sourceTurnY : y(flowRowTop(targetBox) - (index + 1) * CONNECTION_LANE_GAP);
        const sourceGap = findPortLane(sourceGroup ? startX : routeGap(sourceCell, a, sourceBox), startY, sourceTurnY, devices[sourceIndex], sourceBox, sourceBond);
        const targetGap = findPortLane(targetGroup ? endX : routeGap(targetCell, b, targetBox), endY, targetTurnY, devices[targetIndex], targetBox, targetBond);
        const lane = sameRow ? targetGap : findLane(
          x(rightmostEdge + CONNECTION_EDGE_CLEARANCE + index * CONNECTION_LANE_GAP), sourceTurnY, targetTurnY
        );
        reserveLane(sourceGap, startY, sourceTurnY, sourceBond);
        reserveLane(targetGap, targetTurnY, endY, targetBond);
        if (!sameRow) reserveLane(lane, sourceTurnY, targetTurnY);
        rightmostLane = Math.max(rightmostLane, sourceGap, targetGap, lane);
        lines.set(index, {
          startX, startY, endX, endY, occlusions,
          path: `M ${startX} ${startY} H ${sourceGap} V ${sourceTurnY}${sameRow ? "" : ` H ${lane} V ${targetTurnY}`} H ${targetGap} V ${endY} H ${endX}`,
          color: sourceGroup?.color ?? targetGroup?.color ?? independentColors.get(index)!,
          maskWidth: canvas.scrollWidth, maskHeight: canvas.scrollHeight
        });
        continue;
      }
      const nextDevice = devices[sourceIndex + (downward ? 1 : -1)];
      const nextBox = (nextDevice.querySelector<HTMLElement>(".switch-chassis") ?? nextDevice).getBoundingClientRect();
      const routes = gapRoutes.get(Math.min(sourceIndex, sourceIndex + (downward ? 1 : -1)))!;
      const gapTop = downward ? sourceBox.bottom : nextBox.bottom;
      const gapBottom = downward ? nextBox.top : sourceBox.top;
      const turnY = y(gapTop + (gapBottom - gapTop) *
        (routes.findIndex((route) => route.index === index && route.side === "source") + 1) / (routes.length + 1));
      const sourceGap = findPortLane(sourceGroup ? startX : routeGap(sourceCell, a, sourceBox), startY, turnY, devices[sourceIndex], sourceBox, sourceBond);
      const targetNeighbor = devices[targetIndex + (downward ? -1 : 1)];
      const targetNeighborBox = (targetNeighbor.querySelector<HTMLElement>(".switch-chassis") ?? targetNeighbor).getBoundingClientRect();
      const targetRoutes = gapRoutes.get(Math.min(targetIndex, targetIndex + (downward ? -1 : 1)));
      const targetGapTop = downward ? targetNeighborBox.bottom : targetBox.bottom;
      const targetGapBottom = downward ? targetBox.top : targetNeighborBox.top;
      const targetTurnY = targetGroup && targetRoutes
        ? y(targetGapTop + (targetGapBottom - targetGapTop) *
          (targetRoutes.findIndex((route) => route.index === index && route.side === "target") + 1) / (targetRoutes.length + 1))
        : endY;
      const targetPreferred = routeGap(targetCell, b, targetBox);
      const targetLane = sourceGroup || targetGroup
        ? Math.max(targetPreferred, x(rightmostEdge + CONNECTION_EDGE_CLEARANCE)) : targetPreferred;
      const targetGap = targetGroup ? findLane(targetLane, turnY, targetTurnY)
        : findPortLane(targetLane, turnY, targetTurnY, devices[targetIndex], targetBox);
      const targetStem = targetGroup ? findPortLane(endX, targetTurnY, endY, devices[targetIndex], targetBox, targetBond) : endX;
      reserveLane(sourceGap, startY, turnY, sourceBond);
      reserveLane(targetGap, turnY, targetTurnY);
      if (targetGroup) reserveLane(targetStem, targetTurnY, endY, targetBond);
      rightmostLane = Math.max(rightmostLane, sourceGap, targetGap, targetStem);
      lines.set(index, {
        startX, startY, endX, endY, occlusions,
        path: sourceGroup || targetGroup
          ? `M ${startX} ${startY}${sourceGroup && sourceGap === startX ? "" : ` H ${sourceGap}`} V ${turnY} H ${targetGap} V ${targetTurnY} H ${targetStem}${targetGroup ? ` V ${endY}${targetStem === endX ? "" : ` H ${endX}`}` : ""}`
          : `M ${startX} ${startY} H ${sourceGap} V ${turnY} H ${targetGap} V ${endY} H ${endX}`,
        color: sourceGroup?.color ?? targetGroup?.color ?? independentColors.get(index)!,
        maskWidth: canvas.scrollWidth,
        maskHeight: canvas.scrollHeight
      });
    }
    const externalLines: ExternalBondLine[] = [];
    for (const [deviceIndex, groups] of externalByDevice) {
      const device = devices[deviceIndex];
      const box = (device.querySelector<HTMLElement>(".switch-chassis") ?? device).getBoundingClientRect();
      const routes = canvas.classList.contains("canvas-stacked") && !sideBySide && deviceIndex > 0
        ? gapRoutes.get(deviceIndex - 1) : undefined;
      const previous = devices[deviceIndex - 1];
      const previousBox = previous && (previous.querySelector<HTMLElement>(".switch-chassis") ?? previous).getBoundingClientRect();
      for (const [groupIndex, bond] of groups.entries()) {
        const group = geometry.get(bond)!;
        const routeIndex = routes?.findIndex((route) => route.side === "external" && route.index === bonds.indexOf(bond));
        const rowGroups = sideBySide ? flowExternalGroups(box) : [];
        const turnY = sideBySide
          ? y(flowRowTop(box) - (connections.length + rowGroups.length - rowGroups.indexOf(bond)) * CONNECTION_LANE_GAP)
          : routes && previousBox && routeIndex !== undefined && routeIndex >= 0
          ? y(previousBox.bottom + (box.top - previousBox.bottom) * (routeIndex + 1) / (routes.length + 1))
          : y(box.top) - (groups.length - groupIndex) * CONNECTION_LANE_GAP;
        const lane = findPortLane(group.x, group.y, turnY, device, box, bond);
        reserveLane(lane, group.y, turnY, bond);
        rightmostLane = Math.max(rightmostLane, lane);
        const occlusions = devices.filter((other) => other !== device).map((other) => {
          const rect = (other.querySelector<HTMLElement>(".switch-chassis") ?? other).getBoundingClientRect();
          return { x: x(rect.left), y: y(rect.top), width: rect.width, height: rect.height };
        });
        externalLines.push({
          path: `M ${group.x} ${group.y}${lane === group.x ? "" : ` H ${lane}`} V ${turnY} H ${x(canvasRect.right - canvas.clientLeft)}`,
          color: group.color, occlusions, maskWidth: canvas.scrollWidth, maskHeight: canvas.scrollHeight
        });
      }
    }
    if ((!canvas.clientWidth || !canvas.clientHeight) && JSON.stringify(externalLines) !== JSON.stringify(this.externalBondLines)) {
      this.externalBondLines = externalLines;
    }
    const rightmostDevice = rightmostEdge - canvasRect.left + canvas.scrollLeft - canvas.clientLeft;
    const minimumGutter = canvas.classList.contains("canvas-flow")
      ? 20 + Math.max(0, connections.length - 1) * CONNECTION_LANE_GAP : 20;
    const gutter = Math.max(minimumGutter, Math.ceil(rightmostLane - rightmostDevice + CONNECTION_EDGE_CLEARANCE));
    const setSpacing = (name: string, value: number): boolean => {
      const spacing = `${value}px`;
      if (canvas.style.getPropertyValue(name) === spacing) return false;
      canvas.style.setProperty(name, spacing);
      return true;
    };
    const changedRowGap = setSpacing("--connection-row-gap", rowGap);
    const changedGutter = setSpacing("--connection-gutter", gutter);
    const topGap = externalBonds.length ? (Math.max(1, ...[...externalByDevice.values()].map((groups) => groups.length)) + 1) * CONNECTION_LANE_GAP : 0;
    const changedTopGap = setSpacing("--external-top-gap", topGap);
    const flowGap = sideBySide
      ? (connections.length + Math.max(0, ...deviceBoxes.map((box) => flowExternalGroups(box).length)) + 1) * CONNECTION_LANE_GAP
      : 0;
    const changedFlowTopGap = setSpacing("--flow-top-gap", flowGap);
    const changedFlowRowGap = setSpacing("--flow-row-gap", flowGap);
    const endpointCounts = new Map<string, number>();
    for (const { from, to } of connections) {
      for (const endpoint of [from, to]) {
        endpointCounts.set(endpoint.device, (endpointCounts.get(endpoint.device) ?? 0) + 1);
      }
    }
    for (const bond of externalBonds) {
      endpointCounts.set(bond.device, (endpointCounts.get(bond.device) ?? 0) + 1);
    }
    const columnGap = Math.max(12, (Math.max(1, ...endpointCounts.values()) - 1) * CONNECTION_LANE_GAP);
    const changedColumnGap = setSpacing("--flow-column-gap", columnGap);
    if (changedRowGap || changedGutter || changedTopGap || changedFlowTopGap || changedFlowRowGap || changedColumnGap) this.scheduleResizeLayouts();
    if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
      const reserved: { segments: RouteSegment[]; bonds: BondGroup[] }[] = [];
      const pathFor = (points: RoutePoint[]): string =>
        `M ${points[0].x} ${points[0].y}` + points.slice(1).map((point, index) =>
          point.x === points[index].x ? ` V ${point.y}` : ` H ${point.x}`).join("");
      const routesFor = (owners: BondGroup[]): RouteSegment[] => reserved.flatMap((entry) => {
        let segments = entry.segments;
        for (const bond of entry.bonds.filter((candidate) => owners.includes(candidate))) {
          const index = devices.findIndex((device) => device.dataset.deviceId === bond.device);
          if (index < 0) continue;
          const box = deviceBoxes[index];
          const margin = CHASSIS_CLEARANCE + ROUTE_CLEARANCE * 2;
          const left = x(box.left) - margin;
          const right = x(box.right) + margin;
          const top = y(box.top) - margin;
          const bottom = y(box.bottom) + margin;
          segments = segments.flatMap(({ from, to }) => {
            const horizontal = from.y === to.y;
            if (horizontal ? from.y < top || from.y > bottom : from.x < left || from.x > right) return [{ from, to }];
            const start = horizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
            const end = horizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
            const low = horizontal ? left : top;
            const high = horizontal ? right : bottom;
            if (end <= low || start >= high) return [{ from, to }];
            const point = (value: number): RoutePoint => horizontal ? { x: value, y: from.y } : { x: from.x, y: value };
            return [
              ...(start < low ? [{ from: point(start), to: point(low) }] : []),
              ...(end > high ? [{ from: point(high), to: point(end) }] : [])
            ];
          });
        }
        return segments;
      });
      const report = (name: string, found: boolean): void => {
        if (found) this.routeWarnings.delete(name);
        else if (!this.routeWarnings.has(name)) {
          console.warn(`Network Switch Card: unable to route ${name} around switch chassis.`);
          this.routeWarnings.add(name);
        }
      };
      const adjacent = (first: DOMRect, second: DOMRect): boolean => {
        const horizontalGap = Math.max(first.left - second.right, second.left - first.right);
        const verticalGap = Math.max(first.top - second.bottom, second.top - first.bottom);
        return (horizontalGap >= 0 && horizontalGap <= CONNECTION_LANE_GAP && verticalGap < 0) ||
          (verticalGap >= 0 && verticalGap <= CONNECTION_LANE_GAP && horizontalGap < 0);
      };
      const portCellRect = (device: string, port: string): DOMRect | undefined =>
        findPort(device, port)?.closest<HTMLElement>(".port-cell")?.getBoundingClientRect();
      const rightAnchors = (candidates: RouteAnchor[], device: string, port: string): RouteAnchor[] => {
        const right = candidates.filter(({ stub }) => stub[1]?.x > stub[0].x);
        const direct = right.filter(({ stub }) => stub.length === 2);
        if (direct.length) return direct;
        const uplink = this.config?.devices?.find((item) => item.id === device)?.ports?.find((item) => item.id === port)?.speed_group === "uplink";
        return uplink || findPort(device, port)?.querySelector(".sfp-detail") ? right : [];
      };
      const exitSide = (point: RoutePoint, box: DOMRect): "left" | "right" | "top" | "bottom" | undefined =>
        point.x < x(box.left) ? "left" : point.x > x(box.right) ? "right" :
          point.y < y(box.top) ? "top" : point.y > y(box.bottom) ? "bottom" : undefined;
      const routedConnections: { connection: typeof connections[number]; points: RoutePoint[] }[] = [];
      for (const { index, connection } of orderedConnections) {
        const line = lines.get(index);
        const endpoints = anchors.get(index);
        if (!line || !endpoints) continue;
        const owners = [bondForPort(bonds, connection.from), bondForPort(bonds, connection.to)]
          .filter((bond): bond is BondGroup => bond !== undefined);
        const existing = routesFor(owners);
        const sourceBox = deviceBoxes[devices.findIndex((device) => device.dataset.deviceId === connection.from.device)];
        const targetBox = deviceBoxes[devices.findIndex((device) => device.dataset.deviceId === connection.to.device)];
        const sourceCell = portCellRect(connection.from.device, connection.from.port);
        const targetCell = portCellRect(connection.to.device, connection.to.port);
        const neighbor = [...routedConnections].reverse().flatMap((entry) => {
          const reverse = entry.connection.from.device === connection.to.device && entry.connection.to.device === connection.from.device;
          if (!reverse && (entry.connection.from.device !== connection.from.device || entry.connection.to.device !== connection.to.device)) return [];
          const from = reverse ? entry.connection.to : entry.connection.from;
          const to = reverse ? entry.connection.from : entry.connection.to;
          const fromCell = portCellRect(from.device, from.port);
          const toCell = portCellRect(to.device, to.port);
          const sourceAdjacent = !!sourceCell && !!fromCell && adjacent(sourceCell, fromCell);
          const targetAdjacent = !!targetCell && !!toCell && adjacent(targetCell, toCell);
          if (!sourceAdjacent && !targetAdjacent) return [];
          const points = reverse ? [...entry.points].reverse() : entry.points;
          return [{
            start: sourceAdjacent ? points.map((point) => exitSide(point, sourceBox)).find(Boolean) : undefined,
            end: targetAdjacent ? [...points].reverse().map((point) => exitSide(point, targetBox)).find(Boolean) : undefined
          }];
        })[0];
        const rightStarts = rightAnchors(endpoints.starts, connection.from.device, connection.from.port);
        const rightEnds = rightAnchors(endpoints.ends, connection.to.device, connection.to.port);
        const similarStarts = neighbor?.start ? endpoints.starts.filter(({ point }) => exitSide(point, sourceBox) === neighbor.start) : [];
        const similarEnds = neighbor?.end ? endpoints.ends.filter(({ point }) => exitSide(point, targetBox) === neighbor.end) : [];
        const preferredStarts = rightStarts.length ? rightStarts : similarStarts;
        const preferredEnds = rightEnds.length ? rightEnds : similarEnds;
        const attempts: [RouteAnchor[], RouteAnchor[]][] = [];
        if (preferredStarts.length && preferredEnds.length) attempts.push([preferredStarts, preferredEnds]);
        if (preferredStarts.length) attempts.push([preferredStarts, endpoints.ends]);
        if (preferredEnds.length) attempts.push([endpoints.starts, preferredEnds]);
        let preferred: RoutePoint[] | undefined;
        for (const [starts, ends] of attempts) {
          preferred = shortestRoute(starts, ends, routeBounds, routeObstacles, existing, true, undefined, "distance");
          if (preferred) break;
        }
        const points = preferred ?? shortestRoute(endpoints.starts, endpoints.ends, routeBounds, routeObstacles, existing, true, undefined, "distance");
        const name = `${connection.from.device}:${connection.from.port}-${connection.to.device}:${connection.to.port}`;
        report(name, !!points);
        if (!points) {
          lines.delete(index);
          continue;
        }
        line.path = pathFor(points);
        reserved.push({ segments: routeSegments(points), bonds: owners });
        routedConnections.push({ connection, points });
      }
      const optimizedExternal: ExternalBondLine[] = [];
      let externalIndex = 0;
      for (const [deviceIndex, groups] of externalByDevice) {
        const device = devices[deviceIndex];
        const box = deviceBoxes[deviceIndex];
        const sameDeviceRoutes = new Set<RouteSegment>();
        let previousSide: "top" | "bottom" | undefined;
        for (const [groupIndex, bond] of groups.entries()) {
          const original = externalLines[externalIndex++];
          const group = geometry.get(bond)!;
          const button = findPort(bond.device, bond.ports[0]);
          const cell = button?.closest<HTMLElement>(".port-cell");
          const socket = button?.querySelector<SVGElement>(".port-socket")?.getBoundingClientRect();
          if (!cell || !socket || !original) continue;
          const start = portAnchors(device, box, { x: group.x, y: group.y }, cell, socket, bond);
          const otherRoutes = routesFor([bond]);
          const endX = x(canvasRect.right - canvas.clientLeft);
          const endYs = new Set([
            ...start.map((anchor) => anchor.point.y),
            ...routeObstacles.flatMap((rect) => [rect.top, rect.bottom]),
            ...otherRoutes.flatMap(({ from, to }) =>
              [from.y - ROUTE_CLEARANCE, from.y + ROUTE_CLEARANCE, to.y - ROUTE_CLEARANCE, to.y + ROUTE_CLEARANCE])
          ]);
          const ends = [...endYs].filter((value) => value >= routeBounds.top && value <= routeBounds.bottom)
            .map((value) => ({ point: { x: endX, y: value }, stub: [{ x: endX, y: value }] }));
          const followsPrevious = groupIndex > 0 && previousSide !== undefined;
          const following = groups.length - groupIndex - 1;
          const margin = CHASSIS_CLEARANCE + following * ROUTE_CLEARANCE;
          const marginForSide = (edge: number, direction: -1 | 1): number => {
            const nearest = edge + direction * CHASSIS_CLEARANCE;
            // Leave an additional lane for later BONDs when a switch link occupies the innermost lane.
            const occupiedLane = following > 0 && otherRoutes.some(({ from, to }) =>
              from.y === to.y && Math.abs(from.y - nearest) < 0.0001 && Math.max(from.x, to.x) > group.x);
            const outer = edge + direction * (margin + ROUTE_CLEARANCE);
            const strokeRadius = 2.5;
            return occupiedLane && outer >= routeBounds.top + strokeRadius && outer <= routeBounds.bottom - strokeRadius
              ? margin + ROUTE_CLEARANCE : margin;
          };
          const topMargin = marginForSide(y(box.top), -1);
          const bottomMargin = marginForSide(y(box.bottom), 1);
          const preferredStarts = start.filter(({ point }) =>
            (!followsPrevious || !previousSide || (previousSide === "top" ? point.y < y(box.top) : point.y > y(box.bottom))) &&
            (point.y <= y(box.top) - topMargin || point.y >= y(box.bottom) + bottomMargin));
          const laneObstacles = following ? [...routeObstacles,
            { left: x(box.left), right: x(box.right) + CHASSIS_CLEARANCE,
              top: y(box.top) - topMargin, bottom: y(box.top) - CHASSIS_CLEARANCE },
            { left: x(box.left), right: x(box.right) + CHASSIS_CLEARANCE,
              top: y(box.bottom) + CHASSIS_CLEARANCE, bottom: y(box.bottom) + bottomMargin }
          ] : routeObstacles;
          const canCross = (segment: RouteSegment): boolean => !sameDeviceRoutes.has(segment);
          const preferred = (followsPrevious || following) && preferredStarts.length
            ? shortestRoute(preferredStarts, ends, routeBounds, laneObstacles, otherRoutes, canCross) : undefined;
          const points = preferred ??
            shortestRoute(start, ends, routeBounds, routeObstacles, otherRoutes, canCross) ??
            shortestRoute(start, ends, routeBounds, routeObstacles, otherRoutes);
          const name = `${bond.device}:${bond.name} external BOND`;
          report(name, !!points);
          if (!points) {
            previousSide = undefined;
            continue;
          }
          const side = points.map((point) => exitSide(point, box)).find(Boolean);
          previousSide = side === "top" || side === "bottom" ? side : undefined;
          optimizedExternal.push({ ...original, path: pathFor(points) });
          const segments = routeSegments(points);
          segments.forEach((segment) => sameDeviceRoutes.add(segment));
          reserved.push({ segments, bonds: [bond] });
        }
      }
      if (JSON.stringify(optimizedExternal) !== JSON.stringify(this.externalBondLines)) this.externalBondLines = optimizedExternal;
    }
    const orderedLines = connections.flatMap((_, index) => {
      const line = lines.get(index);
      return line ? [line] : [];
    });
    if (JSON.stringify(orderedLines) !== JSON.stringify(this.connectionLines)) this.connectionLines = orderedLines;
  };

  public setConfig(config: unknown): void {
    this.config = validateAndNormalizeConfig(config);
    this.actionError = undefined;
  }

  public getCardSize(): number {
    return 5;
  }

  public static async getConfigElement(): Promise<HTMLElement> {
    return document.createElement("network-switch-card-editor");
  }

  public static getStubConfig(): NetworkSwitchCardConfig {
    return {
      type: "custom:network-switch-card",
      title: "Network",
      devices: []
    };
  }

  private renderDevice(device: NetworkDeviceConfig): TemplateResult {
    const title = this.entityText(device.name_entity) ?? device.name;
    const isDumbSwitch = device.type === "dumb_switch";
    const rawState = device.state_entity
      ? this.hass?.states[device.state_entity]?.state
      : device.boolean_value === undefined ? undefined : device.boolean_value ? "on" : "off";
    const booleanState = rawState === "on" ? true : rawState === "off" ? false : undefined;
    const actionState = device.action_entity ? this.hass?.states[device.action_entity]?.state : undefined;
    const canControl = !!device.state_entity && !!device.action_entity && !!this.hass &&
      actionState !== undefined && actionState !== "unknown" && actionState !== "unavailable" &&
      booleanState !== undefined;
    const stateLabel = booleanState === undefined ? "Unknown or unavailable" : booleanState ? "On" : "Off";

    const managed = device.type === "managed_switch";
    const width = device.port_layout ? layoutWidth(device.port_layout) + 2 : undefined;
    const portCount = device.port_layout
      ? device.port_layout.reduce((count, block) => count + block.rows * block.columns, 0)
      : Math.max(8, device.ports?.length ?? 0);
    const chassisWidth = portCount === 5 || portCount === 8 ? "calc(180px * 10.857142857 / 2)"
      : portCount >= 16 ? "calc(180px * 10.857142857)" : undefined;
    return html`
      <div class="device ${device.type} ${managed && device.full_width_chassis ? "full-width-chassis" : managed && (portCount === 5 || portCount === 8) ? "half-width-chassis" : ""}" data-device-id=${device.id} style=${`margin-left:${device.x ?? 20}px;margin-top:${device.y ?? 20}px;--device-offset-x:${device.x ?? 20}px;${managed ? `min-height:${device.height ?? 100}px;--port-count:${Math.max(8, device.ports?.length ?? 0)};${width === undefined ? "" : `--layout-width:${width}px;`}${chassisWidth === undefined ? "" : `--chassis-width:${chassisWidth}`}` : `width:${device.width ?? 220}px;height:${device.height ?? 100}px`}`}>
        ${isDumbSwitch && canControl ? html`
          <button
            class="toggle ${booleanState ? "on" : "off"}"
            role="switch"
            aria-checked=${booleanState ? "true" : "false"}
            @click=${() => this.toggleDumbSwitch(device)}
          >
            <span>${title}: ${stateLabel}</span>
            ${device.model ? html`<span class="toggle-model">${device.model}</span>` : null}
          </button>
        ` : isDumbSwitch ? html`
          <strong>${title}</strong>
          ${device.model ? html`<span class="device-kind">${device.model}</span>` : null}
          <span class="device-kind">${stateLabel} (read-only)</span>
        ` : managed ? this.renderSwitch(device, title) : html`
          <strong>${title}</strong><span class="device-kind">${device.model ?? device.template ?? device.type}</span>
        `}
      </div>
    `;
  }

  private entityText(entityId?: string): string | undefined {
    if (!entityId) return undefined;
    const value = this.hass?.states[entityId]?.state;
    return value && value !== "unknown" && value !== "unavailable" ? value : undefined;
  }

  private entityValue(entityId: string): string {
    const entity = this.hass?.states[entityId];
    if (!entity) return "Not found";
    if (entity.state === "unknown") return "Unknown";
    if (entity.state === "unavailable") return "Unavailable";
    if (this.hass?.formatEntityState) return this.hass.formatEntityState(entity);
    const unit = entity.attributes.unit_of_measurement;
    return typeof unit === "string" && unit ? `${entity.state} ${unit}` : entity.state;
  }

  private linkState(port?: NetworkPortConfig): string {
    if (!port?.status_entity) {
      return port?.port_connected === undefined ? "Not configured" : port.port_connected ? "Connected" : "Disconnected";
    }
    const value = this.hass?.states[port.status_entity]?.state;
    if (value === "on") return "Connected";
    if (value === "off") return "Disconnected";
    if (!value) return "Not found";
    if (value === "unknown") return "Unknown";
    if (value === "unavailable") return "Unavailable";
    return `Unknown (${value})`;
  }

  private portSpeed(port: NetworkPortConfig): number | undefined {
    if (!port.speed_entity) return port.speed_mbps;
    const entity = this.hass?.states[port.speed_entity];
    return entity ? speedInMbps(entity) : undefined;
  }

  private renderSwitch(device: NetworkDeviceConfig, title: string): TemplateResult {
    const ports = device.ports ?? [];
    const count = Math.max(8, ports.length);
    const blocks = device.port_layout;
    const hasTwoRows = blocks?.some((block) => block.rows === 2);
    let offset = 0;
    const layout = blocks?.map((block) => {
      const slots = layoutSlots(block, offset);
      offset += slots.length;
      return { block, slots };
    });
    const model = this.entityText(device.model_entity) ?? device.model;
    const speeds = new Set<number>();
    for (const port of ports) {
      const groupSpeeds = port.speed_group === "uplink"
        ? device.uplink_supported_speeds_mbps
        : device.main_supported_speeds_mbps;
      const manual = groupSpeeds ?? port.supported_speeds_mbps ?? [];
      const entity = port.supported_speeds_entity ? this.hass?.states[port.supported_speeds_entity] : undefined;
      const detected = entity ? supportedSpeeds(entity) : undefined;
      const capabilities = detected ?? manual;
      for (const speed of capabilities) speeds.add(speed);
    }

    return html`
      <div class="switch-chassis">
        <div class="switch-heading">
          <div class="switch-identity">
            <strong>${title}</strong>
            ${model ? html`<span class="device-kind">${model}</span>` : null}
          </div>
        </div>
        <div class="ports-scroll" role="group" aria-label="Ports" @scroll=${this.updateConnectionLines} data-layout-width=${blocks ? layoutWidth(blocks) : nothing}
          data-legend-overlay=${hasTwoRows && blocks?.some((block) => block.rows === 1) && ports.length <= offset ? "" : nothing}>
          ${layout ? html`
            <div class="layout-blocks">
              ${layout.map(({ block, slots }) => html`
                <div class="layout-block ${hasTwoRows && block.rows === 1 ? "layout-block-centered" : ""}" style=${`grid-template-columns:repeat(${block.columns}, 68px);margin-left:${block.gap_before ?? 0}px;margin-right:${block.gap_after ?? 0}px`}>
                  ${slots.map(({ index, row, column }) => this.renderPort(ports[index], index, block.type, row, column))}
                </div>
              `)}
            </div>
          ` : html`
            <div class="ports-grid">
              ${Array.from({ length: count }, (_, index) => this.renderPort(ports[index], index))}
            </div>
          `}
        </div>
        ${layout && ports.length > offset ? html`
          <div class="layout-warning" role="status">Ports ${offset + 1}-${ports.length} do not fit the layout. Add or enlarge a block.</div>
          <div class="ports-grid">
            ${ports.slice(offset).map((port, index) => this.renderPort(port, offset + index))}
          </div>
        ` : null}
        <div class="speed-legend" aria-label="Supported link speeds" style=${speeds.size ? "padding:0 var(--chassis-inset)" : ""}>
          ${SPEEDS.filter((speed) => speeds.has(speed.mbps)).map((speed) => html`
            <span class="legend-item"><span class="legend-dot" style=${`--speed-color:${speed.color}`}></span>${speed.label}</span>
          `)}
        </div>
      </div>
    `;
  }

  private renderPort(port: NetworkPortConfig | undefined, index: number, type: "ethernet" | "sfp" = "ethernet", row?: number, column?: number): TemplateResult {
    const status = this.linkState(port);
    const led = status === "Connected" ? "connected" : status === "Disconnected" ? "disconnected" : "unknown";
    const poeEntity = port?.poe_status_entity;
    const poeValue = poeEntity ? this.hass?.states[poeEntity]?.state : undefined;
    const poeState = poeValue === "on" ? "active" : poeValue === "off" ? "inactive" : "unknown";
    const poeLabel = poeEntity
      ? `, PoE: ${poeState === "active" ? "Active" : poeState === "inactive" ? "Inactive" : this.entityValue(poeEntity)}`
      : "";
    const speedMbps = port ? this.portSpeed(port) : undefined;
    const speed = status === "Disconnected" ? undefined : SPEEDS.find((candidate) => candidate.mbps === speedMbps);
    const speedEntity = port?.speed_entity ? this.hass?.states[port.speed_entity] : undefined;
    const speedText = speed?.label ?? (port?.speed_entity
      ? (speedEntity ? formatPortSpeed(speedEntity) : undefined) ?? this.entityValue(port.speed_entity)
      : "unknown");
    const speedLabel = port ? `, speed: ${status === "Disconnected" ? "unavailable (link down)" : speedText}` : "";
    const label = `Port ${index + 1}${port?.name ? ` (${port.name})` : ""}${type === "sfp" ? " (SFP)" : ""}: ${status}${speedLabel}${poeLabel}`;
    const portName = port?.name ?? "";
    const fields = port ? [
      ["PoE power", port.poe_power_entity],
      ["VLAN", port.vlan_entity],
      ["Throughput", port.traffic_entity],
      ["RX", port.rx_entity],
      ["TX", port.tx_entity],
      ["RX pkt", port.rx_packets_entity],
      ["TX pkt", port.tx_packets_entity]
    ] as const : [];
    return html`
      <div class="port-cell" style=${row === undefined || column === undefined ? "" : `grid-row:${row * 2 + 1} / span 2;grid-column:${column + 1}`}>
        <div class="port-name">${portName}</div>
        <button class="port-button" type="button" data-port-id=${port?.id ?? nothing} aria-label=${`${label}. Show details`}
          @click=${(event: Event) => (event.currentTarget as HTMLButtonElement).parentElement!.querySelector("dialog")!.showModal()}>
          <svg class="port-socket" viewBox="0 0 80 60" role="img" aria-label=${label}>
            <title>${label}</title>
            <rect x="6" y="5" width="68" height="48" rx="4" class="socket-frame"></rect>
            ${type === "sfp"
              ? svg`<path d="M17 17 h46 v26 h-46 z" class="port-inner"></path><path d="M23 23 h34 v14 h-34 z" class="sfp-detail"></path>`
              : svg`<path d="M17 12 h46 v26 h-8 v8 h-30 v-8 h-8 z" class="port-inner"></path>`}
            <circle cx="13" cy="12" r="4" class=${`port-led ${led}`}></circle>
            ${port ? svg`
              <circle cx="67" cy="12" r="4" class=${`speed-led ${speed ? "known" : "unknown"}`}
                style=${speed ? `--speed-color:${speed.color}` : ""}></circle>
            ` : null}
            ${poeState === "active" ? svg`
              <path d="M42 14 L32 28 H39 L36 41 L49 25 H42 L46 14 Z" class=${`poe-symbol ${poeState}`}></path>
            ` : null}
          </svg>
          <span class="port-number">${index + 1}</span>
        </button>
        <dialog class="port-dialog" aria-label=${`Port ${index + 1}${portName ? ` (${portName})` : ""} details`}
          @keydown=${(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              (event.currentTarget as HTMLDialogElement).close();
            }
          }}>
          <h3>Port ${index + 1}${portName ? ` (${portName})` : ""}</h3>
          <div class="port-values">
            <div class="port-value">Link: ${status}</div>
            ${port ? html`<div class="port-value">Speed: ${status === "Disconnected" ? "Unavailable (link down)" : speedText}</div>` : null}
            ${poeEntity ? html`<div class="port-value">PoE: ${poeState === "active" ? "Active" : poeState === "inactive" ? "Inactive" : this.entityValue(poeEntity)}</div>` : null}
            ${fields.map(([fieldLabel, entity]) => {
              if (entity === undefined) return null;
              return html`<div class="port-value"><span>${fieldLabel}: </span>${this.entityValue(entity)}</div>`;
            })}
          </div>
          <form method="dialog"><button type="submit">Close</button></form>
        </dialog>
      </div>
    `;
  }

  private async toggleDumbSwitch(device: NetworkDeviceConfig): Promise<void> {
    if (!device.action_entity || !this.hass) return;
    const [domain, entity] = device.action_entity.split(".", 2);
    if (!domain || !entity) return;
    const action = device.action ?? "toggle";
    try {
      await this.hass.callService(domain, action, { entity_id: device.action_entity });
      this.actionError = undefined;
    } catch (error) {
      this.actionError = `Unable to control ${device.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  protected render(): TemplateResult {
    if (!this.config) return html``;
    const bonds = switchBonds(this.config);
    const connections = bondConnections(switchConnections(this.config), bonds);
    const connected = connections.length > 0;
    const externalBonds = externalBondGroups(bonds, connections);
    const external = externalBonds.length > 0;
    const devices = this.config.devices ?? [];
    const stacked = connected || (devices.length > 1 && devices.some((device) => device.x === undefined && device.y === undefined));
    const endpointLabel = (deviceId: string, portId: string): string => {
      const device = this.config?.devices?.find((candidate) => candidate.id === deviceId);
      const index = device?.ports?.findIndex((port) => port.id === portId) ?? -1;
      const port = device?.ports?.[index];
      return `${device?.name ?? deviceId}, port ${index + 1}${port?.name ? ` (${port.name})` : ""}`;
    };

    return html`
      <ha-card>
        ${this.config.title ? html`<h2>${this.config.title}</h2>` : null}
        ${this.actionError ? html`<p class="action-error" role="alert">${this.actionError}</p>` : null}
        <div class="canvas ${stacked ? "canvas-stacked canvas-flow" : ""} ${connected ? "canvas-connected" : ""} ${external ? "canvas-external" : ""} ${connected || bonds.length ? "canvas-lines" : ""}" @scroll=${this.updateConnectionLines}>
          ${connected || bonds.length ? svg`
            <svg class="connection-lines" aria-hidden="true">
              <defs>
                ${this.bondLines.map((line, lineIndex) => line.outlines.map((outline, outlineIndex) => outline.clip ? svg`
                  <clipPath id=${`bond-clip-${lineIndex}-${outlineIndex}`} clipPathUnits="userSpaceOnUse">
                    <rect x=${outline.clip.x} y=${outline.clip.y} width=${outline.clip.width} height=${outline.clip.height}></rect>
                  </clipPath>
                ` : null))}
                ${this.connectionLines.map((line, index) => svg`
                  <mask id=${`connection-mask-${index}`} maskUnits="userSpaceOnUse" x="0" y="0" width=${line.maskWidth} height=${line.maskHeight}>
                    <rect width=${line.maskWidth} height=${line.maskHeight} fill="white"></rect>
                    ${line.occlusions.map((box) => svg`<rect x=${box.x} y=${box.y} width=${box.width} height=${box.height} rx="6" fill="black"></rect>`)}
                  </mask>
                `)}
                ${this.externalBondLines.map((line, index) => svg`
                  <mask id=${`external-bond-mask-${index}`} maskUnits="userSpaceOnUse" x="0" y="0" width=${line.maskWidth} height=${line.maskHeight}>
                    <rect width=${line.maskWidth} height=${line.maskHeight} fill="white"></rect>
                    ${line.occlusions.map((box) => svg`<rect x=${box.x} y=${box.y} width=${box.width} height=${box.height} rx="6" fill="black"></rect>`)}
                  </mask>
                `)}
              </defs>
              ${this.bondLines.map((line, lineIndex) => svg`
                <g style=${`--connection-color:${line.color}`}>
                  ${line.outlines.map((outline, outlineIndex) => svg`
                    <rect class="bond-outline" x=${outline.x} y=${outline.y} width=${outline.width} height=${outline.height}
                      rx="3" clip-path=${outline.clip ? `url(#bond-clip-${lineIndex}-${outlineIndex})` : nothing}></rect>
                  `)}
                  <path class="bond-line" d=${line.path}></path>
                  <path class="connection-traffic" d=${line.path}></path>
                  ${line.points.map((point) => svg`<circle cx=${point.x} cy=${point.y} r="3"></circle>`)}
                </g>
              `)}
              ${this.externalBondLines.map((line, index) => svg`
                <g style=${`--connection-color:${line.color}`} mask=${`url(#external-bond-mask-${index})`}>
                  <path class="external-bond-line" d=${line.path}></path>
                  <path class="connection-traffic" d=${line.path}></path>
                </g>
              `)}
              ${this.connectionLines.map((line, index) => svg`
                <g style=${`--connection-color:${line.color}`} mask=${`url(#connection-mask-${index})`}>
                  <path class="connection-line" d=${line.path}></path>
                  <path class="connection-traffic" d=${line.path}></path>
                  <circle cx=${line.startX} cy=${line.startY} r="3"></circle>
                  <circle cx=${line.endX} cy=${line.endY} r="3"></circle>
                </g>
              `)}
            </svg>
          ` : null}
          ${connected ? html`<ul class="visually-hidden" aria-label="Switch connections">
            ${connections.map(({ from, to }) => {
              const label = (endpoint: typeof from): string => {
                const bond = bondForPort(bonds, endpoint);
                return bond ? `${bond.name} BOND (${bond.ports.map((port) => endpointLabel(bond.device, port)).join(", ")})` : endpointLabel(endpoint.device, endpoint.port);
              };
              return html`<li>${label(from)} connected to ${label(to)}</li>`;
            })}
          </ul>` : null}
          ${bonds.length ? html`<ul class="visually-hidden" aria-label="BOND groups">
            ${bonds.map((bond) => html`<li>${bond.name} BOND: ${bond.ports.map((port) => endpointLabel(bond.device, port)).join(", ")}${externalBonds.includes(bond) ? "; connection extends outside the card" : ""}</li>`)}
          </ul>` : null}
          ${devices.map((device) => this.renderDevice(device))}
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    :host { display: block; }
    ha-card { background: transparent; }
    h2 { margin: 0; padding: 16px 16px 8px; }
    .canvas { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); overflow: auto; padding-bottom: 20px; background: transparent; }
    .device { grid-area: 1 / 1; align-self: start; box-sizing: border-box; border: 1px solid var(--divider-color); border-radius: 8px; padding: 12px; background: var(--card-background-color); }
    .canvas-stacked { row-gap: 12px; }
    .canvas-stacked .device { grid-area: auto; }
    .canvas-flow { display: flex; flex-wrap: wrap; column-gap: var(--flow-column-gap, 12px); padding-top: var(--flow-top-gap, 0px); }
    .canvas-flow .device { flex: 0 0 auto; max-width: calc(100% - var(--device-offset-x)); }
    .canvas-flow .managed_switch { width: min(var(--chassis-width, var(--layout-width, calc(var(--port-count) * (var(--port-cell-width) + var(--port-gap)) + 10px))), calc(100% - var(--device-offset-x))); }
    .canvas-flow .managed_switch.half-width-chassis { width: min(var(--chassis-width), calc(100% - var(--device-offset-x)), max(var(--layout-width, calc(var(--port-count) * (var(--port-cell-width) + var(--port-gap)) + 10px)), calc(50% - var(--device-offset-x) - var(--flow-column-gap, 12px) / 2))); }
    .canvas-flow .managed_switch.full-width-chassis { width: min(calc(180px * 10.857142857), calc(100% - var(--device-offset-x))); }
    .canvas-external { padding-top: var(--external-top-gap, 0px); }
    .canvas-flow.canvas-external { padding-top: max(var(--external-top-gap, 0px), var(--flow-top-gap, 0px)); }
    .canvas-stacked.canvas-external { row-gap: max(var(--connection-row-gap, 12px), var(--flow-row-gap, 0px)); }
    .canvas-connected { row-gap: var(--connection-row-gap, 12px); padding-right: min(var(--connection-gutter, 20px), 50%); }
    .canvas-flow.canvas-connected { row-gap: max(var(--connection-row-gap, 12px), var(--flow-row-gap, 0px)); }
    .connection-lines { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; pointer-events: none; overflow: visible; }
    .connection-lines path { fill: none; stroke-linecap: round; }
    .connection-line, .bond-line, .external-bond-line { stroke: var(--connection-color); stroke-width: 5; }
    .bond-outline { fill: none; stroke: var(--connection-color); stroke-width: 2; }
    .connection-traffic { stroke: #fff; stroke-width: 2; stroke-dasharray: 4 14; animation: traffic-flow 0.8s linear infinite; }
    @keyframes traffic-flow { to { stroke-dashoffset: -18; } }
    @media (prefers-reduced-motion: reduce) { .connection-traffic { animation: none; } }
    .connection-lines circle { fill: var(--card-background-color, #fff); stroke: var(--connection-color); stroke-width: 2; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
    .managed_switch { --port-cell-width: 68px; --port-gap: 8px; max-width: var(--chassis-width, var(--layout-width, calc(var(--port-count) * (var(--port-cell-width) + var(--port-gap)) + 10px))); min-height: 64px; border: 0; padding: 0; background: transparent; }
    .managed_switch.full-width-chassis { max-width: calc(180px * 10.857142857); }
    .switch-chassis { --chassis-inset: 12px; --chassis-vertical-inset: 4px; position: relative; display: flex; flex-direction: column; box-sizing: border-box; min-height: var(--switch-unit-height, 0px); border: 1px solid var(--divider-color, #777); border-radius: 6px; padding-bottom: var(--chassis-vertical-inset); background: var(--secondary-background-color, #40454a); color: var(--primary-text-color, #fff); overflow: hidden; }
    .switch-heading { padding: var(--chassis-vertical-inset) var(--chassis-inset) 0; overflow-wrap: anywhere; }
    .switch-heading-overlay { position: absolute; top: 0; left: 0; box-sizing: border-box; width: max-content; max-width: 100%; }
    .speed-legend { display: flex; justify-content: flex-start; align-content: flex-start; flex-wrap: wrap; gap: 3px 8px; font-size: 9px; line-height: 1.2; }
    .speed-legend-overlay { position: absolute; bottom: var(--chassis-vertical-inset); left: 0; box-sizing: border-box; width: max-content; max-width: 100%; }
    .legend-item { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
    .legend-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--speed-color); }
    .device-kind { display: block; margin-top: 6px; color: var(--secondary-text-color); font-size: 12px; }
    .switch-identity .device-kind { display: inline; margin: 0 0 0 8px; }
    .ports-scroll { overflow-x: auto; margin-block: auto; }
    .ports-scroll-heading { padding-top: var(--chassis-inset); }
    .ports-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(var(--port-cell-width), 100%), 1fr)); gap: 4px var(--port-gap); padding: 0 8px; box-sizing: border-box; }
    .full-width-chassis .ports-grid { grid-template-columns: repeat(auto-fill, minmax(min(var(--port-cell-width), 100%), var(--port-cell-width))); }
    .layout-blocks { display: grid; grid-auto-flow: column; grid-auto-columns: max-content; gap: 2px var(--port-gap); width: max-content; padding: 0 8px; zoom: var(--layout-zoom, 1); }
    .layout-block { display: grid; grid-row: 1 / span 4; grid-template-rows: subgrid; column-gap: var(--port-gap); align-content: start; }
    .layout-block-centered { grid-template-rows: auto auto; row-gap: 2px; align-self: center; }
    .layout-warning { padding: 8px; color: var(--secondary-text-color); font-size: 12px; }
    .port-cell { display: grid; grid-template-rows: subgrid; grid-row: span 2; row-gap: 2px; min-width: 0; text-align: center; font-size: 11px; overflow-wrap: anywhere; }
    .port-button { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; min-height: 44px; padding: 0; border: 0; background: transparent; color: var(--primary-text-color, #fff); cursor: pointer; }
    .port-socket { display: block; width: 60px; max-width: 100%; height: auto; overflow: visible; }
    .socket-frame { fill: #202428; stroke: #777; }
    .port-inner { fill: #080a0b; stroke: #555; }
    .sfp-detail { fill: none; stroke: #888; stroke-width: 1.5; }
    .port-led.connected { fill: var(--success-color, #43a047); }
    .port-led.disconnected { fill: var(--error-color, #db4437); }
    .port-led.unknown { fill: #8b9298; }
    .speed-led.known { fill: var(--speed-color); }
    .speed-led.unknown { fill: none; stroke: #aaa; stroke-width: 2; }
    .poe-symbol.active { fill: #fff; }
    .port-number { font-size: 11px; }
    .port-dialog { max-width: min(320px, 80vw); max-height: 80vh; border: 1px solid var(--divider-color, #777); border-radius: 8px; padding: 16px; background: var(--card-background-color, #fff); color: var(--primary-text-color, #222); text-align: left; }
    .layout-blocks .port-dialog { zoom: var(--dialog-zoom, 1); }
    .port-dialog::backdrop { background: rgb(0 0 0 / 50%); }
    .port-dialog h3 { margin: 0 0 12px; }
    .port-dialog form { margin-top: 16px; }
    .port-value { margin-top: 4px; }
    .toggle { width: 100%; height: 100%; border: 0; border-radius: 6px; color: var(--text-primary-color, white); cursor: pointer; }
    .toggle.on { background: var(--success-color, #43a047); }
    .toggle.off { background: var(--error-color, #db4437); }
    .toggle-model { display: block; margin-top: 6px; font-size: 12px; }
    .action-error { color: var(--error-color); padding: 0 16px; }
  `;
}

declare global {
  interface Window {
    customCards?: Array<{
      type: string;
      name: string;
      description: string;
      preview?: boolean;
    }>;
  }
}

window.customCards = window.customCards ?? [];
window.customCards.push({
  type: "network-switch-card",
  name: "Network Switch Card",
  description: "Display network switches and devices using existing Home Assistant entities.",
  preview: true
});
