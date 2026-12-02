import * as THREE from 'three';

export interface Point2D {
  x: number;
  y: number;
}

export type CellId = 'A' | 'B' | 'C' | 'D' | 'E';

export interface CellVertices {
  id: CellId;
  points: Point2D[];
}

interface DriftSeed {
  phaseX: number;
  phaseY: number;
  periodX: number;
  periodY: number;
}

const DRIFT_SEEDS: Record<string, DriftSeed> = {
  tAB: { phaseX: 0.4, phaseY: 0.0, periodX: 14.2, periodY: 12.0 },
  tBC: { phaseX: 2.1, phaseY: 0.0, periodX: 17.6, periodY: 13.0 },
  tCE: { phaseX: 4.3, phaseY: 0.0, periodX: 11.8, periodY: 15.0 },
  bAD: { phaseX: 1.7, phaseY: 0.0, periodX: 16.4, periodY: 14.0 },
  bDE: { phaseX: 3.5, phaseY: 0.0, periodX: 13.1, periodY: 16.0 },
  J0: { phaseX: 0.9, phaseY: 2.8, periodX: 15.5, periodY: 18.4 },
  J1: { phaseX: 3.2, phaseY: 0.6, periodX: 12.7, periodY: 14.9 },
  J2: { phaseX: 5.1, phaseY: 4.0, periodX: 19.2, periodY: 11.4 },
};

function driftPoint(
  key: keyof typeof DRIFT_SEEDS,
  baseX: number,
  baseY: number,
  timeSec: number,
  isEdgeX: boolean,
  isJunction: boolean,
  pointerNorm: Point2D | null,
  reducedMotion: boolean
): Point2D {
  let x = baseX;
  let y = baseY;

  if (!reducedMotion) {
    const seed = DRIFT_SEEDS[key];
    if (isEdgeX || isJunction) {
      x += Math.sin((timeSec * Math.PI * 2) / seed.periodX + seed.phaseX) * 0.03;
    }
    if (isJunction) {
      y += Math.sin((timeSec * Math.PI * 2) / seed.periodY + seed.phaseY) * 0.05;
    }
  }

  if (pointerNorm && !reducedMotion) {
    const dx = x - pointerNorm.x;
    const dy = y - pointerNorm.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-4 && dist < 0.6) {
      const falloff = 1 - dist / 0.6;
      const push = 0.05 * falloff * falloff;
      const ux = dx / dist;
      const uy = dy / dist;
      if (isEdgeX || isJunction) {
        x += ux * push;
      }
      if (isJunction) {
        y += uy * push;
      }
    }
  }

  if (isEdgeX) {
    x = THREE.MathUtils.clamp(x, 0.08, 0.92);
  }
  if (isJunction) {
    x = THREE.MathUtils.clamp(x, 0.14, 0.88);
    y = THREE.MathUtils.clamp(y, 0.16, 0.86);
  }

  return { x, y };
}

/**
 * Computes the 5 live cut polygons in panel-normalized coordinates (0..1, x right, y down).
 * On portrait viewports, transposes (x, y) -> (y, x) so hero cell A sits across the top.
 */
export function computeLiveCutCells(
  timeSec: number,
  pointerNorm: Point2D | null,
  isPortrait: boolean,
  reducedMotion: boolean
): CellVertices[] {
  const unTransposedPointer =
    pointerNorm && isPortrait
      ? { x: pointerNorm.y, y: pointerNorm.x }
      : pointerNorm;

  const tAB = driftPoint('tAB', 0.22, 0, timeSec, true, false, unTransposedPointer, reducedMotion);
  const tBC = driftPoint('tBC', 0.515, 0, timeSec, true, false, unTransposedPointer, reducedMotion);
  const tCE = driftPoint('tCE', 0.84, 0, timeSec, true, false, unTransposedPointer, reducedMotion);
  const bAD = driftPoint('bAD', 0.34, 1, timeSec, true, false, unTransposedPointer, reducedMotion);
  const bDE = driftPoint('bDE', 0.865, 1, timeSec, true, false, unTransposedPointer, reducedMotion);

  const J0 = driftPoint('J0', 0.385, 0.72, timeSec, false, true, unTransposedPointer, reducedMotion);
  const J1 = driftPoint('J1', 0.48, 0.62, timeSec, false, true, unTransposedPointer, reducedMotion);
  const J2 = driftPoint('J2', 0.716, 0.49, timeSec, false, true, unTransposedPointer, reducedMotion);

  const TL: Point2D = { x: 0, y: 0 };
  const TR: Point2D = { x: 1, y: 0 };
  const BR: Point2D = { x: 1, y: 1 };
  const BL: Point2D = { x: 0, y: 1 };

  const raw: CellVertices[] = [
    { id: 'A', points: [TL, tAB, J0, bAD, BL] },
    { id: 'B', points: [tAB, tBC, J1, J0] },
    { id: 'C', points: [tBC, tCE, J2, J1] },
    { id: 'D', points: [J0, J1, J2, bDE, bAD] },
    { id: 'E', points: [tCE, TR, BR, bDE, J2] },
  ];

  if (!isPortrait) {
    return raw;
  }

  // Transpose pattern so hero cell A sits cleanly on top on portrait screens
  return raw.map((cell) => ({
    id: cell.id,
    points: cell.points.map((p) => ({ x: p.y, y: p.x })).reverse(),
  }));
}

function signedArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Ensures CCW orientation in world XY (Y up), then insets every edge inward
 * by `insetAmount` using adjacent line intersections.
 */
export function insetPolygonCCW(pts: Point2D[], insetAmount: number): Point2D[] {
  const ordered = signedArea(pts) < 0 ? [...pts].reverse() : [...pts];
  const n = ordered.length;
  if (n < 3) return ordered;

  const lines: Array<{ p: Point2D; d: Point2D }> = [];
  for (let i = 0; i < n; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    const dx = ex / len;
    const dy = ey / len;
    // Left-hand inward normal for CCW polygon: (-dy, dx)
    lines.push({
      p: { x: a.x - dy * insetAmount, y: a.y + dx * insetAmount },
      d: { x: dx, y: dy },
    });
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const cross = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
    if (Math.abs(cross) < 1e-5) {
      out.push(l2.p);
      continue;
    }
    const rx = l2.p.x - l1.p.x;
    const ry = l2.p.y - l1.p.y;
    const t = (rx * l2.d.y - ry * l2.d.x) / cross;
    out.push({
      x: l1.p.x + l1.d.x * t,
      y: l1.p.y + l1.d.y * t,
    });
  }

  return out;
}

/**
 * Creates a rounded THREE.Shape from CCW 2D points using quadratic corner fillets.
 */
export function createRoundedShape(pts: Point2D[], cornerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const n = pts.length;
  if (n < 3) return shape;

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y) || 1;
    const len2 = Math.hypot(v2x, v2y) || 1;
    const r = Math.min(cornerRadius, len1 * 0.42, len2 * 0.42);

    const pStart = {
      x: curr.x + (v1x / len1) * r,
      y: curr.y + (v1y / len1) * r,
    };
    const pEnd = {
      x: curr.x + (v2x / len2) * r,
      y: curr.y + (v2y / len2) * r,
    };

    if (i === 0) {
      shape.moveTo(pStart.x, pStart.y);
    } else {
      shape.lineTo(pStart.x, pStart.y);
    }
    shape.quadraticCurveTo(curr.x, curr.y, pEnd.x, pEnd.y);
  }

  shape.closePath();
  return shape;
}

/**
 * Builds a ShapeGeometry matching the top face of a cell, with UVs mapped
 * directly to its original panel position (0..1) so lifted/flying shards carry
 * their exact slice of Preetham's portrait and typography.
 */
export function createPanelMappedTopGeometry(
  shape: THREE.Shape,
  panelW: number,
  panelH: number
): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(shape, 10);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = (x + panelW * 0.5) / panelW;
    uvs[i * 2 + 1] = (y + panelH * 0.5) / panelH;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Builds a ShapeGeometry with 0..1 UVs across a centered rectangle (for the nav slab).
 */
export function createRectMappedTopGeometry(
  shape: THREE.Shape,
  rectW: number,
  rectH: number
): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(shape, 10);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = (x + rectW * 0.5) / rectW;
    uvs[i * 2 + 1] = (y + rectH * 0.5) / rectH;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Solves the 2D projective homography mapping (0,0), (w,0), (w,h), (0,h) to
 * four 2D screen-space points, returning a CSS `matrix3d(...)` string.
 */
export function computeHomographyMatrix3d(
  w: number,
  h: number,
  dst: [Point2D, Point2D, Point2D, Point2D]
): string {
  const src: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }
    if (maxVal < 1e-10) {
      return 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)';
    }
    [A[col], A[maxRow]] = [A[maxRow], A[col]];
    [b[col], b[maxRow]] = [b[maxRow], b[col]];

    const pivot = A[col][col];
    for (let k = col; k < n; k++) A[col][k] /= pivot;
    b[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let k = col; k < n; k++) A[row][k] -= factor * A[col][k];
      b[row] -= factor * b[col];
    }
  }

  const [h0, h1, h2, h3, h4, h5, h6, h7] = b;
  const f = (v: number) => (Math.abs(v) < 1e-8 ? 0 : Number(v.toFixed(6)));
  // Column-major 4x4 CSS matrix3d
  return `matrix3d(${f(h0)},${f(h3)},0,${f(h6)},${f(h1)},${f(h4)},0,${f(h7)},0,0,1,0,${f(h2)},${f(h5)},0,1)`;
}
