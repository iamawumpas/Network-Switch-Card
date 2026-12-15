import { describe, expect, it } from "vitest";
import { routeSegments, shortestRoute, type RouteAnchor, type RoutePoint } from "./routing";

const anchor = (x: number, y: number): RouteAnchor => ({ point: { x, y }, stub: [{ x, y }] });
const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
const obstacle = { left: 40, top: 20, right: 60, bottom: 80 };
const routeLength = (points: RoutePoint[]): number => routeSegments(points).reduce((sum, { from, to }) =>
  sum + Math.abs(from.x - to.x) + Math.abs(from.y - to.y), 0);

describe("connection routing", () => {
  it("finds the shortest orthogonal route around a chassis", () => {
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [obstacle], []);
    expect(path).toBeDefined();
    expect(routeLength(path!)).toBe(140);
    expect(path![0]).toEqual({ x: 10, y: 50 });
    expect(path!.at(-1)).toEqual({ x: 90, y: 50 });
    expect(path!.some((point) => point.y === 20 || point.y === 80)).toBe(true);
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
});
