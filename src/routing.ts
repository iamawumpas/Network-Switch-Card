export interface RoutePoint {
  x: number;
  y: number;
}

export interface RouteRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface RouteAnchor {
  point: RoutePoint;
  stub: RoutePoint[];
}

export interface RouteSegment {
  from: RoutePoint;
  to: RoutePoint;
}

// The connection stroke is 5px wide. These are centreline distances.
export const CHASSIS_CLEARANCE = 7.5;
export const ROUTE_CLEARANCE = 10;

const EPSILON = 0.0001;
type Direction = 0 | 1 | 2 | 3 | 4;
interface Cost {
  crossings: number;
  turns: number;
  length: number;
}

function distance(a: RoutePoint, b: RoutePoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function direction(a: RoutePoint, b: RoutePoint): Direction {
  if (a.x === b.x) return a.y === b.y ? 0 : b.y > a.y ? 3 : 4;
  if (a.y === b.y) return b.x > a.x ? 1 : 2;
  throw new Error("Connection routes must be orthogonal.");
}

function opposite(a: Direction, b: Direction): boolean {
  return (a === 1 && b === 2) || (a === 2 && b === 1) ||
    (a === 3 && b === 4) || (a === 4 && b === 3);
}

function turn(a: Direction, b: Direction): number {
  return a && b && a !== b ? 1 : 0;
}

function compare(a: Cost, b: Cost): number {
  return a.crossings - b.crossings || a.turns - b.turns || a.length - b.length;
}

function inside(point: RoutePoint, rect: RouteRect): boolean {
  return point.x > rect.left + EPSILON && point.x < rect.right - EPSILON &&
    point.y > rect.top + EPSILON && point.y < rect.bottom - EPSILON;
}

function intersects(a: RoutePoint, b: RoutePoint, rect: RouteRect): boolean {
  return a.y === b.y
    ? a.y > rect.top + EPSILON && a.y < rect.bottom - EPSILON &&
      Math.max(a.x, b.x) > rect.left + EPSILON && Math.min(a.x, b.x) < rect.right - EPSILON
    : a.x > rect.left + EPSILON && a.x < rect.right - EPSILON &&
      Math.max(a.y, b.y) > rect.top + EPSILON && Math.min(a.y, b.y) < rect.bottom - EPSILON;
}

function routeBounds({ from, to }: RouteSegment): RouteRect {
  return {
    left: Math.min(from.x, to.x) - ROUTE_CLEARANCE,
    top: Math.min(from.y, to.y) - ROUTE_CLEARANCE,
    right: Math.max(from.x, to.x) + ROUTE_CLEARANCE,
    bottom: Math.max(from.y, to.y) + ROUTE_CLEARANCE
  };
}

function crossing(a: RoutePoint, b: RoutePoint, segment: RouteSegment, rect: RouteRect): boolean {
  const horizontal = a.y === b.y;
  if (horizontal === (segment.from.y === segment.to.y)) return false;
  return horizontal
    ? Math.min(a.x, b.x) <= rect.left + EPSILON && Math.max(a.x, b.x) >= rect.right - EPSILON &&
      a.y >= Math.min(segment.from.y, segment.to.y) && a.y <= Math.max(segment.from.y, segment.to.y)
    : Math.min(a.y, b.y) <= rect.top + EPSILON && Math.max(a.y, b.y) >= rect.bottom - EPSILON &&
      a.x >= Math.min(segment.from.x, segment.to.x) && a.x <= Math.max(segment.from.x, segment.to.x);
}

export function routeSegments(points: RoutePoint[]): RouteSegment[] {
  return points.slice(1).flatMap((point, index) =>
    distance(points[index], point) ? [{ from: points[index], to: point }] : []);
}

export function parseRoute(path: string): RoutePoint[] {
  const tokens = path.match(/[MHV]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const points: RoutePoint[] = [];
  let x = 0;
  let y = 0;
  for (let index = 0; index < tokens.length;) {
    const command = tokens[index++];
    if (command === "M") {
      x = Number(tokens[index++]);
      y = Number(tokens[index++]);
    } else if (command === "H") {
      x = Number(tokens[index++]);
    } else if (command === "V") {
      y = Number(tokens[index++]);
    } else {
      throw new Error(`Unsupported route command: ${command}`);
    }
    points.push({ x, y });
  }
  return points;
}

export function shortestRoute(
  starts: RouteAnchor[], ends: RouteAnchor[], bounds: RouteRect, obstacles: RouteRect[], routes: RouteSegment[],
  allowCrossings = true
): RoutePoint[] | undefined {
  if (!starts.length || !ends.length) return undefined;
  const occupied = routes.map((segment) => ({ segment, rect: routeBounds(segment) }));
  const xs = new Set<number>([bounds.left, bounds.right]);
  const ys = new Set<number>([bounds.top, bounds.bottom]);
  for (const anchor of [...starts, ...ends]) {
    xs.add(anchor.point.x);
    ys.add(anchor.point.y);
  }
  for (const rect of [...obstacles, ...occupied.map(({ rect }) => rect)]) {
    xs.add(rect.left);
    xs.add(rect.right);
    ys.add(rect.top);
    ys.add(rect.bottom);
  }
  const xv = [...xs].filter((value) => value >= bounds.left && value <= bounds.right).sort((a, b) => a - b);
  const yv = [...ys].filter((value) => value >= bounds.top && value <= bounds.bottom).sort((a, b) => a - b);
  const xIndex = new Map(xv.map((value, index) => [value, index]));
  const yIndex = new Map(yv.map((value, index) => [value, index]));
  const width = xv.length;
  const key = (xi: number, yi: number, dir: Direction): number => (yi * width + xi) * 5 + dir;
  const pointFor = (id: number): RoutePoint => {
    const node = Math.floor(id / 5);
    return { x: xv[node % width], y: yv[Math.floor(node / width)] };
  };
  const edgeCrossings = (a: RoutePoint, b: RoutePoint, allowCrossings: boolean): number | undefined => {
    let count = 0;
    for (const { segment, rect } of occupied) {
      if (!intersects(a, b, rect)) continue;
      if (!allowCrossings || !crossing(a, b, segment, rect)) return undefined;
      count++;
    }
    return count;
  };
  const stubCost = (stub: RoutePoint[], allowCrossings: boolean): Cost | undefined => {
    const segments = routeSegments(stub);
    let cost: Cost = { crossings: 0, turns: 0, length: 0 };
    let previous: Direction = 0;
    for (const { from, to } of segments) {
      const dir = direction(from, to);
      if (opposite(previous, dir)) return undefined;
      const crossings = edgeCrossings(from, to, allowCrossings);
      if (crossings === undefined) return undefined;
      cost = { crossings: cost.crossings + crossings, turns: cost.turns + turn(previous, dir), length: cost.length + distance(from, to) };
      previous = dir;
    }
    return cost;
  };
  const search = (allowCrossings: boolean): RoutePoint[] | undefined => {
    const costs = new Map<number, Cost>();
    const previous = new Map<number, number>();
    const origins = new Map<number, RouteAnchor>();
    const heap: { id: number; cost: Cost }[] = [];
    const push = (item: { id: number; cost: Cost }): void => {
      heap.push(item);
      let index = heap.length - 1;
      while (index > 0) {
        const parent = Math.floor((index - 1) / 2);
        if (compare(heap[parent].cost, item.cost) <= 0) break;
        heap[index] = heap[parent];
        index = parent;
      }
      heap[index] = item;
    };
    const pop = (): { id: number; cost: Cost } => {
      const first = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        let index = 0;
        while (index * 2 + 1 < heap.length) {
          let child = index * 2 + 1;
          if (child + 1 < heap.length && compare(heap[child + 1].cost, heap[child].cost) < 0) child++;
          if (compare(heap[child].cost, last.cost) >= 0) break;
          heap[index] = heap[child];
          index = child;
        }
        heap[index] = last;
      }
      return first;
    };
    const goals = new Map<string, RouteAnchor[]>();
    for (const end of ends) {
      const id = `${end.point.x},${end.point.y}`;
      goals.set(id, [...(goals.get(id) ?? []), end]);
    }
    for (const start of starts) {
      const xi = xIndex.get(start.point.x);
      const yi = yIndex.get(start.point.y);
      const cost = stubCost(start.stub, allowCrossings);
      if (xi === undefined || yi === undefined || !cost || occupied.some(({ rect }) => inside(start.point, rect))) continue;
      const last = routeSegments(start.stub).at(-1);
      const dir = last ? direction(last.from, last.to) : 0;
      const id = key(xi, yi, dir);
      if (!costs.has(id) || compare(cost, costs.get(id)!) < 0) {
        costs.set(id, cost);
        origins.set(id, start);
        push({ id, cost });
      }
    }
    let best: { id: number; cost: Cost; end: RouteAnchor } | undefined;
    while (heap.length) {
      const current = pop();
      if (compare(current.cost, costs.get(current.id)!) !== 0) continue;
      if (best && compare(current.cost, best.cost) > 0) break;
      const dir = current.id % 5 as Direction;
      const node = Math.floor(current.id / 5);
      const xi = node % width;
      const yi = Math.floor(node / width);
      const point = pointFor(current.id);
      for (const end of goals.get(`${point.x},${point.y}`) ?? []) {
        const endCost = stubCost(end.stub, allowCrossings);
        if (!endCost) continue;
        const last = routeSegments(end.stub).at(-1);
        const endDirection = last ? direction(last.to, last.from) : 0;
        if (opposite(dir, endDirection)) continue;
        const cost = {
          crossings: current.cost.crossings + endCost.crossings,
          turns: current.cost.turns + endCost.turns + turn(dir, endDirection),
          length: current.cost.length + endCost.length
        };
        if (!best || compare(cost, best.cost) < 0) best = { id: current.id, cost, end };
      }
      for (const [dx, dy, nextDirection] of [[-1, 0, 2], [1, 0, 1], [0, -1, 4], [0, 1, 3]] as const) {
        if (opposite(dir, nextDirection)) continue;
        let nx = xi + dx;
        let ny = yi + dy;
        while (nx >= 0 && nx < xv.length && ny >= 0 && ny < yv.length) {
          const next = { x: xv[nx], y: yv[ny] };
          if (obstacles.some((rect) => intersects(point, next, rect))) break;
          if (occupied.some(({ rect }) => inside(next, rect))) {
            if (!allowCrossings) break;
            nx += dx;
            ny += dy;
            continue;
          }
          const crossings = edgeCrossings(point, next, allowCrossings);
          if (crossings === undefined) break;
          const id = key(nx, ny, nextDirection);
          const cost = {
            crossings: current.cost.crossings + crossings,
            turns: current.cost.turns + turn(dir, nextDirection),
            length: current.cost.length + distance(point, next)
          };
          if (!costs.has(id) || compare(cost, costs.get(id)!) < 0) {
            costs.set(id, cost);
            previous.set(id, current.id);
            origins.set(id, origins.get(current.id)!);
            push({ id, cost });
          }
          break;
        }
      }
    }
    if (!best) return undefined;
    const middle: RoutePoint[] = [];
    let id = best.id;
    while (previous.has(id)) {
      middle.push(pointFor(id));
      id = previous.get(id)!;
    }
    middle.push(pointFor(id));
    middle.reverse();
    const points = [...origins.get(best.id)!.stub, ...middle.slice(1), ...best.end.stub.slice(0, -1).reverse()];
    return points.filter((point, index) => index === 0 || distance(points[index - 1], point) > 0)
      .filter((point, index, list) => index === 0 || index === list.length - 1 ||
        !(direction(list[index - 1], point) === direction(point, list[index + 1])));
  };
  return search(false) ?? (allowCrossings ? search(true) : undefined);
}
