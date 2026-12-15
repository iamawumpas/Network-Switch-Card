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

const BEND_COST = 8;
const CROSSING_COST = 500;
const ROUTE_GAP = 12;

function distance(a: RoutePoint, b: RoutePoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function segmentCost(a: RoutePoint, b: RoutePoint, routes: RouteSegment[]): number {
  let cost = distance(a, b);
  const horizontal = a.y === b.y;
  for (const route of routes) {
    const otherHorizontal = route.from.y === route.to.y;
    if (horizontal === otherHorizontal) {
      const separation = horizontal ? Math.abs(a.y - route.from.y) : Math.abs(a.x - route.from.x);
      const overlap = horizontal
        ? Math.min(Math.max(a.x, b.x), Math.max(route.from.x, route.to.x)) - Math.max(Math.min(a.x, b.x), Math.min(route.from.x, route.to.x))
        : Math.min(Math.max(a.y, b.y), Math.max(route.from.y, route.to.y)) - Math.max(Math.min(a.y, b.y), Math.min(route.from.y, route.to.y));
      if (separation < ROUTE_GAP - 0.001 && overlap > 0) cost += overlap * 10;
    } else {
      const h1 = horizontal ? a : route.from;
      const h2 = horizontal ? b : route.to;
      const v1 = horizontal ? route.from : a;
      const v2 = horizontal ? route.to : b;
      if (v1.x > Math.min(h1.x, h2.x) && v1.x <= Math.max(h1.x, h2.x) &&
          h1.y > Math.min(v1.y, v2.y) && h1.y <= Math.max(v1.y, v2.y)) cost += CROSSING_COST;
    }
  }
  return cost;
}

function blocked(a: RoutePoint, b: RoutePoint, obstacles: RouteRect[]): boolean {
  return obstacles.some((rect) => a.y === b.y
    ? a.y > rect.top && a.y < rect.bottom && Math.max(a.x, b.x) > rect.left && Math.min(a.x, b.x) < rect.right
    : a.x > rect.left && a.x < rect.right && Math.max(a.y, b.y) > rect.top && Math.min(a.y, b.y) < rect.bottom);
}

function stubCost(stub: RoutePoint[], routes: RouteSegment[]): number {
  const segments = routeSegments(stub);
  return segments.reduce((cost, segment, index) => cost + segmentCost(segment.from, segment.to, routes) +
    (index > 0 && (segments[index - 1].from.x === segments[index - 1].to.x) !==
      (segment.from.x === segment.to.x) ? BEND_COST : 0), 0);
}

export function routeSegments(points: RoutePoint[]): RouteSegment[] {
  return points.slice(1).flatMap((point, index) =>
    distance(points[index], point) ? [{ from: points[index], to: point }] : []);
}

export function routeCost(points: RoutePoint[], routes: RouteSegment[]): number {
  return stubCost(points, routes);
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
  starts: RouteAnchor[], ends: RouteAnchor[], bounds: RouteRect, obstacles: RouteRect[], routes: RouteSegment[]
): RoutePoint[] | undefined {
  if (!starts.length || !ends.length) return undefined;
  const xs = new Set<number>([bounds.left, bounds.right]);
  const ys = new Set<number>([bounds.top, bounds.bottom]);
  for (const anchor of [...starts, ...ends]) {
    xs.add(anchor.point.x);
    ys.add(anchor.point.y);
  }
  for (const rect of obstacles) {
    xs.add(rect.left);
    xs.add(rect.right);
    ys.add(rect.top);
    ys.add(rect.bottom);
  }
  for (const { from, to } of routes) {
    for (const point of [from, to]) {
      xs.add(point.x - ROUTE_GAP);
      xs.add(point.x + ROUTE_GAP);
      ys.add(point.y - ROUTE_GAP);
      ys.add(point.y + ROUTE_GAP);
    }
  }
  const xv = [...xs].filter((value) => value >= bounds.left && value <= bounds.right).sort((a, b) => a - b);
  const yv = [...ys].filter((value) => value >= bounds.top && value <= bounds.bottom).sort((a, b) => a - b);
  const xIndex = new Map(xv.map((value, index) => [value, index]));
  const yIndex = new Map(yv.map((value, index) => [value, index]));
  const width = xv.length;
  const key = (xi: number, yi: number, direction: number): number => (yi * width + xi) * 3 + direction;
  const pointFor = (id: number): RoutePoint => {
    const node = Math.floor(id / 3);
    return { x: xv[node % width], y: yv[Math.floor(node / width)] };
  };
  const costs = new Map<number, number>();
  const previous = new Map<number, number>();
  const origins = new Map<number, RouteAnchor>();
  const heap: { id: number; cost: number }[] = [];
  const push = (item: { id: number; cost: number }): void => {
    heap.push(item);
    let index = heap.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (heap[parent].cost <= item.cost) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = item;
  };
  const pop = (): { id: number; cost: number } => {
    const first = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let index = 0;
      while (index * 2 + 1 < heap.length) {
        let child = index * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
        if (heap[child].cost >= last.cost) break;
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
    if (xi === undefined || yi === undefined) continue;
    const segments = routeSegments(start.stub);
    const last = segments.at(-1);
    const direction = last ? (last.from.y === last.to.y ? 1 : 2) : 0;
    const id = key(xi, yi, direction);
    const cost = stubCost(start.stub, routes);
    if (cost < (costs.get(id) ?? Infinity)) {
      costs.set(id, cost);
      origins.set(id, start);
      push({ id, cost });
    }
  }
  let best: { id: number; cost: number; end: RouteAnchor } | undefined;
  while (heap.length) {
    const current = pop();
    if (current.cost !== costs.get(current.id)) continue;
    if (best && current.cost >= best.cost) break;
    const direction = current.id % 3;
    const node = Math.floor(current.id / 3);
    const xi = node % width;
    const yi = Math.floor(node / width);
    const point = pointFor(current.id);
    for (const end of goals.get(`${point.x},${point.y}`) ?? []) {
      const segments = routeSegments(end.stub);
      const last = segments.at(-1);
      const endDirection = last ? (last.from.y === last.to.y ? 1 : 2) : 0;
      const cost = current.cost + stubCost(end.stub, routes) +
        (direction && endDirection && direction !== endDirection ? BEND_COST : 0);
      if (!best || cost < best.cost) best = { id: current.id, cost, end };
    }
    for (const [nx, ny, nextDirection] of [[xi - 1, yi, 1], [xi + 1, yi, 1], [xi, yi - 1, 2], [xi, yi + 1, 2]]) {
      if (nx < 0 || nx >= xv.length || ny < 0 || ny >= yv.length) continue;
      const next = { x: xv[nx], y: yv[ny] };
      if (blocked(point, next, obstacles)) continue;
      const id = key(nx, ny, nextDirection);
      const cost = current.cost + segmentCost(point, next, routes) + (direction && direction !== nextDirection ? BEND_COST : 0);
      if (cost < (costs.get(id) ?? Infinity)) {
        costs.set(id, cost);
        previous.set(id, current.id);
        origins.set(id, origins.get(current.id)!);
        push({ id, cost });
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
      !((list[index - 1].x === point.x && point.x === list[index + 1].x &&
          (point.y - list[index - 1].y) * (list[index + 1].y - point.y) >= 0) ||
        (list[index - 1].y === point.y && point.y === list[index + 1].y &&
          (point.x - list[index - 1].x) * (list[index + 1].x - point.x) >= 0)));
}
