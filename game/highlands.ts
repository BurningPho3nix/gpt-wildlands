import type { PackedGeometry } from "./geometry.ts";
import type { Quality } from "./quality.ts";
import type { AddShape, XZ } from "./world.ts";
import type { Jobs } from "./jobs.ts";
import { pack, unpack } from "./geometry.ts";
import * as T from "three";
import { kit, mesh, V } from "./models.ts";
import { ground, finishTerrain } from "./trail.ts";

interface Tile extends XZ {
  mesh: T.Mesh;
  mask?: number;
}
interface PendingTile extends XZ {
  ready?: Promise<void>;
  geometry?: T.BufferGeometry;
}

export const radius = 5000;
export const sites: [string, number, number][] = [
  ["Base camp", 0, 0],
  ["North summit", 40, -660],
  ["Glacier pass", 710, -440],
  ["Wind ridge", -650, -300],
  ["South saddle", -230, 710],
  ["East spur", 900, 530],
  ["Meadow crag", 150, -30],
  ["Cedar grove", -440, 140],
  ["Fox hollow", 340, 140],
  ["Juniper hill", -2820, -2350],
  ["Granite crown", 3680, -4110],
  ["Fir shoulder", 3070, 2620],
  ["West divide", -4320, 4020],
];
function ridge(x: number, z: number) {
  const r = Math.max(Math.abs(x), Math.abs(z));
  const t = T.MathUtils.smoothstep(r, 150, 360);
  const ripple =
    9 * Math.sin(x * 0.043 + z * 0.019) +
    6 * Math.cos(z * 0.051 - x * 0.022) +
    3 * Math.sin(x * 0.14) * Math.sin(z * 0.09);
  const u = x + 24 * Math.sin(z * 0.015),
    v = z + 30 * Math.cos(x * 0.012);
  let y = 14 + 12 * Math.sin(x * 0.018) * Math.cos(z * 0.014);
  if (r > 1200) {
    // Folded mountain chains interspersed with lower, forested foothills.
    // Warp the ridges at two scales so contours don't form concentric rings.
    const a = u + 64 * Math.sin(0.006 * v),
      b = v + 72 * Math.cos(0.005 * u);
    const spine =
      1 - Math.abs(Math.sin(0.0029 * a + 0.0016 * b + Math.sin(0.003 * b)));
    const mass = 0.5 + 0.5 * Math.sin(0.0021 * b - 0.0014 * a);
    const knolls = (0.5 + 0.5 * Math.cos(0.013 * a) * Math.cos(0.011 * b)) ** 2;
    const h = 14 + spine ** 1.7 * (60 + 234 * mass) + knolls * 55;
    y = T.MathUtils.lerp(y, h, T.MathUtils.smoothstep(r, 1200, 1640));
  }
  for (const [, a, b, h, w] of peaks) {
    if (Math.abs(x - a) > w + 24 || Math.abs(z - b) > w / 0.88 + 30) continue;
    const d = Math.hypot(u - a, (v - b) * 0.88) / w;
    y = Math.max(y, h * Math.max(0, 1 - d) ** 1.17);
  }
  // Keep the smaller mountains below the tree line, with valleys at their feet.
  for (const [a, b] of foothills) {
    if (Math.abs(x - a) > 560 || Math.abs(z - b) > 560) continue;
    const d = Math.hypot(u - a, v - b);
    const hill = 22 + 79 * (1 - T.MathUtils.smoothstep(d, 0, 350));
    y = T.MathUtils.lerp(hill, y, T.MathUtils.smoothstep(d, 320, 530));
  }
  return (t === 1 ? 0 : ground(x, z) * (1 - t)) + (y + ripple) * t;
}
const foothills = [
  [-2820, -2350],
  [3070, 2620],
  [-2280, 1750],
  [2150, -1730],
  [-590, 3430],
  [100, -2910],
];
const peaks: [string, number, number, number, number][] = [
  ["crown", 3680, -4110, 352, 730],
  ["west divide", -4320, 4020, 318, 710],
  ["north", 40, -660, 293, 575],
  ["east", 710, -440, 244, 509],
  ["west", -650, -300, 221, 476],
  ["south", -230, 710, 262, 558],
  ["spur", 900, 530, 201, 420],
  ["ice", -720, -960, 345, 660],
  ["cone", -1000, 460, 295, 580],
  ["shelf", 480, 1060, 302, 650],
  ["needle", 920, -1050, 315, 565],
  ["divide", -240, -840, 255, 490],
];
// Cache only requested samples. Both visual levels and the collision grid
// use identical world coordinates and the same diagonal in each square.
const side = (2 * radius) / 10 + 1;
// Allocate rows on demand so workers building separate strips only cache their own area.
const heights: Float32Array[] = [];
function sample(x: number, z: number) {
  x = T.MathUtils.clamp(x, -radius, radius);
  z = T.MathUtils.clamp(z, -radius, radius);
  const row = (heights[(z + radius) / 10] ??= new Float32Array(side).fill(NaN));
  const k = (x + radius) / 10;
  if (Number.isNaN(row[k])) row[k] = ridge(x, z);
  return row[k];
}
export function elevation(x: number, z: number) {
  if (Math.max(Math.abs(x), Math.abs(z)) < 150) return ground(x, z);
  const a = Math.floor(x / 10) * 10,
    b = Math.floor(z / 10) * 10;
  const u = (x - a) / 10,
    v = (z - b) / 10;
  return u + v <= 1
    ? sample(a, b) * (1 - u - v) + sample(a + 10, b) * u + sample(a, b + 10) * v
    : sample(a + 10, b + 10) * (u + v - 1) +
        sample(a, b + 10) * (1 - u) +
        sample(a + 10, b) * (1 - v);
}

export const tileSize = 250;
const farStep = 50;
function grid(
  x0: number,
  z0: number,
  width: number,
  step: number,
  rows = width / step + 1,
) {
  const count = width / step;
  const g = new T.PlaneGeometry(width, (rows - 1) * step, count, rows - 1);
  const { position, normal } = g.attributes;
  const n = V();
  for (let i = 0; i < position.count; i++) {
    const x = x0 + (i % (count + 1)) * step,
      z = z0 + Math.floor(i / (count + 1)) * step;
    position.setXYZ(i, x, sample(x, z), z);
    n.set(
      sample(x - 10, z) - sample(x + 10, z),
      20,
      sample(x, z - 10) - sample(x, z + 10),
    ).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return finishTerrain(g);
}
export const horizonRows = (2 * radius) / farStep + 1;
export function horizonStrip(first: number, rows: number) {
  const strip = grid(
    -radius,
    -radius + first * farStep,
    2 * radius,
    farStep,
    rows,
  );
  strip.setIndex(null);
  return pack(strip);
}

export function joinHorizon(strips: PackedGeometry[]) {
  const g = new T.BufferGeometry();
  for (const [name, [, size]] of Object.entries(strips[0].attributes)) {
    const data = new Float32Array(horizonRows ** 2 * size);
    let offset = 0;
    for (const strip of strips) {
      const [array] = strip.attributes[name];
      data.set(array, offset);
      offset += array.length;
    }
    g.setAttribute(name, new T.BufferAttribute(data, size));
  }
  return g;
}

function insideCamp(x: number, z: number) {
  return x >= -150 && x < 150 && z >= -150 && z < 150;
}
function mountainIndices(x0: number, z0: number) {
  const indices = [],
    n = tileSize / 10;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (insideCamp(x0 + i * 10, z0 + j * 10)) continue;
      const k = i + j * (n + 1);
      indices.push(k, k + n + 1, k + 1, k + n + 1, k + n + 2, k + 1);
    }
  return indices;
}

export function mountainMesh(x0: number, z0: number) {
  const g = grid(x0, z0, tileSize, 10);
  g.setIndex(mountainIndices(x0, z0));
  return g;
}

// The physics worker only needs positions and indices, never UVs, normals or LOD stitching.
export function mountainShape(x: number, z: number) {
  const n = tileSize / 10 + 1;
  const vertices = new Float32Array(n * n * 3);
  for (let i = 0; i < n * n; i++) {
    const a = x + (i % n) * 10,
      b = z + Math.floor(i / n) * 10;
    vertices[i * 3] = a;
    vertices[i * 3 + 1] = sample(a, b);
    vertices[i * 3 + 2] = b;
  }
  return [vertices, new Uint32Array(mountainIndices(x, z))] as const;
}

export function tileCentre(value: number, last?: number) {
  return last !== undefined && Math.abs(value - last) < tileSize / 2 + 6
    ? last
    : Math.round(value / tileSize) * tileSize;
}

// Along the outer rim only, place intermediate vertices on the corresponding
// 50 m edge. Rapier retains the original 10 m samples well beyond walking range.
function stitch(tile: Tile, mask: number) {
  if (tile.mask === mask) return;
  tile.mask = mask;
  const p = tile.mesh.geometry.attributes.position;
  const n = tileSize / 10;
  for (const [flag, start, stride] of [
    [1, 0, 1],
    [2, n * (n + 1), 1],
    [4, 0, n + 1],
    [8, n, n + 1],
  ]) {
    for (let j = 1; j < n; j++) {
      if (j % 5 === 0) continue;
      const i = start + j * stride,
        l = i - (j % 5) * stride;
      const y =
        mask & flag
          ? T.MathUtils.lerp(p.getY(l), p.getY(l + 5 * stride), (j % 5) / 5)
          : sample(p.getX(i), p.getZ(i));
      p.setY(i, y);
    }
  }
  p.needsUpdate = true;
}

export function terrainStream(
  scene: T.Scene,
  quality: Pick<Quality, "detail" | "ultra" | "cinematic">,
  mat: T.Material,
  far?: T.BufferGeometry,
  jobs?: Jobs,
) {
  const active = new Map<string, Tile>(),
    pending = new Map<string, PendingTile>();
  const half = quality.cinematic
    ? 9
    : quality.ultra
      ? 7
      : [1, 3, 5][quality.detail];
  far ??= grid(-radius, -radius, 2 * radius, farStep);
  const stride = (2 * radius) / farStep + 1;
  const reach = quality.cinematic
    ? 2750
    : quality.ultra
      ? 2250
      : quality.detail === 2
        ? 1800
        : 1250;
  const indices = new T.BufferAttribute(
    new Uint16Array(((reach * 2) / farStep) ** 2 * 6),
    1,
  ).setUsage(T.DynamicDrawUsage);
  far.setIndex(indices);
  const horizon = new T.Mesh(far, mat);
  horizon.renderOrder = 2;
  scene.add(horizon);
  let prevX: number | undefined, prevZ: number | undefined;
  function preload(eye: XZ, ring = 0) {
    if (!jobs) return;
    const cx = tileCentre(eye.x, prevX),
      cz = tileCentre(eye.z, prevZ);
    const reach = tileSize * (half + ring);
    const batch = [];
    for (
      let z = Math.max(-radius, cz - reach);
      z < Math.min(radius, cz + reach);
      z += tileSize
    )
      for (
        let x = Math.max(-radius, cx - reach);
        x < Math.min(radius, cx + reach);
        x += tileSize
      ) {
        const key = x + "," + z;
        if (active.has(key)) continue;
        let tile = pending.get(key);
        if (!tile) {
          tile = { x, z };
          pending.set(key, tile);
          tile.ready = jobs("tile", x, z).then((data) => {
            if (tile && pending.get(key) === tile) tile.geometry = unpack(data);
          });
        }
        batch.push(tile.ready);
      }
    return Promise.all(batch);
  }
  function update(eye: XZ) {
    // A small overlap prevents rebuilding tiles repeatedly at a boundary.
    const cx = tileCentre(eye.x, prevX),
      cz = tileCentre(eye.z, prevZ);
    if (prevX === cx && prevZ === cz) return;
    prevX = cx;
    prevZ = cz;
    const minX = Math.max(-radius, cx - half * tileSize),
      maxX = Math.min(radius, cx + half * tileSize);
    const minZ = Math.max(-radius, cz - half * tileSize),
      maxZ = Math.min(radius, cz + half * tileSize);
    // Retain the four central tiles while camp can be seen. Their 10 m
    // perimeter samples are shared with the denser trail mesh.
    const wanted = new Map<string, [number, number]>();
    function include(x: number, z: number) {
      wanted.set(x + "," + z, [x, z]);
    }
    for (let z = minZ; z < maxZ; z += tileSize)
      for (let x = minX; x < maxX; x += tileSize) include(x, z);
    const campVisible =
      Math.max(Math.abs(cx), Math.abs(cz)) <= reach + tileSize;
    if (campVisible)
      for (const x of [-tileSize, 0])
        for (const z of [-tileSize, 0]) include(x, z);
    const near = (x: number, z: number) =>
      (x >= minX && x < maxX && z >= minZ && z < maxZ) ||
      (campVisible &&
        x >= -tileSize &&
        x < tileSize &&
        z >= -tileSize &&
        z < tileSize);

    for (const [key, tile] of active) {
      if (near(tile.x, tile.z)) continue;
      scene.remove(tile.mesh);
      tile.mesh.geometry.dispose();

      active.delete(key);
    }

    for (const [key, [x, z]] of wanted) {
      let tile = active.get(key);
      if (!tile) {
        const g = pending.get(key)?.geometry ?? mountainMesh(x, z);
        const mesh = new T.Mesh(g, mat);
        mesh.renderOrder = 1;
        mesh.receiveShadow = true;
        scene.add(mesh);
        tile = { x, z, mesh };
        active.set(key, tile);
      }
      stitch(
        tile,
        (z > -radius && !near(x, z - tileSize) ? 1 : 0) |
          (z + tileSize < radius && !near(x, z + tileSize) ? 2 : 0) |
          (x > -radius && !near(x - tileSize, z) ? 4 : 0) |
          (x + tileSize < radius && !near(x + tileSize, z) ? 8 : 0),
      );
    }
    if (jobs) {
      for (const [key, tile] of pending)
        if (
          active.has(key) ||
          tile.x < minX - tileSize ||
          tile.x > maxX ||
          tile.z < minZ - tileSize ||
          tile.z > maxZ
        )
          pending.delete(key);
      preload(eye, 1);
    }
    let count = 0;
    for (
      let z = Math.max(-radius, cz - reach);
      z < Math.min(radius, cz + reach);
      z += farStep
    )
      for (
        let x = Math.max(-radius, cx - reach);
        x < Math.min(radius, cx + reach);
        x += farStep
      ) {
        if (insideCamp(x, z) || near(x, z)) continue;
        const i = (x + radius) / farStep + ((z + radius) / farStep) * stride;
        const out = indices.array;
        out[count++] = i;
        out[count++] = i + stride;
        out[count++] = i + 1;
        out[count++] = i + stride;
        out[count++] = i + stride + 1;
        out[count++] = i + 1;
      }
    horizon.geometry.setDrawRange(0, count);
    indices.clearUpdateRanges();
    indices.addUpdateRange(0, count);
    indices.needsUpdate = true;
  }
  update.preload = preload;
  return update;
}

function mastGeometry(x: number, y: number, z: number) {
  return kit((b, p, _oval, l) => {
    p(0x35444e, 0, 6, 0, 0.32, 16, 0.14);
    for (let i = 0; i < 5; i++)
      p(0xd35223, 0, 2 + i * 2.7, 0, 0.33 - i * 0.03, 1.2, 0.32 - i * 0.03);
    for (const s of [-1, 1]) {
      // Each guy wire meets its own anchor on the uphill or downhill slope.
      const offset = s * 4;
      const ground = elevation(x + offset, z) - y;
      l(0x3c474c, V(0, 10, 0), V(offset, ground, 0), 0.05);
      p(0x35444e, offset, ground - 0.1, 0, 0.13, 0.48, 0.09);
      b(0xe0dbcd, s * 0.8, 11, 0, 0.32, 2.7, 0.45);
    }
    b(0x38404a, 0, 11, 0, 2, 0.21, 0.2);
    p(0xff5118, 0, 14.4, 0, 0.17, 0.7);
  });
}

export function highlands(
  scene: T.Scene,
  fixed: AddShape | null,
  quality: Pick<Quality, "detail" | "ultra" | "cinematic">,
  mat: T.Material,
  far?: T.BufferGeometry,
  jobs?: Jobs,
) {
  for (const [, x, z] of sites.slice(1, 6)) {
    const y = elevation(x, z);
    const m = mesh(
      mastGeometry(x, y, z),
      new T.MeshLambertMaterial({ vertexColors: true }),
    );
    m.position.set(x, y, z);
    scene.add(m);
    fixed?.("cylinder", [8, 0.32], [x, m.position.y + 6, z]);
  }
  return terrainStream(scene, quality, mat, far, jobs);
}
