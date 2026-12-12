import * as T from "three";

// The main camera, mirror and sun can see different sides of the same stand.
// Each has its own instance buffer, so a nested reflection can't overwrite
// the main camera's list after Three.js has uploaded it.
export const mainLayer = 3,
  mirrorLayer = 4,
  shadowLayer = 5;

// Reflector has already computed its texture coordinates and oblique clip
// plane. Map the scissored part of that projection onto the same texels in
// a smaller viewport, so Three's culling also sees only the glass.
export function cropReflection(
  camera: T.Camera,
  target: { width: number; height: number; viewport: T.Vector4Like },
) {
  const { x, y, z: width, w: height } = target.viewport;
  const sx = target.width / width,
    sy = target.height / height;
  const tx = (target.width - width - 2 * x) / width;
  const ty = (target.height - height - 2 * y) / height;
  const p = camera.projectionMatrix.elements;
  for (let i = 0; i < 16; i += 4) {
    p[i] = p[i] * sx + p[i + 3] * tx;
    p[i + 1] = p[i + 1] * sy + p[i + 3] * ty;
  }
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function makePass(source: T.InstancedMesh, layer: number) {
  const mesh = new T.InstancedMesh(
    source.geometry,
    source.material,
    source.instanceMatrix.count,
  );
  mesh.layers.set(layer);
  mesh.renderOrder = source.renderOrder;
  mesh.castShadow = layer === shadowLayer;
  mesh.receiveShadow = source.receiveShadow;
  mesh.frustumCulled = false;
  mesh.boundingSphere = new T.Sphere(new T.Vector3(), 0);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.visible = false;
  source.parent!.add(mesh);
  return { mesh, mask: [] as boolean[] };
}

// Meadow matrices arrive in cell order. Test one box per contiguous patch
// instead of testing tens of thousands of individual blades on each frame.
function ranges(source: T.InstancedMesh, size: number) {
  const items = [];
  const data = source.instanceMatrix.array;
  const geometry = source.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const matrix = new T.Matrix4();
  for (let i = 0; i < source.count;) {
    const start = i;
    const box = new T.Box3();
    if (size) {
      const col = Math.floor(data[i * 16 + 12] / size),
        row = Math.floor(data[i * 16 + 14] / size);
      do {
        const k = i++ * 16 + 12;
        const x = data[k],
          y = data[k + 1],
          z = data[k + 2];
        box.min.x = Math.min(box.min.x, x);
        box.max.x = Math.max(box.max.x, x);
        box.min.y = Math.min(box.min.y, y);
        box.max.y = Math.max(box.max.y, y);
        box.min.z = Math.min(box.min.z, z);
        box.max.z = Math.max(box.max.z, z);
      } while (
        i < source.count &&
        Math.floor(data[i * 16 + 12] / size) === col &&
        Math.floor(data[i * 16 + 14] / size) === row
      );
      // Includes sway, the edge fade below ground, and the tallest tuft.
      box.expandByScalar(0.8);
    } else {
      matrix.fromArray(data, 16 * i++);
      box.copy(geometry.boundingBox!).applyMatrix4(matrix);
    }
    items.push({ box, start, end: i });
  }
  return items;
}

function upload(attribute: T.BufferAttribute, count: number) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

function select(
  source: T.InstancedMesh,
  pass: ReturnType<typeof makePass>,
  items: ReturnType<typeof ranges>,
  frustum: T.Frustum,
) {
  const { mesh, mask } = pass;
  let changed = mask.length !== items.length;
  mask.length = items.length;
  for (let i = 0; i < items.length; i++) {
    const visible = frustum.intersectsBox(items[i].box);
    if (visible !== mask[i]) changed = true;
    mask[i] = visible;
  }
  if (!changed) return;
  const colors = source.instanceColor;
  if (colors && !mesh.instanceColor)
    mesh.instanceColor = new T.InstancedBufferAttribute(
      new Float32Array(colors.array.length),
      3,
    ).setUsage(T.DynamicDrawUsage);
  let count = 0;
  for (let i = 0; i < items.length; i++) {
    if (!mask[i]) continue;
    const { start, end } = items[i];
    mesh.instanceMatrix.array.set(
      source.instanceMatrix.array.subarray(start * 16, end * 16),
      16 * count,
    );
    if (colors)
      mesh.instanceColor!.array.set(
        colors.array.subarray(start * 3, end * 3),
        3 * count,
      );
    count += end - start;
  }
  mesh.count = count;
  mesh.visible = count > 0;
  if (!count) return;
  upload(mesh.instanceMatrix, count);
  if (colors) upload(mesh.instanceColor!, count);
}

export function instanceVisibility(
  scene: T.Scene,
  sun: T.DirectionalLight,
  land?: (main: boolean, frustum: T.Frustum, reuse: boolean) => void,
) {
  const sources: T.InstancedMesh[] = [];
  scene.traverse((object) => {
    if (object instanceof T.InstancedMesh && object.instanceMatrix.count >= 24)
      sources.push(object);
  });
  const groups = sources.map((source) => {
    const passes = new Map([[mainLayer, makePass(source, mainLayer)]]);
    if (source.layers.isEnabled(0))
      passes.set(mirrorLayer, makePass(source, mirrorLayer));
    if (sun.castShadow && source.castShadow)
      passes.set(shadowLayer, makePass(source, shadowLayer));
    source.layers.disableAll();
    return {
      source,
      passes,
      version: -1,
      items: [] as ReturnType<typeof ranges>,
      count: -1,
      colorVersion: undefined as number | undefined,
    };
  });
  sun.shadow.camera.layers.set(0);
  sun.shadow.camera.layers.enable(2);
  sun.shadow.camera.layers.enable(shadowLayer);
  function filter(layer: number, frustum: T.Frustum, reuse = false) {
    for (const group of groups) {
      const { source, passes } = group;
      const pass = passes.get(layer);
      if (!pass) continue;
      if (!source.parent!.visible || !source.visible || !source.count) {
        pass.mesh.visible = false;
        pass.mask.length = 0;
        continue;
      }
      if (
        group.version !== source.instanceMatrix.version ||
        group.count !== source.count ||
        group.colorVersion !== source.instanceColor?.version
      ) {
        group.count = source.count;
        group.colorVersion = source.instanceColor?.version;
        group.version = source.instanceMatrix.version;
        group.items = ranges(source, source.userData.patchSize);
        for (const p of passes.values()) p.mask.length = 0;
      }
      if (!reuse || !pass.mask.length)
        select(source, pass, group.items, frustum);
    }
  }
  // A translation of at most margin metres can move a normalized plane
  // by at most margin. Reuse the expanded list for small footsteps, but
  // invalidate immediately on turns, zoom, resizing or streamed data.
  const margin = 1.5;
  const matrix = new T.Matrix4(),
    origin = new T.Vector3(Infinity, Infinity, Infinity),
    rotation = new T.Quaternion(),
    projection = new T.Matrix4(),
    view = new T.Frustum(),
    reflection = new T.Frustum();
  const prepare = (camera: T.Camera) => {
    const main = camera.layers.isEnabled(mainLayer);
    const frustum = main ? view : reflection;
    const reuse =
      main &&
      origin.distanceToSquared(camera.position) <= margin * margin &&
      rotation.equals(camera.quaternion) &&
      projection.equals(camera.projectionMatrix);
    if (!reuse) {
      frustum.setFromProjectionMatrix(
        matrix.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
      if (main) {
        origin.copy(camera.position);
        rotation.copy(camera.quaternion);
        projection.copy(camera.projectionMatrix);
        for (const plane of frustum.planes) plane.constant += margin;
      }
    }
    land?.(main, frustum, reuse);
    filter(main ? mainLayer : mirrorLayer, frustum, reuse);
    if (main && sun.castShadow && sun.shadow.needsUpdate) {
      sun.shadow.updateMatrices(sun);
      filter(shadowLayer, sun.shadow.getFrustum());
    }
  };
  scene.onBeforeRender = (_renderer, _scene, camera) => prepare(camera);
  return prepare;
}
