import type { MeshDocument } from "./glb.ts";
import { rebake } from "./rebake.ts";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { MeshoptSimplifier as simplify } from "meshoptimizer";
await simplify.ready;
// Mint CC0 single-mesh GLBs. See README for the download slugs.
const budgets = {
  "arctic-hare": [1800, 6800, 20000],
  "red-fox": [2300, 8000, 20000],
  "bull-moose": [2800, 9200, 20000],
  "white-tailed-deer-buck": [2600, 9000, 20000],
  goat: [2800, 9200, 20000],
  sheep: [2800, 9200, 20000],
  // The highest preset uses procedural granite instead.
  "mossy-boulder": [230, 740],
  "sci-fi-supply-crate": [480, 2400, 9200],
  "dome-camping-tent": [610, 2400, 8300],
  "metal-camping-lantern": [400, 2000, 8400],
  "hiking-backpack": [530, 2600, 9100],
};
const compactProps = new Set([
  "sci-fi-supply-crate",
  "hiking-backpack",
  "metal-camping-lantern",
  "dome-camping-tent",
]);
fs.mkdirSync("assets/kit", { recursive: true });
for (const [name, targets] of Object.entries(budgets)) {
  if (process.argv[3] && !name.startsWith(process.argv[3])) continue;
  const file = fs.readFileSync(process.argv[2] + "/" + name + ".glb");
  const end = file.readUInt32LE(12) + 20,
    doc: MeshDocument = JSON.parse(file.subarray(20, end).toString());
  function view(i: number) {
    const { byteOffset = 0, byteLength } = doc.bufferViews[i];
    return file.subarray(
      end + 8 + byteOffset,
      end + 8 + byteOffset + byteLength,
    );
  }
  const [pos, norm, uv] = [0, 1, 2].map(
    (i) => new Float32Array(Uint8Array.from(view(i)).buffer),
  );
  const indices = new Uint32Array(Uint8Array.from(view(3)).buffer);
  if (doc.accessors[3].componentType !== 5125 || doc.meshes.length !== 1)
    throw Error(name);
  const base = "assets/kit/" + name;
  for (const [index, suffix, size] of [
    [4, "", 1024],
    [4, "-small", 512],
    [6, "-normal", 1024],
  ] as const) {
    if (
      process.env.GEOMETRY_ONLY ||
      (suffix === "-normal" && targets.length < 3) ||
      (suffix === "-small" && compactProps.has(name))
    )
      continue;
    const target = base + suffix + ".jpg";
    fs.writeFileSync(target, view(index));
    execFileSync("magick", [
      target,
      "-resize",
      size + "x",
      "-quality",
      "92",
      target,
    ]);
  }
  for (const [level, budget] of targets.entries()) {
    const bake = level === 0 && compactProps.has(name);
    let raw =
      budget * 3 >= indices.length
        ? indices.slice()
        : simplify.simplifyWithAttributes(
            indices,
            pos,
            3,
            uv,
            2,
            [0.13, 0.13],
            null,
            budget * 3,
            0.12,
            bake ? ["Permissive", "Prune"] : ["Prune"],
          )[0];
    const [remap, count] = simplify.compactMesh(raw);
    let data = new Float32Array(count * 8);
    for (let i = 0; i < remap.length; i++) {
      const j = remap[i] * 8;
      if (j >= data.length) continue;
      data.set(pos.subarray(i * 3, i * 3 + 3), j);
      data.set(norm.subarray(i * 3, i * 3 + 3), j + 3);
      data.set(uv.subarray(i * 2, i * 2 + 2), j + 6);
    }
    if (bake) [data, raw] = await rebake(pos, uv, indices, raw, data, base);
    fs.writeFileSync(
      base + level + ".bin",
      Buffer.concat([
        Buffer.from(new Uint32Array([data.length / 8]).buffer),
        Buffer.from(data.buffer),
        Buffer.from(new Uint16Array(raw).buffer),
      ]),
    );
    console.log(name, level, data.length / 8, raw.length / 3);
  }
}
