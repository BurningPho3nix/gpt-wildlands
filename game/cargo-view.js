import { mesh, cargo } from "./models.js";
export const cargoSites = [
  [-2, -3, 0.5],
  [-3.1, -3, 0.5],
  [-3.1, -3, 1.4],
  [-2, -3, 1.4, true],
  [1.55, -2.8, 0.58, true],
  [-4.2, -14, 5.6],
  [10, -15, 0.6, true],
];
export function cargoMesh(ball, textures) {
  const supply = textures.kit?.["sci-fi-supply-crate"];
  return !ball && supply
    ? mesh(supply.geometry, supply.material)
    : mesh(cargo(ball, textures.low), ball ? textures.rubber : textures.crate);
}
