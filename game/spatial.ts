// Fixed horizontal cells bound both streaming work and visible instance batches.
export function partition<P extends readonly [number, number, ...unknown[]]>(
  points: P[],
  size: number,
) {
  const cells = new Map<string, P[]>();
  for (const point of points) {
    const x = Math.floor(point[0] / size),
      z = Math.floor(point[1] / size);
    const key = x + "," + z;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(point);
  }
  function* nearby(x: number, z: number, radius: number) {
    for (
      let a = Math.floor((x - radius) / size);
      a <= Math.floor((x + radius) / size);
      a++
    ) {
      for (
        let b = Math.floor((z - radius) / size);
        b <= Math.floor((z + radius) / size);
        b++
      ) {
        const cell = cells.get(a + "," + b);
        if (cell)
          for (const p of cell)
            if ((p[0] - x) ** 2 + (p[1] - z) ** 2 <= radius ** 2) yield p;
      }
    }
  }
  return { cells, nearby };
}

// Generate outlying cells on demand. The same seed gives identical scenery
// for render and collision queries regardless of which road the player took.
export function streamedCells<
  P extends readonly [number, number, ...unknown[]],
>(
  points: P[],
  size: number,
  generate: (x: number, z: number, rand: () => number) => P[],
  retention = 500,
) {
  const index = partition(points, size);
  const recent = new Map<string, [number, number]>();
  function* nearby(x: number, z: number, range: number) {
    for (
      let i = Math.floor((x - range) / size);
      i <= Math.floor((x + range) / size);
      i++
    )
      for (
        let j = Math.floor((z - range) / size);
        j <= Math.floor((z + range) / size);
        j++
      ) {
        const key = i + "," + j;
        if (index.cells.has(key)) continue;
        let seed =
          (((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 973541) >>> 0) %
            2147483646) +
          1;
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const cell = generate(i * size, j * size, random);
        index.cells.set(key, cell);
        recent.set(key, [i * size, j * size]);
      }
    if (recent.size > 144) {
      for (const [key, [a, b]] of recent)
        if (
          Math.max(Math.abs(x - a), Math.abs(z - b)) >
          Math.max(retention, range + size)
        ) {
          recent.delete(key);
          index.cells.delete(key);
        }
    }
    yield* index.nearby(x, z, range);
  }
  return { nearby };
}
