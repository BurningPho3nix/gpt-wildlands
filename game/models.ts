import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const V = (...xyz: [x?: number, y?: number, z?: number]) =>
  new T.Vector3(...xyz);
export const material = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: false,
  side: T.DoubleSide,
});
export function mesh(
  g: T.BufferGeometry,
  m: T.Material | T.Material[] = material.clone(),
) {
  const o = new T.Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  return o;
}
// Bake each kit into a single draw call with vertex colours.
export function kit(
  draw: (
    b: typeof box,
    p: typeof pole,
    o: typeof oval,
    l: typeof beam,
    append: typeof add,
  ) => void,
  detail = 2,
) {
  const parts: T.BufferGeometry[] = [];
  function add(
    geo: T.BufferGeometry,
    c: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const uv = g.attributes.uv;
    const size = new T.Box3()
      .setFromBufferAttribute(g.attributes.position as T.BufferAttribute)
      .getSize(V());
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (uv.getX(i) * Math.max(size.x, size.z)) / 2,
        (uv.getY(i) * size.y) / 2,
      );
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const rgb = new T.Color(c),
      arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) rgb.toArray(arr, i);
    g.setAttribute("color", new T.BufferAttribute(arr, 3));
    parts.push(g);
  }
  function box(
    c: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ...rot: [rx?: number, ry?: number, rz?: number]
  ) {
    add(new T.BoxGeometry(w, h, d), c, x, y, z, ...rot);
  }
  function pole(
    c: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    top = r,
    n = 10,
    ...rot: [rx?: number, ry?: number, rz?: number]
  ) {
    add(new T.CylinderGeometry(top, r, h, n), c, x, y, z, ...rot);
  }
  function oval(
    c: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ...rot: [rx?: number, ry?: number, rz?: number]
  ) {
    add(
      new T.IcosahedronGeometry(1, detail).scale(w, h, d),
      c,
      x,
      y,
      z,
      ...rot,
    );
  }
  function beam(
    c: T.ColorRepresentation,
    a: T.Vector3,
    b: T.Vector3,
    r: number,
  ) {
    const v = b.clone().sub(a),
      mid = a.clone().lerp(b, 0.5);
    add(
      new T.BoxGeometry(r, v.length(), r).applyQuaternion(
        new T.Quaternion().setFromUnitVectors(V(0, 1, 0), v.normalize()),
      ),
      c,
      mid.x,
      mid.y,
      mid.z,
    );
  }
  draw(box, pole, oval, beam, add);
  return mergeGeometries(parts);
}
const shell = 0xdedbc8,
  frame = 0x20303b,
  glass = 0x315569,
  hazard = 0xee8a21,
  steel = 0x637681;
// A cantilevered mountain observatory and two insulated field shelters.
export function station(tower: boolean) {
  return kit((b, p, _oval, l, add) => {
    if (!tower) {
      for (const s of [-1, 1]) {
        b(frame, 2.1 * s, 2.53, 0, 0.26, 6.93, 8, 0, 0, s * 0.65);
        for (let j = -4; j <= 4; j++)
          b(steel, 2.1 * s, 2.58, j * 0.96, 0.34, 7, 0.085, 0, 0, s * 0.65);
        b(0xa56636, 2.08 * s, 2.53, 4.07, 0.42, 7, 0.25, 0, 0, s * 0.65);
        b(glass, 2 * s, 0.91, 3.8, 1.9, 1.87, 0.13);
        b(hazard, 2 * s, 1.85, 3.93, 2, 0.09, 0.11);
      }
      b(steel, 0, -0.15, 0, 8, 0.35, 9.5);
      b(0x71442b, 0, 2.02, -3.96, 4, 4, 0.2);
      b(glass, 0, 3.08, 3.88, 2.1, 2, 0.14);
      b(frame, 0, 2.04, 3.94, 4.5, 0.18, 0.22);
      b(steel, -1, 5.63, -2, 0.38, 3, 0.4);
      b(frame, -1, 7.14, -2, 0.6, 0.16, 0.6);
      return;
    }
    p(steel, 0, 2.42, 0, 2.16, 5, 1.32, 12);
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        l(frame, V(1.19 * s, 1.44, 1.19 * t), V(s * 3, 4.9, t * 2.7), 0.33);
    b(frame, 0, 4.81, 0, 7.4, 0.38, 6);
    b(hazard, 0, 4.8, 0, 7.45, 0.12, 6.05);
    // Segmented glazing around the lab leaves a walkable balcony.
    p(shell, 0, 5.4, -0.54, 2.1, 0.8, 2.18, 12);
    p(glass, 0, 6.5, -0.54, 2.18, 1.4, 2.54, 12);
    p(frame, 0, 7.3, -0.54, 2.65, 0.23, 2.65, 12);
    p(shell, 0, 7.61, -0.54, 2.75, 0.4, 2.47, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6,
        x = Math.sin(a),
        z = Math.cos(a);
      l(
        steel,
        V(x * 2.17, 5.75, z * 2.17 - 0.54),
        V(x * 2.57, 7.25, z * 2.57 - 0.54),
        0.105,
      );
    }
    add(new T.IcosahedronGeometry(1.94, 1), shell, 0, 7.65, -0.54);
    p(hazard, 0, 7.98, -0.54, 2.07, 0.2, 2.07, 24);
    p(frame, 2.95, 7.47, -2, 0.057, 5);
    for (let i = 0; i < 4; i++)
      b(shell, 2.95, 9.6 - i * 0.35, -2, 0.75 - i * 0.14, 0.055, 0.05);
    for (let i = 0; i < 25; i++) {
      b(steel, 0, 4.9 - i * 0.2, 3.14 + i * 0.34, 2, 0.2, 0.36);
      b(hazard, 0, 4.98 - i * 0.2, 3.315 + i * 0.34, 2, 0.035, 0.038);
    }
    for (const s of [-1, 1]) {
      l(hazard, V(s, 6, 3), V(s, 1, 11.5), 0.09);
      l(frame, V(s, 4.8, 3), V(s, -0.2, 11.5), 0.16);
      for (let i = 0; i <= 25; i += 5)
        b(frame, s, 5.46 - i * 0.2, 3 + i * 0.34, 0.09, 1.12, 0.09);
      for (let i = -3; i <= 3; i++) b(frame, s * 3.59, 5.5, i, 0.075, 1, 0.075);
      b(hazard, s * 3.59, 6, 0, 0.1, 0.1, 6);
      if (s > 0) b(hazard, s * 2.3, 6, 3, 2.6, 0.1, 0.1);
      else for (const x of [-3.23, -1.37]) b(hazard, x, 6, 3, 0.74, 0.1, 0.1);
    }
    b(hazard, 0, 6, -3, 7.2, 0.1, 0.1);
  });
}
export function cargo(ball: boolean | undefined, low = false) {
  return kit((b, p, _oval, _beam, add) => {
    if (ball) {
      // A sealed spherical sensor with recessed polar caps and a protective cage.
      add(new T.IcosahedronGeometry(0.485, low ? 1 : 3), 0x226885, 0, 0, 0);
      for (let i = 0; i < 3; i++)
        add(
          new T.TorusGeometry(0.489, 0.018, 4, low ? 16 : 36),
          frame,
          0,
          0,
          0,
          0,
          (i * Math.PI) / 3,
        );
      for (const s of [-1, 1]) {
        p(steel, 0, 0.456 * s, 0, 0.19, 0.06, 0.19, 12);
        p(hazard, 0, 0.49 * s, 0, 0.11, 0.033, 0.11, 12);
      }
      return;
    }
    // Rugged moulded transit case with recessed handles and over-centre latches.
    b(0x485b4d, 0, 0, 0, 0.956, 0.799, 0.855);
    b(frame, 0, 0.18, 0, 1.02, 0.049, 0.89);
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        b(frame, s * 0.454, 0, t * 0.388, 0.115, 0.85, 0.138);
        b(steel, s * 0.276, 0.174, t * 0.44, 0.114, 0.211, 0.042);
        b(frame, s * 0.276, 0.178, t * 0.464, 0.076, 0.148, 0.02);
      }
      for (let i = -3; i <= 3; i++)
        b(0x5b6957, i * 0.128, s * 0.399, 0, 0.045, 0.045, 0.67);
      b(frame, 0, -0.05, s * 0.447, 0.333, 0.077, 0.055);
      b(hazard, 0, 0.316, s * 0.438, 0.212, 0.059, 0.02);
    }
  });
}
