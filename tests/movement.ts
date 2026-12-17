import assert from "node:assert/strict";
import R from "@dimforge/rapier3d-compat";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BoxGeometry,
  Color,
  DirectionalLight,
  Frustum,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SkinnedMesh,
  type Box3,
  type BufferGeometry,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { alpineLight } from "../game/alpine.ts";
import { carry, cast, placeCargo, targetCargo } from "../game/cargo.ts";
import { climbable } from "../game/climbing.ts";
import { terrainLod } from "../game/compact.ts";
import { installShapes, terrainContacts } from "../game/contacts.ts";
import {
  column,
  cragGeometry,
  cragSites,
  crags,
  weatherGranite,
} from "../game/crags.ts";
import type { PlaySound } from "../game/footsteps.ts";
import { spruceCrown } from "../game/forest.ts";
import { unpack as unpackGeometry } from "../game/geometry.ts";
import { localPopulation, population, treeCell } from "../game/habitats.ts";
import { herdFactory, type AnimalKit } from "../game/herd.ts";
import {
  elevation,
  highlands,
  horizonRows,
  horizonStrip,
  joinHorizon,
  mountainMesh,
  mountainShape,
  radius,
  sites,
  terrainStream,
  tileSize,
} from "../game/highlands.ts";
import { rig } from "../game/hiker.ts";
import { prepare, type Prop } from "../game/kit.ts";
import { size, survey } from "../game/map.ts";
import { V, station } from "../game/models.ts";
import { movement } from "../game/movement.ts";
import { isPreset, profiles } from "../game/quality.ts";
import {
  readOuting,
  record,
  restoreOuting,
  saveKey,
  saveOuting,
} from "../game/save.ts";
import { snowpack } from "../game/snow.ts";
import { partition, streamedCells } from "../game/spatial.ts";
import { species, type Species } from "../game/species.ts";
import { terrainMesh, trail } from "../game/trail.ts";
import { decodeSave, encodeSave, installSave } from "../game/transfer.ts";
import {
  boulder,
  meadow,
  meadowCell,
  meadowTuft,
  lupine,
  fern,
  oatGrass,
} from "../game/understory.ts";
import {
  cropReflection,
  instanceVisibility,
  mainLayer,
  mirrorLayer,
  shadowLayer,
} from "../game/visibility.ts";
import { wildlifeView } from "../game/wildlife-view.ts";
import { wildlifeSimulation } from "../game/wildlife.ts";
import { sceneryPool, workerBudget } from "../game/workers.ts";
import { type CollisionShape, type Placement } from "../game/world.ts";

await R.init();
function setup(land?: BufferGeometry) {
  const w = new R.World(V(0, -16, 0));
  if (land)
    installShapes(w, [
      [
        "trimesh",
        [land.attributes.position.array, land.index!.array],
        [0, 0, 0],
        "terrain",
      ],
    ]);
  else
    w.createCollider(
      R.ColliderDesc.cuboid(150, 0.5, 150).setTranslation(0, -0.5, 0),
    );
  const sounds: Parameters<PlaySound>[] = [];
  const motion = movement(w, (...args) => sounds.push(args));
  const tick = (frames: number, ...keys: string[]) => {
    for (let i = 0; i < frames; i++) {
      motion.advance((k: string) => Number(keys.includes(k)), 0, false);
      w.step();
    }
    return motion.player.translation();
  };
  tick(10);
  return { motion, tick, w, sounds };
}
test("contacts follow the trail, gait and actual movement", () => {
  const { tick, sounds, w } = setup(terrainMesh());
  tick(60);
  assert.equal(sounds.length, 0);
  tick(180, "KeyD");
  const walk = sounds.splice(0);
  assert.ok(walk.length >= 7 && walk.length <= 9);
  assert.equal(walk[0][0], "gravel");
  assert.equal(walk.at(-1)?.[0], "grass");
  tick(180, "KeyD", "ShiftLeft");
  const run = sounds.splice(0);
  assert.ok(run.length > walk.length && run.length <= 11);
  assert.ok(run.at(-1)![2] > walk.at(-1)![2]);
  tick(32, "KeyC", "KeyD");
  assert.deepEqual(
    sounds.splice(0).map((s) => s[1]),
    ["slide"],
  );
  tick(90, "KeyC", "KeyD");
  assert.ok(sounds.length > 0 && sounds.every((s) => s[2] < walk[0][2]));
  const { x } = tick(1);
  w.createCollider(
    R.ColliderDesc.cuboid(0.5, 2, 5).setTranslation(x + 2, 1, 0),
  );
  tick(60, "KeyD");
  sounds.length = 0;
  tick(120, "KeyD");
  assert.equal(sounds.length, 0);
});
test("no steps in flight and one landing on snow", () => {
  const { tick, sounds, motion, w } = setup();
  const [, x, z] = sites[1];
  terrainContacts(w)({ x, z });
  motion.player.setTranslation(V(x, elevation(x, z) + 0.94, z), true);
  w.step();
  tick(10);
  motion.queueJump();
  tick(24, "Space", "KeyD");
  assert.equal(sounds.length, 0);
  tick(55);
  assert.deepEqual(
    sounds.map(([surface, kind]) => [surface, kind]),
    [["snow", "land"]],
  );
});
test("walk, sprint, slide, stand and reset", () => {
  const { tick, motion } = setup();
  const walk = tick(60, "KeyW");
  assert.ok(walk.z < -3.4 && walk.z > -4.3);
  const sprint = tick(60, "KeyW", "ShiftLeft");
  assert.ok(sprint.z - walk.z < -6);
  const slide = tick(15, "KeyC");
  assert.ok(slide.y < 0.65 && slide.z - sprint.z < -1);
  assert.ok(tick(2).y > 0.86);
  motion.reset();
  assert.ok(Math.abs(tick(2).z) < 0.01);
});
test("jump and land", () => {
  const { motion, tick } = setup();
  motion.queueJump();
  assert.ok(tick(20, "Space").y > 1.8);
  assert.ok(tick(70).y < 0.94);
});
test("ascend the actual lookout", () => {
  const { w, tick } = setup();
  const vertices = station(true).attributes.position;
  w.createCollider(
    R.ColliderDesc.trimesh(
      vertices.array as Float32Array,
      Uint32Array.from({ length: vertices.count }, (_, i) => i),
    ).setTranslation(0, 0, -15),
  );
  const top = tick(245, "KeyW");
  assert.ok(top.y > 5.8, JSON.stringify(top));
});
test("line of sight, grab, carry and release", () => {
  const { w, motion, tick } = setup();
  const crates = placeCargo(w, new Scene(), {});
  tick(50);
  const eye = V(0, 1.64, 0),
    dir = V(1.55, 0.51, -2.8).sub(eye).normalize();
  const get = () => targetCargo(crates, cast(w, eye, dir, motion.capsule, 4));
  const wall = w.createCollider(
    R.ColliderDesc.cuboid(3, 2, 0.05).setTranslation(0, 0, -1),
  );
  tick(2);
  assert.equal(get(), null);
  w.removeCollider(wall, true);
  tick(2);
  const object = get();
  assert.ok(object);
  for (let i = 0; i < 35; i++) {
    assert.ok(carry(object, eye, dir, V()));
    tick(1);
  }
  assert.ok(Math.abs(eye.distanceTo(object.translation()) - 2.15) < 0.1);
  tick(70);
  assert.ok(object.translation().y < 0.6);
});
test("walk the winding trail over the rendered terrain", () => {
  const world = new R.World(V(0, -16, 0)),
    land = terrainMesh();
  world.createCollider(
    R.ColliderDesc.trimesh(
      land.attributes.position.array as Float32Array,
      new Uint32Array(land.index!.array),
    ),
  );
  const m = movement(world);
  const gates = [-8, -22, -37, -54, -72].map((z) => V(trail(z), 0, z));
  let next = 0;
  for (let i = 0; i < 900 && next < gates.length; i++) {
    const pos = m.player.translation(),
      delta = gates[next].clone().sub(pos);
    m.advance(
      (k: string) => Number(k === "KeyW" || k === "ShiftLeft"),
      Math.atan2(-delta.x, -delta.z),
      false,
    );
    world.step();
    if (Math.hypot(delta.x, delta.z) < 0.55) next++;
  }
  assert.equal(next, 5);
});
test("mountain landings and traversable connection across the old boundary", () => {
  const world = new R.World(V(0, -16, 0));
  const stream = terrainContacts(world);
  for (const g of [terrainMesh()])
    world.createCollider(
      R.ColliderDesc.trimesh(
        g.attributes.position.array as Float32Array,
        new Uint32Array(g.index!.array),
      ),
    );
  const m = movement(world);
  for (const [, x, z] of sites.slice(1)) {
    m.reset();
    stream({ x, z: z + 4 });
    const y = elevation(x, z + 4);
    if (
      [...sites.slice(1, 6), sites[10], sites[12]].some(
        ([, a, b]) => x === a && z === b,
      )
    )
      assert.ok(y > 120);
    else assert.ok(y < 110);
    m.player.setTranslation(V(x, y + 1.4, z + 4), true);
    for (let i = 0; i < 60; i++) {
      m.advance(() => 0, 0, false);
      world.step();
    }
    assert.ok(Math.abs(m.player.translation().y - y - 0.9) < 0.4);
  }
  m.reset();
  stream({ x: 0, z: -145 });
  m.player.setTranslation(V(0, elevation(0, -145) + 1, -145), true);
  for (let i = 0; i < 180; i++) {
    m.advance((k: string) => Number(k === "KeyW"), 0, false);
    world.step();
  }
  const pos = m.player.translation();
  assert.ok(
    pos.z < -153 && Math.abs(pos.y - elevation(pos.x, pos.z) - 0.9) < 0.4,
    JSON.stringify(pos),
  );
});
test("both mast wires reach the slopes at every mountain travel point", () => {
  const scene = new Scene();
  highlands(scene, null, { detail: 0 }, new MeshStandardMaterial());
  for (const [site, x, z] of sites.slice(1, 6)) {
    const mast = scene.children.find(
      (m) => m.position.x === x && m.position.z === z,
    );
    assert.ok(mast instanceof Mesh, site);
    const p = mast.geometry.attributes.position;
    for (const side of [-4, 4]) {
      const ground = elevation(x + side, z);
      let wire = false,
        buried = false;
      for (let i = 0; i < p.count; i++) {
        const dx = Math.abs(p.getX(i) - side);
        const height = mast.position.y + p.getY(i) - ground;
        if (dx < 0.03 && Math.abs(height) < 0.04) wire = true;
        if (dx < 0.15 && height < -0.1) buried = true;
      }
      assert.ok(wire && buried, site + " anchor " + side);
    }
  }
});
test("all four valley borders match mountain height, UVs, colour and normal", () => {
  const inner = terrainMesh(),
    tiles = [
      mountainMesh(-250, -250),
      mountainMesh(0, -250),
      mountainMesh(-250, 0),
      mountainMesh(0, 0),
    ];
  for (const s of [-1, 1])
    for (let i = -15; i <= 15; i++)
      for (const vertical of [true, false]) {
        const x = vertical ? s * 15 : i,
          z = vertical ? i : s * 15;
        const a = (90 + 6 * z) * 181 + 90 + 6 * x,
          outer = tiles[(z >= 0 ? 2 : 0) + (x >= 0 ? 1 : 0)],
          b = ((25 + z) % 25) * 26 + ((25 + x) % 25);
        for (const attribute of ["position", "normal", "uv", "color"]) {
          const u = inner.attributes[attribute],
            v = outer.attributes[attribute];
          for (let j = 0; j < u.itemSize; j++)
            assert.ok(
              Math.abs(u.getComponent(a, j) - v.getComponent(b, j)) < 0.00001,
            );
        }
      }
});
function wildlife(scene: Scene, world: R.World, kit: AnimalKit) {
  const herd = wildlifeSimulation(world),
    view = wildlifeView(scene, kit);
  function reset(
    visitor: import("three").Vector3Like = V(),
    saved?: Record<string, unknown>,
  ) {
    herd.reset(visitor, saved);
    view.paint(herd.poses(), visitor, true);
  }
  reset();
  return {
    reset,
    snapshot: herd.snapshot,
    reskin: view.reskin,
    step(dt: number, visitor = V()) {
      herd.step(dt, visitor);
      view.paint(herd.poses(), visitor);
    },
  };
}

test("wildlife gives a nearby hiker space and resets", () => {
  const scene = new Scene(),
    world = new R.World(V(0, -16, 0));
  const herd = wildlife(scene, world, testKit(1));
  const actor = scene.children.find(
      (a) => a.name === "sheep" && a.position.z === -9,
    ),
    start = actor?.position.clone();
  assert.ok(actor && start);
  for (let i = 0; i < 80; i++) {
    herd.step(1 / 60, V(1, 1, -9));
    world.step();
  }
  assert.ok(actor.position.x > start.x + 3);
  herd.reset();
  assert.equal(actor.position.distanceTo(start), 0);
  world.free();
});
test("streamed trees match brute-force distances on either side of cell boundaries", () => {
  const points = Array.from({ length: 4000 }, (_, i): [number, number] => [
    ((i * 19) % 2400) - 1200,
    ((i * 47) % 2400) - 1200,
  ]);
  const grid = partition(points, 80);
  for (const x of [-1200, -80.01, -80, 0, 79.8, 1200])
    for (const r of [76, 165]) {
      const local = new Set(grid.nearby(x, -x, r));
      assert.deepEqual(
        local,
        new Set(
          points.filter(([a, b]) => (a - x) ** 2 + (b + x) ** 2 <= r * r),
        ),
      );
    }
});

const speciesEntries = Object.entries(species) as [
  Species,
  (typeof species)[Species],
][];
function testKit(level: number) {
  const kit = {} as AnimalKit;
  for (const name of Object.keys(species) as Species[]) {
    kit[name] = {
      material: level ? new MeshStandardMaterial() : new MeshLambertMaterial(),
      geometry: prepare(
        name,
        Uint8Array.from(readFileSync("assets/kit/" + name + level + ".bin"))
          .buffer,
      ),
    };
  }
  return kit;
}
test("the camp wildlife rigs animate on all graphics presets", () => {
  for (let detail = 0; detail <= 2; detail++) {
    const scene = new Scene(),
      world = new R.World(V(0, -16, 0));
    const creatures = wildlife(scene, world, testKit(detail));
    for (let i = 0; i < 30; i++) {
      creatures.step(1 / 60);
      world.step();
    }
    for (const actor of ["goat", "sheep"].map((name) =>
      scene.getObjectByName(name),
    )) {
      assert.ok(actor);
      const model = actor.children[0];
      assert.ok(model instanceof SkinnedMesh);
      assert.equal(model.skeleton.bones.length, 14);
      if (!detail) {
        assert.ok(model.material instanceof ShaderMaterial);
        model.skeleton.update();
        assert.ok(model.bindMatrix.equals(new Matrix4()));
        assert.deepEqual(
          model.material.uniforms.joints.value,
          model.skeleton.boneMatrices!.subarray(0, 14 * 16),
        );
      }
      assert.ok(
        model.skeleton.bones.slice(2).some((b) => b.position.length() > 0.01),
      );
      assert.ok(
        model.skeleton.bones.every((b) => Number.isFinite(b.position.length())),
      );
    }
    world.free();
  }
});
test("each hoof stays planted through stance and clears the ground during swing", () => {
  for (const level of [0, 1, 2] as const) {
    const build = herdFactory(testKit(level));
    for (const [name, info] of speciesEntries) {
      if (!("feet" in info)) continue;
      const actor = build(0.86, 0, name),
        animal = actor.children[0];
      const p = animal.geometry.attributes.position;
      const feet = [0, 1, 2, 3].map((foot) => {
        let index = -1;
        for (let i = 0; i < p.count; i++) {
          if (animal.geometry.attributes.skinIndex.getZ(i) !== 2 + foot * 2)
            continue;
          if (index < 0 || p.getY(i) < p.getY(index)) index = i;
        }
        return { index, still: 0, highest: 0, last: V() };
      });
      for (let frame = 0; frame < 140; frame++) {
        actor.position.x = frame * 0.014;
        actor.userData.pose(frame / 60, 1 / 60, 0.84, false);
        for (const foot of feet) {
          const point = animal
            .getVertexPosition(foot.index, V())
            .applyMatrix4(animal.matrixWorld);
          if (point.distanceTo(foot.last) < 0.001) foot.still++;
          foot.highest = Math.max(foot.highest, point.y);
          foot.last.copy(point);
        }
      }
      for (const foot of feet) {
        assert.ok(
          foot.still > 65 && foot.still < 105,
          name + " " + JSON.stringify(foot),
        );
        assert.ok(foot.highest > 0.08);
      }
    }
  }
});

test("fleeing animals keep their feet within reach through turns and skipped landings", () => {
  const build = herdFactory(testKit(1));
  for (const [name, info] of speciesEntries) {
    if (!("feet" in info)) continue;
    const actor = build(info.scale, 0, name);
    const bones = actor.children[0].skeleton.bones;
    // Sample the ankle pivots in model space so the limits scale with the animal.
    const feet = [0, 1, 2, 3].map((i) => V(info.feet[i >> 1], 0.11, 0));
    for (const hz of [60, 20, 10]) {
      actor.userData.resetPose();
      actor.position.set(0, 0, 0);
      actor.rotation.y = 0;
      const last = feet.map((p) => p.clone());
      const planted = feet.map(() => 0);
      let speed = info.speed;
      for (let frame = 0; frame < hz * 4; frame++) {
        const time = frame / hz;
        const flee = time >= 0.3 && time < 2.9;
        if (flee)
          actor.rotation.y = Math.min(Math.PI, actor.rotation.y + 6 / hz);
        const target = !flee
          ? info.speed
          : actor.rotation.y < Math.PI
            ? 0
            : Math.min(4.4, info.scale * 4.6);
        speed += Math.max(-9 / hz, Math.min(14 / hz, target - speed));
        actor.position.x += (Math.cos(actor.rotation.y) * speed) / hz;
        actor.position.z -= (Math.sin(actor.rotation.y) * speed) / hz;
        actor.userData.pose(time, 1 / hz, speed, flee);
        for (const [i, rest] of feet.entries()) {
          const point = rest.clone().applyMatrix4(bones[10 + i].matrix);
          const context = name + " at " + hz + " Hz, frame " + frame;
          assert.ok(Math.abs(point.x - rest.x) < 0.33, context);
          assert.ok(Math.abs(point.z) < info.feet[2 + (i >> 1)], context);
          if (hz === 60) {
            assert.ok(point.distanceTo(last[i]) < 0.2, context);
            // While sprinting straight, the stance foot cancels the body's travel.
            if (
              time > 1.5 &&
              flee &&
              Math.abs(point.x - last[i].x + speed / hz / info.scale) < 0.0001
            )
              planted[i]++;
          }
          last[i].copy(point);
        }
      }
      if (hz === 60)
        assert.ok(
          planted.every((count) => count >= 10),
          name,
        );
    }
  }
});

test("front and hind shins retain their length through each stride", () => {
  for (const level of [0, 1, 2] as const) {
    const build = herdFactory(testKit(level));
    for (const [name, info] of speciesEntries) {
      if (!("feet" in info)) continue;
      const actor = build(1, 0, name);
      const animal = actor.children[0];
      const { position, skinWeight, skinIndex } = animal.geometry.attributes;
      const segments = [2, 4, 6, 8].map((bone) => {
        let low, high;
        for (let i = 0; i < position.count; i++) {
          if (skinIndex.getZ(i) !== bone || skinWeight.getZ(i) < 0.95) continue;
          if (low === undefined || position.getY(i) < position.getY(low))
            low = i;
          if (high === undefined || position.getY(i) > position.getY(high))
            high = i;
        }
        assert.ok(high !== undefined && low !== undefined);
        assert.ok(position.getY(high) - position.getY(low) > 0.04);
        const length = V()
          .fromBufferAttribute(position, low)
          .distanceTo(V().fromBufferAttribute(position, high));
        return { low, high, length };
      });
      for (let f = 0; f < 90; f++) {
        actor.position.x = f / 60;
        actor.userData.pose(f / 60, 1 / 60, 1, false);
        for (const { low, high, length } of segments) {
          const current = animal
            .getVertexPosition(low, V())
            .distanceTo(animal.getVertexPosition(high, V()));
          assert.ok(Math.abs(current - length) < 0.006);
        }
      }
    }
  }
});
function wallTest() {
  const env = setup();
  const wall = env.w.createCollider(
    R.ColliderDesc.cuboid(3, 2, 1).setTranslation(0, 2, -1.55),
  );
  env.tick(3);
  return { ...env, wall };
}
test("grip only supported faces, traverse, descend, release and push off", () => {
  const { tick, wall, motion } = wallTest();
  assert.ok(tick(25, "KeyW", "KeyF").y < 1);
  assert.ok(!motion.climbing);
  climbable(wall);
  const high = tick(60, "KeyW", "KeyF");
  assert.ok(high.y > 2.45 && motion.climbing, JSON.stringify(high));
  const right = tick(30, "KeyD", "KeyF");
  assert.ok(right.x > 0.5 && Math.abs(right.y - high.y) < 0.05);
  const low = tick(20, "KeyS", "KeyF");
  assert.ok(low.y < right.y - 0.4);
  motion.queueJump();
  const out = tick(10, "KeyF", "Space");
  assert.ok(!motion.climbing && out.z > 0.35 && out.y > low.y);
  tick(60);
  motion.reset();
  tick(30, "KeyF", "KeyW");
  assert.ok(motion.climbing);
  assert.ok(tick(45).y < 1 && !motion.climbing);
});
test("mantle onto a clear platform and stop under an overhang", () => {
  for (const blocked of [true, false]) {
    const { tick, wall, motion, w } = wallTest();
    climbable(wall);
    if (blocked)
      w.createCollider(
        R.ColliderDesc.cuboid(3, 0.3, 2).setTranslation(0, 4.55, -0.7),
      );
    const end = tick(180, "KeyF", "KeyW");
    if (blocked) assert.ok(end.y < 3.6 && end.z > -0.3, JSON.stringify(end));
    else assert.ok(end.y > 4.8 && end.z < -0.9, JSON.stringify(end));
    motion.reset();
    assert.ok(!motion.climbing);
  }
});
test("climb the actual Meadow crag and lookout ladder", () => {
  for (const [x, y, z, top] of [
    [150, elevation(150, -30), -26, elevation(150, -30) + 4],
    [-9.3, 0, -8, 5],
  ]) {
    const { w, tick, motion, sounds } = setup();
    const shapes: CollisionShape[] = [];
    crags(
      new Scene(),
      (...shape) => shapes.push(shape),
      {
        granite: new MeshStandardMaterial(),
        metal: new MeshStandardMaterial(),
      },
      cragSites.map((site) => cragGeometry(site, false)),
    );
    installShapes(w, shapes);
    const v = station(true).attributes.position;
    w.createCollider(
      R.ColliderDesc.trimesh(
        v.array as Float32Array,
        Uint32Array.from({ length: v.count }, (_, i) => i),
      ).setTranslation(-7, 0, -15),
    );
    motion.player.setTranslation(V(x, y + 0.95, z), true);
    let gripped = false,
      pulled = false;
    for (let f = 0; f < 350; f++) {
      tick(1, "KeyF", "KeyW");
      gripped ||= motion.climbing;
      pulled ||= motion.mantling;
      if (pulled && !motion.climbing) break;
    }
    const end = tick(12);
    const grips = sounds.filter(([, action]) => action === "climb");
    assert.ok(grips.length > 0);
    assert.ok(
      grips.every(([material]) => material === (x === 150 ? "rock" : "metal")),
    );
    assert.ok(
      gripped && pulled && end.y > top + 0.8,
      JSON.stringify({ x, gripped, pulled, end, top }),
    );
  }
});
test("climb steep mountain terrain off the marked routes", () => {
  const w = new R.World(V(0, -16, 0)),
    g = mountainMesh(0, -500);
  climbable(
    w.createCollider(
      R.ColliderDesc.trimesh(
        g.attributes.position.array as Float32Array,
        new Uint32Array(g.index!.array),
      ),
    ),
  );
  const m = movement(w),
    start = V(61, elevation(61, -303) + 1.2, -303);
  m.player.setTranslation(start, true);
  w.step();
  for (let i = 0; i < 100; i++) {
    m.advance((k: string) => Number(k === "KeyW" || k === "KeyF"), 0, false);
    w.step();
  }
  const end = m.player.translation();
  assert.ok(
    m.climbing && end.z < start.z - 1 && end.y > start.y + 1.5,
    JSON.stringify({ start, end }),
  );
  w.free();
});

test("the full hiker and first-person body share a moving skeleton on every preset", async () => {
  for (const detail of [0, 1, 2] as const) {
    // Keep the entire binary geometry and animation data. Node has no image decoder.
    const bytes = readFileSync("assets/hiker" + detail + ".glb");
    const length = bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.subarray(20, 20 + length).toString());
    doc.materials = [{}];
    bytes.write(JSON.stringify(doc).padEnd(length), 20);
    const gltf = await new GLTFLoader().parseAsync(
      Uint8Array.from(bytes).buffer,
      "",
    );
    const avatar = rig(new Scene(), gltf, {
      detail,
      low: !detail,
    });
    const meshes: SkinnedMesh<BufferGeometry, Material>[] = [];
    avatar.root.traverse((node) => {
      if (node instanceof SkinnedMesh) {
        assert.ok(node.material instanceof Material);
        meshes.push(node);
      }
    });
    assert.equal(meshes.length, 2);
    assert.equal(meshes[0].skeleton, meshes[1].skeleton);
    assert.notEqual(meshes[0].layers.mask, meshes[1].layers.mask);
    const eyeMesh = meshes.find((mesh) => mesh.layers.isEnabled(1));
    const fullMesh = meshes.find((mesh) => mesh.layers.isEnabled(2));
    assert.ok(eyeMesh && fullMesh);
    assert.notEqual(eyeMesh.material, fullMesh.material);
    if (!detail) {
      assert.ok(
        eyeMesh.material instanceof ShaderMaterial &&
          fullMesh.material instanceof ShaderMaterial,
      );
      assert.equal(
        eyeMesh.material.uniforms.joints.value,
        fullMesh.material.uniforms.joints.value,
      );
    }
    const { motion, tick, wall, w } = wallTest();
    const position = (name: string) =>
      avatar.root.getObjectByName(name)!.getWorldPosition(V());
    const pose = () => avatar.pose(motion, 0, 0, 0, false);
    pose();
    const height = position("Head").y;
    assert.ok(height > 1.49 && height < 1.73);
    tick(12, "KeyC");
    pose();
    assert.ok(position("Head").y < height - 0.33);
    assert.ok(position("LeftFoot").y < 0.22);
    tick(5);
    climbable(wall);
    tick(25, "KeyW", "KeyF");
    pose();
    assert.ok(motion.climbing);
    assert.equal(eyeMesh.material.opacity, 1);
    assert.ok(position("RightHand").y > position("Hips").y + 0.2);
    const before = position("LeftHand");
    pose();
    assert.ok(before.distanceTo(position("LeftHand")) < 0.0001);
    motion.reset();
    tick(50, "KeyS");
    pose();
    const offset = position("LeftFoot").z - motion.player.translation().z;
    tick(13, "KeyS");
    pose();
    assert.ok(
      Math.abs(
        position("LeftFoot").z - motion.player.translation().z - offset,
      ) > 0.08,
    );
    for (const extra of [[], ["ShiftLeft"], ["KeyC"]]) {
      for (let frame = 0; frame < 48; frame++) {
        tick(1, "KeyS", ...extra);
        avatar.pose(motion, 0, frame % 2 ? 0 : -0.5, frame / 60, false);
        assert.equal(eyeMesh.material.colorWrite, false);
        assert.equal(eyeMesh.visible, false);
        assert.equal(eyeMesh.material.depthWrite, false);
        assert.equal(fullMesh.material.opacity, 1);
        assert.equal(fullMesh.material.colorWrite, true);
        assert.equal(fullMesh.visible, true);
      }
      avatar.pose(motion, 0, -0.95, 1, false);
      assert.ok(eyeMesh.material.opacity > 0 && eyeMesh.material.opacity < 1);
      avatar.pose(motion, 0, -1.4, 1, false);
      assert.ok(
        eyeMesh.visible &&
          eyeMesh.material.colorWrite &&
          eyeMesh.material.depthWrite,
      );
      assert.equal(eyeMesh.material.opacity, 1);
      if (!detail) {
        assert.ok(eyeMesh.material instanceof ShaderMaterial);
        assert.equal(eyeMesh.material.uniforms.opacity.value, 1);
      }
    }
    w.free();
  }
});

test("map only reveals visited terrain, including disconnected trips and edges", () => {
  const { storage } = saveFixture();
  const journal = survey(storage);
  assert.equal(journal.count, 0);
  const points = new Set<string>();
  const paint = (x: number, z: number) => {
    assert.ok(x >= 0 && x < size && z >= 0 && z < size);
    points.add(x + "," + z);
  };
  journal.visit(0, 0, paint);
  assert.ok(journal.known(0, 0));
  assert.ok(!journal.known(16, 0));
  const count = journal.count;
  journal.visit(0, 0, paint);
  assert.equal(journal.count, count);
  for (const x of [-5000, 5000])
    for (const z of [-5000, 5000]) journal.visit(x, z, paint);
  journal.visit(40, -656, paint);
  assert.ok(journal.known(40, -660));
  assert.ok(!journal.known(20, -330));
  assert.equal(journal.count, points.size);
  journal.save();
  const restored = survey(storage);
  assert.equal(restored.count, points.size);
  restored.replay((x: number, z: number) =>
    assert.ok(points.delete(x + "," + z)),
  );
  assert.equal(points.size, 0);
  assert.ok(!restored.known(20, -330));
  storage.setItem("wildlands.cedar.survey.v2", "bad data");
  assert.equal(survey(storage).count, 0);
});

test("rebaked camp props fit potato mesh budgets with valid texture coordinates", () => {
  for (const [name, budget] of Object.entries({
    "sci-fi-supply-crate": 480,
    "dome-camping-tent": 610,
    "metal-camping-lantern": 400,
    "hiking-backpack": 530,
  })) {
    const packed = readFileSync("assets/kit/" + name + "0.bin");
    const geometry = prepare(name as Prop, Uint8Array.from(packed).buffer);
    const { position, uv } = geometry.attributes;
    assert.ok(
      geometry.index!.count <= budget * 3 && geometry.index!.count > 0,
      name,
    );
    assert.ok(
      geometry.index!.array.every((i) => i < position.count),
      name,
    );
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1, name);
      assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1, name);
    }
  }
});

test("the full valley has repeatable regional wildlife and alpine hare habitat", () => {
  const animals = population();
  assert.deepEqual(animals, population());
  assert.deepEqual(
    new Set(animals.map((a) => a.name)),
    new Set(Object.keys(species)),
  );
  for (const a of animals) {
    const y = elevation(a.x, a.z);
    if (a.name === "arctic-hare") assert.ok(y > 146);
    if (a.name === "bull-moose") assert.ok(y < 55 && a.x < 0);
    if (a.name === "red-fox" || a.name === "white-tailed-deer-buck")
      assert.ok(y < 100);
  }
  for (let x = -1200; x <= 1200; x += 50)
    for (let z = -1200; z <= 1200; z += 50)
      assert.ok(
        animals.some((a) => (a.x - x) ** 2 + (a.z - z) ** 2 < 98 ** 2),
        x + "," + z,
      );
});

test("wildlife moves beyond camp, avoids obstacles, and survives unloading", () => {
  const scene = new Scene(),
    world = new R.World(V(0, -16, 0));
  const herd = wildlife(scene, world, testKit(0));
  const visitor = V();
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) {
      herd.step(1 / 60, visitor);
      world.step();
    }
  };
  const wall = world.createCollider(
    R.ColliderDesc.cuboid(0.4, 2, 2).setTranslation(6, 1, -9),
  );
  const ram = scene.children.find(
    (a) => a.name === "sheep" && a.position.z === -9,
  );
  assert.ok(ram);
  const start = ram.position.clone();
  for (let i = 0; i < 16; i++) {
    tick(60);
    assert.ok(
      Math.abs(ram.position.x - 6) > 0.4 || Math.abs(ram.position.z + 9) > 2,
    );
  }
  assert.ok(ram.position.distanceTo(start) > 8);
  const left = ram.position.clone();
  world.removeCollider(wall, false);
  for (const [site, name] of [
    [7, "bull-moose"],
    [8, "red-fox"],
    [6, "white-tailed-deer-buck"],
    [1, "arctic-hare"],
  ] as const) {
    const [, x, z] = sites[site];
    visitor.set(x, elevation(x, z + 4) + 1, z + 4);
    tick(4);
    assert.ok(scene.children.some((actor) => actor.name === name));
    assert.ok(scene.children.length < 25);
    assert.equal(world.bodies.len(), scene.children.length - 1);
  }
  visitor.setScalar(0);
  tick(1);
  assert.ok(
    scene.children.some(
      (actor) =>
        actor.name === "sheep" && actor.position.distanceTo(left) < 0.05,
    ),
  );
  world.free();
});

test("snow hares stay planted at rest and launch and land on the terrain", () => {
  const scene = new Scene(),
    world = new R.World(V(0, -16, 0));
  const herd = wildlife(scene, world, testKit(0));
  const visitor = V(40, elevation(40, -656) + 1, -656);
  herd.step(1 / 60, visitor);
  const hare = scene.children.find((actor) => actor.name === "arctic-hare");
  assert.ok(hare);
  const last = hare.position.clone();
  let still = 0,
    airborne = 0,
    landings = 0,
    flying = false;
  for (let i = 0; i < 300; i++) {
    herd.step(1 / 60, visitor);
    world.step();
    const p: import("three").Vector3 = hare.position;
    const h = p.y - elevation(p.x, p.z);
    assert.ok(h >= -1e-6 && h < 0.3);
    if (h > 0.08) {
      airborne++;
      flying = true;
    }
    if (h < 1e-6 && flying) {
      landings++;
      flying = false;
    }
    if (last.distanceTo(p) < 1e-6) still++;
    if (last.distanceTo(p) > 1e-6)
      assert.ok(h > 0 || hare.userData.bound === 1);
    last.copy(p);
  }
  assert.ok(still >= 60 && airborne > 20 && landings >= 2);
  world.free();
});

test("every wildlife model has finite bone transforms and normalized weights", () => {
  for (const detail of [0, 1, 2] as const) {
    const build = herdFactory(testKit(detail));
    for (const [name, { scale }] of speciesEntries) {
      const actor = build(scale, 7, name),
        model = actor.children[0];
      const { skinIndex, skinWeight } = model.geometry.attributes;
      for (let i = 0; i < skinWeight.count; i++) {
        let sum = 0;
        for (let j = 0; j < 4; j++) {
          assert.ok(
            skinIndex.getComponent(i, j) < model.skeleton.bones.length,
            name,
          );
          const weight = skinWeight.getComponent(i, j);
          assert.ok(weight >= -1e-6 && weight <= 1, name);
          sum += weight;
        }
        assert.ok(Math.abs(sum - 1) < 1e-5, name);
      }
      actor.userData.bound = 0.5;
      actor.userData.pose(0.12, 1 / 60, 1, false);
      assert.ok(
        model.material instanceof
          (detail ? MeshStandardMaterial : ShaderMaterial),
        name,
      );
      model.skeleton.update();
      assert.ok(model.skeleton.boneMatrices!.every(Number.isFinite), name);
    }
  }
});

test("the 10 km map imports old discoveries at their original coordinates", () => {
  assert.equal(2 * radius, 10000);
  assert.equal(size, 5000);
  const old = new Uint8Array((1200 * 1200) / 8);
  const n = 585 * 1200 + 675;
  old[n >> 3] |= 1 << (n & 7);
  const store = new Map<string, string>();
  store.set("wildlands.cedar.survey.v1", Buffer.from(old).toString("base64"));
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };
  const chart = survey(storage);
  assert.equal(chart.count, 1);
  assert.ok(chart.known(150, -30));
  assert.ok(!chart.known(0, 0));
  chart.visit(-4320, 4020);
  chart.save();
  assert.ok(store.size < 7, "Only changed pages should be stored");
  const saved = survey(storage);
  assert.ok(saved.known(150, -30) && saved.known(-4320, 4020));
  assert.ok(!saved.known(-2000, 2000));
});

test("terrain remains bounded and solid across tile seams and at all four corners", () => {
  const world = new R.World(V(0, -16, 0)),
    scene = new Scene();
  const stream = terrainStream(
    scene,
    { detail: 0 },
    new MeshStandardMaterial(),
  );
  const contacts = terrainContacts(world);
  const points = [
    [0, 0],
    [1199, 395],
    [1201, 395],
    [1370, 395],
    [1382, 395],
    [1499.98, 395],
    [1500.02, 395],
    [4876, 396],
  ];
  for (const s of [-1, 1])
    for (const t of [-1, 1]) points.push([s * (radius - 2), t * (radius - 2)]);
  for (const [x, z] of points) {
    stream({ x, z });
    contacts({ x, z });
    world.step();
    assert.ok(world.colliders.len() <= 4);
    assert.ok(scene.children.length <= 9);
    const tiles = scene.children.filter((m) => m instanceof Mesh);
    assert.equal(tiles.length, scene.children.length);
    const triangles = tiles.reduce(
      (sum, m) =>
        sum + Math.min(m.geometry.index!.count, m.geometry.drawRange.count) / 3,
      0,
    );
    assert.ok(triangles <= 15000);
    if (!x && !z) continue;
    const ray = new R.Ray(V(x, 440, z), V(0, -1, 0));
    const hit = world.castRay(ray, 500, true);
    assert.ok(
      hit && Math.abs(440 - hit.timeOfImpact - elevation(x, z)) < 0.002,
      String([x, z]),
    );
    assert.ok(
      tiles.slice(1).some((m) => {
        const p = m.geometry.attributes.position;
        return (
          x >= p.getX(0) &&
          x <= p.getX(0) + tileSize &&
          z >= p.getZ(0) &&
          z <= p.getZ(0) + tileSize
        );
      }),
    );
  }
  world.free();
});

test("the outlying foothills stream deterministic trees and regional wildlife", () => {
  const trees = streamedCells([], 100, treeCell),
    wildlife = localPopulation();
  const stand = (x: number, z: number) => [...trees.nearby(x, z, 110)];
  const recorded = [];
  for (const [, x, z] of sites.slice(9)) {
    const list = stand(x, z);
    if (elevation(x, z) < 130) {
      assert.ok(list.length > 25);
      assert.ok(list.every(([a, b]) => elevation(a, b) <= 125));
    }
    recorded.push(list);
    const animals = [...wildlife({ x, z })];
    assert.ok(
      animals.some(
        (a) => a.name === (elevation(x, z) > 159 ? "arctic-hare" : "goat"),
      ),
    );
    assert.ok(new Set(animals.map((a) => a.id)).size === animals.length);
  }
  for (const x of [-4999, -3240, 1260, 3750, 4999])
    for (const z of [-4999, -2090, 1880, 4390, 4999]) {
      stand(x, z);
      const animals = [...wildlife({ x, z })];
      assert.ok(animals.some((a) => Math.hypot(x - a.x, z - a.z) < 110));
    }
  for (const [i, [, x, z]] of sites.slice(9).entries())
    assert.deepEqual(stand(x, z), recorded[i]);
});

test("switching presets keeps the same wildlife, poses and physics bodies", () => {
  const scene = new Scene(),
    world = new R.World(V(0, -16, 0));
  const herd = wildlife(scene, world, testKit(0));
  for (let frame = 0; frame < 25; frame++) {
    herd.step(1 / 60);
    world.step();
  }
  const actor = scene.getObjectByName("sheep");
  assert.ok(actor);
  const model = actor.children[0];
  assert.ok(model instanceof SkinnedMesh);
  const rig = model.skeleton;
  const position = actor.position.clone();
  const joints = rig.bones.map((b) => b.matrixWorld.clone());
  const bodies: R.RigidBody[] = [];
  world.forEachRigidBody((b) => bodies.push(b));
  assert.ok(bodies.length > 0);
  for (const detail of [1, 2, 0]) {
    const next = new Scene(),
      kit = testKit(detail);
    herd.reskin(next, kit);
    assert.ok(actor.parent === next);
    assert.ok(model.geometry === kit.sheep.geometry);
    assert.ok(model.skeleton === rig);
    assert.ok(actor.position.equals(position));
    assert.deepEqual(
      rig.bones.map((b) => b.matrixWorld),
      joints,
    );
    assert.equal(world.bodies.len(), bodies.length);
    assert.ok(bodies.every((b) => world.getRigidBody(b.handle) === b));
  }
  herd.step(1 / 60);
  world.step();
  assert.ok(Number.isFinite(actor.position.length()));
  world.free();
});

test("rebuilding the terrain view reuses the collision tiles under the hiker", () => {
  const world = new R.World(V(0, -16, 0)),
    colliders = new Map<string, R.Collider>();
  let original;
  for (const quality of Object.values(profiles)) {
    const update = terrainStream(
      new Scene(),
      quality,
      new MeshStandardMaterial(),
    );
    terrainContacts(world, colliders)({ x: 3421, z: -2230 });
    update({ x: 3421, z: -2230 });
    world.step();
    original ??= new Map(colliders);
    assert.equal(original.size, 4);
    assert.equal(world.colliders.len(), 4);
    for (const [key, tile] of original)
      assert.ok(colliders.get(key) === tile && tile.isValid());
  }
  world.free();
});

function saveFixture() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const camera = { yaw: 0.87, pitch: -0.12, chase: true };
  const animals = { snapshot: () => ({}), reset() {} };
  return { storage, camera, animals };
}
test("a resumed climb holds the same spot until the player takes control", () => {
  const { storage, camera, animals } = saveFixture();
  const first = wallTest();
  climbable(first.wall);
  first.tick(60, "KeyF", "KeyW");
  const crates: import("../game/cargo.ts").Cargo = new Map();
  assert.ok(saveOuting(storage, first.motion, camera, crates, null, animals));
  const saved = readOuting(storage);
  assert.ok(saved?.climb);
  first.w.free();
  const next = wallTest();
  climbable(next.wall);
  restoreOuting(saved, next.motion, crates, animals);
  const position = next.tick(90);
  assert.ok(next.motion.climb.waiting);
  assert.ok(V().copy(position).distanceTo(saved.position) < 0.001);
  assert.ok(next.tick(20, "KeyF", "KeyW").y > position.y + 0.4);
  assert.ok(!next.motion.climb.waiting);
  next.motion.queueJump();
  next.tick(1, "Space");
  assert.ok(!next.motion.climbing);
  next.w.free();
});

test("a local outing restores posture, cargo and nearby wildlife in a new world", () => {
  const { storage, camera } = saveFixture();
  const first = setup();
  const scene = new Scene();
  const animals = wildlife(scene, first.w, testKit(0));
  const crates = placeCargo(first.w, scene, {});
  const held = crates.keys().next().value;
  assert.ok(held);
  first.tick(12, "KeyC");
  held.setTranslation(V(0, 1.3, -1.7), true);
  for (let i = 0; i < 36; i++) {
    animals.step(1 / 60);
    first.w.step();
  }
  assert.ok(saveOuting(storage, first.motion, camera, crates, held, animals));
  const saved = readOuting(storage);
  assert.ok(saved && saved.wildlife && saved.cargo);
  assert.equal(saved.pitch, camera.pitch);
  assert.equal(saved.yaw, camera.yaw);
  assert.equal(saved.chase, true);
  assert.ok(saved.crouched && saved.grounded);
  assert.ok(Object.keys(saved.wildlife).length >= 3);
  first.w.free();
  const next = setup();
  const newScene = new Scene();
  const newAnimals = wildlife(newScene, next.w, testKit(1));
  const newCrates = placeCargo(next.w, newScene, {});
  const carried = restoreOuting(saved, next.motion, newCrates, newAnimals);
  assert.equal(carried, newCrates.keys().next().value);
  assert.ok(carried && record(saved.cargo[0]));
  assert.deepEqual({ ...carried.translation() }, saved.cargo[0].position);
  assert.equal(next.motion.crouched, true);
  assert.ok(Math.abs(next.motion.capsule.halfHeight() - 0.26) < 0.001);
  assert.deepEqual(newAnimals.snapshot(), saved.wildlife);
  next.w.free();
});

test("invalid or unavailable local storage never replaces a good outing with bad coordinates", () => {
  const { storage, camera, animals } = saveFixture();
  const { motion, w } = setup();
  const save = (store: Pick<Storage, "setItem"> | null) =>
    saveOuting(store, motion, camera, new Map(), null, animals);
  assert.equal(readOuting(null), null);
  assert.equal(save(null), false);
  assert.equal(
    save({
      setItem() {
        throw Error("full");
      },
    }),
    false,
  );
  assert.ok(save(storage));
  const saved = readOuting(storage);
  motion.player.setTranslation(V(6000, 1, 1), true);
  assert.equal(save(storage), false);
  assert.deepEqual(readOuting(storage), saved);
  for (const bad of [
    null,
    "{",
    "{}",
    JSON.stringify({ ...saved, position: { x: 1, y: -100, z: 0 } }),
    JSON.stringify({ ...saved, pitch: 100 }),
    JSON.stringify({ ...saved, climb: { inward: null } }),
  ]) {
    storage.setItem(saveKey, String(bad));
    assert.equal(readOuting(storage), null);
  }
  w.free();
});

test("portable saves carry the survey including the final partial page and replace only game progress", () => {
  const values = new Map([
    ["wildlands.graphics", "normal"],
    ["other", "keep"],
  ]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const old = survey(storage);
  old.visit(-3000, -3500);
  old.save();
  const map = survey(null);
  map.visit(0, 0);
  map.visit(4999, 4999);
  const outing = {
    position: { x: 0, y: 1, z: 0 },
    yaw: 1,
    pitch: 0,
    chase: true,
    crouched: false,
    grounded: true,
    climb: null,
    cargo: [],
    wildlife: {},
  };
  const text = encodeSave(outing, map.archive());
  const imported = decodeSave(text);
  const before = new Map(values);
  let writes = 0;
  assert.throws(
    () =>
      installSave(
        {
          ...storage,
          setItem(key: string, value: string) {
            if (++writes === 3) throw Error("Full");
            storage.setItem(key, value);
          },
        },
        imported.entries,
      ),
    /Full/,
  );
  assert.deepEqual(values, before);
  installSave(storage, imported.entries);
  assert.deepEqual(readOuting(storage), outing);
  const result = survey(storage);
  assert.equal(result.count, map.count);
  assert.ok(
    result.known(4999, 4999) &&
      result.known(0, 0) &&
      !result.known(-3000, -3500),
  );
  assert.equal(values.get("wildlands.graphics"), "normal");
  assert.equal(values.get("other"), "keep");
  const valid = JSON.parse(text);
  for (const bad of [
    { version: 2 },
    { format: "another-game" },
    { outing: { ...outing, pitch: 99 } },
    { pages: [[0, "!!!"]] },
    { pages: [...valid.pages, valid.pages[0]] },
    { pages: [["wildlands.graphics", valid.pages[0][1]]] },
    { pages: [[-1, valid.pages[0][1]]] },
  ]) {
    assert.throws(() => decodeSave(JSON.stringify({ ...valid, ...bad })));
  }
});

test("detailed foliage and granite have complete geometry and retain the climb surface", () => {
  let seed = 942;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const crown = spruceCrown(26, rand, true);
  const mid = spruceCrown(15, rand, false);
  const granite = column(7, 4, 6, 0.3);
  const face = granite.attributes.position.array.slice();
  weatherGranite(granite, 0.3);
  assert.deepEqual(granite.attributes.position.array, face);
  assert.ok(crown.index!.count > mid.index!.count);
  assert.ok(crown.index!.count / 3 < 3200);
  for (const g of [
    crown,
    mid,
    granite,
    boulder(1),
    boulder(3.1),
    meadowTuft(true),
    meadowTuft(false),
    meadowTuft(true, true),
    lupine(),
    fern(),
    oatGrass(),
  ]) {
    for (const a of Object.values(g.attributes)) {
      assert.equal(a.count, g.attributes.position.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    if (g.index)
      assert.ok(g.index!.array.every((i) => i < g.attributes.position.count));
  }
  assert.notDeepEqual(
    boulder(1).attributes.position.array,
    boulder(3.1).attributes.position.array,
  );
});

test("normal, high and get wrecked stream distinct meadows while potato keeps static camp grass", async () => {
  const local = sceneryPool(0);
  const sparse = await local("meadow", 0, 0, 0);
  assert.equal(sparse[0].length, 0);
  let previous = 0;
  for (const level of [1, 2, 3] as const) {
    const scene = new Scene();
    const update = meadow(scene, new MeshStandardMaterial(), local, level);
    await update(V(0, 1, 0), 0);
    const [near, far, stones] = scene.children;
    assert.ok(
      near instanceof InstancedMesh &&
        far instanceof InstancedMesh &&
        stones instanceof InstancedMesh,
    );
    assert.ok(near.count > 0 && far.count > near.count && stones.count > 0);
    assert.ok(near.count + far.count > previous);
    previous = near.count + far.count;
    const plants = scene.children.slice(3);
    assert.equal(plants.length, level >= 2 ? 3 : 0);
    for (const plant of plants) {
      assert.ok(
        plant instanceof InstancedMesh &&
          plant.count > 0 &&
          plant.count < plant.instanceMatrix.count,
      );
      for (let i = 0; i < plant.count; i++) {
        const point = V().setFromMatrixPosition(
          new Matrix4().fromArray(plant.instanceMatrix.array, 16 * i),
        );
        assert.ok(Math.abs(point.x - trail(point.z)) >= 1.6);
        assert.ok(Math.abs(point.y - elevation(point.x, point.z)) < 0.001);
      }
    }
    for (const mesh of [near, far, stones])
      assert.ok(mesh.count < mesh.instanceMatrix.count);
    await update(V(40, 290, -660), 1);
    assert.equal(near.count + far.count, 0);
    for (const plant of plants)
      assert.ok(plant instanceof InstancedMesh && plant.count === 0);
  }
});

test("snow buries small stones but leaves large ones partly exposed", async () => {
  const local = sceneryPool(0);
  for (const level of [1, 2, 3] as const) {
    const camp = (await local("meadow", 0, 0, level))[2];
    const summit = (await local("meadow", 40, -660, level))[2];
    assert.ok(summit.length > 0 && summit.length < camp.length / 3);
    for (let i = 0; i < summit.length; i += 16) {
      const size = summit[i + 5];
      const height = elevation(summit[i + 12], summit[i + 14]);
      const buried = height - summit[i + 13];
      assert.ok(size > 0.24);
      assert.ok(buried > 0 && buried < size / 2);
    }
  }
});

test("detailed meadow follows the terrain from camp to foothills and avoids trails and snow", async () => {
  const cells = streamedCells([], 10, meadowCell, 60);
  const camp = [...cells.nearby(0, 0, 10)];
  const hill = [...cells.nearby(-2820, -2350, 10)];
  assert.ok(hill.length > 1200);
  assert.ok(camp.length > 900);
  for (const [x, z, , , y] of camp) {
    assert.ok(Math.abs(x - trail(z)) >= 1.6);
    assert.equal(y, elevation(x, z));
  }
  for (const [, , , , y, stone] of cells.nearby(40, -660, 10)) {
    assert.ok(y > 149 && stone);
  }
  const scene = new Scene();
  const update = meadow(scene, new MeshStandardMaterial(), sceneryPool(0), 2);
  await update(V(0, 1, 0), 0);
  const [near, far, stones] = scene.children;
  assert.ok(
    near instanceof InstancedMesh &&
      far instanceof InstancedMesh &&
      stones instanceof InstancedMesh,
  );
  assert.ok(near.count > 900 && far.count > 6000 && stones.count > 0);
  const original = near.instanceMatrix.array.slice(0, near.count * 16);
  await update(V(40, 290, -660), 1);
  assert.equal(near.count + far.count, 0);
  await update(V(-2820, 100, -2350), 2);
  assert.ok(near.count > 1500);
  await update(V(0, 1, 0), 3);
  assert.deepEqual(
    near.instanceMatrix.array.slice(0, near.count * 16),
    original,
  );
  for (const m of scene.children)
    assert.ok(m instanceof InstancedMesh && m.count < m.instanceMatrix.count);
});

test("worker terrain agrees with the collision mesh and has seamless horizon strips", async () => {
  const local = sceneryPool(0);
  const blocked = sceneryPool(2, () => {
    throw Error("Worker disabled");
  });
  for (const [x, z] of [
    [-250, 0],
    [0, 0],
    [4750, -5000],
    [-3000, -2500],
  ]) {
    const data = await blocked("tile", x, z);
    const g = unpackGeometry(structuredClone(data));
    const [positions, indices] = mountainShape(x, z);
    assert.deepEqual(g.attributes.position.array, positions);
    assert.deepEqual(new Uint32Array(g.index!.array), indices);
    assert.deepEqual(data, await local("tile", x, z));
  }
  const split = joinHorizon([
    horizonStrip(0, 92),
    horizonStrip(92, horizonRows - 92),
  ]);
  const full = unpackGeometry(horizonStrip(0, horizonRows));
  for (const [name, attribute] of Object.entries(full.attributes))
    assert.deepEqual(split.attributes[name].array, attribute.array);
});

test("scenery pool assigns one job per spare thread and recovers from worker failure", async () => {
  assert.deepEqual(
    [undefined, 1, 2, 4, 8, 24].map(workerBudget),
    [0, 0, 1, 3, 7, 23],
  );
  interface FakeWorker {
    closed: boolean;
    postMessage(task: import("../game/jobs.ts").Task): void;
    terminate(): void;
    onerror?: (event: Event) => void;
  }
  const tasks: FakeWorker[] = [];
  let created = 0;
  const jobs = sceneryPool(2, () => {
    created++;
    const fake: FakeWorker = {
      closed: false,
      postMessage() {
        tasks.push(this);
      },
      terminate() {
        this.closed = true;
      },
    };
    return fake;
  });
  const result = Promise.all([0, 250, 500].map((x) => jobs("tile", x, 0)));
  assert.equal(created, 2);
  assert.equal(tasks.length, 2);
  for (let i = 0; i < 2; i++) {
    const worker = tasks[i];
    worker.onerror!(new Event("error"));
    assert.ok(worker.closed);
  }
  const items = await result;
  assert.equal(created, 2);
  assert.deepEqual(
    items.map((item) => item.attributes.position[0][0]),
    [0, 250, 500],
  );
});

test("late grass jobs cannot overwrite the latest destination", async () => {
  const requests: ((value: Float32Array[]) => void)[] = [];
  const scene = new Scene();
  const update = meadow(
    scene,
    new MeshStandardMaterial(),
    () => new Promise((resolve) => requests.push(resolve)),
    1,
  );
  const old = update(V(0, 0, 0), 0);
  const current = update(V(150, 0, -30), 1);
  const data = (n: number) => [
    new Float32Array(16 * n),
    new Float32Array(0),
    new Float32Array(0),
  ];
  requests[1](data(2));
  await current;
  requests[0](data(1));
  await old;
  assert.equal(scene.children[0].count, 2);
});

test("the mirror draws streamed grass behind the hiker outside the main view", async () => {
  const scene = new Scene();
  const update = meadow(scene, new MeshStandardMaterial(), sceneryPool(0), 1);
  const sources = scene.children.slice(0, 2);
  const prepare = instanceVisibility(scene, new DirectionalLight());
  const camera = new PerspectiveCamera(70, 16 / 9, 0.055, 100);
  function draw(layer: number, z: number, yaw: number) {
    camera.layers.set(layer);
    camera.position.set(0, 1.65, z);
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    prepare(camera);
  }
  // The glass is at z=9. Its virtual eye looks back towards camp.
  draw(mirrorLayer, 14, 0);
  await update(V(0, 1, 4), 0);
  draw(mainLayer, 4, Math.PI);
  draw(mirrorLayer, 14, 0);
  for (const source of sources) {
    assert.ok(source instanceof InstancedMesh);
    const patches = scene.children.filter(
      (mesh): mesh is InstancedMesh =>
        mesh instanceof InstancedMesh &&
        mesh.geometry === source.geometry &&
        mesh.visible,
    );
    const behind = (layer: number) => {
      const batch = patches.find((mesh) => mesh.layers.isEnabled(layer));
      assert.ok(batch && batch.count > 0);
      for (let i = 0; i < batch.count; i++)
        if (batch.instanceMatrix.array[16 * i + 14] < -1) return true;
      return false;
    };
    assert.equal(behind(mainLayer), false);
    assert.equal(behind(mirrorLayer), true);
  }
});

test("main camera, shadows and reflection keep independent visible lists and instance colours", () => {
  for (const castShadow of [false, true]) {
    const scene = new Scene(),
      sun = new DirectionalLight();
    sun.castShadow = castShadow;
    sun.position.set(0, 20, 0);
    sun.shadow.needsUpdate = true;
    const source = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshLambertMaterial(),
      30,
    );
    source.castShadow = true;
    source.count = 3;
    source.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -4));
    source.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, 4));
    source.setMatrixAt(2, new Matrix4().makeTranslation(80, 0, 0));
    source.setColorAt(0, new Color(1, 0, 0));
    source.setColorAt(1, new Color(0, 0, 1));
    scene.add(sun, sun.target, source);
    const prepareView = instanceVisibility(scene, sun);
    const camera = new PerspectiveCamera(65, 1, 0.05, 100);
    function draw(layer: number, angle: number) {
      camera.layers.set(layer);
      camera.rotation.y = angle;
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      prepareView(camera);
      const batch = scene.children.find(
        (o) => o instanceof InstancedMesh && o.layers.isEnabled(layer),
      );
      assert.ok(batch instanceof InstancedMesh);
      return batch;
    }
    const front = draw(mainLayer, 0);
    const version = front.instanceMatrix.version;
    assert.equal(front.count, 1);
    assert.equal(front.instanceMatrix.array[14], -4);
    assert.equal(front.instanceColor!.array[0], 1);
    draw(mainLayer, 0);
    assert.equal(front.instanceMatrix.version, version);
    const reflected = draw(mirrorLayer, Math.PI);
    assert.equal(reflected.count, 1);
    assert.equal(reflected.instanceColor!.array[2], 1);
    assert.equal(reflected.instanceMatrix.array[14], 4);
    assert.equal(front.instanceMatrix.array[14], -4);
    const shadow = scene.children.find(
      (o) => o instanceof InstancedMesh && o.layers.isEnabled(shadowLayer),
    );
    if (castShadow) {
      assert.ok(shadow instanceof InstancedMesh);
      assert.equal(shadow.count, 2);
    } else assert.equal(shadow, undefined);
    source.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -7));
    source.instanceMatrix.needsUpdate = true;
    draw(mainLayer, 0);
    assert.equal(front.instanceMatrix.array[14], -7);
    camera.position.x = 1;
    draw(mainLayer, 0);
    assert.equal(front.count, 1);
    camera.position.x = 80;
    draw(mainLayer, 0);
    assert.equal(front.instanceMatrix.array[12], 80);
    camera.position.x = 0;
    draw(mainLayer, Math.PI);
    assert.equal(front.instanceMatrix.array[14], 4);
    source.count = 0;
    draw(mainLayer, 0);
    assert.equal(front.visible, false);
  }
});

test("camp terrain culling keeps every visible triangle and leaves physics untouched", () => {
  for (const detailed of [false, true]) {
    const land = terrainMesh(),
      original = land.index!,
      copy = original.array.slice();
    const update = terrainLod(land, { detailed });
    const camera = new PerspectiveCamera(70, 1.77, 0.055, 4100);
    const full = new Frustum();
    const eye = V(0, 1.7, 0);
    update(eye, { intersectsBox: () => true });
    const all = land.index!.array.slice(0, land.drawRange.count);
    if (detailed) assert.equal(all.length, copy.length);
    for (const angle of [0, 1.23, Math.PI]) {
      camera.position.copy(eye);
      camera.rotation.y = angle;
      camera.updateMatrixWorld();
      full.setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
      update(eye, full);
      assert.ok(
        land.drawRange.count > 0 && land.drawRange.count < all.length * 0.65,
      );
      const version = land.index!.version;
      update(eye, full);
      assert.equal(land.index!.version, version);
      const sent = new Set(land.index!.array.subarray(0, land.drawRange.count));
      const v = V();
      for (const index of all)
        if (
          full.containsPoint(
            v.fromBufferAttribute(land.attributes.position, index),
          )
        )
          assert.ok(sent.has(index));
    }
    assert.deepEqual(original.array, copy);
  }
});

test("unculled terrain only updates on a change of LOD cell", () => {
  const land = terrainMesh();
  const update = terrainLod(land, { cull: false });
  update(V(0, 1, 0));
  const version = land.index!.version;
  assert.ok(land.drawRange.count > 0);
  assert.ok(
    land.index!.array.subarray(0, land.drawRange.count).includes(181 * 181 - 1),
  );
  update(V(2, 1, 2));
  assert.equal(land.index!.version, version);
  update(V(12, 1, 0));
  assert.equal(land.index!.version, version + 1);
});

test("grass draws retain the terrain triangles and never replace trail or rock blends", () => {
  for (const options of [{ cull: false }, {}, { detailed: true }]) {
    const land = terrainMesh();
    const original = land.index!.array;
    const color = land.attributes.color;
    // Force rock into an otherwise grassy corner to exercise both weights.
    color.setZ(0, 0.6);
    const update = terrainLod(land, options);
    update(V(0, 1, 0), { intersectsBox: () => true });
    const indices = land.index!.array;
    // A compact key retains winding order as well as vertex membership.
    const triangle = (a: number, b: number, c: number) =>
      (a * color.count + b) * color.count + c;
    const seen = new Set<number>();
    let next = 0;
    assert.equal(land.groups.length, 2);
    for (const { start, count, materialIndex } of land.groups) {
      assert.equal(start, next);
      assert.equal(count % 3, 0);
      next += count;
      for (let i = start; i < next; i += 3) {
        const a = indices[i],
          b = indices[i + 1],
          c = indices[i + 2];
        const pure = [a, b, c].every(
          (v) => color.getX(v) === 1 && color.getZ(v) <= 0.04,
        );
        assert.equal(materialIndex, Number(pure));
        seen.add(triangle(a, b, c));
      }
    }
    assert.equal(next, land.drawRange.count);
    assert.equal(seen.size * 3, next);
    if (options.detailed) {
      assert.equal(next, original.length);
      for (let i = 0; i < original.length; i += 3)
        assert.ok(
          seen.has(triangle(original[i], original[i + 1], original[i + 2])),
        );
    }
  }
});

test("mirror viewport preserves texel coordinates and the oblique depth plane", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.055, 4100);
  // An angled reflector replaces the third projection row.
  const projection = camera.projectionMatrix;
  projection.elements[2] = 0.23;
  projection.elements[6] = -0.07;
  const full = projection.clone();
  const viewport = { x: 113, y: 58, z: 416, w: 253 };
  cropReflection(camera, { width: 896, height: 504, viewport });
  for (const point of [V(0, 0, -1), V(-1, 0.2, -4), V(2, -3, -14)]) {
    const before = point.clone().applyMatrix4(full);
    const after = point.clone().applyMatrix4(projection);
    assert.ok(
      Math.abs(
        (before.x + 1) * 448 - (viewport.x + ((after.x + 1) * viewport.z) / 2),
      ) < 1e-10,
    );
    assert.ok(
      Math.abs(
        (before.y + 1) * 252 - (viewport.y + ((after.y + 1) * viewport.w) / 2),
      ) < 1e-10,
    );
    assert.equal(after.z, before.z);
    assert.ok(
      after.applyMatrix4(camera.projectionMatrixInverse).distanceTo(point) <
        1e-10,
    );
  }
  const outsideGlass = V(0.4, 0, -1);
  assert.ok(
    new Frustum().setFromProjectionMatrix(full).containsPoint(outsideGlass),
  );
  assert.ok(
    !new Frustum()
      .setFromProjectionMatrix(projection)
      .containsPoint(outsideGlass),
  );
});

test("camp terrain shares detail changes without sharing the mirror's draw list", () => {
  const land = terrainMesh(),
    reflection = land.clone();
  const render = terrainLod(land, { reflection });
  const front = { intersectsBox: (box: Box3) => box.min.z >= 0 };
  const back = { intersectsBox: (box: Box3) => box.max.z <= 0 };
  const eye = V(0, 1.65, 60);
  const drawn = (geometry: BufferGeometry) =>
    geometry.index!.array.slice(0, geometry.drawRange.count);
  render(eye, front);
  const old = drawn(land);
  render(eye, back, false, false);
  assert.deepEqual(drawn(land), old);
  assert.ok(old.every((i) => i >= 90 * 181));
  assert.ok(drawn(reflection).every((i) => i < 91 * 181));
  eye.set(55, 1.65, -60);
  render(eye, front, true);
  assert.notDeepEqual(drawn(land), old);
  const version = land.index!.version;
  render(eye, back, true, false);
  const reference = terrainMesh();
  terrainLod(reference)(eye, back);
  assert.deepEqual(drawn(reflection), drawn(reference));
  assert.equal(land.index!.version, version);
});

test("terrain detail changes leave no open seams between cached patches", () => {
  const land = terrainMesh();
  const update = terrainLod(land);
  const all = { intersectsBox: () => true };
  const side = 181,
    vertices = land.attributes.position.count;
  for (const x of [0, 10, 30, 40, -85, 145, 210, 0]) {
    update(V(x, 1, x / 2), all);
    const open = new Set<number>();
    function add(a: number, b: number) {
      // Neighbouring triangles traverse their common edge in opposite directions.
      if (!open.delete(b * vertices + a)) open.add(a * vertices + b);
    }
    const indices = land.index!.array;
    for (let i = 0; i < land.drawRange.count; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      add(a, b);
      add(b, c);
      add(c, a);
    }
    for (const edge of open) {
      const a = Math.floor(edge / vertices),
        b = edge % vertices;
      const onBorder = (u: number, v: number) =>
        u === v && (u === 0 || u === side - 1);
      assert.ok(
        onBorder(a % side, b % side) ||
          onBorder(Math.floor(a / side), Math.floor(b / side)),
        `open terrain edge ${a} to ${b} at x=${x}`,
      );
    }
  }
});

test("cloud lighting and canopy shade stay anchored when the camera moves", async () => {
  const local = sceneryPool(0);
  const clouds = await local("clouds");
  assert.equal(clouds.length, 1024 * 1024);
  assert.ok(clouds.some((c) => c < 80) && clouds.some((c) => c > 175));
  const trees = streamedCells<Placement>([[1, 2, 1.3, 1]], 100, () => []);
  const shadows = await local("ridges");
  assert.equal(shadows.length, 1001 ** 2);
  assert.equal(shadows[500 * 1001 + 500], 0);
  assert.ok(shadows.includes(255));
  const light = alpineLight(clouds, shadows);
  const canopy = light.uniforms.canopy.value;
  light.update({ x: 0, z: 0 }, 1, trees);
  const data = canopy.image.data;
  assert.ok(data);
  const centre = canopy.image.width / 2;
  const texel = (centre + 2) * canopy.image.width + centre + 1;
  const shade = data[texel];
  assert.ok(shade > 0);
  const version = canopy.version;
  light.update({ x: 5, z: 0 }, 2, trees);
  assert.equal(canopy.version, version);
  assert.equal(light.uniforms.clock.value, 2);
  light.update({ x: 64, z: 0 }, 3, trees);
  assert.equal(data[texel - 64], shade);
  assert.equal(data[texel], 0);
});

test("snow relief is tileable and boot impressions stay fixed as the map moves", async () => {
  const local = sceneryPool(0);
  const field = await local("snow");
  const { stamp, uniforms } = snowpack(field);
  const { powder, tracks, trackCentre } = uniforms;
  assert.equal(powder.value.wrapS, RepeatWrapping);
  assert.equal(powder.value.wrapT, RepeatWrapping);
  assert.equal(field.length, 512 * 512 * 4);
  for (const channel of [0, 1, 2, 3]) {
    assert.ok(field.some((v, i) => i % 4 === channel && v < 80));
    assert.ok(field.some((v, i) => i % 4 === channel && v > 175));
  }
  const data = tracks.value.image.data!;
  const depth = (x: number, z: number) =>
    data[
      (256 + Math.floor((z - trackCentre.value.y) * 32)) * 512 +
        256 +
        Math.floor((x - trackCentre.value.x) * 32)
    ];
  assert.ok(data.every((v) => v === 0));
  stamp({ x: 40, z: -660 }, 0);
  const heel = depth(39.895, -659.91);
  assert.ok(heel > 170);
  assert.equal(depth(40.105, -659.91), 0);
  stamp({ x: 40, z: -661.5 }, 0);
  assert.equal(depth(39.895, -659.91), heel);
  assert.ok(depth(40.105, -661.41) > 170);
  stamp({ x: -4200, z: 4300 }, Math.PI);
  assert.ok(data.some((v) => v > 170));
  assert.ok(data.filter((v) => v > 0).length < 120);
});

test("graphics budgets preserve resolution targets and scale with the Pi reference", () => {
  const tiers = [
    profiles.potato,
    profiles.normal,
    profiles.high,
    profiles["get wrecked"],
  ];
  assert.deepEqual(
    tiers.map((q) => 60 / q.piMultiplier),
    [60, 1.2, 0.15, 0.075],
  );
  assert.deepEqual(
    tiers.map((q) => q.pixels),
    [1280 * 720, 2560 * 1440, 3840 * 2160, 3840 * 2160],
  );
  assert.deepEqual(profiles.normal.treeRange, [42, 94, 350]);
  assert.deepEqual(profiles.high.treeRange, [65, 190, 1000]);
  assert.equal(profiles.high.mirror, 3072);
  assert.equal(profiles.high.shadows, 6144);
  assert.equal(profiles.high.branches, 46);
  assert.equal(profiles.high.campScatter, 49000);
  assert.ok(profiles.high.ultra && !profiles.high.cinematic);
  assert.ok(profiles["get wrecked"].cinematic);
  assert.deepEqual(profiles["get wrecked"].treeRange, [82, 240, 1350]);
  assert.equal(profiles.normal.detail, 2);
  assert.equal(profiles.normal.shadows, 4096);
  assert.equal(profiles.normal.mirror, 2048);
  assert.equal(profiles.normal.branches, 31);
  assert.equal(profiles.normal.campScatter, 28000);
  assert.ok(!profiles.normal.ultra && profiles["get wrecked"].ultra);
  for (const key of ["shadows", "mirror", "branches"] as const) {
    assert.ok(
      tiers[0][key] < tiers[1][key] &&
        tiers[1][key] < tiers[2][key] &&
        tiers[2][key] < tiers[3][key],
    );
  }
});

test("graphics settings only accept the four supported preset names", () => {
  for (const value of ["potato", "normal", "high", "get wrecked"])
    assert.ok(isPreset(value));
  for (const value of [undefined, null, "", "constructor", "__proto__", {}, 0])
    assert.equal(isPreset(value), false);
});
