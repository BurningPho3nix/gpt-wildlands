import { execFileSync } from "node:child_process";
import createXAtlas from "xatlas-wasm";
import { MeshBVH } from "three-mesh-bvh";
import { BufferGeometry, BufferAttribute, Triangle, Vector3 } from "three";

// These props have thousands of disconnected UV islands. Rebuilding the
// atlas lets us simplify across seams without sampling unrelated texels.
export async function rebake(
  pos: Float32Array,
  uv: Float32Array,
  indices: Uint32Array,
  low: Uint32Array,
  data: Float32Array,
  base: string,
) {
  const source = new BufferGeometry();
  source.setAttribute("position", new BufferAttribute(pos, 3));
  source.setAttribute("uv", new BufferAttribute(uv, 2));
  source.setIndex(new BufferAttribute(indices.slice(), 1));
  const bvh = new MeshBVH(source);
  const api = await createXAtlas();
  const atlas = api.createAtlas();
  const positions = new Float32Array((data.length / 8) * 3);
  for (let i = 0; i < data.length / 8; i++)
    positions.set(data.subarray(i * 8, i * 8 + 3), i * 3);
  const error = atlas.addMesh({ positions, indices: low });
  if (error !== api.AddMeshError.Success)
    throw new Error(api.addMeshErrorString(error));
  atlas.generate({}, { resolution: 512, padding: 4 });
  const { vertices, indices: faces } = atlas.getMesh(0);
  const { width, height } = atlas;
  atlas.destroy();
  console.log("atlas", width, height, vertices.length);
  const packed = new Float32Array(vertices.length * 8);
  const points = vertices.map(({ xref, uv: [u, v] }, i) => {
    packed.set(data.subarray(xref * 8, xref * 8 + 6), i * 8);
    packed.set([u / width, v / height], i * 8 + 6);
    return new Vector3().fromArray(positions, xref * 3);
  });
  const image = execFileSync(
    "magick",
    [base + ".jpg", "-resize", "1024x1024!", "-depth", "8", "rgb:-"],
    { maxBuffer: 4 << 20 },
  );
  const rgb = Buffer.alloc(width * height * 3);
  const mask = new Uint8Array(width * height);
  const q = new Vector3(),
    hit = { point: new Vector3(), distance: 0, faceIndex: 0 },
    tri = new Triangle(),
    weights = new Vector3();
  const srcIndex = source.index!.array;
  const coord = (x: number) =>
    Math.min(1023, Math.max(0, Math.floor(x * 1024)));
  function sample(pixel: number) {
    bvh.closestPointToPoint(q, hit);
    const idx = hit.faceIndex * 3;
    const i = srcIndex[idx],
      j = srcIndex[idx + 1],
      k = srcIndex[idx + 2];
    tri.setFromAttributeAndIndices(source.attributes.position, i, j, k);
    if (!tri.getBarycoord(hit.point, weights)) return;
    const at = (d: number) =>
      coord(
        uv[2 * i + d] * weights.x +
          uv[2 * j + d] * weights.y +
          uv[2 * k + d] * weights.z,
      );
    const offset = 3 * (at(0) + 1024 * at(1));
    rgb.set(image.subarray(offset, offset + 3), 3 * pixel);
    mask[pixel] = 1;
  }
  for (let f = 0; f < faces.length; f += 3) {
    const i = faces[f],
      j = faces[f + 1],
      k = faces[f + 2];
    const [ax, ay] = vertices[i].uv,
      [bx, by] = vertices[j].uv,
      [cx, cy] = vertices[k].uv;
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-8) continue;
    for (
      let y = Math.floor(Math.min(ay, by, cy));
      y < Math.max(ay, by, cy);
      y++
    ) {
      for (
        let x = Math.floor(Math.min(ax, bx, cx));
        x < Math.max(ax, bx, cx);
        x++
      ) {
        const dx = x + 0.5 - cx,
          dy = y + 0.5 - cy;
        const u = ((by - cy) * dx + (cx - bx) * dy) / det,
          v = ((cy - ay) * dx + (ax - cx) * dy) / det;
        if (Math.min(u, v, 1 - u - v) < -0.0001) continue;
        q.copy(points[i])
          .multiplyScalar(u)
          .addScaledVector(points[j], v)
          .addScaledVector(points[k], 1 - u - v);
        sample(y * width + x);
      }
    }
  }
  // Dilate island borders for bilinear filtering and mip generation.
  const neighbors = [-1, 1, -width, width];
  for (let pass = 1; pass <= 10; pass++) {
    for (let p = 0; p < mask.length; p++) {
      if (mask[p]) continue;
      for (const delta of neighbors) {
        const src = p + delta;
        if (
          (delta === -1 && p % width === 0) ||
          (delta === 1 && src % width === 0)
        )
          continue;
        if (mask[src] && mask[src] <= pass) {
          rgb.set(rgb.subarray(src * 3, src * 3 + 3), p * 3);
          mask[p] = pass + 1;
          break;
        }
      }
    }
  }
  execFileSync(
    "magick",
    [
      "-size",
      width + "x" + height,
      "-depth",
      "8",
      "rgb:-",
      "-quality",
      "95",
      base + "-small.jpg",
    ],
    { input: rgb },
  );
  return [packed, faces] as const;
}
