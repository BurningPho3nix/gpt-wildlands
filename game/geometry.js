import { BufferGeometry, BufferAttribute } from "three";

// Transfer the typed arrays directly. No Three.js objects cross the worker boundary.
export function pack(g) {
  return {
    attributes: Object.fromEntries(
      Object.entries(g.attributes).map(([name, a]) => [
        name,
        [a.array, a.itemSize],
      ]),
    ),
    index: g.index?.array,
  };
}
export function unpack({ attributes, index }) {
  const g = new BufferGeometry();
  for (const [name, [array, size]] of Object.entries(attributes))
    g.setAttribute(name, new BufferAttribute(array, size));
  if (index) g.setIndex(new BufferAttribute(index, 1));
  return g;
}
