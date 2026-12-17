import * as T from "three";
import type { Placement, XZ } from "./world.ts";
import type { streamedCells } from "./spatial.ts";

// Seamless noise octaves, built once in a scenery worker. Both the sky and
// the terrain use the same moving cloud field at 1100 m over the valley.
export function cloudField() {
  const size = 1024;
  const pixels = new Float32Array(size * size);
  let seed = 937;
  for (let n = 8, weight = 0.43; n <= 512; n *= 2, weight *= 0.58) {
    const grid = Float32Array.from(
      { length: n * n },
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    for (let j = 0; j < size; j++) {
      const y = (j * n) / size,
        row = Math.floor(y);
      const a = row * n,
        b = ((row + 1) % n) * n;
      const v = T.MathUtils.smoothstep(y - row, 0, 1);
      for (let i = 0; i < size; i++) {
        const x = (i * n) / size,
          l = Math.floor(x),
          r = (l + 1) % n;
        const u = T.MathUtils.smoothstep(x - l, 0, 1);
        const top = T.MathUtils.lerp(grid[a + l], grid[a + r], u);
        const bottom = T.MathUtils.lerp(grid[b + l], grid[b + r], u);
        pixels[j * size + i] += weight * T.MathUtils.lerp(top, bottom, v);
      }
    }
  }
  return Uint8Array.from(pixels, (p) => Math.min(255, p * 255));
}

function texture(data: Uint8Array, size: number) {
  const map = new T.DataTexture(data, size, size, T.RedFormat);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// One metre per texel, snapped to world coordinates. Keep the distant
// canopy shadows anchored while the detailed shadow camera follows the hiker.
export function alpineLight(field: Uint8Array) {
  const sun = new T.Vector3(-90, 62, -49).normalize();
  const clouds = texture(field, 1024);
  clouds.wrapS = clouds.wrapT = T.RepeatWrapping;
  const size = 1536;
  const shade = new Uint8Array(size * size);
  const canopy = texture(shade, size);
  const centre = new T.Vector2(Infinity, Infinity);
  const clock = { value: 0 };
  const uniforms = {
    solar: { value: sun },
    clouds: { value: clouds },
    clock,
    canopy: { value: canopy },
    canopyCentre: { value: centre },
  };
  function update(
    eye: XZ,
    time: number,
    forest: ReturnType<typeof streamedCells<Placement>>,
  ) {
    clock.value = time;
    const x = Math.round(eye.x / 64) * 64,
      z = Math.round(eye.z / 64) * 64;
    if (centre.x === x && centre.y === z) return;
    centre.set(x, z);
    shade.fill(0);
    for (const [tx, tz, s] of forest.nearby(x, z, size / 2)) {
      // Overlapping soft footprints narrow from the lower boughs to the tip.
      for (let k = 0; k < 6; k++) {
        const u = tx - x + size / 2 - (sun.x / sun.y) * k * 1.35 * s;
        const v = tz - z + size / 2 - (sun.z / sun.y) * k * 1.35 * s;
        const radius = (3.45 - k * 0.38) * s;
        for (
          let j = Math.max(0, Math.floor(v - radius));
          j < Math.min(size, v + radius);
          j++
        )
          for (
            let i = Math.max(0, Math.floor(u - radius));
            i < Math.min(size, u + radius);
            i++
          ) {
            const falloff =
              1 - ((u - i - 0.5) ** 2 + (v - j - 0.5) ** 2) / (radius * radius);
            const index = j * size + i;
            shade[index] = Math.max(shade[index], falloff * 255);
          }
      }
    }
    canopy.needsUpdate = true;
  }
  return { uniforms, update, sun };
}

const weather = `
uniform vec3 solar;
uniform sampler2D clouds;
uniform float clock;
vec2 cloudUV(vec3 p, vec3 ray) {
  vec2 hit = p.xz + ray.xz * (1100. - p.y) / max(ray.y,.02);
  return (hit + vec2(3.1,-.8) * clock) / vec2(5200.,3700.);
}
`;
export function skyMaterial(light: ReturnType<typeof alpineLight>) {
  return new T.ShaderMaterial({
    depthWrite: false,
    uniforms: light.uniforms,
    vertexShader: `
      varying vec3 direction;
      void main(){
        direction = mat3(modelMatrix) * position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:
      weather +
      `
      varying vec3 direction;
      void main(){
        vec3 ray=normalize(direction);
        float sun=max(dot(ray,solar),0.);
        float altitude=max(ray.y,0.);
        vec3 sky=mix(vec3(.81,.85,.86),vec3(.16,.42,.71),1.-exp(-3.4*altitude));
        vec2 uv=cloudUV(cameraPosition,ray);
        float body=texture2D(clouds,uv).r;
        float rim=texture2D(clouds,uv+.006*solar.xz).r;
        float veil=smoothstep(.48,.66,body)*smoothstep(.07,.38,altitude);
        vec3 cloud=mix(vec3(.59,.68,.78),vec3(1.,.98,.91),
          clamp(.78+4.5*(body-rim)-1.4*(body-.58),0.,1.));
        sky=mix(sky,cloud,veil*.9);
        sky+=vec3(1.,.76,.49)*(.22*pow(sun,6.)+.41*pow(sun,87.)
          +.55*pow(sun,850.)+smoothstep(.99989,.99997,sun))*(1.-veil*.72);
        gl_FragColor=vec4(sky,1.);
      }`,
  });
}

export function shadeMountains(
  shader: T.WebGLProgramParametersWithUniforms,
  light: ReturnType<typeof alpineLight>,
) {
  Object.assign(shader.uniforms, light.uniforms);
  shader.vertexShader =
    "varying vec3 landscape;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nlandscape=position;",
    );
  shader.fragmentShader =
    weather +
    `
    varying vec3 landscape;
    uniform sampler2D canopy;
    uniform vec2 canopyCentre;
  ` +
    shader.fragmentShader
      .replace(
        "#include <normal_fragment_begin>",
        `
      // Cross the rock grain with a second, coarser fracture pattern.
      vec2 ridge = landscape.xz * .007 + landscape.y * vec2(.003,.011);
      vec3 crag = texture2D(stone,ridge).rgb;
      float fissure = clamp((crag.r-.12)*3.,-.35,.4);
      float ledge = smoothstep(.06,.27,slope);
      float bare = smoothstep(59.,145.,landscape.y+60.*ledge+fissure*58.);
      float frost = smoothstep(138.,173.,landscape.y-52.*ledge+fissure*88.);
      vec3 cliff = crag * vec3(1.13,2.25,4.52) * (.8+texture2D(stone,ridge*.27).r*2.);
      vec3 snowfield = vec3(.83,.88,.96)*(.9+.28*fissure);
      diffuseColor.rgb = mix(diffuseColor.rgb * vec3(.80,.89,.83),
        mix(cliff, snowfield, frost), bare*.89);
      #include <normal_fragment_begin>
    `,
      )
      .replace(
        "#include <lights_lambert_fragment>",
        `
      vec3 relief=texture2D(stoneNormal,ridge).xyz*2.-1.;
      normal=normalize(mix(normal,tbn*relief,bare*(.78-.58*frost)));
      #include <lights_lambert_fragment>
    `,
      )
      .replace(
        "#include <lights_fragment_end>",
        `
      #include <lights_fragment_end>
      float dist=length(landscape-cameraPosition);
      vec2 offset=landscape.xz-canopyCentre;
      float trees=texture2D(canopy,offset/1536.+.5).r*(1.-smoothstep(635.,716.,length(offset)));
      float cover=texture2D(clouds,cloudUV(landscape,solar)).r;
      float cloudShade=smoothstep(.46,.69,cover)*smoothstep(30.,240.,dist);
      reflectedLight.directDiffuse *= (1.-.56*cloudShade)*(1.-.84*trees*smoothstep(42.,75.,dist));
      reflectedLight.indirectDiffuse *= 1.-.33*trees;
    `,
      )
      .replace(
        "#include <fog_fragment>",
        `
      // A low veil of mist separates overlapping ridges without washing out summits.
      float basin = 1.-smoothstep(38.,210.,landscape.y);
      float haze = 1.-exp(-dist*(.00036+.0004*basin)-dist*dist*.00000038);
      vec3 air = mix(vec3(.59,.71,.83),vec3(.82,.84,.83),basin);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,air,max(haze,smoothstep(1550.,2070.,dist)));
    `,
      );
}
