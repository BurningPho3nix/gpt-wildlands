import { woodland, treeCell } from "./habitats.js";
import { crags } from "./crags.js";
import { climbable } from "./climbing.js";
import { partition, streamedCells } from "./spatial.js";
import { highlands, radius, elevation, sites } from "./highlands.js";
import { terrainLod } from "./compact.js";
import { forest } from "./forest.js";
import { ground, trail, terrainMesh } from "./trail.js";
import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { kit, mesh, station, V } from "./models.js";
export function valley(scene, world, R, textures, quality, state = {}) {
  // Static colliders belong to the outing. Rebuild only the visual meshes
  // when changing presets and keep the live tree and mountain colliders.
  const fixed = state.ready ? null : world;
  let seed = 942;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (o, x = 0, y = 0, z = 0) => {
    scene.add(o);
    o.position.set(x, y, z);
    return o;
  };
  const cd = R.ColliderDesc;
  const campDetails = new T.Group();
  scene.add(campDetails);
  function solid(g, x = 0, y = 0, z = 0, rock = false) {
    const m = add(mesh(g, textures.wood), x, y, z),
      p = g.attributes.position;
    const indices =
      g.index?.array || Uint32Array.from({ length: p.count }, (_, i) => i);
    const collider = fixed?.createCollider(
      cd.trimesh(p.array, new Uint32Array(indices)).setTranslation(x, y, z),
    );
    if (rock && collider) climbable(collider);
    return m;
  }
  const sun = add(new T.DirectionalLight(0xffedce, 3.2), 32, 48, 20);
  scene.add(sun.target);
  sun.castShadow = !!quality.shadows;
  Object.assign(sun.shadow.camera, {
    left: -36,
    right: 36,
    top: 36,
    bottom: -36,
    far: 140,
  });
  sun.shadow.mapSize.set(quality.shadows, quality.shadows);
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.00015;
  scene.add(new T.HemisphereLight(0xfffaff, 0x9392ba, 1.14));
  scene.fog = new T.FogExp2(0xb6c8d6, 0.007);

  const updateMountains = highlands(
    scene,
    world,
    R,
    quality,
    textures.mountains ?? textures.land,
    state,
  );
  const land = terrainMesh();
  const terrain = solid(land, 0, 0, 0, true);
  terrain.castShadow = false;
  terrain.material = textures.land;
  terrain.renderOrder = quality.low ? 1 : -2;
  const updateTerrain = quality.detail < 2 ? terrainLod(land) : null;
  for (const s of [-1, 1])
    for (const x of [true, false])
      fixed?.createCollider(
        cd
          .cuboid(x ? 0.5 : radius, 450, x ? radius : 0.5)
          .setTranslation(x ? s * radius : 0, 0, x ? 0 : s * radius),
      );
  crags(scene, fixed, R, textures);
  solid(station(true), -7, 0, -15);
  solid(station(false), 12, 0, -20);
  solid(station(false), -15, 0, 7);
  function prop(name, x, z, rotation = 0, scale = 1) {
    const { geometry, material } = textures.kit[name];
    const item = add(mesh(geometry, material), x, ground(x, z) - 0.018, z);
    campDetails.add(item);
    item.rotation.y = rotation;
    item.scale.setScalar(scale);
    return item;
  }
  prop("dome-camping-tent", 5.9, -12, -0.55, 1.21);
  fixed?.createCollider(
    cd.cuboid(1.48, 0.88, 1.52).setTranslation(5.9, 0.88, -12),
  );
  prop("hiking-backpack", -1.69, -2.16, -0.37);
  prop("metal-camping-lantern", -2.48, -2.24, 0.15);
  prop("hiking-backpack", 4.34, -10.65, 0.53, 0.85);
  prop("metal-camping-lantern", 4.85, -10.17);
  function instances(g, list, shadow = true) {
    if (quality.low || list.length < 350) return batch(g, list, shadow);
    for (const group of partition(list, 24).cells.values())
      batch(g, group, shadow);
  }
  const vegetation = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  function batch(g, list, shadow) {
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
    m.receiveShadow = true;
    m.castShadow = shadow;
    // Tiny flowers and individual blades only appear in the main view.
    if (!shadow) m.layers.set(3);
    campDetails.add(m);
    return m;
  }
  const trees = [
    [
      [-9, -5, 1.34, 0],
      [7, -6, 1.47, 0],
      [5, -14, 0.82, 1],
      [-13, -18, 1.4, 1],
    ],
    [],
    [],
  ];
  const rocks = [];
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
  const distant = [];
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
  const outer = (state.outer ??= streamedCells(
    [...trees.flat(), ...distant],
    100,
    treeCell,
  ));
  const activeTrees = (state.trees ??= new Map());
  let tile = "";
  function streamTrees(eye) {
    const key = Math.floor(eye.x / 30) + "," + Math.floor(eye.z / 30);
    if (tile === key) return;
    tile = key;
    const local = new Set(outer.nearby(eye.x, eye.z, 165));
    for (const tree of local) {
      const [x, z, s] = tree;

      if (!activeTrees.has(tree))
        activeTrees.set(
          tree,
          world.createCollider(
            cd
              .cylinder(3 * s, 0.23 * s)
              .setTranslation(x, elevation(x, z) + 3 * s, z),
          ),
        );
    }
    for (const tree of activeTrees.keys()) {
      if (!local.has(tree)) {
        world.removeCollider(activeTrees.get(tree), false);
        activeTrees.delete(tree);
      }
    }
  }
  const updateForest = forest(outer, rand, elevation, scene, quality);
  instances(
    kit((b, p, o, l, add) =>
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
    fixed?.createCollider(
      cd.ball(0.79 * s).setTranslation(x, ground(x, z) + 0.19 * s, z),
    );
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
    prop("mossy-boulder", x, z, x, s).position.y = y;
    fixed?.createCollider(cd.ball(0.79 * s).setTranslation(x, y, z));
  }
  const grass = [],
    flowers = [],
    gravel = [];
  for (let i = 0; i < quality.grass; i++) {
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
    else grass.push([x, z, s, rand() * 6]);
  }
  // One tapered triangle per blade, planted at the ground rather than
  // burying the lower half of a rectangular card.
  const tussock = kit((b, p, o, l, add) => {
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
  instances(tussock, grass, false);
  const updateCover = mountainCover(
    scene,
    quality,
    tussock,
    quality.low ? textures.coat : vegetation,
    textures.kit["mossy-boulder"],
  );
  instances(
    kit((b, p) => {
      p(0x417337, 0, 0.18, 0, 0.012, 0.39);
      p(0xffb20d, 0, 0.4, 0, 0.024, 0.044, 0.052, 6);
      p(0xfff3bb, 0.08, 0.29, 0, 0.047, 0.09, 0.078, 5);
    }),
    flowers,
    false,
  );
  instances(
    kit((b, p) => p(0xaf814e, 0, 0.006, 0, 0.072, 0.028, 0.052, 5)),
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
    mirror.material.fragmentShader = `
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
    function crop(camera) {
      let left = 1,
        bottom = 1,
        right = 0,
        top = 0;
      target.scissorTest = false;
      for (let i = 0; i < corners.count; i++) {
        point
          .fromBufferAttribute(corners, i)
          .applyMatrix4(mirror.matrixWorld)
          .project(camera);
        if (point.z < -1 || point.z > 1) return;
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
      target.scissor.set(x, y, Math.max(0, w), Math.max(0, h));
      target.scissorTest = true;
    }
    let last = -Infinity,
      skip = 0;
    mirror.onBeforeRender = function (renderer, scene, camera) {
      const now = performance.now();
      if (skip-- > 0 || now - last < (quality.low ? 50 : 33)) return;
      skip = quality.detail === 1 ? 2 : 1;
      crop(camera);
      last = now;
      reflect.call(this, renderer, scene, camera);
    };
  }
  mirror.camera.layers.enable(2);
  mirror.rotation.y = Math.PI;
  add(mesh(kit((b) => b(0x1d343a, 0, 2, 9.12, 7.3, 4, 0.2))));
  fixed?.createCollider(cd.cuboid(3.65, 2, 0.15).setTranslation(0, 2, 9.12));
  scene.fog.density = 0.00115;
  const offset = V(32, 48, 20);
  let shadowTime = -1,
    shadowFrame = 0;
  sun.shadow.autoUpdate = false;
  state.ready = true;
  return (t, eye) => {
    campDetails.visible =
      eye.x ** 2 + eye.z ** 2 < (quality.low ? 265 : 510) ** 2;
    terrain.visible =
      Math.max(Math.abs(eye.x), Math.abs(eye.z)) <
      (quality.detail === 2 ? 2100 : 1550);
    updateMountains(eye);
    streamTrees(eye);

    updateTerrain?.(eye);
    updateForest(eye);
    updateCover(eye);
    mirror.visible = eye.distanceTo
      ? eye.distanceTo(mirror.position) < 48
      : Math.hypot(eye.x, eye.z - 9) < 48;
    textures.dome.position.copy(eye);
    // Bound the shadow pass separately from the display rate. Refresh immediately on travel.
    if (
      !quality.low &&
      (shadowTime < 0 ||
        (++shadowFrame % (quality.detail === 2 ? 2 : 3) === 0 &&
          t - shadowTime >= 1 / 60) ||
        sun.target.position.distanceToSquared(eye) > 4)
    ) {
      shadowTime = t;
      sun.target.position.copy(eye);
      sun.position.copy(eye).add(offset);
      sun.shadow.needsUpdate = true;
    }
  };
}

// Retain a small patch of world-anchored ground cover around the hiker.
// Positions are seeded per cell, so crossing cells never reshuffles a meadow.
function mountainCover(scene, quality, grass, paint, rock) {
  const level = quality.detail,
    count = [38, 108, 236][level];
  const patches = streamedCells([], 10, (x, z, rand) => {
    const points = [];
    for (let i = 0; i < count; i++) {
      const a = x + rand() * 10,
        b = z + rand() * 10;
      if (Math.max(Math.abs(a), Math.abs(b)) < 175) continue;
      const h = elevation(a, b);
      const stone = i === 0;
      if (
        h > 136 ||
        (!stone && Math.sin(a * 0.84) + Math.cos(b * 0.75) < -0.54)
      )
        continue;
      points.push([
        a,
        b,
        stone ? 0.12 + rand() * 0.23 : 0.38 + rand() * 0.82,
        rand() * 6.28,
        h,
        stone,
      ]);
    }
    return points;
  });
  const reach = [14, 20, 24][level];
  const cover = new T.InstancedMesh(grass, paint, count * 36);
  // Reuse the boulder texture and geometry for small stones.
  const pebbles = new T.InstancedMesh(rock.geometry, rock.material, 36);
  const batches = [cover, pebbles];
  for (const m of batches) {
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.layers.set(3);
    scene.add(m);
  }
  const pose = new T.Object3D();
  let last = "";
  return (eye) => {
    const x = Math.round(eye.x / 6) * 6,
      z = Math.round(eye.z / 6) * 6,
      key = x + "," + z;
    if (key === last) return;
    last = key;
    for (const m of batches) m.count = 0;
    if (Math.max(Math.abs(x), Math.abs(z)) > 145 && eye.y < 175)
      for (const [a, b, size, angle, h, stone] of patches.nearby(x, z, reach)) {
        pose.position.set(a, h, b);
        pose.rotation.y = angle;
        pose.scale.setScalar(size);
        pose.updateMatrix();
        const m = stone ? pebbles : cover;
        m.setMatrixAt(m.count++, pose.matrix);
      }
    for (const m of batches) {
      m.visible = !!m.count;
      if (!m.visible) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, m.count * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  };
}
