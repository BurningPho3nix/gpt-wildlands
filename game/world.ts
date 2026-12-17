import type { TypedArray } from "three";

export type XZ = { x: number; z: number };
export type Placement = [x: number, z: number, scale: number, angle: number];
export type Triple = [number, number, number];
export type CollisionShape =
  | [
      "trimesh",
      [vertices: TypedArray, indices?: TypedArray],
      Triple,
      ("terrain" | "rock")?,
    ]
  | ["cuboid", Triple, Triple, "metal"?]
  | ["ball", [radius: number], Triple]
  | ["cylinder", [halfHeight: number, radius: number], Triple];
export type AddShape = (...args: CollisionShape) => void;
export interface InitialWorld {
  shapes: CollisionShape[];
  points: Placement[];
}
