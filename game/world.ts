import type { TypedArray } from "three";

export type XZ = { x: number; z: number };
export type Placement = [x: number, z: number, scale: number, angle: number];
export type Triple = [number, number, number];
export type CollisionShape =
  | ["trimesh", [vertices: TypedArray, indices?: TypedArray], Triple, boolean?]
  | ["cuboid", Triple, Triple, boolean?]
  | ["ball", [radius: number], Triple, boolean?]
  | ["cylinder", [halfHeight: number, radius: number], Triple, boolean?];
export type AddShape = (...args: CollisionShape) => void;
export interface InitialWorld {
  shapes: CollisionShape[];
  points: Placement[];
}
