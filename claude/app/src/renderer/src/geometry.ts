import type { Point, Region } from "../../shared/types";

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Ramer–Douglas–Peucker: drop points closer than `epsilon` to the simplified line. */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points.slice();
  let maxD = 0;
  let index = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i++) {
    const d = distToSegment(points[i], points[0], points[last]);
    if (d > maxD) {
      maxD = d;
      index = i;
    }
  }
  if (maxD <= epsilon) return [points[0], points[last]];
  const left = simplify(points.slice(0, index + 1), epsilon);
  const right = simplify(points.slice(index), epsilon);
  return left.slice(0, -1).concat(right);
}

/** Simplify a closed freehand outline (the lasso): split at the farthest point so both halves keep detail. */
export function simplifyClosed(points: Point[], epsilon: number): Point[] {
  if (points.length < 4) return points.slice();
  let far = 0;
  for (let i = 1; i < points.length; i++) if (dist(points[0], points[i]) > dist(points[0], points[far])) far = i;
  const a = simplify(points.slice(0, far + 1), epsilon);
  const b = simplify(points.slice(far).concat([points[0]]), epsilon);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function area(poly: Point[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
  return Math.abs(s / 2);
}

/** The region under the cursor; when several overlap, the smallest one (small deep structures sit on big ones). */
export function regionAt(p: Point, regions: Region[]): Region | null {
  const hits = regions.filter((r) => r.points.length >= 3 && pointInPolygon(p, r.points));
  if (hits.length === 0) return null;
  return hits.reduce((best, r) => (area(r.points) < area(best.points) ? r : best));
}

export function nearestVertex(p: Point, poly: Point[], maxDist: number): number | null {
  let best: number | null = null;
  let bestD = maxDist;
  poly.forEach((v, i) => {
    const d = dist(p, v);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export function midpoints(poly: Point[]): Point[] {
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
}

export function boundingBox(points: Point[]): Region["boundingBox"] {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { height: Math.max(...ys) - top, width: Math.max(...xs) - left, left, top };
}

export function clampPoint(p: Point, width: number, height: number): Point {
  return { x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) };
}
