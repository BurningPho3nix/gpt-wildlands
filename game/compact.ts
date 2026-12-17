import type { XZ } from "./world.ts";
import * as T from "three";

interface Patch extends XZ {
  box: T.Box3;
  indices: Uint16Array;
  mask?: number;
  plain?: Uint16Array;
  blend?: Uint16Array;
}

// The Pi uses display-space texture samples, per-vertex lighting and no PBR passes.
export function compactMaterial({
  map,
  leaf,
  cutout = false,
  unlit = false,
  textured = false,
  highland = false,
  granite = false,
}: {
  map?: T.Texture;
  leaf?: T.Texture;
  cutout?: boolean;
  unlit?: boolean;
  textured?: boolean;
  highland?: boolean;
  granite?: boolean;
} = {}) {
  for (const tex of [map, leaf]) if (tex) tex.colorSpace = T.NoColorSpace;
  return new T.ShaderMaterial({
    side: cutout ? T.DoubleSide : T.FrontSide,
    defines: granite ? { GRANITE: 1 } : {},
    uniforms: { albedo: { value: map }, grass: { value: leaf } },
    vertexShader: `
 #ifdef GRANITE
 varying mediump vec2 frost;
 #endif
 varying highp vec2 coord;
 varying mediump vec3 tint;
 varying mediump float haze;
 ${highland ? "varying mediump float rock;" : ""}
 attribute vec3 color;
 void main(){
 vec4 p=vec4(position,1.);
 vec3 n=normal;
 #ifdef USE_INSTANCING
 p=instanceMatrix*p;
 n=mat3(instanceMatrix)*n;
 #endif
 #ifdef GRANITE
 frost.x=smoothstep(128.,165.,(modelMatrix*p).y);
 frost.y=normalize(mat3(modelMatrix)*n).y;
 #endif
 vec4 eye=modelViewMatrix*p;
 gl_Position=projectionMatrix*eye;
 haze=smoothstep(42.,1500.,length(eye.xyz))*.87;
 coord=uv;
 ${
   unlit
     ? "tint=vec3(.62,.67,.59);"
     : highland
       ? `
        rock=smoothstep(.04,.44,color.b);
        vec3 stone=mix(vec3(.88,.85,.82),vec3(1.64,1.74,1.83),smoothstep(.68,.92,color.b));
        float incidence=max(0.,dot(normal,vec3(.54,.77,.33)));
        tint=mix(vec3(.86,1.08,.72)*(.57+.5*color.g*(.65+.43*incidence)),stone*(.76+.31*incidence),rock);
        coord*=109.2;
       `
       : leaf
         ? "tint=color;tint.g*=.65+.43*max(0.,dot(normal,vec3(.54,.77,.33)));coord*=78.;"
         : `
 float incidence=max(0.,dot(normalize(mat3(modelMatrix)*n),vec3(.54,.77,.33)));
 tint=${textured ? "vec3(1.)" : "sqrt(color)"}*(.64+.55*incidence);
 `
 }
 }`,
    fragmentShader: `
 #ifdef GRANITE
 varying mediump vec2 frost;
 #endif
 uniform sampler2D albedo;
 uniform sampler2D grass;
 varying highp vec2 coord;
 varying mediump vec3 tint;
 varying mediump float haze;
 ${highland ? "varying mediump float rock;" : ""}
 void main(){
 #ifdef GRASS_ONLY
 mediump vec3 surface=texture2D(grass,coord*1.4).rgb*vec3(.86,1.08,.72)*(.57+.5*tint.g);
 #else
 mediump vec4 sampleColor=${map ? "texture2D(albedo,coord)" : "vec4(1.)"};
 ${cutout ? "if(sampleColor.a<.26) discard;" : ""}
 ${highland ? "sampleColor.rgb=mix(sampleColor.rgb,vec3(.21+.60*sampleColor.g),rock);" : ""}
 mediump vec3 surface=${leaf ? "mix(sampleColor.rgb,texture2D(grass,coord*1.4).rgb*vec3(.86,1.08,.72),tint.r)*(.57+.5*tint.g)" : "sampleColor.rgb*tint"};
 #endif
 #ifdef GRANITE
 mediump vec3 mineral=vec3(.86,.93,1.)*(.14+.59*surface.r);
 mediump vec3 powder=vec3(.86,.92,1.)*(.92+.19*sampleColor.r);
 surface=mix(surface,mix(mineral,powder,smoothstep(.15,.55,frost.y)),frost.x);
 #endif
 gl_FragColor=vec4(mix(surface,vec3(.72,.79,.84),${unlit && !cutout ? "0." : "haze"}),1.);
 }`,
  });
}

// Each 30 m patch contains 3x3 blocks of 6x6 cells. The one-block border
// determines where coarse edges must meet individual fine vertices.
const side = 181,
  size = 18,
  capacity = size * size * 6;
function detailMask(patch: Patch, cx: number, cz: number) {
  let bits = 0;
  for (let z = patch.z - 3; z <= patch.z + size + 3; z += 6)
    for (let x = patch.x - 3; x <= patch.x + size + 3; x += 6) {
      const fine =
        Math.abs(x - 90) < 6 ||
        (Math.abs(x - cx) < 15 && Math.abs(z - cz) < 15);
      bits = (bits << 1) | Number(fine);
    }
  return bits;
}

function buildPatch(
  patch: Patch,
  mask: number,
  grass: Uint8Array,
  mixed: Uint16Array,
) {
  const out = patch.indices;
  let plain = 0,
    blend = 0;
  function triangle(a: number, b: number, c: number) {
    if (grass[a] && grass[b] && grass[c]) {
      out[plain++] = a;
      out[plain++] = b;
      out[plain++] = c;
    } else {
      mixed[blend++] = a;
      mixed[blend++] = b;
      mixed[blend++] = c;
    }
  }
  // Bits run from top left (24) to bottom right (0), including the border.
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 3; col++) {
      const x = patch.x + col * 6,
        z = patch.z + row * 6;
      const bit = 1 << (18 - row * 5 - col);
      const step = mask & bit ? 1 : 3;
      const left = mask & (bit << 1),
        right = mask & (bit >> 1),
        top = mask & (bit << 5),
        bottom = mask & (bit >> 5);
      if (step === 3 && (left || right || top || bottom)) {
        const k = z * side + x,
          center = k + 3 * side + 3;
        function edge(start: number, delta: number, split: number) {
          const stride = split ? 1 : 3;
          for (let i = 0; i < 6; i += stride)
            triangle(center, start + i * delta, start + (i + stride) * delta);
        }
        edge(k, side, left);
        edge(k + 6 * side, 1, bottom);
        edge(k + 6 * side + 6, -side, right);
        edge(k + 6, -1, top);
      } else {
        for (let a = z; a < z + 6; a += step)
          for (let b = x; b < x + 6; b += step) {
            const v = a * side + b,
              w = v + step * side;
            triangle(v, w, v + step);
            triangle(w, w + step, v + step);
          }
      }
    }
  out.set(mixed.subarray(0, blend), plain);
  patch.plain = out.subarray(0, plain);
  patch.blend = out.subarray(plain, plain + blend);
  patch.mask = mask;
}

// Share patch topology across passes. Each view retains its own draw list,
// so rendering the mirror cannot replace the main view's indices.
export function terrainLod(
  land: T.BufferGeometry,
  {
    detailed = false,
    cull = true,
    reflection,
  }: {
    detailed?: boolean;
    cull?: boolean;
    reflection?: T.BufferGeometry | null;
  } = {},
) {
  const colors = land.attributes.color;
  const grass = new Uint8Array(colors.count);
  for (let i = 0; i < grass.length; i++)
    grass[i] = Number(colors.getX(i) === 1 && colors.getZ(i) <= 0.04);
  const patches: Patch[] = [],
    mixed = new Uint16Array(capacity),
    point = new T.Vector3();
  for (let z = 0; z < 180; z += size)
    for (let x = 0; x < 180; x += size) {
      const box = new T.Box3();
      if (cull)
        for (let j = z; j <= z + size; j++)
          for (let i = x; i <= x + size; i++)
            box.expandByPoint(
              point.fromBufferAttribute(land.attributes.position, j * side + i),
            );
      patches.push({ x, z, box, indices: new Uint16Array(capacity) });
    }

  function view(geometry: T.BufferGeometry) {
    const index = new T.BufferAttribute(
      new Uint16Array(180 * 180 * 6),
      1,
    ).setUsage(T.DynamicDrawUsage);
    geometry.setIndex(index);
    const visible = patches.map(() => false);
    let version = -1;
    return (
      frustum?: Pick<T.Frustum, "intersectsBox"> | null,
      reuse?: boolean,
    ) => {
      let dirty = version !== revision;
      if (!reuse || version < 0) {
        for (let i = 0; i < patches.length; i++) {
          const show = !cull || frustum!.intersectsBox(patches[i].box);
          if (visible[i] !== show) dirty = true;
          visible[i] = show;
        }
      }
      if (!dirty) return;
      version = revision;
      let count = 0;
      for (let i = 0; i < patches.length; i++)
        if (visible[i]) {
          const block = patches[i].plain!;
          index.array.set(block, count);
          count += block.length;
        }
      const plain = count;
      for (let i = 0; i < patches.length; i++)
        if (visible[i]) {
          const block = patches[i].blend!;
          if (!block.length) continue;
          index.array.set(block, count);
          count += block.length;
        }
      geometry.clearGroups();
      if (plain) geometry.addGroup(0, plain, 1);
      if (count > plain) geometry.addGroup(plain, count - plain, 0);
      geometry.setDrawRange(0, count);
      index.clearUpdateRanges();
      if (count) {
        index.addUpdateRange(0, count);
        index.needsUpdate = true;
      }
    };
  }
  const main = view(land),
    mirror = reflection && view(reflection);
  let lastX: number | undefined,
    lastZ: number | undefined,
    revision = 0;
  return (
    eye: XZ,
    frustum?: Pick<T.Frustum, "intersectsBox"> | null,
    reuse = false,
    primary = true,
  ) => {
    const cx = 90 + Math.round(eye.x / 10) * 6,
      cz = 90 + Math.round(eye.z / 10) * 6;
    if (lastX === undefined || (!detailed && (cx !== lastX || cz !== lastZ))) {
      lastX = cx;
      lastZ = cz;
      for (const patch of patches) {
        const mask = detailed ? -1 : detailMask(patch, cx, cz);
        if (mask === patch.mask) continue;
        buildPatch(patch, mask, grass, mixed);
        revision++;
      }
    }
    (primary ? main : mirror!)(frustum, reuse || !cull);
  };
}

// The compact rig binds at the identity, so its bone matrices already take
// vertices directly into world space. The joint matrices fit in vertex uniforms
// and replace 16 bone texture fetches per vertex on the Pi.
export function compactSkin(mesh: T.SkinnedMesh, map: T.Texture | null) {
  const rig = mesh.skeleton;
  rig.computeBoneTexture();
  if (map) map.colorSpace = T.NoColorSpace;
  return new T.ShaderMaterial({
    uniforms: {
      opacity: { value: 1 },
      joints: { value: rig.boneMatrices!.subarray(0, rig.bones.length * 16) },
      albedo: { value: map },
    },
    vertexShader: `
      uniform mat4 joints[${rig.bones.length}];
      varying mediump vec2 coord;
      varying mediump vec3 light;
      varying mediump vec3 rim;
      void main(){
        mat4 pose=joints[int(skinIndex.x)]*skinWeight.x+joints[int(skinIndex.y)]*skinWeight.y+
          joints[int(skinIndex.z)]*skinWeight.z+joints[int(skinIndex.w)]*skinWeight.w;
        vec4 world=pose*vec4(position,1.);
        gl_Position=projectionMatrix*viewMatrix*world;
        vec3 n=normalize(mat3(pose)*normal);
        float sun=max(0.,dot(n,vec3(.54,.77,.33)));
        light=vec3(.66,.65,.71)+sun*vec3(.56,.51,.40);
        float edge=1.-clamp(dot(n,normalize(cameraPosition-world.xyz)),0.,1.);
        rim=edge*edge*edge*mix(vec3(.08,.15,.18),vec3(.31,.22,.11),smoothstep(-.4,.72,n.y));
        coord=uv;
      }`,
    fragmentShader: `
      uniform sampler2D albedo;
      uniform float opacity;
      varying mediump vec2 coord;
      varying mediump vec3 light;
      varying mediump vec3 rim;
      void main(){gl_FragColor=vec4(texture2D(albedo,coord).rgb*light+rim,opacity);}
    `,
  });
}
