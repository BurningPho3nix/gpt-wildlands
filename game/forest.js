import { compactMaterial } from "./compact.js";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Paint one reusable spray of needles, with a woody centre, shadowed
// inner forks and paler new growth. The same spray builds distant silhouettes.
let spray, silhouette;
function branchTexture() {
  if (spray) return spray;
  let seed = 79;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.lineCap = "round";
  function twig(x, y, angle, length, depth) {
    const dx = Math.cos(angle) * length,
      dy = Math.sin(angle) * length;
    ctx.strokeStyle = depth > 1 ? "#634934" : "#263f2a";
    ctx.lineWidth = [2.5, 4, 8][depth];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
    const count = [39, 13, 35][depth];
    for (let j = 0; j < count; j++) {
      const t = (j + rand()) / count,
        side = j % 2 ? 1 : -1;
      const a = angle + side * (0.35 + 0.46 * rand() + 0.32 * (1 - t));
      const u = x + t * dx,
        v = y + t * dy;
      if (depth) {
        twig(
          u,
          v,
          a,
          length *
            (depth === 2 ? 0.285 : 0.42) *
            (0.75 + 0.4 * rand()) *
            (1 - 0.74 * t),
          depth - 1,
        );
      } else {
        const green = 20 + rand() * 12 + 12 * t;
        ctx.strokeStyle =
          "hsl(" + (126 - 36 * t + rand() * 17) + " 34% " + green + "%)";
        ctx.lineWidth = 1.15 + rand() * 1.46;
        const size = 8 + rand() * 15;
        ctx.beginPath();
        ctx.moveTo(u, v);
        ctx.lineTo(u + size * Math.cos(a), v + size * Math.sin(a));
        ctx.stroke();
      }
    }
  }
  twig(0, 256, 0, 984, 2);
  spray = new T.CanvasTexture(c);
  spray.colorSpace = T.SRGBColorSpace;
  spray.anisotropy = 4;
  return spray;
}
function distantTexture() {
  if (silhouette) return silhouette;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 1024;
  const g = c.getContext("2d");
  g.fillStyle = "#513622";
  g.beginPath();
  g.moveTo(238, 1024);
  g.lineTo(256, 33);
  g.lineTo(274, 1024);
  g.fill();
  for (let i = 0; i < 113; i++) {
    const t = i / 113,
      w = (216 - 178 * t) * (0.81 + 0.19 * Math.cos(i * 17));
    g.save();
    g.translate(256, 828 - 795 * t);
    g.scale(i % 2 ? -1 : 1, 1);
    g.rotate(0.36 - 0.84 * t + 0.28 * Math.sin(i * 53));
    g.drawImage(branchTexture().image, 0, -w * 0.23, w, w * 0.46);
    g.restore();
  }
  silhouette = new T.CanvasTexture(c);
  return silhouette;
}
export function forest(index, random, ground, scene, quality) {
  // Share the painted images, but keep texture settings local to each renderer.
  const distant = distantTexture().clone();
  const batches = [];
  function batch(geo, mat, shadow, tier) {
    const m = new T.InstancedMesh(geo, mat, 2048);
    m.castShadow = m.receiveShadow = shadow;
    m.frustumCulled = false;
    m.renderOrder = tier;
    scene.add(m);
    batches.push(m);
    return m;
  }
  {
    // Hug the conical silhouette to discard transparent corners before
    // rasterization. Keep both planes for side views and reflections.
    const plane = new T.PlaneGeometry(5, 9, 1, 3).translate(0, 4.45, 0);
    const { position, uv } = plane.attributes;
    for (let i = 0; i < position.count; i++) {
      const width = [0.23, 0.58, 0.9, 1][i >> 1];
      position.setX(i, position.getX(i) * width);
      uv.setX(i, 0.5 + (uv.getX(i) - 0.5) * width);
    }
    const geo = mergeGeometries([plane, plane.clone().rotateY(Math.PI / 2)]);
    batch(
      geo,
      compactMaterial({ map: distant, cutout: true, unlit: true }),
      false,
      4,
    );
  }
  {
    const tex = branchTexture().clone();
    const compact = quality.detail === 0;
    tex.anisotropy = quality.detail === 2 ? 2 : 1;
    const mat = compact
      ? compactMaterial({ map: tex, cutout: true })
      : new T.MeshLambertMaterial({
          map: tex,
          vertexColors: true,
          alphaTest: 0.18,
          alphaToCoverage: !!quality.aa,
          side: T.DoubleSide,
        });
    const bark = document.createElement("canvas");
    bark.width = 128;
    bark.height = 512;
    const ctx = bark.getContext("2d");
    ctx.fillStyle = "#503d30";
    ctx.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = ["#322422", "#68564a", "#856b52", "#493327"][i % 4];
      ctx.fillRect(random() * 128, random() * 512, random() * 3, random() * 21);
    }
    const trunkMap = new T.CanvasTexture(bark);
    trunkMap.colorSpace = T.SRGBColorSpace;
    const trunks = compact
      ? compactMaterial({ map: trunkMap, textured: true })
      : new T.MeshLambertMaterial({ map: trunkMap });
    const tiers = [quality.branches, 6].map((levels, tier) => {
      const branches = [];
      for (let i = 0; i < levels; i++)
        for (let j = 0; j < 6; j++) {
          const t = i / levels,
            len = (1 - t * 0.81) * (2 + random() * 0.86);
          const branch = new T.PlaneGeometry(
            len,
            len * 0.61,
            tier ? 2 : quality.detail === 2 ? 5 : 3,
            tier ? 1 : 2,
          );
          const p = branch.attributes.position;
          const colors = [];
          for (let k = 0; k < p.count; k++) {
            const u = p.getX(k) / len + 0.5,
              v = p.getY(k) / len;
            // The bough bows under its weight then curls upward near its tip.
            p.setXYZ(
              k,
              u * len,
              len *
                (u * (t * 0.53 - 0.24) -
                  0.083 * Math.sin(u * Math.PI) -
                  v * v * 0.85),
              v * len,
            );
            const light = 0.42 + 0.31 * t + 0.47 * u;
            colors.push(light * 0.92, light, light * 0.94);
          }
          branch.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
          branch.computeVertexNormals();
          branch.rotateX((random() - 0.5) * 1.13);
          branch.rotateY(j * 1.047 + i * 0.83 + random() * 0.51);
          branch.translate(0, 1.63 + t * 7.45 + random() * 0.58, 0);
          branches.push(branch);
        }
      return mergeGeometries(branches);
    });
    const trunk = new T.CylinderGeometry(0.026, 0.24, 9, 7).translate(
      0,
      4.35,
      0,
    );
    batch(trunk, trunks, true, 0);
    for (const tier of tiers) batch(tier, mat, true, 3);
  }
  // One set of instance buffers per detail level, repopulated on cell changes.
  // Choose each tree by distance to the hiker, including trees outside camp.

  const tmp = new T.Object3D();
  const [cards, trunks, close, middle] = batches;
  const [detail, branches, radius] = quality.treeRange;
  let previous = "";
  return (eye) => {
    const cell = 4;
    const x = Math.round(eye.x / cell) * cell,
      z = Math.round(eye.z / cell) * cell;
    const key = x + "," + z;
    if (previous === key) return;
    previous = key;
    for (const m of batches) m.count = 0;
    const reach =
      Math.max(Math.abs(x), Math.abs(z)) > 1200 ? radius + 42 : radius;
    for (const [tx, tz, s, a] of index.nearby(x, z, reach)) {
      tmp.position.set(tx, ground(tx, tz), tz);
      tmp.rotation.y = a;
      tmp.scale.setScalar(s);
      tmp.updateMatrix();
      const d = (tx - x) ** 2 + (tz - z) ** 2;
      if (d > branches ** 2) {
        cards.setMatrixAt(cards.count++, tmp.matrix);
      } else {
        const foliage = d <= detail ** 2 ? close : middle;
        trunks.setMatrixAt(trunks.count++, tmp.matrix);
        foliage.setMatrixAt(foliage.count++, tmp.matrix);
      }
    }
    for (const m of batches) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, 16 * m.count);
      m.instanceMatrix.needsUpdate = true;
    }
  };
}
