import * as T from "three";

// The Pi uses display-space texture samples, per-vertex lighting and no PBR passes.
export function compactMaterial({
  map,
  leaf,
  cutout = false,
  unlit = false,
  textured = false,
  highland = false,
} = {}) {
  for (const tex of [map, leaf]) if (tex) tex.colorSpace = T.NoColorSpace;
  return new T.ShaderMaterial({
    side: cutout ? T.DoubleSide : T.FrontSide,
    uniforms: { albedo: { value: map }, grass: { value: leaf } },
    vertexShader: `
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
 uniform sampler2D albedo;
 uniform sampler2D grass;
 varying highp vec2 coord;
 varying mediump vec3 tint;
 varying mediump float haze;
 ${highland ? "varying mediump float rock;" : ""}
 void main(){
 mediump vec4 sampleColor=${map ? "texture2D(albedo,coord)" : "vec4(1.)"};
 ${cutout ? "if(sampleColor.a<.26) discard;" : ""}
 ${highland ? "sampleColor.rgb=mix(sampleColor.rgb,vec3(.21+.60*sampleColor.g),rock);" : ""}
 mediump vec3 surface=${leaf ? "mix(sampleColor.rgb,texture2D(grass,coord*1.4).rgb*vec3(.86,1.08,.72),tint.r)*(.57+.5*tint.g)" : "sampleColor.rgb*tint"};
 gl_FragColor=vec4(mix(surface,vec3(.72,.79,.84),${unlit && !cutout ? "0." : "haze"}),1.);
 }`,
  });
}

// Preserve the full collision mesh. Use the same grid close up and coarser rings at distance.
export function terrainLod(land) {
  let lastX, lastZ;
  const side = 181,
    indices = new Uint16Array(180 * 180 * 6);
  const attr = new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage);
  land.setIndex(attr);
  return (eye) => {
    const cx = 90 + Math.round(eye.x / 10) * 6,
      cz = 90 + Math.round(eye.z / 10) * 6;
    if (cx === lastX && cz === lastZ) return;
    lastX = cx;
    lastZ = cz;
    let i = 0;
    for (let z = 0; z < 180; z += 6)
      for (let x = 0; x < 180; x += 6) {
        const fine = (a, b) =>
          Math.max(Math.abs(a + 3 - cx), Math.abs(b + 3 - cz)) < 15 ||
          Math.abs(a + 3 - 90) < 6;
        const step = fine(x, z) ? 1 : 3;
        if (
          step === 3 &&
          (fine(x - 6, z) || fine(x + 6, z) || fine(x, z - 6) || fine(x, z + 6))
        ) {
          const k = z * side + x,
            ring = [];
          for (const [a, d, split] of [
            [k, side, fine(x - 6, z)],
            [k + 6 * side, 1, fine(x, z + 6)],
            [k + 6 * side + 6, -side, fine(x + 6, z)],
            [k + 6, -1, fine(x, z - 6)],
          ])
            for (let j = 0; j < 6; j += split ? 1 : 3) ring.push(a + j * d);
          for (let j = 0; j < ring.length; j++) {
            indices[i++] = k + 3 * side + 3;
            indices[i++] = ring[j];
            indices[i++] = ring[(j + 1) % ring.length];
          }
          continue;
        }
        for (let a = z; a < z + 6; a += step)
          for (let b = x; b < x + 6; b += step) {
            const v = a * side + b,
              w = v + step * side;
            indices[i++] = v;
            indices[i++] = w;
            indices[i++] = v + step;
            indices[i++] = w;
            indices[i++] = w + step;
            indices[i++] = v + step;
          }
      }
    land.setDrawRange(0, i);
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, i);
    attr.needsUpdate = true;
  };
}

// The compact rig binds at the identity, so its bone matrices already take
// vertices directly into world space. The joint matrices fit in vertex uniforms
// and replace 16 bone texture fetches per vertex on the Pi.
export function compactSkin(mesh, map) {
  const rig = mesh.skeleton;
  rig.computeBoneTexture();
  if (map) map.colorSpace = T.NoColorSpace;
  return new T.ShaderMaterial({
    uniforms: {
      joints: { value: rig.boneMatrices.subarray(0, rig.bones.length * 16) },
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
      varying mediump vec2 coord;
      varying mediump vec3 light;
      varying mediump vec3 rim;
      void main(){gl_FragColor=vec4(texture2D(albedo,coord).rgb*light+rim,1.);}
    `,
  });
}
