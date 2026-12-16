import type { Frame } from "./simulation.ts";
import { sites } from "./highlands.ts";

type Controls = {
  look: (dx: number, dy: number) => void;
  pause: () => void;
  map: () => void;
  magnify: (direction: number) => void;
  travel: (index: number) => void;
  view: () => void;
  jump: () => void;
  pickup: () => void;
};

export function touchControls(controls: Controls) {
  const el = (id: string) => document.getElementById(id)!;
  const keys = new Set<string>();
  const stick = el("joystick");
  const knob = stick.querySelector("i")!;
  const jump = el("touch-jump");
  const climb = el("touch-climb");
  const carry = el("touch-carry");
  const crouch = el("touch-crouch");
  const lens = el("touch-zoom");
  const view = el("touch-view");
  const travel = el("travel") as HTMLSelectElement;
  let enabled =
    navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches;
  function setTouch(value: boolean) {
    enabled = value;
    document.body.classList.toggle("touch", enabled);
  }
  setTouch(enabled);
  // A hybrid laptop can launch with either a finger or a mouse.
  el("menu").addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") setTouch(true);
    else if (
      enabled &&
      event.pointerType === "mouse" &&
      matchMedia("(pointer: fine)").matches
    ) {
      setTouch(false);
      reset();
    }
  });

  // Capture each finger independently, including when it crosses another control.
  function drag(
    node: HTMLElement,
    start: (event: PointerEvent) => void,
    move: (event: PointerEvent) => void,
    end: () => void,
  ) {
    let owner: number | undefined;
    function clear() {
      owner = undefined;
      end();
    }
    node.onpointerdown = (event) => {
      if (owner !== undefined) return;
      owner = event.pointerId;
      node.setPointerCapture(owner);
      start(event);
    };
    node.onpointermove = (event) => {
      if (owner === event.pointerId) move(event);
    };
    node.onpointerup =
      node.onpointercancel =
      node.onlostpointercapture =
        (event) => {
          if (owner === event.pointerId) clear();
        };
    return clear;
  }

  let x = 0,
    z = 0,
    cx = 0,
    cy = 0,
    radius = 0;
  function steer(event: PointerEvent) {
    const dx = event.clientX - cx,
      dy = event.clientY - cy;
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(
      1,
      Math.max(0, (distance / radius - 0.12) / 0.65),
    );
    x = (dx * strength) / (distance || 1);
    z = (dy * strength) / (distance || 1);
    knob.style.transform = `translate(${x * radius * 0.62}px,${z * radius * 0.62}px)`;
    const sprint = distance > radius;
    stick.classList.toggle("sprint", sprint);
    if (sprint) keys.add("ShiftLeft");
    else keys.delete("ShiftLeft");
  }
  const stopMoving = drag(
    stick,
    (event) => {
      const rect = stick.getBoundingClientRect();
      radius = rect.width / 2;
      cx = rect.left + radius;
      cy = rect.top + radius;
      steer(event);
    },
    steer,
    () => {
      x = z = 0;
      keys.delete("ShiftLeft");
      stick.classList.remove("sprint");
      knob.style.transform = "";
    },
  );

  let lastX = 0,
    lastY = 0;
  function remember(event: PointerEvent) {
    lastX = event.clientX;
    lastY = event.clientY;
  }
  const stopLooking = drag(
    el("look"),
    remember,
    (event) => {
      controls.look(event.clientX - lastX, event.clientY - lastY);
      remember(event);
    },
    () => {},
  );
  const stopJumping = drag(
    jump,
    () => {
      keys.add("Space");
      keys.delete("KeyF");
      controls.jump();
    },
    () => {},
    () => keys.delete("Space"),
  );

  function release() {
    stopMoving();
    stopLooking();
    stopJumping();
  }
  function toggle(code: string) {
    if (!keys.delete(code)) keys.add(code);
  }
  // Browsers can suppress click for a second finger while the stick is held.
  // Keep zero-detail clicks for keyboard and assistive activation.
  function tap(button: HTMLElement, action: () => void) {
    button.onpointerup = (event) => {
      if (event.button === 0) action();
    };
    button.onclick = (event) => {
      if (event.detail === 0) action();
    };
  }
  tap(crouch, () => {
    toggle("KeyC");
    crouch.ariaPressed = String(keys.has("KeyC"));
    crouch.querySelector("span")!.textContent = keys.has("KeyC")
      ? "Stand"
      : "Crouch";
  });
  tap(climb, () => toggle("KeyF"));
  tap(carry, controls.pickup);
  tap(lens, () => {
    lens.ariaPressed = String(lens.ariaPressed !== "true");
  });
  tap(view, controls.view);
  tap(el("touch-pause"), controls.pause);
  tap(el("touch-map"), controls.map);
  el("map-close").onclick = controls.map;
  el("map-in").onclick = () => controls.magnify(1);
  el("map-out").onclick = () => controls.magnify(-1);
  sites.forEach(([name], index) => travel.add(new Option(name, String(index))));
  travel.add(new Option("Reset to camp", "-1"));
  travel.onchange = () => {
    const index = Number(travel.value);
    travel.selectedIndex = 0;
    controls.travel(index);
  };
  addEventListener("resize", release);
  el("touch").oncontextmenu = () => false;

  function reset() {
    release();
    keys.clear();
    lens.ariaPressed = crouch.ariaPressed = "false";
    crouch.querySelector("span")!.textContent = "Crouch";
  }
  function update(state: Frame, chase: boolean) {
    const gripping = !!state.outing.climb;
    const canGrip = gripping || (state.canClimb && !state.carrying);
    if (!canGrip) keys.delete("KeyF");
    const grip = gripping && !state.waiting ? "Release" : "Climb";
    const item = state.carrying ? "Set down" : "Pick up";
    if (climb.textContent !== grip) climb.textContent = grip;
    if (carry.textContent !== item) carry.textContent = item;
    if (climb.hidden === canGrip) climb.hidden = !canGrip;
    const canCarry = state.carrying || state.pickup;
    if (carry.hidden === canCarry) carry.hidden = !canCarry;
    if (crouch.hidden !== gripping) crouch.hidden = gripping;
    if (view.ariaPressed !== String(chase)) view.ariaPressed = String(chase);
    return state.outing.climb?.ledge
      ? "Pulling up"
      : gripping && !state.waiting
        ? "Steer to climb · Jump to push off"
        : "";
  }

  return {
    keys,
    release,
    reset,
    update,
    get enabled() {
      return enabled;
    },
    get x() {
      return x;
    },
    get z() {
      return z;
    },
    get zoom() {
      return lens.ariaPressed === "true";
    },
  };
}
