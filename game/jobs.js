import { paintNeedles } from "./forest.js";
import { pack } from "./geometry.js";
import { terrainMesh } from "./trail.js";
import { cragGeometry } from "./crags.js";
import { horizonStrip, mountainMesh } from "./highlands.js";
import { meadowMatrices } from "./understory.js";

export function generate([type, ...args]) {
  switch (type) {
    case "horizon":
      return horizonStrip(...args);
    case "tile":
      return pack(mountainMesh(...args));
    case "needles":
      return paintNeedles();
    case "land":
      return pack(terrainMesh());
    case "cliff":
      return cragGeometry(...args);
    case "meadow":
      return meadowMatrices(...args);
    default:
      throw Error("Unknown scenery job " + type);
  }
}
