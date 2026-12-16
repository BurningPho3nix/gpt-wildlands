import type { Placement } from "./world.ts";
import type { Model } from "./kit.ts";
import { mainLayer } from "./visibility.ts";
import * as T from "three";
import { elevation } from "./highlands.ts";
import { streamedCells } from "./spatial.ts";
import { trail } from "./trail.ts";

type MeadowJobs = (
  name: "meadow",
  x: number,
  z: number,
  level: 0 | 1 | 2,
) => Promise<Float32Array[]>;

// Clip a rough stone against several oblique fracture planes. Radial
// displacement keeps coincident vertices together across the UV seam.
export function boulder(seed: number, detail = 5) {
  const geo = new T.IcosahedronGeometry(1, detail);
  const { position: p, uv } = geo.attributes;
  const colors = [],
    v = new T.Vector3();
  const planes = [];
  for (let i = 0; i < 7; i++) {
    const a = seed + i * 2.4;
    planes.push(
      new T.Vector3(
        Math.cos(a),
        Math.sin(i * 3.7 + seed) * 0.52,
        Math.sin(a),
      ).normalize(),
    );
  }
  planes.push(
    new T.Vector3(0.26 * Math.sin(seed), 1, 0.21 * Math.cos(seed)).normalize(),
  );
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const { x, y, z } = v;
    let r = 1;
    for (const [j, n] of planes.entries()) {
      const projection = n.dot(v);
      if (projection > 0)
        r = Math.min(r, (0.76 + 0.08 * Math.cos(seed + j * 1.7)) / projection);
    }
    const vein = Math.sin(6 * x + 4 * z + seed) * Math.sin(7 * y - 3 * x);
    const scatter = Math.sin(19 * x + seed) * Math.cos(23 * y - 4 * z);
    r += 0.056 * vein + 0.029 * scatter;
    p.setXYZ(i, x * r * 1.08, y * r * 0.94, z * r * 0.96);
    uv.setXY(i, uv.getX(i) * 2 + 0.14 * seed, uv.getY(i) + 0.08 * seed);
    const light =
      (0.83 + 0.8 * T.MathUtils.smoothstep(y, -0.55, 0.65)) *
      (1 + 0.11 * scatter + 0.09 * vein);
    const moss = T.MathUtils.smoothstep(
      y + vein * 0.45 + scatter * 0.28,
      0.36,
      0.95,
    );
    colors.push(
      light * (1.02 - 0.33 * moss),
      light * (1.72 + 0.16 * moss),
      light * (2.56 - 1.52 * moss),
    );
  }
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  // Round the ridges while keeping visible facets on the exposed faces.
  const n = geo.attributes.normal,
    face = new T.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(p, i).normalize().multiplyScalar(0.7);
    v.add(face.fromBufferAttribute(n, i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

// The same rock footprints as the physics world, with weathered edges,
// subtle variations in mineral colour and smaller chips at the foot.
export function outcrops(
  parent: T.Object3D,
  rocks: [...Placement, number?][],
  material: T.Material,
  detail: number,
) {
  const pose = new T.Object3D();
  const groups = Array.from(
    { length: 3 },
    (_, i) =>
      new T.InstancedMesh(
        boulder(i * 2.1 + 1, detail),
        material,
        Math.ceil(rocks.length / 3),
      ),
  );
  const chips = new T.InstancedMesh(
    boulder(5, detail > 3 ? 1 : 0),
    material,
    rocks.length * 4,
  );
  for (const m of [...groups, chips]) {
    m.count = 0;
    m.receiveShadow = m.castShadow = true;
    parent.add(m);
  }
  rocks.forEach(([x, z, s, a, y = 0.19], i) => {
    const mesh = groups[i % 3];
    pose.position.set(x, elevation(x, z) + s * y, z);
    pose.rotation.set(Math.sin(x) * 0.17, a, 0.2 * Math.cos(z));
    pose.scale.set(s, s * (1 + 0.1 * Math.sin(i)), s);
    pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, pose.matrix);
    mesh.setColorAt(
      mesh.count++,
      new T.Color().setScalar(1.1 + 0.2 * Math.sin(a + z)),
    );
    for (let j = 0; j < 4; j++) {
      const angle = a + j * 1.47;
      const u = x + Math.sin(angle) * s * (0.87 + 0.09 * j),
        v = z + Math.cos(angle) * s * (0.87 + 0.09 * j);
      const size = s * (0.09 + 0.055 * j);
      pose.position.set(u, elevation(u, v) + size * 0.11, v);
      pose.rotation.set(j, angle, a);
      pose.scale.set(size, 0.7 * size, size * 1.12);
      pose.updateMatrix();
      chips.setMatrixAt(chips.count++, pose.matrix);
    }
  });
}

// Split close blades into base, knee and tip. The cheaper outer ring shares
// the same roots, so the meadow stays in place as the player walks through it.
export function meadowTuft(near: boolean) {
  const pos = [],
    colors = [],
    normals = [],
    indices = [];
  for (let i = 0; i < (near ? 12 : 7); i++) {
    const a = i * 2.4,
      dx = Math.sin(a),
      dz = Math.cos(a);
    const height = 0.135 + 0.2 * (1 + Math.sin(5.1 * i + 1)) * 0.5;
    const spread = 0.028 + 0.015 * i;
    const width = near ? 0.009 : 0.016;
    const start = pos.length / 3;
    const straw = i % 5 === 1;
    const rows = near ? [0, 0.56, 1] : [0, 1];
    for (const t of rows) {
      const offset = spread * (0.91 + t * t * 1.14);
      for (const side of t === 1 ? [0] : [-1, 1]) {
        pos.push(
          dx * offset + side * dz * width,
          0.01 + t * height - (t === 0 ? 0.092 : 0),
          dz * offset - side * dx * width,
        );
        normals.push(dx * 0.48, 0.875, dz * 0.48);
        const value = 0.135 + 0.865 * t;
        colors.push(
          value * (straw ? 0.56 : 0.2),
          value * (straw ? 0.44 : 0.33),
          value * (straw ? 0.115 : 0.048),
        );
      }
    }
    if (near)
      indices.push(
        start,
        start + 1,
        start + 2,
        start + 2,
        start + 1,
        start + 3,
        start + 2,
        start + 3,
        start + 4,
      );
    else indices.push(start, start + 1, start + 2);
  }
  const geo = new T.BufferGeometry();
  for (const [key, values] of [
    ["position", pos],
    ["color", colors],
    ["normal", normals],
  ] as const)
    geo.setAttribute(key, new T.Float32BufferAttribute(values, 3));
  geo.setIndex(indices);
  return geo;
}

// Shared by the worker and renderer so geometry, buffers and fade distances agree.
// Keep the streaming radius four metres beyond the fade for cell changes.
const meadows = {
  1: { density: 440, near: 8, fade: 15, end: 23, capacity: [1800, 7200, 96] },
  2: {
    density: 1200,
    near: 14,
    fade: 27,
    end: 42,
    capacity: [11000, 44000, 240],
  },
} as const;

export function meadowCell(
  x: number,
  z: number,
  rand: () => number,
  level: 1 | 2 = 2,
) {
  const points: [...Placement, number, boolean][] = [];
  // Extra clumps in the sheltered clearing. Skip the grass pass entirely
  // on snow tiles, whose heights interpolate between four grid samples.
  const clearing = 1 - T.MathUtils.smoothstep(Math.hypot(x + 5, z + 10), 8, 24);
  const snow =
    Math.max(Math.abs(x), Math.abs(z)) > 160 &&
    Math.min(
      elevation(x, z),
      elevation(x + 10, z),
      elevation(x, z + 10),
      elevation(x + 10, z + 10),
    ) >= 149;
  const count = snow
    ? 3
    : Math.round(meadows[level].density * (1 + 0.8 * clearing));
  for (let i = 0; i < count; i++) {
    const a = x + rand() * 10,
      b = z + rand() * 10;
    const h = elevation(a, b);
    const camp = Math.max(Math.abs(a), Math.abs(b)) < 150;
    const path = camp ? Math.abs(a - trail(b)) : 8;
    if (
      path < 1.6 ||
      (camp && Math.abs(a - 5.9) < 1.5 && Math.abs(b + 12) < 1.5)
    )
      continue;
    if (i < 3) {
      points.push([a, b, 0.09 + rand() * 0.19, rand() * 6.28, h, true]);
      continue;
    }
    if (h >= 149) continue;
    const tuft =
      0.5 +
      0.24 * Math.sin(a * 0.51 + b * 0.32) +
      0.16 * Math.sin(b * 1.73 - a * 0.85) +
      0.1 * Math.cos(a * 2.62 + b * 0.92);
    const growth =
      (1 - T.MathUtils.smoothstep(h, 108, 149)) *
      T.MathUtils.smoothstep(path, 1.58, 2.4);
    if (rand() > (0.38 + 0.62 * tuft) * growth) continue;
    points.push([
      a,
      b,
      (0.41 + rand() * 0.6) * (0.62 + tuft * 0.8),
      rand() * 6.28,
      h,
      false,
    ]);
  }
  return points;
}

export function meadow(
  scene: T.Scene,
  granite: T.Material,
  jobs: MeadowJobs,
  level: 1 | 2,
  refresh?: () => void,
) {
  const { capacity, fade, end } = meadows[level];
  const grass = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  const breeze = { value: 0 };
  grass.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = breeze;
    // Use the blade's upward-facing normal on both sides for transmitted light.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal *= faceDirection;",
    );
    shader.vertexShader =
      "uniform float breeze;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      vec2 root=instanceMatrix[3].xz;
      float tip=max(position.y,0.);
      float wind=sin(dot(root,vec2(.65,.39))+breeze*1.6)+.4*sin(root.x*3.1+breeze*2.3);
      transformed.xz+=vec2(.19,.084)*wind*tip*tip;
      float edge = smoothstep(${fade}.,${end}.,distance(root,cameraPosition.xz));
      transformed *= 1.-edge;
      transformed.y -= .16*edge;
    `,
      );
  };
  function group(
    geometry: T.BufferGeometry,
    material: T.Material,
    capacity: number,
  ) {
    const m = new T.InstancedMesh(geometry, material, capacity);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.layers.set(mainLayer);
    scene.add(m);
    return m;
  }
  const near = group(meadowTuft(true), grass, capacity[0]);
  const far = group(meadowTuft(false), grass, capacity[1]);
  const stones = group(boulder(3, level), granite, capacity[2]);
  near.userData.patchSize = far.userData.patchSize = 10;
  const batches = [near, far, stones];
  const update = streamCover(batches, level, jobs, refresh);
  return (eye: T.Vector3Like, time: number) => {
    breeze.value = time;
    return update(eye);
  };
}

function streamCover(
  batches: T.InstancedMesh[],
  level: 0 | 1 | 2,
  jobs: MeadowJobs,
  refresh?: () => void,
) {
  const step = level ? 4 : 6;
  let last = "",
    sequence = 0;
  for (const mesh of batches) mesh.count = 0;
  return (eye: T.Vector3Like) => {
    const x = Math.round(eye.x / step) * step,
      z = Math.round(eye.z / step) * step;
    const key = x + "," + z;
    if (last === key) return;
    last = key;
    const request = ++sequence;
    if (
      level === 0 &&
      (Math.max(Math.abs(x), Math.abs(z)) <= 145 || eye.y >= 175)
    ) {
      for (const mesh of batches) mesh.count = 0;
      return;
    }
    return jobs("meadow", x, z, level).then((arrays) => {
      if (request !== sequence) return;
      batches.forEach((m, i) => {
        const matrices = arrays[i];
        m.count = matrices.length / 16;
        m.instanceMatrix.array.set(matrices);
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, matrices.length);
        m.instanceMatrix.needsUpdate = true;
      });
      refresh?.();
    });
  };
}

const sparseDensity = 38;
export function mountainCover(
  scene: T.Scene,
  grass: T.BufferGeometry,
  paint: T.Material,
  rock: Pick<Model, "geometry" | "material">,
  jobs: MeadowJobs,
  refresh?: () => void,
) {
  const cover = new T.InstancedMesh(grass, paint, sparseDensity * 36);
  // Reuse the boulder texture and geometry for small stones.
  const pebbles = new T.InstancedMesh(rock.geometry, rock.material, 36);
  cover.userData.patchSize = 10;
  const batches = [cover, pebbles];
  for (const m of batches) {
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.layers.set(mainLayer);
    scene.add(m);
  }

  return streamCover(batches, 0, jobs, refresh);
}

function sparsePatches(count: number) {
  return streamedCells([], 10, (x: number, z: number, rand) => {
    const points: [...Placement, number, boolean][] = [];
    for (let i = 0; i < count; i++) {
      const a = x + rand() * 10,
        b = z + rand() * 10;
      if (Math.max(Math.abs(a), Math.abs(b)) < 175) continue;
      const h = elevation(a, b);
      const stone = i === 0;
      if (
        h > 136 ||
        (!stone && Math.sin(a * 0.84) + Math.cos(b * 0.75) < -0.54)
      )
        continue;
      points.push([
        a,
        b,
        stone ? 0.12 + rand() * 0.23 : 0.38 + rand() * 0.82,
        rand() * 6.28,
        h,
        stone,
      ]);
    }
    return points;
  });
}

const patches = [
  sparsePatches(sparseDensity),
  streamedCells([], 10, (x, z, rand) => meadowCell(x, z, rand, 1), 60),
  streamedCells([], 10, meadowCell, 60),
];
export function meadowMatrices(x: number, z: number, level: 0 | 1 | 2) {
  const cover = level === 0 ? null : meadows[level];
  const capacity = cover?.capacity ?? [sparseDensity * 36, 36];
  const batches = capacity.map((n) => new Float32Array(n * 16));
  const counts = capacity.map(() => 0);
  const reach = cover ? cover.end + 4 : 14;
  const pose = new T.Object3D();
  for (const [a, b, size, angle, h, stone] of patches[level].nearby(
    x,
    z,
    reach,
  )) {
    const d = (a - x) ** 2 + (b - z) ** 2;
    if (cover && !stone && d > cover.fade ** 2 && angle > 3.1) continue;
    const i = stone
      ? batches.length - 1
      : cover && d >= cover.near ** 2
        ? 1
        : 0;
    if (counts[i] === batches[i].length) continue;
    pose.position.set(a, h, b);
    pose.rotation.y = angle;
    pose.scale.setScalar(size);
    pose.updateMatrix();
    pose.matrix.toArray(batches[i], counts[i]);
    counts[i] += 16;
  }
  return batches.map((a, i) => a.subarray(0, counts[i]));
}
