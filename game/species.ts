// Meshes are normalized to a common rig height before applying adult scale.
// Rest coordinates are [hind x, fore x, hind half-width, fore half-width].
export const species = {
  sheep: { scale: 0.87, speed: 0.91, feet: [-0.642, 0.044, 0.118, 0.118] },
  goat: { scale: 0.83, speed: 0.85, feet: [-0.615, 0.215, 0.139, 0.139] },
  "white-tailed-deer-buck": {
    scale: 1.04,
    speed: 1.16,
    feet: [-0.504, 0.1, 0.124, 0.096],
  },
  "bull-moose": { scale: 1.58, speed: 1.02, feet: [-0.56, 0.07, 0.084, 0.11] },
  "red-fox": { scale: 0.36, speed: 0.72, feet: [-0.43, 0.39, 0.135, 0.155] },
  "arctic-hare": { scale: 0.32, speed: 0.78 },
};
export type Species = keyof typeof species;
export type Walker = Exclude<Species, "arctic-hare">;
