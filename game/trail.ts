import * as T from "three";

export const trail = (z: number) => 3 * Math.sin(z * 0.124);
const base = (x: number, z: number) =>
  Math.min(1, Math.max(0, (Math.hypot(x, z) - 25) / 31)) *
  (2 * Math.sin(x * 0.13) +
    2.3 * Math.sin(z * 0.09) +
    0.8 * Math.sin(0.28 * x + 0.22 * z));
// The outer grid samples the valley boundary every ten metres.
export function ground(x: number, z: number) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge < 149.999 || edge > 150.001) return base(x, z);
  const vertical = Math.abs(x) >= 149.999;
  const u = vertical ? z : x,
    a = Math.floor(u / 10) * 10;
  return T.MathUtils.lerp(
    vertical ? base(x, a) : base(a, z),
    vertical ? base(x, a + 10) : base(a + 10, z),
    (u - a) / 10,
  );
}
// Both meshes use world-space UVs, identical biome weights and blended edge normals.
export function finishTerrain(g: T.BufferGeometry) {
  const { position: p, uv, normal } = g.attributes;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = p.getY(i);
    const r = Math.max(Math.abs(x), Math.abs(z));
    const hash = Math.sin(x * 114.52 + z * 13.47);
    const border = T.MathUtils.smoothstep(Math.abs(r - 150), 0, 16);
    const path =
      (1 -
        T.MathUtils.smoothstep(
          Math.abs(x - trail(z)) + 0.21 * hash,
          1.1,
          2.4,
        )) *
      (1 - T.MathUtils.smoothstep(r, 95, 134));
    const grass = 1 - path;
    const variation =
      0.84 + border * (0.1 * hash + 0.11 * Math.sin(z * 0.7 + x * 0.4));
    colors.push(
      grass,
      variation,
      T.MathUtils.smoothstep(
        y + hash * 16,
        24 + 54 * T.MathUtils.smoothstep(r, 1200, 1520),
        202,
      ),
    );
    uv.setXY(i, x / 300 + 0.5, 0.5 - z / 300);
    if (border < 1) {
      const n = new T.Vector3()
        .fromBufferAttribute(normal, i)
        .lerp(new T.Vector3(0, 1, 0), 1 - border)
        .normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
  }
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  return g;
}
export function terrainMesh() {
  const land = new T.PlaneGeometry(300, 300, 180, 180).rotateX(-Math.PI / 2);
  const p = land.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
  land.computeVertexNormals();
  return finishTerrain(land);
}
