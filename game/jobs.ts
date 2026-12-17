import { snowField } from "./snow.ts";
import { cloudField, ridgeShade } from "./alpine.ts";
import { paintNeedles } from "./forest.ts";
import { pack } from "./geometry.ts";
import { terrainMesh } from "./trail.ts";
import { cragGeometry } from "./crags.ts";
import { horizonStrip, mountainMesh } from "./highlands.ts";
import { meadowMatrices } from "./understory.ts";

type Generators = {
  snow: typeof snowField;
  clouds: typeof cloudField;
  ridges: typeof ridgeShade;
  horizon: typeof horizonStrip;
  tile: typeof mountainMesh;
  needles: typeof paintNeedles;
  land: typeof terrainMesh;
  cliff: typeof cragGeometry;
  meadow: typeof meadowMatrices;
};
export type Task = {
  [K in keyof Generators]: [K, ...Parameters<Generators[K]>];
}[keyof Generators];
export type Result<K extends Task[0]> = K extends "tile" | "land"
  ? ReturnType<typeof pack>
  : ReturnType<Generators[K]>;
export type Jobs = <T extends Task>(...task: T) => Promise<Result<T[0]>>;
export function generate(task: Task): Result<Task[0]> {
  switch (task[0]) {
    case "ridges":
      return ridgeShade();
    case "snow":
      return snowField();
    case "clouds":
      return cloudField();
    case "horizon":
      return horizonStrip(task[1], task[2]);
    case "tile":
      return pack(mountainMesh(task[1], task[2]));
    case "needles":
      return paintNeedles();
    case "land":
      return pack(terrainMesh());
    case "cliff":
      return cragGeometry(task[1], task[2]);
    case "meadow":
      return meadowMatrices(task[1], task[2], task[3]);
    default:
      throw Error("Unknown scenery job " + task[0]);
  }
}
