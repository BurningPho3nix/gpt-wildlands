import { alpineHaze, type alpineLight } from "./alpine.ts";
import type { Placement } from "./world.ts";
import type { streamedCells } from "./spatial.ts";
import type { Quality } from "./quality.ts";
import { compactMaterial } from "./compact.ts";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Paint one reusable spray of needles, with a woody centre, shadowed
// inner forks and paler new growth. The same spray builds distant silhouettes.
let spray: T.CanvasTexture<HTMLCanvasElement> | undefined;
const silhouettes = new Map<boolean, T.CanvasTexture>();
export function paintNeedles() {
  let seed = 79;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const c =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(1024, 512)
      : document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.lineCap = "round";
  function twig(
    x: number,
    y: number,
    angle: number,
    length: number,
    depth: number,
  ) {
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
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

function branchTexture(pixels: Uint8ClampedArray<ArrayBuffer>) {
  if (spray) return spray;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  c.getContext("2d")!.putImageData(new ImageData(pixels, 1024, 512), 0, 0);
  spray = new T.CanvasTexture(c);
  spray.colorSpace = T.SRGBColorSpace;
  spray.anisotropy = 4;
  return spray;
}
function distantTexture(
  detailed: boolean,
  needles: T.CanvasTexture<HTMLCanvasElement>,
) {
  if (silhouettes.has(detailed)) return silhouettes.get(detailed)!;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 1024;
  const g = c.getContext("2d")!;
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
    if (detailed) {
      // Break up the otherwise straight cone edges at the billboard transition.
      const size = 0.92 + 0.16 * Math.sin(i * 53.1) + 0.17 * Math.sin(i * 0.68);
      g.translate(
        256 + 5 * Math.cos(t * 9),
        828 - 795 * t + 12 * Math.sin(i * 11),
      );
      g.scale(size, 0.77);
    } else g.translate(256, 828 - 795 * t);
    g.scale(i % 2 ? -1 : 1, 1);
    g.rotate(0.36 - 0.84 * t + 0.28 * Math.sin(i * 53));
    g.drawImage(needles.image, 0, -w * 0.23, w, w * 0.46);
    g.restore();
  }
  const silhouette = new T.CanvasTexture(c);
  silhouettes.set(detailed, silhouette);
  return silhouette;
}
// Alternate long limbs and short hanging sprays. The same staggered pattern
// continues into the middle distance, where a flat ring of branches is conspicuous.
export function spruceCrown(
  levels: number,
  random: () => number,
  near: boolean,
  ultra = false,
) {
  const boughs: T.BufferGeometry[] = [];
  for (let i = 0; i < levels * 6; i++) {
    const t = (i + random()) / (levels * 6);
    const len = (0.16 + 2.55 * (1 - t) ** 0.81) * (0.69 + random() * 0.42);
    const height = 1.48 + 7.61 * t + 0.21 * random();
    const angle = i * 2.4 + random() * 0.65;
    const rise = t * 0.67 - 0.32 + random() * 0.26;
    const tilt = (random() - 0.5) * 0.81;
    function spray(drop: boolean, reverse = false) {
      const strip = new T.PlaneGeometry(
        1,
        1,
        near && !drop ? 4 : 2,
        drop ? 1 : 2,
      );
      const p = strip.attributes.position,
        colors = [];
      const side = (i % 2 ? 1 : -1) * (reverse ? -1 : 1);
      const tint = 0.83 + random() * 0.34;
      for (let j = 0; j < p.count; j++) {
        const f = p.getX(j) + 0.5;
        const u = drop ? (reverse ? 0.13 : 0.23) + f * 0.57 : f;
        const v = p.getY(j) * (drop ? 0.43 : 0.69);
        const fold = v * v * (0.75 + 0.46 * u);
        const arc = rise * u - 0.115 * Math.sin(u * Math.PI);
        // Secondary twigs descend from the main branch and fan to one side.
        const y = arc + (drop ? -f * 0.28 + v * 0.63 : tilt * v - fold);
        const z = drop ? side * (0.06 + f * 0.19 + v * 0.53) : v;
        p.setXYZ(j, u * len, y * len, z * len);
        const value = (0.64 + 0.5 * t + 0.94 * u) * tint * (drop ? 0.83 : 1);
        colors.push(value * 1.05, value, value * 0.91);
      }
      strip.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      strip.computeVertexNormals();
      strip.rotateY(angle);
      strip.translate(0, height, 0);
      boughs.push(strip);
    }
    spray(false);
    if (near && i % 3 !== 0 && t < 0.92) spray(true);
    if (ultra && near && t < 0.84) spray(true, true);
  }
  return mergeGeometries(boughs);
}

function matureTrunk(bark: HTMLCanvasElement, random: () => number) {
  const ctx = bark.getContext("2d")!;
  bark.width = 256;
  bark.height = 1024;
  ctx.fillStyle = "#463829";
  ctx.fillRect(0, 0, 256, 1024);
  // Long twisting furrows with short, broken light ridges on their edges.
  for (let i = 0; i < 4200; i++) {
    const x = random() * 256,
      y = random() * 1024;
    ctx.strokeStyle = ["#231d18", "#655042", "#967965", "#3b3324"][i % 4];
    ctx.globalAlpha = 0.23 + random() * 0.52;
    ctx.lineWidth = 0.55 + random() ** 3 * 4.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 1; j <= 6; j++)
      ctx.lineTo(x + 2 * Math.sin(y * 0.08 + j * 0.79) + random(), y + j * 5);
    ctx.stroke();
  }
  const geo = new T.CylinderGeometry(0.019, 0.235, 9.65, 14, 18).translate(
    0,
    4.52,
    0,
  );
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = Math.max(0, p.getY(i));
    const a = Math.atan2(x, z);
    const radius =
      1 +
      0.06 * Math.cos(a * 7) +
      (0.72 + 0.42 * Math.cos(5 * a)) * Math.exp(-y * 2.9);
    p.setXYZ(i, x * radius + 0.009 * Math.sin(y * 2), p.getY(i), z * radius);
  }
  geo.computeVertexNormals();
  return geo;
}

export function forest(
  index: ReturnType<typeof streamedCells<Placement>>,
  random: () => number,
  ground: (x: number, z: number) => number,
  scene: T.Scene,
  quality: Quality,
  pixels: Uint8ClampedArray<ArrayBuffer>,
  light?: ReturnType<typeof alpineLight>,
) {
  const needles = branchTexture(pixels);
  const ultra = !!quality.ultra;
  // Share the painted images, but keep texture settings local to each renderer.
  const detailed = !quality.low;
  const distant = distantTexture(detailed, needles).clone();
  const batches: T.InstancedMesh[] = [];
  function foliageMaterial(mat: T.Material) {
    if (light) {
      const shade = mat.onBeforeCompile.bind(mat);
      mat.onBeforeCompile = (shader, renderer) => {
        shade(shader, renderer);
        if (quality.cinematic) {
          alpineHaze(shader, light);
          shader.vertexShader =
            "varying vec3 landscape;\n" +
            shader.vertexShader.replace(
              "#include <project_vertex>",
              "landscape=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>",
            );
        }
        shader.uniforms.clock = light.uniforms.clock;
        shader.uniforms.ridges = light.uniforms.ridges;
        shader.vertexShader =
          "uniform float clock; uniform sampler2D ridges;\n" +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `
          #include <begin_vertex>
          vec2 root=instanceMatrix[3].xz;
          // Low branches move less than the tips. Gusts cross entire stands.
          float sway=sin(dot(root,vec2(.42,.28))+clock*1.6)+.32*sin(clock*2.7+position.y);
          float crown=max(position.y,0.)*.11;
          transformed.xz+=vec2(.078,.032)*sway*crown*crown;
          float shade=texture2D(ridges,root/${light.uniforms.ridges.value.image.width * 10}.+.5).r;
          vColor.rgb*=mix(vec3(1.),vec3(.39,.52,.67),shade);
          `,
          );
      };
    }
    return mat;
  }
  function batch(
    geo: T.BufferGeometry,
    mat: T.Material,
    shadow: boolean,
    tier: number,
  ) {
    // Include the extra 42 m outside camp and both partial boundary cells.
    const cells = Math.ceil((2 * (quality.treeRange[2] + 42)) / 100) + 1;
    const capacity = ultra && !shadow ? 36 * cells ** 2 : 2048;
    const m = new T.InstancedMesh(geo, mat, capacity);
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
    if (ultra) {
      // Atmospheric perspective and a darker skirt keep far stands grounded.
      const colors = [];
      const vertices = geo.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        const light = 0.44 + (0.66 * vertices.getY(i)) / 9;
        colors.push(light * 0.9, light, light * 1.04);
      }
      geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      distant.colorSpace = T.SRGBColorSpace;
      batch(
        geo,
        foliageMaterial(
          new T.MeshBasicMaterial({
            map: distant,
            vertexColors: true,
            alphaTest: 0.14,
            alphaToCoverage: true,
            side: T.DoubleSide,
          }),
        ),
        false,
        4,
      );
    } else
      batch(
        geo,
        compactMaterial({ map: distant, cutout: true, unlit: true }),
        false,
        4,
      );
  }
  {
    const tex = needles.clone();
    const compact = quality.detail === 0;
    tex.anisotropy = quality.cinematic
      ? 16
      : ultra
        ? 8
        : [1, 2, 4][quality.detail];
    const mat = compact
      ? compactMaterial({ map: tex, cutout: true })
      : new T.MeshLambertMaterial({
          map: tex,
          vertexColors: true,
          alphaTest: 0.18,
          alphaToCoverage: !!quality.aa,
          side: T.DoubleSide,
        });
    if (ultra) {
      // Translucent new growth catches light through the back of a bough.
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
          float back = max(0.,dot(normalize(vViewPosition),-directionalLights[0].direction));
          outgoingLight *= vec3(.71,.63,.74);
          outgoingLight += diffuseColor.rgb * vec3(1.,.92,.51) * (.026 + .31*back*back);
          #include <opaque_fragment>
        `,
        );
      };
    }
    const bark = document.createElement("canvas");
    if (!detailed) {
      bark.width = 128;
      bark.height = 512;
      const ctx = bark.getContext("2d")!;
      ctx.fillStyle = "#503d30";
      ctx.fillRect(0, 0, 128, 512);
      for (let i = 0; i < 2200; i++) {
        ctx.fillStyle = ["#322422", "#68564a", "#856b52", "#493327"][i % 4];
        ctx.fillRect(
          random() * 128,
          random() * 512,
          random() * 3,
          random() * 21,
        );
      }
    }
    const trunk = detailed
      ? matureTrunk(bark, random)
      : new T.CylinderGeometry(0.026, 0.24, 9, 7).translate(0, 4.35, 0);
    const trunkMap = new T.CanvasTexture(bark);
    trunkMap.colorSpace = T.SRGBColorSpace;
    const trunks = compact
      ? compactMaterial({ map: trunkMap, textured: true })
      : new T.MeshLambertMaterial({ map: trunkMap });
    if (trunks instanceof T.MeshLambertMaterial && detailed) {
      trunkMap.wrapT = T.RepeatWrapping;
      trunkMap.repeat.y = 2;
      trunks.bumpMap = trunkMap;
      trunks.bumpScale = 0.035;
    }
    const mid = quality.cinematic
      ? 32
      : ultra
        ? 26
        : [6, 9, 17][quality.detail];
    const tiers = [quality.branches, mid].map((levels, tier) => {
      if (detailed) return spruceCrown(levels, random, !tier, ultra);
      const branches = [];
      for (let i = 0; i < levels; i++)
        for (let j = 0; j < 6; j++) {
          const t = i / levels,
            len = (1 - t * 0.81) * (2 + random() * 0.86);
          const branch = new T.PlaneGeometry(
            len,
            len * 0.61,
            tier ? 2 : 3,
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
    batch(trunk, trunks, true, 0);
    foliageMaterial(mat);
    for (const tier of tiers) batch(tier, mat, true, 3);
  }
  // One set of instance buffers per detail level, repopulated on cell changes.
  // Choose each tree by distance to the hiker, including trees outside camp.

  const tmp = new T.Object3D(),
    tint = new T.Color();
  const [cards, trunks, close, middle] = batches;
  const [detail, branches, radius] = quality.treeRange;
  let previous = "";
  return (eye: T.Vector3Like) => {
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
      if (detailed) {
        const width = 0.95 + (ultra ? 0.29 : 0.17) * Math.sin(tx * 2.35 + tz);
        tmp.scale.x = tmp.scale.z = width * s;
      }
      tmp.updateMatrix();
      const d = (tx - x) ** 2 + (tz - z) ** 2;
      if (d > branches ** 2) {
        cards.setMatrixAt(cards.count++, tmp.matrix);
      } else {
        const foliage = d <= detail ** 2 ? close : middle;
        trunks.setMatrixAt(trunks.count++, tmp.matrix);
        if (detailed) {
          const hue = 0.5 + 0.5 * Math.sin(tx * 0.58 + tz * 3.1);
          foliage.setColorAt(
            foliage.count,
            tint.setRGB(
              0.81 + hue * 0.44,
              0.92 + hue * 0.15,
              1.18 - hue * 0.52,
            ),
          );
        }
        foliage.setMatrixAt(foliage.count++, tmp.matrix);
      }
    }
    for (const m of batches) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, 16 * m.count);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  };
}
