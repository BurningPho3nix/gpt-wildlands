import type { Quality } from "./quality.ts";
import type { Kit } from "./kit.ts";
import { compactMaterial } from "./compact.ts";
import * as T from "three";
import alps from "../assets/alpine.jpg";
import rock from "../assets/rock_face_diff.jpg";
import rockSmall from "../assets/rock_face_small.jpg";
import rockNormals from "../assets/rock_face_nor_gl.jpg";
import grass from "../assets/grass.jpg";
import earth from "../assets/grass_path_2_diff.jpg";
import bumps from "../assets/grass_path_2_nor_gl.jpg";
import timber from "../assets/brown_planks_03_diff.jpg";
import grain from "../assets/brown_planks_03_nor_gl.jpg";

export type Textures = Awaited<ReturnType<typeof surfaces>> & { kit: Kit };

export async function surfaces(scene: T.Scene, quality: Quality) {
  const loader = new T.TextureLoader();
  const [sky, leaf, dirt, normal, map, normalMap, graniteMap, graniteNormal] =
    await Promise.all([
      loader.loadAsync(
        quality.low
          ? new URL("../assets/alpine-small.jpg", import.meta.url).href
          : alps,
      ),
      loader.loadAsync(grass),
      loader.loadAsync(earth),
      quality.low ? null : loader.loadAsync(bumps),
      loader.loadAsync(timber),
      quality.low ? null : loader.loadAsync(grain),
      loader.loadAsync(quality.low ? rockSmall : rock),
      quality.low ? null : loader.loadAsync(rockNormals),
    ]);
  for (const t of [sky, leaf, dirt, map, graniteMap])
    t.colorSpace = T.SRGBColorSpace;
  for (const t of [
    leaf,
    dirt,
    normal,
    map,
    normalMap,
    graniteMap,
    graniteNormal,
  ]) {
    if (t) {
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = quality.detail === 2 ? 4 : 1;
    }
  }
  // Keep the full panorama for the sky, but prefilter a small copy for rough surfaces.
  // The panorama follows the eye. Fade the photographed ground into distant haze.
  sky.colorSpace = T.NoColorSpace;
  const dome = new T.Mesh(
    new T.SphereGeometry(3550, 48, 30).scale(-1, 1, 1),
    new T.ShaderMaterial({
      depthWrite: false,
      uniforms: { sky: { value: sky } },
      // Sky UVs and the unbounded haze coordinate are affine in UV at
      // any one elevation. Interpolate them, then ease the fade per pixel.
      vertexShader: `
        varying vec3 skyCoord;
        void main() {
          float summit = smoothstep(12., 130., cameraPosition.y);
          float base = .507 - .044 * summit;
          skyCoord = vec3(uv.x, uv.y + summit * .34 * (1. - uv.y),
                          (uv.y - base) / (.61 - base));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D sky;
        varying vec3 skyCoord;
        void main() {
          vec3 rgb = texture2D(sky, skyCoord.xy).rgb;
          gl_FragColor = vec4(mix(vec3(.69, .78, .88), rgb, smoothstep(0., 1., skyCoord.z)), 1.);
        }`,
    }),
  );
  dome.rotation.y = Math.PI / 2;
  dome.renderOrder = 999;
  scene.add(dome);
  if (quality.detail === 2) {
    const env = document.createElement("canvas");
    env.width = 512;
    env.height = 256;
    env.getContext("2d")!.drawImage(sky.image, 0, 0, 512, 256);
    scene.environment = new T.CanvasTexture(env);
    scene.environment.mapping = T.EquirectangularReflectionMapping;
    scene.environment.colorSpace = T.SRGBColorSpace;
    scene.environmentRotation.y = Math.PI / 2;
    scene.environmentIntensity = 0.43;
  }

  const granite = quality.low
    ? compactMaterial({ map: graniteMap })
    : new T.MeshStandardMaterial({
        map: graniteMap,
        vertexColors: true,
        normalMap: graniteNormal,
        roughness: 0.96,
      });
  dirt.repeat.set(78, 78);
  normal?.repeat.set(78, 78);
  if (quality.low) {
    const paint = compactMaterial();
    return {
      low: true,
      granite,
      mountains: compactMaterial({ map: leaf, highland: true }),
      land: compactMaterial({ map: dirt, leaf }),
      wood: compactMaterial({ map }),
      dome,
      coat: paint,
      metal: paint,
      rubber: paint,
      crate: paint,
    };
  }
  const land = new T.MeshLambertMaterial({
    map: dirt,
    normalMap: normal,
    normalScale: new T.Vector2(0.65, 0.65),
    vertexColors: true,
  });
  land.onBeforeCompile = (shader) => {
    shader.uniforms.leaf = { value: leaf };
    shader.fragmentShader =
      "uniform sampler2D leaf;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
 #ifdef GRASS_ONLY
 diffuseColor.rgb=texture2D(leaf,vMapUv*1.4).rgb*vec3(.88,1.26,.69)*vColor.g;
 #else
 vec3 soil=texture2D(map,vMapUv).rgb;
 vec3 grass=texture2D(leaf,vMapUv*1.4).rgb;
 diffuseColor.rgb=mix(soil*1.22,grass*vec3(.88,1.26,.69),vColor.r)*vColor.g;
 vec3 alpine=mix(vec3(.22,.195,.17),vec3(.72,.79,.87),smoothstep(.68,.92,vColor.b));
 diffuseColor.rgb=mix(diffuseColor.rgb,alpine*(.76+soil.r*.95),smoothstep(.04,.44,vColor.b));
 #endif`,
        )
        .replace("#include <color_fragment>", "");
  };
  const wood = new T.MeshStandardMaterial({
    map,
    normalMap,
    vertexColors: true,
    side: T.DoubleSide,
  });
  // Fine surface detail in object space so the grain follows moving equipment.
  const detail = dirt.clone();
  detail.colorSpace = T.NoColorSpace;
  detail.repeat.set(2, 2);
  const finish = (roughness: number, metalness: number, strength: number) => {
    const m = new T.MeshStandardMaterial({
      roughness,
      metalness,
      vertexColors: true,
      bumpMap: detail,
      bumpScale: strength,
    });
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
 #include <color_fragment>
 float wear=texture2D(bumpMap,vBumpMapUv).r;
 diffuseColor.rgb*=.62+.72*wear;`,
      );
    };
    return m;
  };
  const coat = finish(0.97, 0, 0.006),
    metal = finish(0.38, 0.47, 0.002),
    rubber = finish(0.56, 0.02, 0.005),
    crate = finish(0.86, 0.06, 0.008);
  return { granite, land, wood, dome, coat, metal, rubber, crate };
}
