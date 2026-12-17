import type { Scenery, prepareScenery } from "./workers.ts";
import type { AddShape, Placement } from "./world.ts";
import type { Quality } from "./quality.ts";
import type { Textures } from "./surfaces.ts";
import type { ModelName } from "./kit.ts";
import type { Jobs } from "./jobs.ts";
import {
  cropReflection,
  instanceVisibility,
  mainLayer,
  mirrorLayer,
} from "./visibility.ts";
import { meadow, mountainCover, outcrops, boulder } from "./understory.ts";
import { woodland, treeCell } from "./habitats.ts";
import { crags } from "./crags.ts";
import { unpack } from "./geometry.ts";
import { partition, streamedCells } from "./spatial.ts";
import { highlands, radius, elevation, sites } from "./highlands.ts";
import { terrainLod } from "./compact.ts";
import { forest } from "./forest.ts";
import { ground, trail } from "./trail.ts";
import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { kit, mesh, station, V } from "./models.ts";

export function valley(
  scene: T.Scene,
  textures: Textures,
  quality: Quality,
  state: Scenery,
  prepared: Awaited<ReturnType<typeof prepareScenery>>,
  jobs: Jobs,
  refresh: () => void,
) {
  // The simulation owns one collision world throughout graphics changes.
  const fixed: AddShape | null = state.ready
    ? null
    : (...shape) => state.shapes!.push(shape);
  const detailed = quality.detail === 2;
  const ultra = !!quality.ultra;
  const compact = quality.detail === 0;
  let seed = 942;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = <O extends T.Object3D>(o: O, x = 0, y = 0, z = 0) => {
    scene.add(o);
    o.position.set(x, y, z);
    return o;
  };

  const campDetails = new T.Group();
  scene.add(campDetails);
  function solid(g: T.BufferGeometry, x = 0, y = 0, z = 0, rock = false) {
    const m = add(mesh(g, textures.wood), x, y, z),
      p = g.attributes.position;
    fixed?.(
      "trimesh",
      [p.array, g.index?.array],
      [x, y, z],
      rock ? "terrain" : undefined,
    );
    return m;
  }
  const offset =
    textures.light?.sun.clone().multiplyScalar(118) ?? V(32, 48, 20);
  const sun = add(
    ultra
      ? new T.DirectionalLight(0xffdfa1, 6.15)
      : new T.DirectionalLight(0xffedce, 3.2),
  );
  sun.position.copy(offset);
  scene.add(sun.target);
  sun.castShadow = !!quality.shadows;
  const extent = ultra ? 64 : detailed ? 46 : 36;
  Object.assign(sun.shadow.camera, {
    left: -extent,
    right: extent,
    top: extent,
    bottom: -extent,
    far: ultra ? 260 : 140,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(quality.shadows, quality.shadows);
  sun.shadow.radius = detailed ? 2 : 1.4;
  sun.shadow.normalBias = detailed ? 0.023 : 0.035;
  sun.shadow.bias = -0.00015;
  scene.add(
    ultra
      ? new T.HemisphereLight(0xcbe4ff, 0xb29b81, 1.56)
      : new T.HemisphereLight(0xfffaff, 0x9392ba, 1.14),
  );
  scene.fog = new T.FogExp2(0xb6c8d6, ultra ? 0.00138 : 0.00115);

  const updateMountains = highlands(
    scene,
    fixed,
    quality,
    textures.mountains ?? textures.land,
    prepared.far,
    jobs,
  );
  const land = unpack(prepared.land);
  const terrain = solid(land, 0, 0, 0, true);
  terrain.castShadow = false;
  const grassOnly = textures.land.clone();
  grassOnly.onBeforeCompile = textures.land.onBeforeCompile;
  grassOnly.defines = { ...grassOnly.defines, GRASS_ONLY: 1 };
  if (
    grassOnly instanceof T.ShaderMaterial &&
    textures.land instanceof T.ShaderMaterial
  )
    grassOnly.uniforms = textures.land.uniforms;
  terrain.material = [textures.land, grassOnly];
  // Opaque foreground props write depth before the terrain's texture and
  // lighting work. Draw the camp before the mountain tiles and horizon.
  terrain.renderOrder = 0.5;
  // At 720p the small batches are faster to submit as-is on the Pi.
  const cull = !quality.low;
  let reflectedTerrain = terrain;
  if (cull) {
    // Share the original vertex buffers, but keep the reflection's draw range
    // independent of the primary view and of Rapier's complete index array.
    terrain.layers.set(mainLayer);
    const reflectedLand = new T.BufferGeometry();
    for (const [name, attr] of Object.entries(land.attributes))
      reflectedLand.setAttribute(name, attr);
    reflectedTerrain = add(mesh(reflectedLand, terrain.material));
    reflectedTerrain.layers.set(mirrorLayer);
    reflectedTerrain.castShadow = false;
    reflectedTerrain.renderOrder = terrain.renderOrder;
  }
  const updateLand = terrainLod(land, {
    detailed,
    cull,
    reflection: cull ? reflectedTerrain.geometry : null,
  });
  for (const s of [-1, 1])
    for (const x of [true, false])
      fixed?.(
        "cuboid",
        [x ? 0.5 : radius, 450, x ? radius : 0.5],
        [x ? s * radius : 0, 0, x ? 0 : s * radius],
      );
  crags(scene, fixed, textures, prepared.cliffs);
  solid(station(true), -7, 0, -15);
  solid(station(false), 12, 0, -20);
  solid(station(false), -15, 0, 7);
  function prop(
    name: ModelName,
    x: number,
    z: number,
    rotation = 0,
    scale = 1,
  ) {
    const { geometry, material } = textures.kit[name]!;
    const item = add(mesh(geometry, material), x, ground(x, z) - 0.018, z);
    campDetails.add(item);
    item.rotation.y = rotation;
    item.scale.setScalar(scale);
    return item;
  }
  prop("dome-camping-tent", 5.9, -12, -0.55, 1.21);
  fixed?.("cuboid", [1.48, 0.88, 1.52], [5.9, 0.88, -12]);
  prop("hiking-backpack", -1.69, -2.16, -0.37);
  prop("metal-camping-lantern", -2.48, -2.24, 0.15);
  prop("hiking-backpack", 4.34, -10.65, 0.53, 0.85);
  prop("metal-camping-lantern", 4.85, -10.17);
  const vegetation = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  function instances(g: T.BufferGeometry, list: Placement[], shadow = true) {
    // Pack nearby ground cover together without splitting it into draw calls.
    const clustered = cull && !shadow && list.length > 450;
    if (clustered) list = [...partition(list, 5).cells.values()].flat();
    const m = new T.InstancedMesh(
        g,
        quality.low ? textures.coat : vegetation,
        list.length,
      ),
      dummy = new T.Object3D();
    list.forEach(([x, z, s, a], i) => {
      dummy.position.set(x, ground(x, z), z);
      dummy.scale.setScalar(s);
      dummy.rotation.y = a;
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    if (clustered) m.userData.patchSize = 5;
    m.receiveShadow = true;
    m.castShadow = shadow;
    campDetails.add(m);
    return m;
  }
  const trees: Placement[][] = [
    [
      [-9, -5, 1.34, 0],
      [7, -6, 1.47, 0],
      [5, -14, 0.82, 1],
      [-13, -18, 1.4, 1],
    ],
    [],
    [],
  ];
  const rocks: Placement[] = [];
  for (let i = 0; i < 900; i++) {
    const x = rand() * 290 - 145,
      z = rand() * 290 - 145;
    if (
      Math.hypot(x - 150, z + 36) < 14 ||
      Math.abs(x - trail(z)) < 4 ||
      (Math.abs(x) < 18 && Math.abs(z) < 24)
    )
      continue;
    if (i % 6 === 0) rocks.push([x, z, 0.5 + rand() * 2, rand() * 6]);
    else trees[i % 3].push([x, z, 0.65 + rand() * 1.27, rand() * 6]);
  }
  const distant: Placement[] = [];
  for (let i = 0; i < 12000; i++) {
    const x = rand() * 2390 - 1195,
      z = rand() * 2390 - 1195;
    if (
      Math.max(Math.abs(x), Math.abs(z)) < 151 ||
      elevation(x, z) > 115 ||
      sites.some(([, a, b]) => Math.hypot(x - a, z - b + 10) < 23)
    )
      continue;
    if (!woodland(x, z)) continue;
    distant.push([x, z, 0.88 + rand() * 1.35, rand() * 6.28]);
  }
  // Give the lowland trailheads a stand of cedars just past the clearing.
  for (const [, x, z] of sites.slice(7, 9))
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4,
        r = 19 + (i % 6) * 3.1;
      const tx = x + Math.sin(a) * r,
        tz = z + Math.cos(a) * r;
      if (distant.every(([u, v]) => (tx - u) ** 2 + (tz - v) ** 2 > 9))
        distant.push([tx, tz, 1 + 0.7 * Math.sin(i + 3) ** 2, a]);
    }
  const points = (state.points ??= [...trees.flat(), ...distant]);
  const outer = (state.outer ??= streamedCells(points, 100, treeCell));
  const updateForest = forest(
    outer,
    rand,
    elevation,
    scene,
    quality,
    prepared.needles,
    textures.light,
  );
  if (compact)
    instances(
      kit((_box, _pole, _oval, _beam, add) =>
        add(
          new T.IcosahedronGeometry(1, quality.detail).scale(0.98, 0.79, 0.78),
          0x696d77,
          0,
          0.19,
          0,
        ),
      ),
      rocks,
    );
  for (const [x, z, s] of rocks)
    fixed?.("ball", [0.79 * s], [x, ground(x, z) + 0.19 * s, z]);
  const campRocks: [...Placement, number][] = [];
  for (const [x, z, s] of [
    [-4.9, -8, 0.85],
    [3.75, -6, 0.62],
    [4.63, -6.8, 0.34],
    [7.34, -4, 1.08],
    [-9, -2, 0.79],
    [-3.4, 2, 0.48],
    [4, 4, 0.72],
  ]) {
    const y = ground(x, z) + 0.35 * s;
    if (!compact) campRocks.push([x, z, s, x, 0.35]);
    else prop("mossy-boulder", x, z, x, s).position.y = y;
    fixed?.("ball", [0.79 * s], [x, y, z]);
  }
  if (!compact) {
    outcrops(
      campDetails,
      rocks,
      textures.granite,
      quality.cinematic ? 9 : ultra ? 6 : 4,
    );
    outcrops(
      campDetails,
      campRocks,
      textures.granite,
      quality.cinematic ? 16 : ultra ? 12 : 8,
    );
  }
  const grass: Placement[] = [],
    flowers: Placement[] = [],
    gravel: Placement[] = [];
  for (let i = 0; i < quality.campScatter; i++) {
    const r = rand() ** 1.25 * 66,
      a = rand() * 6.28,
      x = r * Math.sin(a),
      z = r * Math.cos(a) - 5;
    const d = Math.abs(x - trail(z));
    if (d < 1.6) {
      if (rand() < 0.09) gravel.push([x, z, 0.3 + rand(), a]);
      continue;
    }
    if (d < 2.1 && rand() < 0.5) continue;
    const s = 0.33 + rand() ** 2 * 0.72;
    if (rand() < 0.037) flowers.push([x, z, s, a]);
    else if (compact) grass.push([x, z, s, rand() * 6]);
  }
  // One tapered triangle per blade, planted at the ground rather than
  // burying the lower half of a rectangular card.
  const tussock =
    compact &&
    kit((_box, _pole, _oval, _beam, add) => {
      for (let i = -3; i <= 3; i++) {
        const blade = new T.BufferGeometry();
        const height = 0.18 + rand() * 0.19;
        blade.setAttribute(
          "position",
          new T.Float32BufferAttribute(
            [-0.021, -0.025, 0, 0.021, -0.025, 0, 0.028, height, 0.044],
            3,
          ),
        );
        blade.setAttribute(
          "uv",
          new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2),
        );
        blade.computeVertexNormals();
        add(
          blade,
          [0x69752f, 0x749129, 0x9ca645][(i + 3) % 3],
          i * 0.056,
          0,
          rand() * 0.15,
          0,
          rand() * 3,
          -i * 0.17,
        );
      }
    });
  if (tussock) instances(tussock, grass, false);
  let coverChanged = false;
  function refreshCover() {
    // Cover can arrive after the initial reflection, even while paused.
    coverChanged = true;
    refresh();
  }
  const updateCover = tussock
    ? mountainCover(
        scene,
        tussock,
        textures.coat,
        textures.kit["mossy-boulder"]!,
        jobs,
        refreshCover,
      )
    : meadow(
        scene,
        textures.granite,
        jobs,
        quality.cinematic ? 3 : ultra ? 2 : 1,
        refreshCover,
      );
  instances(
    kit((_box, p, _oval, _beam, add) => {
      if (!compact) {
        p(0x587334, 0, 0.18, 0, 0.006, 0.42, 0.003, 4);
        p(0xe4a324, 0, 0.4, 0, 0.018, 0.024, 0.013, 6);
        // A shallow cup of overlapping petals and two pointed stem leaves.
        const petals = detailed ? 10 : 6;
        for (let i = 0; i < petals; i++) {
          const angle = (i * Math.PI * 2) / petals;
          const petal = new T.CircleGeometry(1, detailed ? 6 : 4)
            .scale(0.029, 0.014, 1)
            .rotateX(-Math.PI / 2)
            .translate(0.035, 0, 0)
            .rotateZ(0.19 + 0.16 * Math.sin(i * 5));
          add(petal, i % 2 ? 0xfff9db : 0xffebbe, 0, 0.398, 0, 0, angle);
        }
        for (let i = 0; i < 2; i++) {
          const leaf = new T.CircleGeometry(1, 4)
            .scale(0.075, 0.021, 1)
            .rotateX(-Math.PI / 2)
            .translate(0.075, 0, 0)
            .rotateZ(0.45);
          add(leaf, 0x7d9835, 0, 0.12 + i * 0.089, 0, 0, i * 2.8);
        }
        return;
      }
      p(0x417337, 0, 0.18, 0, 0.012, 0.39);
      p(0xffb20d, 0, 0.4, 0, 0.024, 0.044, 0.052, 6);
      p(0xfff3bb, 0.08, 0.29, 0, 0.047, 0.09, 0.078, 5);
    }),
    flowers,
    false,
  );
  if (!compact) {
    const chips = instances(
      boulder(5, 0).scale(0.065, 0.024, 0.052),
      gravel,
      false,
    );
    chips.material = textures.granite;
  } else
    instances(
      kit((_box, p) => p(0xaf814e, 0, 0.006, 0, 0.072, 0.028, 0.052, 5)),
      gravel,
      false,
    );
  const mirror = add(
    new Reflector(new T.PlaneGeometry(7, 3.8), {
      textureWidth: quality.mirror,
      textureHeight: quality.mirror * 0.5625,
      multisample: 0,
      color: quality.low ? 0x92979c : 0xb7bdc2,
    }),
    0,
    2,
    9,
  );
  mirror.renderOrder = -5;
  if (quality.low) {
    // Compact materials already produce display-space RGB.
    (mirror.material as T.ShaderMaterial).fragmentShader = `
      uniform sampler2D tDiffuse;
      varying vec4 vUv;
      void main(){gl_FragColor=vec4(texture2DProj(tDiffuse,vUv).rgb*vec3(.95,.98,1.),1.);}`;
    // Full 720p main view, cached offscreen reflection. The projector matrix
    // stays paired with its texture, including between reflection updates.
    mirror.getRenderTarget().texture.type = T.UnsignedByteType;
  }
  {
    const reflect = mirror.onBeforeRender;
    const target = mirror.getRenderTarget();
    const corners = mirror.geometry.attributes.position;
    const point = V();
    // The virtual camera reverses horizontal coordinates. Shade only the
    // rectangle sampled by the glass, allowing for bilinear filtering.
    function crop(camera: T.Camera) {
      let left = 1,
        bottom = 1,
        right = 0,
        top = 0;
      target.scissorTest = false;
      target.viewport.set(0, 0, target.width, target.height);
      for (let i = 0; i < corners.count; i++) {
        point
          .fromBufferAttribute(corners, i)
          .applyMatrix4(mirror.matrixWorld)
          .project(camera);
        if (point.z < -1 || point.z > 1) return true;
        const u = 0.5 - 0.5 * point.x,
          v = 0.5 + 0.5 * point.y;
        left = Math.min(left, u);
        right = Math.max(right, u);
        bottom = Math.min(bottom, v);
        top = Math.max(top, v);
      }
      const x = Math.max(0, Math.floor(target.width * left) - 2);
      const y = Math.max(0, Math.floor(target.height * bottom) - 2);
      const w = Math.min(target.width, Math.ceil(target.width * right) + 2) - x;
      const h = Math.min(target.height, Math.ceil(target.height * top) + 2) - y;
      if (w <= 0 || h <= 0) return false;
      target.scissor.set(x, y, w, h);
      target.viewport.copy(target.scissor);
      target.scissorTest = true;
      return true;
    }
    let last = -Infinity,
      skip = 0;
    mirror.onBeforeRender = function (renderer, scene, camera, ...rest) {
      const now = performance.now();
      if (
        !coverChanged &&
        (skip-- > 0 || now - last < (quality.low ? 50 : ultra ? 16 : 33))
      )
        return;
      skip = ultra ? 0 : 1;
      const reflection = mirror.getReflectionCamera(camera);
      reflection.layers.set(0);
      reflection.layers.enable(2);
      reflection.layers.enable(mirrorLayer);
      if (!crop(camera)) return;
      coverChanged = false;
      last = now;
      // The main render just updated the entire world, including animated
      // skeletons. The separate virtual camera still updates normally.
      const autoUpdate = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      try {
        reflect.call(this, renderer, scene, camera, ...rest);
      } finally {
        scene.matrixWorldAutoUpdate = autoUpdate;
      }
    };
  }

  mirror.rotation.y = Math.PI;
  add(mesh(kit((b) => b(0x1d343a, 0, 2, 9.12, 7.3, 4, 0.2))));
  fixed?.("cuboid", [3.65, 2, 0.15], [0, 2, 9.12]);
  let shadowTime = -1,
    shadowFrame = 0;
  sun.shadow.autoUpdate = false;
  const centre = V();
  if (cull)
    instanceVisibility(scene, sun, (main, frustum, reuse) => {
      if (terrain.visible) updateLand(centre, frustum, reuse, main);
    });
  const prepareView = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, scene, camera, ...rest) {
    // WebGLRenderer passes the current render target to Scene, unlike Mesh.
    const target: unknown = rest[0];
    const mirrorTarget = mirror.getRenderTarget();
    if (target === mirrorTarget && mirrorTarget.scissorTest)
      cropReflection(camera, mirrorTarget);
    prepareView.call(this, renderer, scene, camera, ...rest);
  };
  state.ready = true;
  function animate(
    t: number,
    eye: T.Vector3Like & Partial<Pick<T.Vector3, "distanceTo">>,
  ) {
    campDetails.visible =
      eye.x ** 2 + eye.z ** 2 < (quality.low ? 265 : 510) ** 2;
    reflectedTerrain.visible = terrain.visible =
      Math.max(Math.abs(eye.x), Math.abs(eye.z)) <
      (quality.cinematic ? 3050 : ultra ? 2550 : detailed ? 2100 : 1550);
    updateMountains(eye);

    if (cull) centre.copy(eye);
    else updateLand(eye);
    textures.light?.update(eye, t, outer);
    updateForest(eye);
    updateCover(eye, t);
    mirror.visible = eye.distanceTo
      ? eye.distanceTo(mirror.position) < 48
      : Math.hypot(eye.x, eye.z - 9) < 48;
    textures.dome.position.copy(eye);
    // Bound the shadow pass separately from the display rate. Refresh immediately on travel.
    if (
      !quality.low &&
      (shadowTime < 0 ||
        (++shadowFrame % (ultra ? 1 : 2) === 0 && t - shadowTime >= 1 / 60) ||
        sun.target.position.distanceToSquared(eye) > 4)
    ) {
      shadowTime = t;
      sun.target.position.copy(eye);
      sun.position.copy(eye).add(offset);
      sun.shadow.needsUpdate = true;
    }
  }
  animate.preload = updateMountains.preload;
  return animate;
}
