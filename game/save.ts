import type R from "@dimforge/rapier3d-compat";
import type { Motion } from "./movement.ts";
import type { ClimbState } from "./climbing.ts";
import type { Cargo } from "./cargo.ts";
import type { wildlifeSimulation } from "./wildlife.ts";
import { Quaternion, type Vector3Like } from "three";
import { elevation, radius } from "./highlands.ts";
import { V } from "./models.ts";

type Animals = Pick<
  ReturnType<typeof wildlifeSimulation>,
  "snapshot" | "reset"
>;
export type SaveStorage = Pick<Storage, "getItem" | "setItem">;
export interface PlayerState {
  position: Vector3Like;
  grounded?: boolean;
  crouched: boolean;
  climb?: ClimbState | null;
}
interface CameraState {
  yaw: number;
  pitch: number;
  chase: boolean;
}
// Check individual props and animals at restore time so a bad item never costs the player their progress.
export interface Outing extends PlayerState, CameraState {
  cargo?: unknown[];
  wildlife?: Record<string, unknown>;
}
export const record = (o: unknown): o is Record<string, unknown> =>
  typeof o === "object" && o !== null && !Array.isArray(o);
const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

export const saveKey = "wildlands.cedar.outing.v1";

export function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    // Browsers can deny access to the storage object itself.
    return null;
  }
}

function inside(p: unknown): p is { x: number; z: number } {
  return (
    record(p) &&
    finite(p.x) &&
    finite(p.z) &&
    Math.max(Math.abs(p.x), Math.abs(p.z)) < radius
  );
}
function position(p: unknown): p is Vector3Like {
  return (
    inside(p) &&
    "y" in p &&
    finite(p.y) &&
    p.y >= elevation(p.x, p.z) - 1 &&
    p.y < 500
  );
}
function validClimb(c: unknown, p: Vector3Like): c is ClimbState {
  return (
    record(c) &&
    inside(c.inward) &&
    "y" in c.inward &&
    c.inward.y === 0 &&
    Math.abs(Math.hypot(c.inward.x, c.inward.z) - 1) < 0.001 &&
    finite(c.reach) &&
    c.reach >= 0 &&
    c.reach <= 1.05 &&
    finite(c.distance) &&
    c.distance >= 0 &&
    (c.remaining === undefined || finite(c.remaining)) &&
    (c.ledge == null ||
      (position(c.ledge) &&
        V().copy(p).distanceTo(c.ledge) < 3 &&
        finite(c.remaining) &&
        c.remaining > 0 &&
        c.remaining <= 1.35))
  );
}
export function validOuting(s: unknown): s is Outing {
  return (
    record(s) &&
    position(s.position) &&
    finite(s.yaw) &&
    finite(s.pitch) &&
    Math.abs(s.pitch) <= 1.47 &&
    typeof s.chase === "boolean" &&
    typeof s.crouched === "boolean" &&
    (s.grounded === undefined || typeof s.grounded === "boolean") &&
    (s.cargo === undefined || Array.isArray(s.cargo)) &&
    (s.wildlife === undefined || record(s.wildlife)) &&
    (s.climb == null || (!s.crouched && validClimb(s.climb, s.position)))
  );
}

export function readOuting(storage: SaveStorage | null) {
  try {
    const s: unknown = JSON.parse(storage?.getItem(saveKey) ?? "null");
    return validOuting(s) ? s : null;
  } catch {
    return null;
  }
}

export function captureOuting<C extends Partial<CameraState>>(
  motion: Motion,
  camera: C,
  crates: Cargo,
  held: R.RigidBody | null,
  animals: Animals,
) {
  return {
    position: motion.player.translation(),
    grounded: motion.grounded,
    crouched: motion.crouched,
    climb: motion.climb.snapshot(),
    ...camera,
    cargo: Array.from(crates.keys(), (body) => ({
      position: body.translation(),
      rotation: body.rotation(),
      held: held === body,
    })),
    wildlife: animals.snapshot(),
  };
}
export function saveOuting(
  storage: Pick<Storage, "setItem"> | null,
  motion: Motion,
  camera: CameraState,
  crates: Cargo,
  held: R.RigidBody | null,
  animals: Animals,
) {
  const snapshot = captureOuting(motion, camera, crates, held, animals);
  return storeSnapshot(storage, snapshot);
}

export function storeSnapshot(
  storage: Pick<Storage, "setItem"> | null,
  snapshot: Outing,
) {
  if (!storage || !validOuting(snapshot)) return false;
  try {
    storage.setItem(saveKey, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function restoreOuting(
  saved: Outing,
  motion: Motion,
  crates: Cargo,
  animals: Animals,
) {
  motion.restore(saved);
  animals.reset(saved.position, saved.wildlife);
  let held = null;
  // Cargo order is fixed by placeCargo. Ignore invalid or missing items
  // independently so one lost prop can't invalidate the player's location.
  let index = 0;
  for (const [body, { start }] of crates) {
    body.setLinvel(V(), true);
    body.setAngvel(V(), true);
    body.setTranslation(start, true);
    body.setRotation(new Quaternion(), true);
    const item = saved.cargo?.[index++];
    if (!record(item)) continue;
    const q = item.rotation;
    if (
      !position(item.position) ||
      !record(q) ||
      !finite(q.x) ||
      !finite(q.y) ||
      !finite(q.z) ||
      !finite(q.w)
    )
      continue;
    const rotation = new Quaternion(q.x, q.y, q.z, q.w);
    if (Math.abs(rotation.length() - 1) > 0.001) continue;
    body.setTranslation(item.position, true);
    body.setRotation(rotation.normalize(), true);
    if (
      item.held === true &&
      !saved.climb &&
      V().copy(saved.position).distanceTo(item.position) < 5
    )
      held = body;
  }
  return held;
}
