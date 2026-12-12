import type {
  Frame,
  TickInput,
  SimulationRequest,
  SimulationReply,
} from "./simulation.ts";
import type { InitialWorld, CollisionShape, Placement } from "./world.ts";
import type { streamedCells } from "./spatial.ts";
import { generate, type Task, type Result, type Jobs } from "./jobs.ts";
import { cragSites } from "./crags.ts";
import { horizonRows, joinHorizon } from "./highlands.ts";

export interface Scenery {
  shapes: CollisionShape[] | null;
  points?: Placement[];
  ready?: boolean;
  outer?: ReturnType<typeof streamedCells<Placement>>;
  needles?: Promise<Result<"needles">>;
  horizon?: Promise<ReturnType<typeof joinHorizon>>;
  land?: Promise<Result<"land">>;
}
type SceneryWorker = Pick<Worker, "terminate" | "postMessage"> &
  Partial<Pick<Worker, "onmessage" | "onmessageerror" | "onerror">>;
interface Slot {
  worker: SceneryWorker;
  timer?: ReturnType<typeof setTimeout>;
}
interface Queued {
  task: Task;
  resolve: (data: Result<Task[0]>) => void;
  reject: (error: unknown) => void;
}

export function workerBudget(cores?: number) {
  // Leave the main thread available for rendering and input.
  return Math.max(0, Math.floor(cores || 1) - 1);
}

function spawnScenery() {
  return new Worker(new URL("./scenery.worker.ts", import.meta.url), {
    type: "module",
    name: "Scenery",
  });
}

// One job per worker at a time. LIFO reuse keeps the meadow cache warm.
// Retire spare threads after a burst rather than keeping every JS heap alive.
export function sceneryPool(
  limit: number,
  spawn: () => SceneryWorker = spawnScenery,
): Jobs {
  const queue: Queued[] = [],
    idle: Slot[] = [];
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
      const { task, resolve, reject } = queue.shift()!;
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
      worker.onmessage = ({ data }: MessageEvent<Result<Task[0]>>) => {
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
      const onError = (event: Event) => {
        event.preventDefault();
        worker.terminate();
        size--;
        limit = size;
        local();
        pump();
      };
      worker.onerror = worker.onmessageerror = onError;
      worker.postMessage(task);
    }
  }
  return <T extends Task>(...task: T) =>
    new Promise<Result<T[0]>>((resolve, reject) => {
      // Only this task is in flight on its worker until its matching result arrives.
      const job: Queued = {
        task,
        resolve: (value) => resolve(value as Result<T[0]>),
        reject,
      };
      if (task[0] === "meadow") queue.unshift(job);
      else queue.push(job);
      pump();
    });
}

export async function prepareScenery(
  jobs: Jobs,
  state: Scenery,
  detail: number,
) {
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
export async function startSimulation(
  initial: Promise<InitialWorld>,
  threaded: boolean,
): Promise<(input: TickInput) => Promise<Frame>> {
  let worker: Worker | undefined;
  if (threaded) {
    try {
      worker = new Worker(new URL("./simulation.worker.ts", import.meta.url), {
        type: "module",
        name: "Simulation",
      });
      const running = worker;
      const pending: {
        resolve: (frame: Frame | null) => void;
        reject: (reason: Error) => void;
      }[] = [];
      let failure: Error | undefined;
      worker.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
        const call = pending.shift();
        if (!call) return;
        if (data && "error" in data) call.reject(Error(data.error));
        else call.resolve(data);
      };
      const onError = (event: Event) => {
        event.preventDefault();
        failure = Error(
          (event instanceof ErrorEvent && event.message) ||
            "Simulation worker failed",
        );
        for (const call of pending.splice(0)) call.reject(failure);
      };
      worker.onerror = worker.onmessageerror = onError;
      const send = (data: SimulationRequest) =>
        new Promise<Frame | null>((resolve, reject) => {
          if (failure) return reject(failure);
          pending.push({ resolve, reject });
          running.postMessage(data);
        });
      await send(await initial);
      return async (input) => {
        const frame = await send(input);
        if (!frame) throw Error("Missing simulation frame");
        return frame;
      };
    } catch (error) {
      worker?.terminate();
      console.warn("Using local simulation", error);
    }
  }
  const { simulation } = await import("./simulation.ts");
  const tick = await simulation(await initial);
  return async (data) => tick(data);
}
