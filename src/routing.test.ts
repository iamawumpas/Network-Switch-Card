import { describe, expect, it } from "vitest";
import { CHASSIS_CLEARANCE, ROUTE_CLEARANCE, routeSegments, shortestRoute, type RouteAnchor, type RoutePoint, type RouteRect, type RouteSegment } from "./routing";

const anchor = (x: number, y: number): RouteAnchor => ({ point: { x, y }, stub: [{ x, y }] });
const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
const obstacle = { left: 40, top: 20, right: 60, bottom: 80 };
const routeLength = (points: RoutePoint[]): number => routeSegments(points).reduce((sum, { from, to }) =>
  sum + Math.abs(from.x - to.x) + Math.abs(from.y - to.y), 0);

function crosses(first: RouteSegment, second: RouteSegment): boolean {
  const firstHorizontal = first.from.y === first.to.y;
  if (firstHorizontal === (second.from.y === second.to.y)) return false;
  const horizontal = firstHorizontal ? first : second;
  const vertical = firstHorizontal ? second : first;
  return vertical.from.x > Math.min(horizontal.from.x, horizontal.to.x) &&
    vertical.from.x < Math.max(horizontal.from.x, horizontal.to.x) &&
    horizontal.from.y > Math.min(vertical.from.y, vertical.to.y) &&
    horizontal.from.y < Math.max(vertical.from.y, vertical.to.y);
}

function expectClearance(first: RouteSegment[], second: RouteSegment[]): number {
  let crossings = 0;
  for (const a of first) for (const b of second) {
    if (crosses(a, b)) {
      crossings++;
      continue;
    }
    const dx = Math.max(0, Math.min(a.from.x, a.to.x) - Math.max(b.from.x, b.to.x),
      Math.min(b.from.x, b.to.x) - Math.max(a.from.x, a.to.x));
    const dy = Math.max(0, Math.min(a.from.y, a.to.y) - Math.max(b.from.y, b.to.y),
      Math.min(b.from.y, b.to.y) - Math.max(a.from.y, a.to.y));
    expect(Math.max(dx, dy), JSON.stringify([a, b])).toBeGreaterThanOrEqual(ROUTE_CLEARANCE - 0.0001);
  }
  return crossings;
}

function expectChassisClearance(points: RoutePoint[], obstacles: RouteRect[], stubs: RouteSegment[]): void {
  for (const segment of routeSegments(points)) {
    const horizontal = segment.from.y === segment.to.y;
    expect(horizontal || segment.from.x === segment.to.x).toBe(true);
    for (const rect of obstacles) {
      const fixed = horizontal ? segment.from.y : segment.from.x;
      const low = horizontal ? rect.left : rect.top;
      const high = horizontal ? rect.right : rect.bottom;
      const from = horizontal ? segment.from.x : segment.from.y;
      const to = horizontal ? segment.to.x : segment.to.y;
      const start = Math.max(Math.min(from, to), low);
      const end = Math.min(Math.max(from, to), high);
      const within = horizontal ? fixed > rect.top && fixed < rect.bottom : fixed > rect.left && fixed < rect.right;
      if (!within || start >= end) continue;
      expect(stubs.some((stub) => {
        const aligned = horizontal ? stub.from.y === fixed && stub.to.y === fixed
          : stub.from.x === fixed && stub.to.x === fixed;
        const a = horizontal ? stub.from.x : stub.from.y;
        const b = horizontal ? stub.to.x : stub.to.y;
        return aligned && Math.min(a, b) <= start && Math.max(a, b) >= end;
      }), JSON.stringify({ segment, rect })).toBe(true);
    }
  }
}

function expectBondChassisClearance(bonds: RouteSegment[], obstacles: RouteRect[]): void {
  for (const index of [0, 2]) {
    const stem = bonds[index];
    const points = [stem.from, stem.to, bonds[index + 1].to];
    expectChassisClearance(points, [obstacles[0]], [stem]);
    expectChassisClearance(points, obstacles.slice(1), []);
  }
}

function screenshotFixture(width: number): {
  bounds: RouteRect; chassis: RouteRect[]; obstacles: RouteRect[]; bonds: RouteSegment[];
  sfp: [RouteAnchor, RouteAnchor]; tp: [RouteAnchor, RouteAnchor];
} {
  const right = Math.round(width * 0.53);
  const chassis = [
    { left: 44, top: 28, right, bottom: 277 },
    { left: 44, top: 317, right, bottom: 567 },
    { left: 44, top: 604, right: width - 64, bottom: 850 }
  ];
  const obstacles = chassis.map((box) => ({
    left: box.left - CHASSIS_CLEARANCE, top: box.top - CHASSIS_CLEARANCE,
    right: box.right + CHASSIS_CLEARANCE, bottom: box.bottom + CHASSIS_CLEARANCE
  }));
  const bondX = [Math.round(right * 0.55), Math.round(right * 0.75)];
  const bonds = [
    ...routeSegments([{ x: bondX[0], y: 173 }, { x: bondX[0], y: 298 }, { x: width, y: 298 }]),
    ...routeSegments([{ x: bondX[1], y: 173 }, { x: bondX[1], y: 285 }, { x: width, y: 285 }])
  ];
  const sfpX = right - 54;
  const sideX = right + CHASSIS_CLEARANCE;
  const sfp: [RouteAnchor, RouteAnchor] = [
    { point: { x: sideX, y: 173 }, stub: [{ x: sfpX, y: 173 }, { x: sideX, y: 173 }] },
    { point: { x: sideX, y: 403 }, stub: [{ x: sfpX, y: 403 }, { x: sideX, y: 403 }] }
  ];
  const tp: [RouteAnchor, RouteAnchor] = [
    { point: { x: right - 102, y: 574.5 }, stub: [
      { x: sfpX, y: 502 }, { x: right - 102, y: 502 }, { x: right - 102, y: 574.5 }
    ] },
    { point: { x: right - 1, y: 596.5 }, stub: [
      { x: right + 46, y: 690 }, { x: right - 1, y: 690 }, { x: right - 1, y: 596.5 }
    ] }
  ];
  return { bounds: { left: 0, top: 0, right: width, bottom: 900 }, chassis, obstacles, bonds, sfp, tp };
}

function sideBySideFixture(width: number): {
  bounds: RouteRect; chassis: RouteRect[]; obstacles: RouteRect[]; bonds: RouteSegment[];
  sfp: [RouteAnchor, RouteAnchor]; tp: [RouteAnchor, RouteAnchor];
} {
  const sx = (value: number): number => Math.round(value * width / 1800);
  const chassis = [
    { left: sx(31), top: 152, right: sx(855), bottom: 375 },
    { left: sx(906), top: 152, right: sx(1732), bottom: 375 },
    { left: sx(31), top: 466, right: sx(1744), bottom: 690 }
  ];
  const obstacles = chassis.map((box) => ({
    left: box.left - CHASSIS_CLEARANCE, top: box.top - CHASSIS_CLEARANCE,
    right: box.right + CHASSIS_CLEARANCE, bottom: box.bottom + CHASSIS_CLEARANCE
  }));
  const bondX = [sx(463), sx(633)];
  const bonds = [
    ...routeSegments([{ x: bondX[0], y: 282 }, { x: bondX[0], y: 396 }, { x: width, y: 396 }]),
    ...routeSegments([{ x: bondX[1], y: 282 }, { x: bondX[1], y: 384 }, { x: width, y: 384 }])
  ];
  const source = sx(807);
  const target = sx(1683);
  const destination = sx(895);
  const nearDestination = sx(855);
  const rightA = chassis[0].right + CHASSIS_CLEARANCE;
  const rightB = chassis[1].right + CHASSIS_CLEARANCE;
  const sfp: [RouteAnchor, RouteAnchor] = [
    { point: { x: rightA, y: 282 }, stub: [{ x: source, y: 282 }, { x: rightA, y: 282 }] },
    { point: { x: rightB, y: 230 }, stub: [{ x: target, y: 230 }, { x: rightB, y: 230 }] }
  ];
  const tp: [RouteAnchor, RouteAnchor] = [
    { point: { x: rightB, y: 319 }, stub: [{ x: target, y: 319 }, { x: rightB, y: 319 }] },
    { point: { x: nearDestination, y: 458.5 }, stub: [
      { x: destination, y: 543 }, { x: nearDestination, y: 543 }, { x: nearDestination, y: 458.5 }
    ] }
  ];
  return { bounds: { left: 0, top: 0, right: width, bottom: 750 }, chassis, obstacles, bonds, sfp, tp };
}

describe("connection routing", () => {
  it("finds the shortest orthogonal route around a chassis", () => {
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [obstacle], []);
    expect(path).toBeDefined();
    expect(routeLength(path!)).toBe(140);
    expect(path![0]).toEqual({ x: 10, y: 50 });
    expect(path!.at(-1)).toEqual({ x: 90, y: 50 });
    expect(path!.some((point) => point.y === 20 || point.y === 80)).toBe(true);
  });

  describe("screenshot-derived stacked routing", () => {
    it.each([1200, 1500, 1800])("uses short routes through BOND walls at width %i", (width) => {
      const fixture = screenshotFixture(width);
      const sfp = shortestRoute([fixture.sfp[0]], [fixture.sfp[1]], fixture.bounds, fixture.obstacles, fixture.bonds);
      expect(sfp, `SFP width ${width}: ${JSON.stringify(sfp)}`).toBeDefined();
      expect(sfp!.length - 2, JSON.stringify(sfp)).toBeLessThanOrEqual(2);
      const noCrossing = shortestRoute([fixture.sfp[0]], [fixture.sfp[1]], fixture.bounds, fixture.obstacles, fixture.bonds, false);
      expect(noCrossing!.length - 2, JSON.stringify(noCrossing)).toBe(6);
      expect(sfp!.every((point) => point.x >= fixture.chassis[0].left && point.x <= fixture.chassis[0].right + CHASSIS_CLEARANCE)).toBe(true);
      const tp = shortestRoute([fixture.tp[0]], [fixture.tp[1]], fixture.bounds, fixture.obstacles,
        [...fixture.bonds, ...routeSegments(sfp!)]);
      expect(tp, `TP-Link width ${width}`).toBeDefined();
      expect(tp!.length - 2, JSON.stringify(tp)).toBeLessThanOrEqual(4);
      expect(tp!.every((point) => point.y >= fixture.chassis[1].top && point.y <= 690)).toBe(true);
      const sfpSegments = routeSegments(sfp!);
      const tpSegments = routeSegments(tp!);
      expectBondChassisClearance(fixture.bonds, fixture.obstacles);
      expectChassisClearance(sfp!, fixture.obstacles, fixture.sfp.flatMap(({ stub }) => routeSegments(stub)));
      expectChassisClearance(tp!, fixture.obstacles, fixture.tp.flatMap(({ stub }) => routeSegments(stub)));
      const crossings = expectClearance(fixture.bonds.slice(0, 2), fixture.bonds.slice(2)) +
        expectClearance(sfpSegments, fixture.bonds) +
        expectClearance(tpSegments, [...fixture.bonds, ...sfpSegments]);
      expect(crossings).toBeLessThanOrEqual(2);
      expect(shortestRoute([fixture.sfp[0]], [fixture.sfp[1]], fixture.bounds, fixture.obstacles, fixture.bonds)).toEqual(sfp);
      expect(shortestRoute([fixture.tp[0]], [fixture.tp[1]], fixture.bounds, fixture.obstacles,
        [...fixture.bonds, ...sfpSegments])).toEqual(tp);
    });
  });

  describe("screenshot-derived side-by-side routing", () => {
    it.each([1600, 1800, 2000])("uses short paths at width %i", (width) => {
      const fixture = sideBySideFixture(width);
      const sfp = shortestRoute([fixture.sfp[0]], [fixture.sfp[1]], fixture.bounds, fixture.obstacles, fixture.bonds);
      expect(sfp, JSON.stringify(sfp)).toBeDefined();
      expect(sfp!.length - 2, JSON.stringify(sfp)).toBe(4);
      expect(sfp!.every((point) => point.x >= fixture.sfp[0].stub[0].x &&
        point.x <= fixture.chassis[1].right + CHASSIS_CLEARANCE && point.y >= fixture.chassis[0].top - CHASSIS_CLEARANCE)).toBe(true);
      const sfpSegments = routeSegments(sfp!);
      const tp = shortestRoute([fixture.tp[0]], [fixture.tp[1]], fixture.bounds, fixture.obstacles,
        [...fixture.bonds, ...sfpSegments]);
      expect(tp, JSON.stringify(tp)).toBeDefined();
      expect(tp!.length - 2, JSON.stringify(tp)).toBe(4);
      expect(tp!.every((point) => point.y >= 319 && point.y <= 543)).toBe(true);
      expectBondChassisClearance(fixture.bonds, fixture.obstacles);
      expectChassisClearance(sfp!, fixture.obstacles, fixture.sfp.flatMap(({ stub }) => routeSegments(stub)));
      expectChassisClearance(tp!, fixture.obstacles, fixture.tp.flatMap(({ stub }) => routeSegments(stub)));
      const crossings = expectClearance(fixture.bonds.slice(0, 2), fixture.bonds.slice(2)) +
        expectClearance(sfpSegments, fixture.bonds) +
        expectClearance(routeSegments(tp!), [...fixture.bonds, ...sfpSegments]);
      expect(crossings).toBeLessThanOrEqual(2);
      expect(shortestRoute([fixture.sfp[0]], [fixture.sfp[1]], fixture.bounds, fixture.obstacles, fixture.bonds)).toEqual(sfp);
      expect(shortestRoute([fixture.tp[0]], [fixture.tp[1]], fixture.bounds, fixture.obstacles,
        [...fixture.bonds, ...sfpSegments])).toEqual(tp);
    });
  });

  it("prefers an equally short clear corridor over an existing connection", () => {
    const existing = routeSegments([{ x: 10, y: 20 }, { x: 90, y: 20 }]);
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [obstacle], existing);
    expect(path).toBeDefined();
    expect(path!.some((point) => point.y === 80)).toBe(true);
    expect(routeLength(path!)).toBe(140);
  });

  it("returns no route when chassis block the available area", () => {
    expect(shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds,
      [{ left: 40, top: -1, right: 60, bottom: 101 }], [])).toBeUndefined();
  });

  it("keeps at least 10px between line centres when routes can be separated", () => {
    const existing = routeSegments([{ x: 10, y: 50 }, { x: 90, y: 50 }]);
    const path = shortestRoute([anchor(10, 40)], [anchor(90, 40)], bounds, [], existing);
    expect(path).toEqual([{ x: 10, y: 40 }, { x: 90, y: 40 }]);
    expect(shortestRoute([anchor(10, 45)], [anchor(90, 45)], bounds, [], existing)).toBeUndefined();
  });

  it("moves an adjacent line just far enough to create visible clearance", () => {
    const existing = routeSegments([{ x: 20, y: 50 }, { x: 80, y: 50 }]);
    const path = shortestRoute([anchor(10, 55)], [anchor(90, 55)], bounds, [], existing);
    expect(path).toEqual([{ x: 10, y: 55 }, { x: 10, y: 60 }, { x: 90, y: 60 }, { x: 90, y: 55 }]);
  });

  it("crosses another route when there is no non-crossing route", () => {
    const existing = routeSegments([{ x: 0, y: 50 }, { x: 100, y: 50 }]);
    expect(shortestRoute([anchor(50, 10)], [anchor(50, 90)], bounds, [], existing, false)).toBeUndefined();
    const path = shortestRoute([anchor(50, 10)], [anchor(50, 90)], bounds, [], existing);
    expect(path).toEqual([{ x: 50, y: 10 }, { x: 50, y: 90 }]);
  });

  it("can permit crossings of some routes while avoiding others", () => {
    const required = { from: { x: 30, y: 0 }, to: { x: 30, y: 100 } };
    const avoid = { from: { x: 60, y: 20 }, to: { x: 60, y: 80 } };
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [], [required, avoid],
      (segment) => segment === required, undefined, "distance");
    expect(path).toBeDefined();
    expect(routeSegments(path!).some((segment) => crosses(segment, required))).toBe(true);
    expect(routeSegments(path!).some((segment) => crosses(segment, avoid))).toBe(false);
  });

  it("uses a parallel same-group lane when its discount outweighs a small detour", () => {
    const routes: RouteSegment[] = [
      { from: { x: 20, y: 30 }, to: { x: 80, y: 30 }, group: "a" },
      { from: { x: 20, y: 50 }, to: { x: 80, y: 50 }, group: "b" }
    ];
    const starts = [anchor(10, 51)];
    const ends = [anchor(90, 51)];
    const bundled = shortestRoute(starts, ends, bounds, [], routes, true, "a");
    const plain = shortestRoute(starts, ends, bounds, [], routes);
    expect(bundled).toEqual([{ x: 10, y: 51 }, { x: 10, y: 40 }, { x: 90, y: 40 }, { x: 90, y: 51 }]);
    expect(plain).toEqual([{ x: 10, y: 51 }, { x: 10, y: 60 }, { x: 90, y: 60 }, { x: 90, y: 51 }]);
    expect(shortestRoute(starts, ends, bounds, [], routes.map(({ from, to }) => ({ from, to })))).toEqual(plain);
    expect(shortestRoute(starts, ends, bounds, [], routes, true, "unrelated")).toEqual(plain);
    expect(shortestRoute(starts, ends, bounds, [], routes.map(({ from, to }) => ({ from, to })), true, "a")).toEqual(plain);
  });

  it("keeps adjacent same-group links in separated parallel lanes", () => {
    const first = [{ x: 10, y: 10 }, { x: 10, y: 30 }, { x: 90, y: 30 }, { x: 90, y: 10 }];
    const existing = routeSegments(first).map((segment) => ({ ...segment, group: "switch-b" }));
    const second = shortestRoute([anchor(20, 10)], [anchor(80, 10)], bounds,
      [{ left: 30, top: 0, right: 70, bottom: 15 }], existing, true, "switch-b");
    expect(second).toEqual([{ x: 20, y: 10 }, { x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 10 }]);
    expect(second!.length - 2).toBe(first.length - 2);
    expect(expectClearance(routeSegments(second!), existing)).toBe(0);
  });

  it("counts overlapping bundle discounts only once", () => {
    const parallel = { from: { x: 20, y: 30 }, to: { x: 80, y: 30 }, group: "a" };
    const wall = { from: { x: 20, y: 50 }, to: { x: 80, y: 50 }, group: "b" };
    const path = shortestRoute([anchor(10, 55)], [anchor(90, 55)], bounds, [], [parallel, parallel, wall], true, "a");
    expect(path).toEqual([{ x: 10, y: 55 }, { x: 10, y: 60 }, { x: 90, y: 60 }, { x: 90, y: 55 }]);
  });

  it("discourages crossing a route from the same group more than an unrelated route", () => {
    const existing = [{ from: { x: 20, y: 50 }, to: { x: 80, y: 50 }, group: "a" }];
    const direct = [{ x: 50, y: 10 }, { x: 50, y: 90 }];
    expect(shortestRoute([anchor(50, 10)], [anchor(50, 90)], bounds, [], existing)).toEqual(direct);
    expect(shortestRoute([anchor(50, 10)], [anchor(50, 90)], bounds, [], existing, true, "b")).toEqual(direct);
    const sameGroup = shortestRoute([anchor(50, 10)], [anchor(50, 90)], bounds, [], existing, true, "a");
    expect(sameGroup).toBeDefined();
    expect(expectClearance(routeSegments(sameGroup!), existing)).toBe(0);
  });

  it("does not allow a crossing at the end of another segment", () => {
    const existing = routeSegments([{ x: 20, y: 50 }, { x: 80, y: 50 }]);
    const path = shortestRoute([anchor(20, 10)], [anchor(20, 90)], bounds, [], existing);
    expect(path).toBeDefined();
    expect(expectClearance(routeSegments(path!), existing)).toBe(0);
  });

  it("prefers fewer turns before distance", () => {
    const obstacles = [
      { left: 2.5, top: 2.5, right: 4.5, bottom: 6.5 },
      { left: 6.5, top: -0.5, right: 8.5, bottom: 1.5 },
      { left: 0.5, top: 3.5, right: 2.5, bottom: 6.5 },
      { left: 7.5, top: 5.5, right: 10.5, bottom: 8.5 }
    ];
    const path = shortestRoute([anchor(0, 5)], [anchor(10, 5)],
      { left: 0, top: 0, right: 10, bottom: 10 }, obstacles, []);
    expect(path).toEqual([{ x: 0, y: 5 }, { x: 0, y: 2.5 }, { x: 10, y: 2.5 }, { x: 10, y: 5 }]);
    const shorter = [{ x: 0, y: 5 }, { x: 0, y: 6.5 }, { x: 7.5, y: 6.5 }, { x: 7.5, y: 5 }, { x: 10, y: 5 }];
    expect(routeLength(path!)).toBeGreaterThan(routeLength(shorter));
  });

  it("can prioritize distance over turns for switch links", () => {
    const obstacles = [
      { left: 2.5, top: 2.5, right: 4.5, bottom: 6.5 },
      { left: 6.5, top: -0.5, right: 8.5, bottom: 1.5 },
      { left: 0.5, top: 3.5, right: 2.5, bottom: 6.5 },
      { left: 7.5, top: 5.5, right: 10.5, bottom: 8.5 }
    ];
    const path = shortestRoute([anchor(0, 5)], [anchor(10, 5)],
      { left: 0, top: 0, right: 10, bottom: 10 }, obstacles, [], true, undefined, "distance");
    expect(path).toBeDefined();
    expect(routeLength(path!)).toBe(13);
    expect(path!.length - 2).toBe(3);
  });

  it("uses a shorter crossing instead of a longer clear detour in distance mode", () => {
    const existing = routeSegments([{ x: 50, y: 40 }, { x: 50, y: 60 }]);
    const start = [anchor(10, 50)];
    const end = [anchor(90, 55)];
    const path = shortestRoute(start, end, bounds, [], existing, true, undefined, "distance");
    const clear = shortestRoute(start, end, bounds, [], existing, false, undefined, "distance");
    expect(path).toBeDefined();
    expect(clear).toBeDefined();
    expect(routeLength(path!)).toBe(85);
    expect(routeLength(clear!)).toBe(115);
    expect(routeSegments(path!).some((segment) => crosses(segment, existing[0]))).toBe(true);
    expect(shortestRoute(start, end, bounds, [], existing, true, undefined, "distance")).toEqual(path);
  });
});
