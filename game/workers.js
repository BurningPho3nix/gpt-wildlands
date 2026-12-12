import { generate } from "./jobs.js";
import { cragSites } from "./crags.js";
import { horizonRows, joinHorizon } from "./highlands.js";

export function workerBudget(cores) {
  // Leave the main thread available for rendering and input.
  return Math.max(0, Math.floor(cores || 1) - 1);
}

function spawnScenery() {
  return new Worker(new URL("./scenery.worker.js", import.meta.url), {
    type: "module",
    name: "Scenery",
  });
}

// One job per worker at a time. LIFO reuse keeps the meadow cache warm.
// Retire spare threads after a burst rather than keeping every JS heap alive.
export function sceneryPool(limit, spawn = spawnScenery) {
  const queue = [],
    idle = [];
  let size = 0;
  function pump() {
    while (queue.length) {
      let slot = idle.pop();
      if (!slot && size < limit) {
        try {
          slot = { worker: spawn() };
          size++;
        } catch {
          limit = 0;
        }
      }
      if (!slot && limit) return;
      const { task, resolve, reject } = queue.shift();
      const local = () =>
        Promise.resolve()
          .then(() => generate(task))
          .then(resolve, reject);
      if (!slot) {
        local();
        continue;
      }
      clearTimeout(slot.timer);
      const { worker } = slot;
      worker.onmessage = ({ data }) => {
        resolve(data);
        idle.push(slot);
        slot.timer = setTimeout(() => {
          if (size <= 2) return;
          idle.splice(idle.indexOf(slot), 1);
          worker.terminate();
          size--;
        }, 15000);
        pump();
      };
      worker.onerror = worker.onmessageerror = (event) => {
        event.preventDefault();
        worker.terminate();
        size--;
        limit = size;
        local();
        pump();
      };
      worker.postMessage(task);
    }
  }
  return (...task) =>
    new Promise((resolve, reject) => {
      const job = { task, resolve, reject };
      if (task[0] === "meadow") queue.unshift(job);
      else queue.push(job);
      pump();
    });
}

export async function prepareScenery(jobs, state, detail) {
  // Reuse the valley and horizon across renderer changes. The horizon's
  // dynamic index and the camp LOD belong to each renderer separately.
  state.needles ??= jobs("needles");
  if (!state.horizon) {
    const strips = [];
    for (let i = 0; i < horizonRows; i += 12)
      strips.push(jobs("horizon", i, Math.min(12, horizonRows - i)));
    state.horizon = Promise.all(strips).then(joinHorizon);
  }
  state.land ??= jobs("land");
  const [horizon, land, needles, cliffs] = await Promise.all([
    state.horizon,
    state.land,
    state.needles,
    Promise.all(cragSites.map((site) => jobs("cliff", site, detail === 2))),
  ]);
  return { far: horizon.clone(), land, needles, cliffs };
}

// A single authoritative world. Requests stay ordered across pause, import and
// reset, and the frame loop never queues a second movement tick behind a slow one.
export async function startSimulation(initial, threaded) {
  let worker;
  if (threaded) {
    try {
      worker = new Worker(new URL("./simulation.worker.js", import.meta.url), {
        type: "module",
        name: "Simulation",
      });
      const pending = [];
      let failure;
      worker.onmessage = ({ data }) => {
        const call = pending.shift();
        if (data?.error) call.reject(Error(data.error));
        else call.resolve(data);
      };
      worker.onerror = worker.onmessageerror = (event) => {
        event.preventDefault();
        failure = Error(event.message || "Simulation worker failed");
        for (const call of pending.splice(0)) call.reject(failure);
      };
      const send = (data) =>
        new Promise((resolve, reject) => {
          if (failure) return reject(failure);
          pending.push({ resolve, reject });
          worker.postMessage(data);
        });
      await send(await initial);
      return send;
    } catch (error) {
      worker?.terminate();
      console.warn("Using local simulation", error);
    }
  }
  const { simulation } = await import("./simulation.js");
  const tick = await simulation(await initial);
  return async (data) => tick(data);
}
