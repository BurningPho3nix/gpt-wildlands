import type { MeshDocument } from "./glb.ts";
import fs from "node:fs";
import { MeshoptSimplifier as simplifier } from "meshoptimizer";
await simplifier.ready;

// Grab3D's rigged hiker. Keep the original joint indices, skin weights,
// textures, skeleton and animation clips. Only reduce the render mesh.
const file = fs.readFileSync(process.argv[2]);
const end = 20 + file.readUInt32LE(12);
const json = file.subarray(20, end).toString();
for (const [level, budget] of [7800, 18400, 38000].entries()) {
  const doc: MeshDocument = JSON.parse(json);
  const views: Buffer[] = doc.bufferViews.map(({ byteOffset, byteLength }) =>
    file.subarray(end + 8 + byteOffset, end + 8 + byteOffset + byteLength),
  );
  if (
    doc.bufferViews[3].byteStride !== 52 ||
    doc.accessors[5].componentType !== 5125
  )
    throw Error("Unexpected hiker vertex layout");
  const vertices = new Float32Array(Uint8Array.from(views[3]).buffer);
  const indices = new Uint32Array(Uint8Array.from(views[4]).buffer);
  // Protect silhouettes that occupy much of the first-person view,
  // especially knuckles and wrists, without increasing the triangle budget.
  const attrs = new Float32Array((vertices.length / 13) * 5);
  for (let i = 0; i < attrs.length / 5; i++) {
    const offset = i * 13;
    const hand =
      Math.abs(vertices[offset]) > 0.425 && vertices[offset + 1] < 1.1;
    attrs.set(vertices.subarray(offset + 6, offset + 8), i * 5);
    for (let n = 0; n < 3; n++)
      attrs[i * 5 + 2 + n] = vertices[offset + 3 + n] * (hand ? 3 : 1);
  }
  const [raw] = simplifier.simplifyWithAttributes(
    indices,
    vertices,
    13,
    attrs,
    5,
    [0.09, 0.09, 0.009, 0.009, 0.009],
    null,
    budget * 3,
    0.08,
    ["Prune"],
  );
  const [remap, count] = simplifier.compactMesh(raw);
  const compact = Buffer.alloc(count * 52);
  remap.forEach((v, i) => {
    if (v < count) views[3].copy(compact, 52 * v, 52 * i, 52 * i + 52);
  });
  views[3] = compact;
  views[4] = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  for (let i = 0; i < 5; i++) doc.accessors[i].count = count;
  doc.accessors[5].count = raw.length;
  doc.nodes.at(-1)!.extras.triangles = raw.length / 3;
  console.log(level, raw.length / 3, count);
  let length = 0;
  views.forEach((v, i) => {
    doc.bufferViews[i].byteLength = v.length;
    doc.bufferViews[i].byteOffset = length;
    length += (v.length + 3) & ~3;
  });
  doc.buffers[0].byteLength = length;
  const text = Buffer.from(JSON.stringify(doc));
  const size = (text.length + 3) & ~3;
  const out = Buffer.alloc(28 + size + length);
  file.copy(out, 0, 0, 20);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(size, 12);
  out.fill(32, 20, 20 + size);
  text.copy(out, 20);
  out.writeUInt32LE(length, 20 + size);
  out.writeUInt32LE(0x004e4942, 24 + size);
  views.forEach((v, i) =>
    v.copy(out, 28 + size + doc.bufferViews[i].byteOffset),
  );
  fs.writeFileSync("assets/hiker" + level + ".glb", out);
}
