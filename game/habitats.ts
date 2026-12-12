import type { Species } from "./species.ts";
import type { Placement, XZ } from "./world.ts";
import { streamedCells } from "./spatial.ts";
import { elevation, radius, sites } from "./highlands.ts";
import { species } from "./species.ts";

export interface Resident extends XZ {
  name: Species;
  scale: number;
  heading: number;
  id: number;
  seed: number;
  home?: XZ;
}
export type LocalResident = Resident & { home: XZ };
type PopulationPoint = [number, number, Resident];

// Use the woodland mask from tree placement so clearings and forest boundaries
// continue across streaming cells.
export function woodland(x: number, z: number) {
  return Math.sin(x * 0.025) + Math.cos(z * 0.034) >= -0.44;
}
export function resident(x: number, z: number, roll: number) {
  const h = elevation(x, z);
  if (h > 159) return roll < 0.78 ? "arctic-hare" : "goat";
  if (h > 87) return roll < 0.58 ? "goat" : "sheep";
  if (woodland(x, z)) {
    if (x < 0 && h < 50 && roll < 0.38) return "bull-moose";
    if (roll > 0.72) return "red-fox";
  }
  return roll < 0.8 ? "white-tailed-deer-buck" : "sheep";
}

export function population() {
  let seed = 783;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const residents: Resident[] = [];
  function add(
    name: Species,
    x: number,
    z: number,
    scale = species[name].scale * (0.86 + 0.2 * rand()),
    heading = rand() * Math.PI * 2,
  ) {
    residents.push({
      name,
      x,
      z,
      scale,
      heading,
      id: residents.length,
      seed: 1 + Math.floor(rand() * 2147483645),
    });
  }
  add("sheep", 3.4, -9, 0.9, 0);
  add("goat", -3.4, -16, 0.72, Math.PI);
  add("sheep", 6, 6, 0.83, 1.3);
  // Start small groups on the accessible side of each trailhead.
  sites.slice(1, 9).forEach(([, x, z], i) => {
    if (i < 5) {
      const yaw = Math.atan2(x, z);
      for (const side of [-1, 1]) {
        const d = side === 1 ? 6 : 9;
        add(
          "arctic-hare",
          x - d * Math.sin(yaw) + side * 2 * Math.cos(yaw),
          z + 4 - d * Math.cos(yaw) - side * 2 * Math.sin(yaw),
          side === 1 ? 0.36 : 0.31,
          yaw + side * 2.7,
        );
      }
      add("goat", x + 19, z + 14);
    } else if (i === 5) {
      add("white-tailed-deer-buck", x - 4, z + 1, undefined, 3.2);
      add("sheep", x + 9, z + 3);
    } else {
      add(i === 6 ? "bull-moose" : "red-fox", x - 3, z - 3, undefined, 0.15);
      add("white-tailed-deer-buck", x + 6, z - 11);
    }
  });
  // Jittered groups, with a persistent identity independent of camera or preset.
  for (let i = -1200; i < 1200; i += 100)
    for (let j = -1200; j < 1200; j += 100) {
      const x = i + 23 + rand() * 54,
        z = j + 23 + rand() * 54;
      if (sites.some(([, a, b]) => Math.hypot(x - a, z - b) < 54)) continue;
      const name = resident(x, z, rand());
      add(name, x, z);
      if (name !== "red-fox" && name !== "bull-moose" && rand() < 0.49)
        add(name, x + rand() * 12 - 6, z + 5 + rand() * 7);
    }
  for (const [, x, z] of sites.slice(9)) {
    const high = elevation(x, z) > 159;
    add(high ? "arctic-hare" : "goat", x + 3, z - 3);
    add(high ? "goat" : "white-tailed-deer-buck", x - 7, z - 7);
  }
  return residents;
}

// Native 100 m cells outside the original valley. Leave paths through the
// trees, with denser stands along the slopes of the lower mountains.
export function treeCell(x: number, z: number, rand: () => number) {
  const trees: Placement[] = [];
  if (!outlying(x, z)) return trees;
  for (let i = 0; i < 36; i++) {
    const a = x + rand() * 100,
      b = z + rand() * 100;
    const h = elevation(a, b);
    if (h > 125 || (!woodland(a, b) && rand() > 0.14)) continue;
    if (
      sites.slice(9).some(([, u, v]) => (a - u) ** 2 + (b - v) ** 2 < 11 ** 2)
    )
      continue;
    if (trees.some(([u, v]) => (a - u) ** 2 + (b - v) ** 2 < 10)) continue;
    trees.push([
      a,
      b,
      (0.8 + rand() * 1.25) * (h > 106 ? 0.76 : 1),
      rand() * 6.28,
    ]);
  }
  return trees;
}
function outlying(x: number, z: number) {
  return (
    x >= -radius &&
    z >= -radius &&
    x < radius &&
    z < radius &&
    (x < -1200 || z < -1200 || x >= 1200 || z >= 1200)
  );
}
export function localPopulation() {
  const initial = population();
  const visited = new Map<string, PopulationPoint[]>();
  const points: PopulationPoint[] = initial.map((a) => [a.x, a.z, a]);
  const index = streamedCells(
    points,
    100,
    (x: number, z: number, rand: () => number) => {
      if (!outlying(x, z)) return [];
      const key = x + "," + z;
      if (visited.has(key)) return visited.get(key)!;
      const list: PopulationPoint[] = [];
      function add(a: number, b: number) {
        const name = resident(a, b, rand());
        list.push([
          a,
          b,
          {
            name,
            x: a,
            z: b,
            id: initial.length + 2 * visited.size + list.length,
            heading: rand() * Math.PI * 2,
            scale: species[name].scale * (0.86 + 0.2 * rand()),
            seed: 1 + Math.floor(rand() * 2147483645),
          },
        ]);
      }
      const a = x + 27 + rand() * 46,
        b = z + 27 + rand() * 46;
      add(a, b);
      if (rand() < 0.38) add(a - 5, b + 7);
      visited.set(key, list);
      return list;
    },
  );
  return function* nearby(visitor: XZ) {
    for (const [x, z, a] of index.nearby(visitor.x, visitor.z, 210)) {
      a.home ??= { x, z };
      yield a as LocalResident;
    }
  };
}
