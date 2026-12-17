import * as T from "three";
import type { XZ } from "./world.ts";

// Tileable wind-packed snow. Each octave is stretched across the prevailing
// wind. Bake gradients alongside height so filtering also smooths distant drifts.
const side = 512;
export function snowField() {
  let seed = 193;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const height = new Float32Array(side * side);
  for (let n = 8, weight = 0.53; n <= side; n *= 2, weight *= 0.53) {
    const rows = n >= 128 ? n : n / 2;
    const grid = Float32Array.from({ length: n * rows }, random);
    for (let j = 0; j < side; j++) {
      const y = (j * rows) / side;
      const a = Math.floor(y) * n,
        b = (a + n) % grid.length;
      const v = T.MathUtils.smoothstep(y % 1, 0, 1);
      for (let i = 0; i < side; i++) {
        const x = (i * n) / side;
        const l = Math.floor(x),
          r = (l + 1) % n;
        const u = T.MathUtils.smoothstep(x % 1, 0, 1);
        const h = T.MathUtils.lerp(
          T.MathUtils.lerp(grid[a + l], grid[a + r], u),
          T.MathUtils.lerp(grid[b + l], grid[b + r], u),
          v,
        );
        height[j * side + i] += weight * (h - 0.5);
      }
    }
  }
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < height.length; i++) {
    const x = i % side;
    const dx =
      height[i + (x ? -1 : side - 1)] -
      height[i + (x === side - 1 ? 1 - side : 1)];
    const dz =
      height[(i + height.length - side) % height.length] -
      height[(i + side) % height.length];
    rgba[4 * i] = 128 + dx * 2200;
    rgba[4 * i + 1] = 128 + dz * 2200;
    rgba[4 * i + 2] = 128 + height[i] * 255;
    rgba[4 * i + 3] = random() * 255;
  }
  return new Uint8Array(rgba.buffer);
}

// The track map follows the hiker in whole metres. Only rebuild on contact,
// keeping the recent impressions anchored in world space across tile seams.
export function snowpack(field: Uint8Array) {
  const powder = new T.DataTexture(field, side, side);
  powder.wrapS = powder.wrapT = T.RepeatWrapping;
  powder.anisotropy = 8;
  const depths = new Uint8Array(side * side);
  const tracks = new T.DataTexture(depths, side, side, T.RedFormat);
  for (const map of [powder, tracks]) {
    map.generateMipmaps = true;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.needsUpdate = true;
  }
  const centre = new T.Vector2();
  const prints: { x: number; z: number; angle: number }[] = [];
  let foot = 1;
  function stamp(position: XZ, yaw: number) {
    foot = -foot;
    const x = position.x + foot * 0.105 * Math.cos(yaw);
    const z = position.z - foot * 0.105 * Math.sin(yaw);
    prints.push({ x, z, angle: yaw - foot * 0.1 });
    if (prints.length > 20) prints.shift();
    centre.set(Math.round(x), Math.round(z));
    depths.fill(0);
    for (const mark of prints) {
      // 32 texels per metre. Leave a border of undisturbed snow.
      const cx = side / 2 + (mark.x - centre.x) * 32,
        cz = side / 2 + (mark.z - centre.y) * 32;
      const c = Math.cos(mark.angle),
        s = Math.sin(mark.angle);
      for (
        let j = Math.max(1, Math.floor(cz) - 7);
        j < Math.min(side - 1, cz + 8);
        j++
      )
        for (
          let i = Math.max(1, Math.floor(cx) - 7);
          i < Math.min(side - 1, cx + 8);
          i++
        ) {
          const u = (i + 0.5 - cx) * c - (j + 0.5 - cz) * s;
          const v = (i + 0.5 - cx) * s + (j + 0.5 - cz) * c;
          // Rounded toe, narrower heel and compressed tread.
          const sole = Math.min(
            Math.hypot(u, Math.max(0, Math.abs(v + 1.9) - 1.5)) - 2,
            Math.hypot(u, v - 3.1) - 1.82,
          );
          const depth =
            (1 - T.MathUtils.smoothstep(sole, -0.9, 1.3)) *
            (225 + 25 * Math.cos(3 * v));
          depths[j * side + i] = Math.max(depths[j * side + i], depth);
        }
    }
    tracks.needsUpdate = true;
  }
  return {
    stamp,
    uniforms: {
      powder: { value: powder },
      tracks: { value: tracks },
      trackCentre: { value: centre },
    },
  };
}
