import type { AddShape, Triple } from "./world.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as T from "three";
import { pack, unpack } from "./geometry.ts";
import { elevation } from "./highlands.ts";
import { kit, mesh } from "./models.ts";

// Weathered granite columns. The collision surface is the same triangulated
// face as the render, including its tapered crown and fractured edges.
export function column(
  width: number,
  height: number,
  depth: number,
  seed: number,
  distant = false,
) {
  const pos: number[] = [],
    uv: number[] = [],
    color: number[] = [];
  const segments = distant ? 8 : 24;
  const rows = distant ? 2 : Math.ceil((height + 4) * 2);
  function point(i: number, j: number) {
    const t = j / rows,
      a = ((i % segments) / segments) * Math.PI * 2;
    const px = Math.sin(a),
      pz = Math.cos(a);

    const taper = 1 + 0.24 * (1 - t) - 0.09 * t ** 5;
    const split =
      0.1 * Math.sin(a * 7 + seed) + 0.08 * Math.sin(a * 3 + seed + t * 2);
    const fold = 0.035 * Math.sin(a * 5 + j * 0.94 + seed);
    const radial = taper * (1 + split + fold);
    const x = px * width * 0.5 * radial;
    const z = pz * depth * 0.5 * radial;
    const y =
      height -
      (height + 4) * (1 - t) +
      0.32 * Math.sin(a * 3 + seed) * t ** 3 +
      0.31 * px +
      0.08 * Math.sin((i % segments) * 2.7 + j * 0.4 + seed);
    return [
      x,
      y,
      z,
      (i / segments) * Math.round((Math.PI * (width + depth)) / 8),
    ];
  }
  function triangle(a: number[], b: number[], c: number[], top = false) {
    for (const p of [a, b, c]) {
      const [x, y, z] = p;
      pos.push(x, y, z);
      uv.push(top ? x / 3.5 : p[3], (top ? z : y) / 3.5);
      const vein = Math.sin(y * 4 + x * 0.4 + seed);
      const value = top
        ? 1.13
        : 0.77 +
          0.09 * vein +
          0.06 * Math.sin(y * 17 + z) +
          0.11 * Math.cos(x * 3 + seed);
      color.push(value * 0.89, value * 1.03, value * 1.16);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < rows; j++) {
      const a = point(i, j),
        b = point(i + 1, j),
        c = point(i, j + 1),
        d = point(i + 1, j + 1);
      triangle(a, b, c);
      triangle(c, b, d);
    }
    triangle(point(i, rows), point(i + 1, rows), [0, height, 0], true);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}

// Keep the climbing mesh fixed. Mix neighbouring face normals at shared
// edges and darken low ledges where runoff leaves stains.
export function weatherGranite(g: T.BufferGeometry, seed: number) {
  const { position: p, normal: n, color, uv } = g.attributes;
  const shared = new Map<string, T.Vector3>(),
    normals = [],
    v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const key = x + "," + y + "," + z;
    if (!shared.has(key)) shared.set(key, new T.Vector3());
    normals.push(shared.get(key)!.add(v.fromBufferAttribute(n, i)));
    const seam =
      0.5 + 0.5 * Math.sin(5.5 * y + 1.6 * x + Math.sin(z * 1.6) + seed);
    const stain = T.MathUtils.smoothstep(
      y + 0.45 * Math.sin(3 * x + seed),
      -0.4,
      1.8,
    );
    const c = color.getY(i) * (0.71 + 0.4 * stain) * (1 - 0.27 * seam ** 7);
    color.setXYZ(i, c, c * (1.64 - 0.12 * stain), c * (1.33 + 0.94 * stain));
    uv.setXY(i, uv.getX(i) + Math.sin(seed), uv.getY(i) + Math.cos(seed));
  }
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i).lerp(normals[i].normalize(), 0.58).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

export const cragSites: Triple[] = [
  [150, -30, 4],
  [40, -674, 6],
  [-650, -314, 5],
  [710, -454, 7],
];

export function cragGeometry([x, z, h]: Triple, detailed: boolean) {
  const slabs: { geometry: ReturnType<typeof pack>; position: Triple }[] = [],
    far: T.BufferGeometry[] = [];
  function slab(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const g = column(w, h, d, x + z);
    const coarse = column(w, h, d, x + z, true);
    // Blend the normals at alpine ledges even on Potato so snow settles
    // across the shelf instead of outlining individual triangles.
    if (detailed || y > 128) {
      weatherGranite(g, x + z);
      weatherGranite(coarse, x + z);
    }
    slabs.push({ geometry: pack(g), position: [x, y, z] });
    far.push(coarse.translate(x, y, z));
  }
  const y = elevation(x, z);
  slab(x, y, z - 4, 7, h, 6);
  slab(x - 2.95, y, z - 3, 2.1, h * 0.86, 3.8);
  slab(x + 3.45, y, z - 3.1, 2.36, h * 0.45, 3.14);
  slab(x - 4.8, y, z - 5, 4, h * 0.58, 5);
  slab(x + 4.5, y, z - 6, 4, h + 1.6, 5.4);
  slab(x + 1.2, y, z - 9, 8, h + 4.3, 5);
  slab(x - 4.7, y, z - 10, 5, h + 2.6, 6);
  slab(x - 0.7, y, z - 14, 6, h + 7, 6);
  for (const side of [-1, 1]) {
    const flank = side * (6 + Math.sin(z));
    slab(x + flank, y, z - 12, 3.5, h * (1.3 + Math.sin(x + side) * 0.72), 4);
    slab(x + flank * 1.22, y, z - 6, 3, h * 0.37, 4);
  }

  return { x, z, slabs, silhouette: pack(mergeGeometries(far)) };
}

export function crags(
  scene: T.Scene,
  fixed: AddShape | null,
  textures: { granite: T.Material; metal: T.Material; low?: boolean },
  cliffs: ReturnType<typeof cragGeometry>[],
) {
  for (const { x, z, slabs, silhouette: coarse } of cliffs) {
    const near = new T.Group();
    for (const { geometry, position } of slabs) {
      const g = unpack(geometry);
      const rock = mesh(g, textures.granite);
      rock.position.set(...position);
      near.add(rock);
      fixed?.("trimesh", [g.attributes.position.array], position, "rock");
    }
    const y = elevation(x, z);
    const lod = new T.LOD();
    const centre = new T.Vector3(x, y, z - 8);
    near.position.copy(centre).negate();
    const silhouette = mesh(unpack(coarse), textures.granite);
    silhouette.position.copy(near.position);
    lod.position.copy(centre);
    lod.addLevel(near, 0);
    lod.addLevel(silhouette, textures.low ? 48 : 125, 0.12);
    scene.add(lod);
  }
  // An open section in the front rail gives access to the observation deck.
  const ladder = mesh(
    kit((b, p) => {
      for (const s of [-1, 1]) {
        p(0x444847, s * 0.42, 2.52, 0, 0.048, 5.12);
        p(0xf1a337, s * 0.42, 5.45, 0, 0.05, 0.79);
      }
      for (let i = 1; i <= 16; i++)
        b(i % 4 ? 0x979595 : 0xf9aa33, 0, 0.31 * i, 0, 0.88, 0.048, 0.12);
    }),
    textures.metal,
  );
  ladder.position.set(-9.3, 0, -11.86);
  scene.add(ladder);
  fixed?.("cuboid", [0.47, 2.5, 0.1], [-9.3, 2.5, -11.86], "metal");
}
