import type { Material } from "three";
import type { Kit } from "./kit.ts";
import { mesh, cargo } from "./models.ts";

export interface CargoTextures {
  kit?: Kit;
  low?: boolean;
  rubber?: Material;
  crate?: Material;
}
export const cargoSites: [number, number, number, boolean?][] = [
  [-2, -3, 0.5],
  [-3.1, -3, 0.5],
  [-3.1, -3, 1.4],
  [-2, -3, 1.4, true],
  [1.55, -2.8, 0.58, true],
  [-4.2, -14, 5.6],
  [10, -15, 0.6, true],
];
export function cargoMesh(ball: boolean | undefined, textures: CargoTextures) {
  const supply = textures.kit?.["sci-fi-supply-crate"];
  return !ball && supply
    ? mesh(supply.geometry, supply.material)
    : mesh(cargo(ball, textures.low), ball ? textures.rubber : textures.crate);
}
