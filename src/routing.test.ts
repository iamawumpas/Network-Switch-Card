import { describe, expect, it } from "vitest";
import { routeCost, routeSegments, shortestRoute, type RouteAnchor } from "./routing";

const anchor = (x: number, y: number): RouteAnchor => ({ point: { x, y }, stub: [{ x, y }] });
const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
const obstacle = { left: 40, top: 20, right: 60, bottom: 80 };

describe("connection routing", () => {
  it("finds the shortest orthogonal route around a chassis", () => {
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [obstacle], []);
    expect(path).toBeDefined();
    expect(routeCost(path!, [])).toBe(156);
    expect(path![0]).toEqual({ x: 10, y: 50 });
    expect(path!.at(-1)).toEqual({ x: 90, y: 50 });
    expect(path!.some((point) => point.y === 20 || point.y === 80)).toBe(true);
  });

  it("prefers an equally short clear corridor over an existing connection", () => {
    const existing = routeSegments([{ x: 10, y: 20 }, { x: 90, y: 20 }]);
    const path = shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds, [obstacle], existing);
    expect(path).toBeDefined();
    expect(path!.some((point) => point.y === 80)).toBe(true);
    expect(routeCost(path!, existing)).toBe(156);
  });

  it("returns no route when chassis block the available area", () => {
    expect(shortestRoute([anchor(10, 50)], [anchor(90, 50)], bounds,
      [{ left: 40, top: -1, right: 60, bottom: 101 }], [])).toBeUndefined();
  });

  it("scores crossings and close overlaps consistently when segments are split", () => {
    const existing = routeSegments([{ x: 10, y: 20 }, { x: 90, y: 20 }, { x: 90, y: 80 }]);
    const whole = [{ x: 20, y: 15 }, { x: 95, y: 15 }, { x: 95, y: 50 }, { x: 80, y: 50 }];
    const split = [
      { x: 20, y: 15 }, { x: 60, y: 15 }, { x: 95, y: 15 },
      { x: 95, y: 20 }, { x: 95, y: 50 }, { x: 90, y: 50 }, { x: 80, y: 50 }
    ];
    expect(routeCost(split, existing)).toBe(routeCost(whole, existing));
    expect(routeCost([{ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 50 }], [])).toBe(40);
  });
});
