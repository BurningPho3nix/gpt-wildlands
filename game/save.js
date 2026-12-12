import { Quaternion } from "three";
import { elevation, radius } from "./highlands.js";
import { V } from "./models.js";

export const saveKey = "wildlands.cedar.outing.v1";

export function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    // Browsers can deny access to the storage object itself.
    return null;
  }
}

function inside(p) {
  return (
    Number.isFinite(p?.x) &&
    Number.isFinite(p.z) &&
    Math.max(Math.abs(p.x), Math.abs(p.z)) < radius
  );
}
function position(p) {
  return (
    inside(p) &&
    Number.isFinite(p.y) &&
    p.y >= elevation(p.x, p.z) - 1 &&
    p.y < 500
  );
}
function validClimb(c, p) {
  return (
    inside(c.inward) &&
    c.inward.y === 0 &&
    Math.abs(Math.hypot(c.inward.x, c.inward.z) - 1) < 0.001 &&
    Number.isFinite(c.reach) &&
    c.reach >= 0 &&
    c.reach <= 1.05 &&
    Number.isFinite(c.distance) &&
    c.distance >= 0 &&
    (!c.ledge ||
      (position(c.ledge) &&
        V().copy(p).distanceTo(c.ledge) < 3 &&
        Number.isFinite(c.remaining) &&
        c.remaining > 0 &&
        c.remaining <= 1.35))
  );
}
export function validOuting(s) {
  return (
    position(s?.position) &&
    Number.isFinite(s.yaw) &&
    Number.isFinite(s.pitch) &&
    Math.abs(s.pitch) <= 1.47 &&
    typeof s.chase === "boolean" &&
    typeof s.crouched === "boolean" &&
    (!s.climb || (!s.crouched && validClimb(s.climb, s.position)))
  );
}

export function readOuting(storage) {
  try {
    const s = JSON.parse(storage.getItem(saveKey));
    return validOuting(s) ? s : null;
  } catch {
    return null;
  }
}

export function captureOuting(motion, camera, crates, held, animals) {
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
export function saveOuting(storage, motion, camera, crates, held, animals) {
  const snapshot = captureOuting(motion, camera, crates, held, animals);
  return storeSnapshot(storage, snapshot);
}

export function storeSnapshot(storage, snapshot) {
  if (!validOuting(snapshot)) return false;
  try {
    storage.setItem(saveKey, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function restoreOuting(saved, motion, crates, animals) {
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
    const q = item?.rotation;
    if (
      !position(item?.position) ||
      !q ||
      ![q.x, q.y, q.z, q.w].every(Number.isFinite)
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
