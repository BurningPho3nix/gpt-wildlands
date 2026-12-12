import type { Quality } from "./quality.ts";
import { species, type Species } from "./species.ts";
import { compactMaterial } from "./compact.ts";
import * as T from "three";
import { V } from "./models.ts";

export type Prop =
  | "sci-fi-supply-crate"
  | "hiking-backpack"
  | "metal-camping-lantern"
  | "dome-camping-tent";
export type ModelName = Species | Prop | "mossy-boulder";
export interface Model {
  geometry: T.BufferGeometry;
  material: T.Material;
  distant: T.BufferGeometry | null;
}
export type Kit = Record<Species | Prop, Model> & { "mossy-boulder"?: Model };

export function unpack(buffer: ArrayBufferLike) {
  const count = new Uint32Array(buffer, 0, 1)[0];
  const data = new T.InterleavedBuffer(
    new Float32Array(buffer, 4, count * 8),
    8,
  );
  const geometry = new T.BufferGeometry();
  for (const [name, size, offset] of [
    ["position", 3, 0],
    ["normal", 3, 3],
    ["uv", 2, 6],
  ] as const)
    geometry.setAttribute(
      name,
      new T.InterleavedBufferAttribute(data, size, offset),
    );
  geometry.setIndex(
    new T.BufferAttribute(new Uint16Array(buffer, 4 + count * 32), 1),
  );
  geometry.computeBoundingBox();
  return geometry;
}
const models: Record<ModelName, [number] | [number, number, number]> = {
  ...(Object.fromEntries(
    Object.keys(species).map((name) => [name, [1.6]]),
  ) as Record<Species, [number]>),
  sheep: [1.62],
  "mossy-boulder": [1.96, 1.58, 1.56],

  "sci-fi-supply-crate": [1.03, 0.86, 0.93],
  "hiking-backpack": [0.84],
  "metal-camping-lantern": [0.42],
  "dome-camping-tent": [1.88],
};
export function prepare(name: ModelName, buffer: ArrayBufferLike) {
  const size = models[name];
  const g = unpack(buffer);
  if (name in species) g.rotateY(Math.PI / 2);
  g.center();
  const extent = g.boundingBox!.getSize(V());
  if (size.length === 1) {
    const scale = size[0] / extent.y;
    g.scale(scale, scale, scale);
    g.translate(0, size[0] / 2, 0);
  } else
    g.scale(
      ...V(...size)
        .divide(extent)
        .toArray(),
    );
  return g;
}
export async function loadKit(detail: Quality["detail"]) {
  const files = import.meta.glob<string>("../assets/kit/*", {
    query: "?url",
    import: "default",
    eager: true,
  });
  const loader = new T.TextureLoader();
  const kit = {} as Kit;
  await Promise.all(
    (Object.keys(models) as ModelName[]).map(async (name) => {
      // The highest preset builds fractured granite from the crag material.
      if (detail === 2 && name === "mossy-boulder") return;
      const path = "../assets/kit/" + name;
      const [buffer, map, normal, distant] = await Promise.all([
        fetch(files[path + detail + ".bin"]).then((r) => r.arrayBuffer()),
        loader.loadAsync(files[path + (detail ? "" : "-small") + ".jpg"]),
        detail === 2 ? loader.loadAsync(files[path + "-normal.jpg"]) : null,
        detail && name in species
          ? fetch(files[path + "0.bin"]).then((r) => r.arrayBuffer())
          : null,
      ]);
      map.colorSpace = T.SRGBColorSpace;
      map.flipY = false;
      if (normal) normal.flipY = false;
      const material = detail
        ? new T.MeshStandardMaterial({
            map,
            normalMap: normal,
            normalScale: new T.Vector2(0.72, 0.72),
            roughness: 0.82,
          })
        : name in species
          ? new T.MeshLambertMaterial({ map })
          : compactMaterial({ map, textured: true });
      const g = prepare(name, buffer);
      kit[name] = {
        geometry: g,
        material,
        distant: distant ? prepare(name, distant) : null,
      };
    }),
  );
  return kit;
}
