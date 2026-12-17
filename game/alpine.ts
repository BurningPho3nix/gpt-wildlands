import type { snowpack } from "./snow.ts";
import * as T from "three";
import { elevation, radius } from "./highlands.ts";
import type { Placement, XZ } from "./world.ts";
import type { streamedCells } from "./spatial.ts";

const sun = new T.Vector3(-44, 49, -93).normalize();
const gridSize = (2 * radius) / 10 + 1;

// Sweep the same ten-metre height grid as the terrain, following the sun
// from negative Z. Interpolate the incoming horizon between adjacent rays.
// A scenery worker does this once instead of rendering a 10 km shadow map.
export function ridgeShade() {
  const values = new Uint8Array(gridSize ** 2);
  const horizon = new Float32Array(gridSize).fill(-Infinity);
  const drop = (10 * sun.y) / -sun.z;
  const blend = sun.x / sun.z;
  for (let j = 0; j < gridSize; j++) {
    // Right to left so both inputs still belong to the preceding row.
    for (let i = gridSize - 1; i >= 0; i--) {
      const height = elevation(i * 10 - radius, j * 10 - radius);
      const incoming =
        horizon[i] * (1 - blend) + horizon[Math.max(0, i - 1)] * blend - drop;
      horizon[i] = Math.max(height, incoming);
      values[j * gridSize + i] =
        255 * T.MathUtils.smoothstep(incoming - height, 0.2, 6);
    }
  }
  return values;
}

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
export function alpineLight(
  field: Uint8Array,
  shadows: Uint8Array,
  cinematic = false,
) {
  const ridges = texture(shadows, gridSize);
  const clouds = texture(field, 1024);
  clouds.wrapS = clouds.wrapT = T.RepeatWrapping;
  const size = cinematic ? 2880 : 2176;
  const shade = new Uint8Array(size * size);
  const canopy = texture(shade, size);
  const centre = new T.Vector2(Infinity, Infinity);
  const clock = { value: 0 };
  const uniforms = {
    solar: { value: sun },
    ridges: { value: ridges },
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
// Apply the same depth and altitude dependent haze to the trees and the
// ground below them, including the moving banks of mist in the valleys.
export function alpineHaze(
  shader: T.WebGLProgramParametersWithUniforms,
  light: ReturnType<typeof alpineLight>,
) {
  Object.assign(shader.uniforms, light.uniforms);
  shader.fragmentShader =
    weather +
    `
    varying vec3 landscape;
    vec3 aerialPerspective(vec3 color, vec3 point) {
      vec3 ray=point-cameraPosition;
      float dist=length(ray);
      float basin=1.-smoothstep(38.,210.,point.y);
      float bank=texture2D(clouds,point.xz*.00082+clock*.00037).r;
      float mist=basin*smoothstep(.26,.65,bank)*smoothstep(80.,660.,dist);
      float haze=1.-exp(-dist*(.00009+.00025*basin)-dist*dist*.00000016-.22*mist);
      float glare=pow(max(0.,dot(normalize(ray),solar)),5.);
      vec3 air=mix(vec3(.26,.41,.62),vec3(.58,.68,.77),basin);
      air=mix(air,vec3(.55,.63,.73),smoothstep(1700.,2550.,dist));
      air+=vec3(.36,.19,.09)*glare;
      return mix(color,air,max(haze,smoothstep(1980.,2560.,dist)));
    }
  ` +
    shader.fragmentShader.replace(
      "#include <fog_fragment>",
      "gl_FragColor.rgb=aerialPerspective(gl_FragColor.rgb,landscape);",
    );
}

export function skyMaterial(
  light: ReturnType<typeof alpineLight>,
  cinematic = false,
) {
  const layers = cinematic ? 20 : 10;
  return new T.ShaderMaterial({
    depthWrite: false,
    defines: cinematic ? { CINEMATIC: 1 } : {},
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
        vec3 sky=mix(vec3(.77,.815,.87),vec3(.078,.31,.60),1.-exp(-3.95*altitude));
        vec2 uv=cloudUV(cameraPosition,ray);
        float high=texture2D(clouds,uv*vec2(.73,2.1)+vec2(.22,-.13)).r;
        sky=mix(sky,vec3(.88,.9,.98),.22*smoothstep(.43,.71,high)*smoothstep(.05,.4,altitude));
        sky+=vec3(1.,.70,.35)*(.29*pow(sun,4.)+.58*pow(sun,36.)
          +1.4*pow(sun,540.)+3.*smoothstep(.9999,.99998,sun));
        sky=sRGBTransferEOTF(vec4(sky,1.)).rgb;

        // March the cloud deck from its underside. The projected wind
        // matches the cloud shadows on the ground. Higher slices have
        // narrower, brighter tops and drift across the line of sight.
        vec2 shift=ray.xz/max(ray.y,.32)*vec2(.028,.039);
        vec2 towards=solar.xz/solar.y*vec2(.012,.017);
        float through=1.;
        vec3 vapor=vec3(0.);
        float fade=smoothstep(.075,.36,altitude);
        // Use the unjittered footprint. Differences between neighbouring
        // ray offsets would otherwise blur the cloud edges at high resolution.
        vec2 dx=dFdx(uv), dy=dFdy(uv);
        float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        for(int i=0;i<${layers};i++){
          float h=(float(i)+jitter)/${layers}.;
          vec2 p=uv+shift*(h-.43);
          float mass=textureGrad(clouds,p,dx,dy).r;
          float detail=textureGrad(clouds,3.8*p+vec2(h*.053,h*.086),3.8*dx,3.8*dy).r;
          float density=mass+.21*(detail-.46)-.6*(h-.38)*(h-.38);
          #ifdef CINEMATIC
            float wisps=textureGrad(clouds,13.*p+vec2(h*.32,-h*.13),13.*dx,13.*dy).r;
            density+=.115*(wisps-.49);
            float alpha=fade*.35*smoothstep(.498,.642,density);
          #else
            float alpha=fade*.54*smoothstep(.493,.635,density);
          #endif
          float shadow=textureGrad(clouds,p+towards*(1.-h),dx,dy).r;
          float lit=clamp(.12+h*1.03+(mass-shadow)*3.8-.92*(mass-.56),0.,1.);
          vec3 cloud=mix(vec3(.15,.23,.38),vec3(1.34,1.22,1.04),lit);
          cloud+=vec3(1.,.76,.46)*pow(sun,14.)*(.17+.47*lit);
          #ifdef CINEMATIC
            float occluder=textureGrad(clouds,p+2.4*towards*(1.-h),dx,dy).r;
            cloud*=1.-.34*smoothstep(.49,.69,occluder)*(1.-h);
            cloud+=vec3(.71,.61,.45)*pow(sun,9.)*smoothstep(.10,.24,density-shadow);
          #endif
          vapor+=through*alpha*cloud;
          through*=1.-alpha;
        }
        gl_FragColor=vec4(sky*through+vapor,1.);
      }`,
  });
}

export function shadeMountains(
  shader: T.WebGLProgramParametersWithUniforms,
  light: ReturnType<typeof alpineLight>,
  pack?: ReturnType<typeof snowpack>,
) {
  const canopySize = light.uniforms.canopy.value.image.width;
  if (pack) {
    alpineHaze(shader, light);
    Object.assign(shader.uniforms, pack.uniforms);
    shader.fragmentShader =
      "#define WIND_PACKED\nuniform sampler2D powder,tracks;\nuniform vec2 trackCentre;\n" +
      shader.fragmentShader;
  }
  Object.assign(shader.uniforms, light.uniforms);
  shader.vertexShader =
    "varying vec3 landscape;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nlandscape=position;",
    );
  shader.fragmentShader =
    (pack ? "" : weather + "\nvarying vec3 landscape;\n") +
    `
    uniform sampler2D canopy, ridges;
    uniform vec2 canopyCentre;
  ` +
    shader.fragmentShader
      .replace(
        "#include <normal_fragment_begin>",
        `
      // Cross the rock grain with a second, coarser fracture pattern.
      vec2 ridge = landscape.xz * .007 + landscape.y * vec2(.003,.011);
      // Project up steep faces as well as over horizontal ground.
      vec2 wall = vec2(landscape.x*.018+landscape.z*.011,landscape.y*.028);
      wall.y+=.045*sin(wall.x*5.)+.17*wall.x;
      float vertical=smoothstep(.048,.22,slope);
      vec3 crag = mix(texture2D(stone,ridge).rgb,texture2D(stone,wall).rgb,vertical);
      float fissure = clamp((crag.r-.12)*3.,-.35,.4);
      float ledge = smoothstep(.06,.27,slope);
      float bare = smoothstep(59.,145.,landscape.y+60.*ledge+fissure*58.);
      float gully=texture2D(stone,ridge*2.7).r;
      float drift=landscape.y-76.*ledge+fissure*95.+(gully-.14)*67.;
      float frost = smoothstep(135.,156.,drift);
      vec3 cliff = crag * vec3(1.13,2.25,4.52) * (.8+texture2D(stone,ridge*.27).r*2.);
      cliff*=mix(vec3(.72,.79,.91),vec3(1.13,1.02,.92),smoothstep(.05,.25,gully));
      vec3 snowfield = vec3(.78,.87,1.)*(.87+.28*fissure+.36*gully);
      diffuseColor.rgb = mix(diffuseColor.rgb * vec3(.80,.89,.83),
        mix(cliff, snowfield, frost), bare*.89);
      #ifdef WIND_PACKED
        // Lee slopes retain powder while sunlit faces expose darker bands.
        vec3 faceNormal=normalize(vNormal)*mat3(viewMatrix);
        float exposureToSun=dot(faceNormal,solar);
        mat2 wind=mat2(.84,-.543,.543,.84);
        vec2 p=wind*landscape.xz;
        vec4 banked=texture2D(powder,p*.021);
        vec2 warped=p+.95*banked.b+vec2(.16,.11)*sin(1.7*p.yx+.28*p);
        vec4 drifts=texture2D(powder,warped*.185);
        vec4 flakes=texture2D(powder,mat2(.64,.77,-.77,.64)*warped*1.16);
        float windLoad=(banked.b-.5)*50.+(drifts.b-.5)*7.-18.*(exposureToSun-.4);
        float snowline=landscape.y+windLoad+(gully-.14)*67.+fissure*58.-62.*ledge;
        frost=smoothstep(133.,150.,snowline)*(1.-smoothstep(.36,.64,slope));
        float closeUp=1.-smoothstep(8.,56.,length(vViewPosition));
        vec2 local=(landscape.xz-trackCentre)/16.+.5;
        float printDepth=texture2D(tracks,local).r;
        vec2 tread=vec2(textureOffset(tracks,local,ivec2(1,0)).r-textureOffset(tracks,local,ivec2(-1,0)).r,
                        textureOffset(tracks,local,ivec2(0,1)).r-textureOffset(tracks,local,ivec2(0,-1)).r);
        vec2 bump=(((banked.rg-.5)*.12+(drifts.rg-.5)*.20+(flakes.rg-.5)*mat2(.64,.77,-.77,.64)*.21*closeUp)*wind)+.53*tread;
        vec3 snowNormal=normalize(faceNormal+vec3(bump.x,0.,bump.y));
        float driftHeight=.57*banked.b+.33*drifts.b+.10*flakes.b;
        vec3 snowAlbedo=mix(vec3(.69,.78,.85),vec3(.93,.955,.985),smoothstep(.11,.82,driftHeight));
        snowAlbedo*=1.-.35*printDepth;
        // A separate snow albedo and normal keep dirt and stone off the drifts.
        diffuseColor.rgb=mix(diffuseColor.rgb,mix(cliff,snowAlbedo,frost),bare);
      #endif
      #include <normal_fragment_begin>
    `,
      )
      .replace(
        "#include <lights_lambert_fragment>",
        `
      vec3 relief=mix(texture2D(stoneNormal,ridge).xyz,texture2D(stoneNormal,wall).xyz,vertical)*2.-1.;
      normal=normalize(mix(normal,tbn*relief,bare*(.78-.58*frost)));
      #ifdef WIND_PACKED
        normal=normalize(mix(normal,mat3(viewMatrix)*snowNormal,frost*bare));
      #endif
      #include <lights_lambert_fragment>
    `,
      )
      .replace(
        "#include <lights_fragment_end>",
        `
      #include <lights_fragment_end>
      float dist=length(landscape-cameraPosition);
      vec2 offset=landscape.xz-canopyCentre;
      float trees=texture2D(canopy,offset/${canopySize}.+.5).r*(1.-smoothstep(${canopySize / 2 - 198}.,${canopySize / 2 - 92}.,length(offset)));
      float shade=texture2D(ridges,landscape.xz/${gridSize * 10}.+.5).r;
      float cover=texture2D(clouds,cloudUV(landscape,solar)).r;
      float cloudShade=smoothstep(.46,.69,cover)*smoothstep(30.,240.,dist);
      reflectedLight.directDiffuse *= (1.-.89*shade)*(1.-.59*cloudShade)*(1.-.84*trees*smoothstep(42.,75.,dist));
      reflectedLight.indirectDiffuse *= (1.-.38*trees)*(1.-.29*shade);
      #ifdef WIND_PACKED
        vec3 eyeRay=normalize(cameraPosition-landscape);
        float sheen=pow(max(0.,dot(normalize(solar+eyeRay),snowNormal)),16.);
        float sparkle=smoothstep(.81,.985,flakes.a)*closeUp;
        sparkle*=smoothstep(.2,.82,dot(snowNormal,eyeRay)+flakes.r-.4);
        // Sunlit facets glint, shaded powder picks up diffuse blue skylight.
        reflectedLight.directDiffuse*=1.+bare*frost*(.31*sheen+sparkle*(.83+2.*sheen));
        reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.995,1.,1.015),bare*frost);
      #endif
    `,
      )
      .replace(
        "#include <fog_fragment>",
        `
      // A low veil of mist separates overlapping ridges without washing out summits.
      float basin = 1.-smoothstep(38.,210.,landscape.y);
      float bank=texture2D(clouds,landscape.xz*.00082+clock*.00037).r;
      float mist=basin*smoothstep(.26,.65,bank)*smoothstep(80.,660.,dist);
      float haze = 1.-exp(-dist*(.00011+.00033*basin)-dist*dist*.00000023-.28*mist);
      float glare=pow(max(0.,dot(normalize(landscape-cameraPosition),solar)),5.);
      vec3 air = mix(vec3(.26,.41,.62),vec3(.58,.68,.77),basin);
      air+=vec3(.36,.19,.09)*glare;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,air,max(haze,smoothstep(1550.,2070.,dist)));
    `,
      );
}
