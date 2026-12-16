import type { SaveStorage } from "./save.ts";
import type { XZ } from "./world.ts";
import { elevation, sites, radius } from "./highlands.ts";

type Paint = (i: number, j: number) => void;
export type SurveyPage = [page: number, encoded: string];

const metres = 2;
export const size = (radius * 2) / metres;
const reach = 7; // 14 metres around each observed position
const oldKey = "wildlands.cedar.survey.v1";
const key = "wildlands.cedar.survey.v2";
const pageSize = 8192;
const byteCount = (size * size) / 8;
const pageCount = Math.ceil(byteCount / pageSize);

// Only numeric page IDs can become storage keys. The last page is shorter.
export function surveyEntries(pages: unknown) {
  if (!Array.isArray(pages) || pages.length > pageCount)
    throw Error("Invalid survey");
  const entries = new Map<string, string | null>();
  for (const pair of pages) {
    if (!Array.isArray(pair) || pair.length !== 2)
      throw Error("Invalid map entry");
    const [page, data] = pair;
    const id = key + "." + page;
    const length = Math.min(pageSize, byteCount - page * pageSize);
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      page >= pageCount ||
      entries.has(id) ||
      typeof data !== "string" ||
      data.length !== 4 * Math.ceil(length / 3) ||
      atob(data).length !== length
    )
      throw Error("Invalid map page");
    entries.set(id, data);
  }
  entries.set(key, JSON.stringify(pages.map(([page]) => page)));
  // Remove pages from the previous outing, including any orphaned by a failed write.
  for (let page = 0; page < pageCount; page++) {
    const id = key + "." + page;
    if (!entries.has(id)) entries.set(id, null);
  }
  return entries;
}

const clamp = (x: number, high: number) => Math.max(0, Math.min(x, high));
const pixel = (x: number) => clamp(Math.floor((x + radius) / metres), size - 1);

// One bit per explored square. Only sample terrain for discovered cells.
// Never interpolate between visits: travel shortcuts must not draw corridors.
export function survey(storage: SaveStorage | null) {
  const bits = new Uint8Array(byteCount);
  // Persist dirty 8 KiB pages only. A short walk never serializes the whole
  // 25 million cell map, and old discoveries stay at the same world location.
  const pages = new Set<number>(),
    dirty = new Set<number>();
  let count = 0,
    last = -1;
  function reveal(n: number) {
    bits[n >> 3] |= 1 << (n & 7);
    const page = Math.floor((n >> 3) / pageSize);
    dirty.add(page);
    pages.add(page);
    count++;
  }
  try {
    const saved = storage?.getItem(key);
    if (saved) {
      for (const page of JSON.parse(saved)) {
        if (
          !Number.isInteger(page) ||
          page < 0 ||
          page * pageSize >= bits.length ||
          pages.has(page)
        )
          continue;
        const data = atob(storage?.getItem(key + "." + page) || "");
        if (data.length !== Math.min(pageSize, bits.length - page * pageSize))
          continue;
        pages.add(page);
        for (let i = 0; i < data.length; i++) {
          bits[page * pageSize + i] = data.charCodeAt(i);
          for (let b = data.charCodeAt(i); b; b &= b - 1) count++;
        }
      }
    } else {
      const legacy = atob(storage?.getItem(oldKey) || "");
      if (legacy.length === (1200 * 1200) / 8) {
        const offset = (size - 1200) / 2;
        for (let i = 0; i < legacy.length; i++) {
          const byte = legacy.charCodeAt(i);
          for (let b = 0; byte && b < 8; b++) {
            const n = i * 8 + b;
            if (byte & (1 << b))
              reveal(
                (Math.floor(n / 1200) + offset) * size + (n % 1200) + offset,
              );
          }
        }
      }
    }
  } catch {
    // Keep discoveries in memory when storage is corrupt or unavailable.
  }
  function seen(n: number) {
    return !!(bits[n >> 3] & (1 << (n & 7)));
  }
  function visit(x: number, z: number, paint?: Paint | null) {
    const u = pixel(x),
      v = pixel(z);
    if (last === v * size + u) return;
    last = v * size + u;
    for (
      let j = Math.max(0, v - reach);
      j <= Math.min(v + reach, size - 1);
      j++
    ) {
      for (
        let i = Math.max(0, u - reach);
        i <= Math.min(u + reach, size - 1);
        i++
      ) {
        const n = j * size + i;
        if ((i - u) ** 2 + (j - v) ** 2 > reach ** 2 || seen(n)) continue;
        reveal(n);
        paint?.(i, j);
      }
    }
  }
  function encode(page: number) {
    const start = page * pageSize;
    return btoa(String.fromCharCode(...bits.subarray(start, start + pageSize)));
  }
  function save() {
    if (!dirty.size) return true;
    if (!storage) return false;
    try {
      for (const page of dirty) storage.setItem(key + "." + page, encode(page));
      storage.setItem(key, JSON.stringify([...pages]));
      dirty.clear();
      return true;
    } catch {
      return false;
    }
  }
  function replay(paint: Paint) {
    for (const page of pages)
      for (
        let i = page * pageSize;
        i < Math.min((page + 1) * pageSize, bits.length);
        i++
      ) {
        if (!bits[i]) continue;
        for (let b = 0; b < 8; b++) {
          const n = i * 8 + b;
          if (seen(n)) paint(n % size, Math.floor(n / size));
        }
      }
  }
  return {
    visit,
    archive: () =>
      Array.from(pages, (page): SurveyPage => [page, encode(page)]),
    save,
    replay,
    known: (x: number, z: number) => seen(pixel(z) * size + pixel(x)),
    get count() {
      return count;
    },
  };
}

export function fieldMap(storage: SaveStorage | null) {
  let data = survey(storage);
  const el = (id: string) => document.getElementById(id)!;
  const chart = el("chart") as HTMLCanvasElement,
    pin = el("pin"),
    panel = el("map");
  chart.width = chart.height = size;
  const labels = sites.map(([name], i) => {
    const label = document.createElement("span");
    label.className = "site";
    const shortcut = document.createElement("span");
    shortcut.className = "desktop-only";
    shortcut.textContent = (i < 9 ? i + 1 : "⇧" + (i - 8)) + "  ";
    label.append(shortcut, name);
    label.title = name;
    el("sheet").append(label);
    return label;
  });
  let ctx: CanvasRenderingContext2D | undefined,
    zoom = 1,
    lastX: number | undefined,
    lastZ: number | undefined,
    lastCount: number | undefined;
  function paint(i: number, j: number) {
    const x = (i + 0.5) * metres - radius,
      z = (j + 0.5) * metres - radius;
    const h = elevation(x, z);
    const slope =
      h - elevation(Math.min(radius, x + 2), Math.min(radius, z + 2));
    const t = clamp(h / 300, 1);
    const line = h > 5 && h % 20 < 1.6 ? 13 : 0;
    ctx!.fillStyle =
      "hsl(" +
      (148 - t * 115) +
      " 32% " +
      clamp(43 + t * 49 + slope * 6 - line, 98) +
      "%)";
    ctx!.fillRect(i, j, 1, 1);
  }
  function track(pos: XZ) {
    data.visit(pos.x, pos.z, ctx ? paint : null);
  }
  function show(pos: XZ, yaw: number) {
    if (panel.hidden) return;
    if (!ctx) {
      ctx = chart.getContext("2d")!;
      data.replay(paint);
    }
    const u = (pos.x + radius) / (2 * radius),
      v = (pos.z + radius) / (2 * radius);
    const centre = (t: number) => clamp(t * zoom - 0.5, zoom - 1);
    const x = centre(u),
      z = centre(v);
    pin.style.left = (u * zoom - x) * 100 + "%";
    pin.style.top = (v * zoom - z) * 100 + "%";
    pin.style.transform = "translate(-50%,-50%) rotate(" + -yaw + "rad)";
    if (lastX === x && lastZ === z && lastCount === data.count) return;
    lastX = x;
    lastZ = z;
    lastCount = data.count;
    chart.style.width = chart.style.height = zoom * 100 + "%";
    chart.style.left = -x * 100 + "%";
    chart.style.top = -z * 100 + "%";
    el("scale").textContent = Number((radius / 4 / zoom).toFixed(2)) + " m";
    el("coverage").textContent =
      ((100 * data.count) / (size * size)).toFixed(4) + "% mapped";
    sites.forEach(([, a, b], i) => {
      const tag = labels[i],
        px = ((a + radius) / (2 * radius)) * zoom - x,
        py = ((b + radius) / (2 * radius)) * zoom - z;
      tag.hidden = !data.known(a, b) || px < 0 || py < 0 || px > 1 || py > 1;
      if (tag.hidden) return;
      tag.classList.toggle(
        "marker",
        zoom < 4 && i < 9 && Math.hypot(a - pos.x, b - pos.z) > 20,
      );
      tag.style.left = px * 100 + "%";
      tag.style.top = py * 100 + "%";
      tag.style.transform =
        "translate(" +
        (px > 0.69 ? "-100%" : "0") +
        ", " +
        (i === 0 || py < 0.13 ? "20px" : "calc(-100% - 18px)") +
        ")";
    });
  }
  function magnify(dir: number) {
    zoom = Math.min(64, Math.max(1, dir > 0 ? zoom * 2 : zoom / 2));
    lastX = undefined;
  }
  addEventListener("wheel", (e) => {
    if (!panel.hidden) magnify(-e.deltaY);
  });
  addEventListener("keydown", (e) => {
    if (panel.hidden) return;
    if (e.code === "Equal" || e.code === "NumpadAdd") magnify(1);
    if (e.code === "Minus" || e.code === "NumpadSubtract") magnify(-1);
  });
  return {
    track,
    show,
    magnify,
    save: () => data.save(),
    archive: () => data.archive(),
    reload() {
      data = survey(storage);
      ctx?.clearRect(0, 0, size, size);
      ctx = lastX = undefined;
    },
    toggle() {
      if (panel.hidden) {
        zoom = 1;
        lastX = undefined;
      }
      panel.hidden = !panel.hidden;
      data.save();
    },
  };
}
