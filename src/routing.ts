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
  group?: string;
}

// The connection stroke is 5px wide. These are centreline distances.
export const CHASSIS_CLEARANCE = 7.5;
export const ROUTE_CLEARANCE = 10;
export const TURN_PENALTY = 60;
export const CROSSING_PENALTY = 120;
export const SAME_GROUP_CROSSING_PENALTY = 3 * CROSSING_PENALTY;
export const BUNDLE_DISCOUNT = 0.25;

const EPSILON = 0.0001;
type Direction = 0 | 1 | 2 | 3 | 4;
interface Cost {
  weighted: number;
  length: number;
  turns: number;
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
      a.y > Math.min(segment.from.y, segment.to.y) + EPSILON && a.y < Math.max(segment.from.y, segment.to.y) - EPSILON
    : Math.min(a.y, b.y) <= rect.top + EPSILON && Math.max(a.y, b.y) >= rect.bottom - EPSILON &&
      a.x > Math.min(segment.from.x, segment.to.x) + EPSILON && a.x < Math.max(segment.from.x, segment.to.x) - EPSILON;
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
  allowCrossings: boolean | ((segment: RouteSegment) => boolean) = true,
  group?: string, objective: "weighted" | "distance" = "weighted"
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
  if (group !== undefined) {
    for (const { from, to, group: routeGroup } of routes) {
      if (routeGroup !== group) continue;
      xs.add(from.x);
      xs.add(to.x);
      ys.add(from.y);
      ys.add(to.y);
    }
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
  const edgeCost = (a: RoutePoint, b: RoutePoint): number | undefined => {
    let cost = distance(a, b);
    const horizontal = a.y === b.y;
    const intervals: [number, number][] = [];
    for (const { segment, rect } of occupied) {
      const sameGroup = group !== undefined && segment.group !== undefined && segment.group === group;
      if (intersects(a, b, rect)) {
        if (!(typeof allowCrossings === "function" ? allowCrossings(segment) : allowCrossings) ||
            !crossing(a, b, segment, rect)) return undefined;
        cost += sameGroup ? SAME_GROUP_CROSSING_PENALTY : CROSSING_PENALTY;
      }
      if (!sameGroup || horizontal !== (segment.from.y === segment.to.y)) continue;
      const separation = horizontal ? Math.abs(a.y - segment.from.y) : Math.abs(a.x - segment.from.x);
      if (Math.abs(separation - ROUTE_CLEARANCE) > EPSILON) continue;
      const start = horizontal ? Math.max(Math.min(a.x, b.x), Math.min(segment.from.x, segment.to.x))
        : Math.max(Math.min(a.y, b.y), Math.min(segment.from.y, segment.to.y));
      const end = horizontal ? Math.min(Math.max(a.x, b.x), Math.max(segment.from.x, segment.to.x))
        : Math.min(Math.max(a.y, b.y), Math.max(segment.from.y, segment.to.y));
      if (end > start) intervals.push([start, end]);
    }
    intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let end = -Infinity;
    for (const [start, nextEnd] of intervals) {
      cost -= Math.max(0, nextEnd - Math.max(start, end)) * BUNDLE_DISCOUNT;
      end = Math.max(end, nextEnd);
    }
    return cost;
  };
  const compareCost = (a: Cost, b: Cost): number => objective === "distance"
    ? a.length - b.length || a.turns - b.turns || a.weighted - b.weighted
    : a.weighted - b.weighted;
  const addCost = (cost: Cost, edge: number, length: number, turns: number): Cost => ({
    weighted: cost.weighted + edge + TURN_PENALTY * turns,
    length: cost.length + length,
    turns: cost.turns + turns
  });
  const stubCost = (stub: RoutePoint[]): Cost | undefined => {
    const segments = routeSegments(stub);
    let cost: Cost = { weighted: 0, length: 0, turns: 0 };
    let previous: Direction = 0;
    for (const { from, to } of segments) {
      const dir = direction(from, to);
      if (opposite(previous, dir)) return undefined;
      const edge = edgeCost(from, to);
      if (edge === undefined) return undefined;
      cost = addCost(cost, edge, distance(from, to), turn(previous, dir));
      previous = dir;
    }
    return cost;
  };
  const search = (): RoutePoint[] | undefined => {
    const costs = new Map<number, Cost>();
    const previous = new Map<number, number>();
    const origins = new Map<number, RouteAnchor>();
    const heap: { id: number; cost: Cost; order: number }[] = [];
    let nextOrder = 0;
    const compare = (a: typeof heap[number], b: typeof heap[number]): number =>
      compareCost(a.cost, b.cost) || a.order - b.order;
    const push = (id: number, cost: Cost): void => {
      const item = { id, cost, order: nextOrder++ };
      heap.push(item);
      let index = heap.length - 1;
      while (index > 0) {
        const parent = Math.floor((index - 1) / 2);
        if (compare(heap[parent], item) <= 0) break;
        heap[index] = heap[parent];
        index = parent;
      }
      heap[index] = item;
    };
    const pop = (): typeof heap[number] => {
      const first = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        let index = 0;
        while (index * 2 + 1 < heap.length) {
          let child = index * 2 + 1;
          if (child + 1 < heap.length && compare(heap[child + 1], heap[child]) < 0) child++;
          if (compare(heap[child], last) >= 0) break;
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
      const cost = stubCost(start.stub);
      if (xi === undefined || yi === undefined || cost === undefined || occupied.some(({ rect }) => inside(start.point, rect))) continue;
      const last = routeSegments(start.stub).at(-1);
      const dir = last ? direction(last.from, last.to) : 0;
      const id = key(xi, yi, dir);
      if (!costs.has(id) || compareCost(cost, costs.get(id)!) < 0) {
        costs.set(id, cost);
        origins.set(id, start);
        push(id, cost);
      }
    }
    let best: { id: number; cost: Cost; end: RouteAnchor } | undefined;
    while (heap.length) {
      const current = pop();
      if (current.cost !== costs.get(current.id)!) continue;
      if (best && compareCost(current.cost, best.cost) > 0) break;
      const dir = current.id % 5 as Direction;
      const node = Math.floor(current.id / 5);
      const xi = node % width;
      const yi = Math.floor(node / width);
      const point = pointFor(current.id);
      for (const end of goals.get(`${point.x},${point.y}`) ?? []) {
        const endCost = stubCost(end.stub);
        if (endCost === undefined) continue;
        const last = routeSegments(end.stub).at(-1);
        const endDirection = last ? direction(last.to, last.from) : 0;
        if (opposite(dir, endDirection)) continue;
        const cost = {
          weighted: current.cost.weighted + endCost.weighted + TURN_PENALTY * turn(dir, endDirection),
          length: current.cost.length + endCost.length,
          turns: current.cost.turns + endCost.turns + turn(dir, endDirection)
        };
        if (!best || compareCost(cost, best.cost) < 0) best = { id: current.id, cost, end };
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
          const edge = edgeCost(point, next);
          if (edge === undefined) break;
          const id = key(nx, ny, nextDirection);
          const cost = addCost(current.cost, edge, distance(point, next), turn(dir, nextDirection));
          if (!costs.has(id) || compareCost(cost, costs.get(id)!) < 0) {
            costs.set(id, cost);
            previous.set(id, current.id);
            origins.set(id, origins.get(current.id)!);
            push(id, cost);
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
  return search();
}
