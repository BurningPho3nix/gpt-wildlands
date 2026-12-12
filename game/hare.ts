import type { Animal } from "./herd.ts";
import * as T from "three";
import { pivot } from "./stride.ts";

const smooth = T.MathUtils.smoothstep;

// Split the seated pose into haunches, forepaws, chest, head and ears.
// The ears have independent pivots so the tips lag behind each landing.
export function skinHare(geometry: T.BufferGeometry) {
  if (geometry.attributes.skinIndex) return;
  const p = geometry.attributes.position,
    indices = [],
    weights = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const head = smooth(y, 0.76, 1.04);
    const ear = smooth(y, 1.22, 1.34);
    const leg = 1 - smooth(y, 0.16, 0.58);
    indices.push(
      0,
      1,
      z < 0 ? 2 : 3,
      x > 0.21 + Math.max(0, 0.19 - y) * 0.46 ? 4 : 5,
    );
    weights.push(1 - head - leg, head - ear, ear, leg);
  }
  geometry.setAttribute("skinIndex", new T.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
}

export function animateHare(
  actor: Animal,
  geometry: T.BufferGeometry,
  material: T.Material,
  variant: number,
) {
  const mesh = new T.SkinnedMesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  const bones = Array.from({ length: 6 }, () => new T.Bone());
  actor.add(mesh);
  mesh.add(...bones);
  mesh.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  actor.userData.resetPose = () => {
    actor.userData.bound = 0;
  };
  actor.userData.pose = (time) => {
    // The travel controller supplies the same flight fraction as the arc.
    const phase = actor.userData.bound || 0;
    const flight = 4 * phase * (1 - phase);
    const watch = Math.sin(time * 2.7 + variant);
    const lean = -flight * 0.49;
    const bob = 0.012 * watch * (1 - flight);
    pivot(bones[0], 0, 0.46, 0, 0.46 + bob, 0, lean);
    pivot(
      bones[1],
      0.32,
      0.93,
      0.32 + 0.15 * flight,
      0.93 - 0.24 * flight + bob,
      0,
      lean * 0.46 + 0.04 * watch,
    );
    for (let i = 2; i <= 3; i++) {
      const twitch = Math.max(0, Math.sin(time * 3.1 + variant + i)) ** 12;
      pivot(
        bones[i],
        0.33,
        1.25,
        0.33 + 0.23 * flight,
        1.25 - 0.26 * flight + bob,
        0,
        0.18 * twitch + 0.48 * flight,
      );
    }
    pivot(bones[4], 0.28, 0.34, 0.28, 0.34, 0, flight * (phase * 1.22 - 0.3));
    pivot(
      bones[5],
      -0.22,
      0.35,
      -0.22 - 0.23 * flight,
      0.35,
      0,
      -0.8 * flight * (1 - phase),
    );
    mesh.updateMatrixWorld(true);
  };
}
