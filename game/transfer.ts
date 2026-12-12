import type { XZ } from "./world.ts";
import {
  type Outing,
  record,
  validOuting,
  saveKey,
  readOuting,
} from "./save.ts";
import { surveyEntries, type SurveyPage } from "./map.ts";

interface Imported {
  outing: Outing;
  entries: Map<string, string | null>;
}

const format = "wildlands.cedar";
const maxBytes = 5 * 1024 * 1024;

export function encodeSave(outing: Outing, pages: SurveyPage[]) {
  if (!validOuting(outing)) throw Error("Invalid outing");
  return JSON.stringify({ format, version: 1, outing, pages });
}

export function decodeSave(text: string): Imported {
  if (text.length > maxBytes) throw Error("File too large");
  const data: unknown = JSON.parse(text);
  if (
    !record(data) ||
    data.format !== format ||
    data.version !== 1 ||
    !validOuting(data.outing) ||
    !Array.isArray(data.outing.cargo) ||
    typeof data.outing.grounded !== "boolean" ||
    !record(data.outing.wildlife)
  )
    throw Error("Invalid save");
  const entries = surveyEntries(data.pages);
  const outing = JSON.stringify(data.outing);
  if (outing.length > 65536) throw Error("Invalid outing size");
  entries.set(saveKey, outing);
  return { outing: data.outing, entries };
}

// localStorage has no multi-key transaction. Keep the old values until
// every change succeeds, freeing space before writing a larger survey.
export function installSave(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  entries: Map<string, string | null>,
) {
  const changes: { key: string; value: string | null; old: string | null }[] =
    [];
  for (const [key, value] of entries) {
    const old = storage.getItem(key);
    if (old !== value) changes.push({ key, value, old });
  }
  const growth = ({ value, old }: (typeof changes)[number]) =>
    (value?.length ?? 0) - (old?.length ?? 0);
  changes.sort((a, b) => growth(a) - growth(b));
  const write = (key: string, value: string | null) =>
    value === null ? storage.removeItem(key) : storage.setItem(key, value);
  let done = 0;
  try {
    for (const { key, value } of changes) {
      write(key, value);
      done++;
    }
  } catch (error) {
    while (done) {
      const { key, old } = changes[--done];
      write(key, old);
    }
    throw error;
  }
}

export function transferMenu({
  storage,
  hasOuting,
  capture,
  freshOuting,
  nearestSite,
  load,
}: {
  storage: Storage | null;
  hasOuting: () => boolean;
  capture: () => { outing: Outing; pages: SurveyPage[] };
  freshOuting: () => Outing;
  nearestSite: (p: XZ) => string;
  load: (outing: Outing, fresh: boolean) => void;
}) {
  const el = <E extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id)! as E;
  const dialog = el<HTMLDialogElement>("transfers"),
    input = el<HTMLInputElement>("save-file"),
    status = el<HTMLElement>("transfer-status");
  const download = el("export-save"),
    choose = el("import-save"),
    apply = el("apply-save");
  const title = el<HTMLElement>("transfer-title"),
    cancel = el("cancel-transfer");
  let pending: (Imported & { fresh: boolean; previous: string | null }) | null =
    null;
  function preview(data: Imported, fresh = false) {
    const previous = storage?.getItem(saveKey) ?? null;
    const local = readOuting(storage);
    const replace = previous !== null || hasOuting();
    const localName = local ? " near " + nearestSite(local.position) : "";
    pending = { ...data, fresh, previous };
    download.hidden = choose.hidden = true;
    apply.hidden = false;
    if (fresh) {
      title.textContent = "Start a new exploration?";
      status.textContent =
        "You’ll start at Base camp with a blank map. This will replace your local save" +
        localName +
        " and erase its discoveries.";
      apply.textContent = "Start new exploration";
    } else {
      const place = nearestSite(data.outing.position);
      title.textContent = replace ? "Replace local save?" : "Import save?";
      status.textContent = replace
        ? "Do you want to replace your local save" +
          localName +
          " and its explored map with the imported save near " +
          place +
          "? This can’t be undone."
        : "Import the outing near " + place + " and its explored map?";
      apply.textContent = replace ? "Replace save" : "Confirm import";
    }
    cancel.textContent = replace ? "Keep current save" : "Cancel";
    if (!dialog.open) dialog.showModal();
    cancel.focus();
  }
  el("new-exploration").onclick = () => {
    const outing = freshOuting();
    const entries = surveyEntries([]);
    entries.set(saveKey, JSON.stringify(outing));
    preview({ outing, entries }, true);
  };
  function showActions() {
    title.textContent = "Import/export saves";
    cancel.textContent = "Cancel";
    pending = null;
    apply.hidden = true;
    download.hidden = choose.hidden = false;
    choose.disabled = !storage;
    download.disabled = !hasOuting();
    status.textContent = !storage
      ? "Allow browser storage to import a save."
      : download.disabled
        ? "Start exploring to create your first save, or import one."
        : "Move your outing and explored map to another computer.";
  }
  el("transfer").onclick = () => {
    showActions();
    dialog.showModal();
  };
  dialog.onclose = () => {
    pending = null;
    input.value = "";
  };
  download.onclick = () => {
    try {
      const { outing, pages } = capture();
      const file = new Blob([encodeSave(outing, pages)], {
        type: "application/json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download =
        "wildlands-" +
        new Date().toISOString().slice(0, 19).replaceAll(":", "-") +
        ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent =
        "Choose Import save on your other computer and select the downloaded JSON file.";
    } catch {
      status.textContent =
        "Couldn’t export this outing. Try again after returning to camp.";
    }
  };
  choose.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > maxBytes) throw Error("File too large");
      const data = decodeSave(await file.text());
      if (input.files?.[0] !== file || !dialog.open) return;
      preview(data);
    } catch {
      if (input.files?.[0] !== file) return;
      status.textContent =
        "Invalid or unsupported save. Choose a Wildlands JSON export.";
    } finally {
      if (input.files?.[0] === file) input.value = "";
    }
  };
  apply.onclick = () => {
    if (!storage || !pending) return;
    try {
      // Another tab may have saved after the file was selected.
      if (storage.getItem(saveKey) !== pending.previous) {
        preview(pending, pending.fresh);
        status.textContent = "Your local save changed. " + status.textContent;
        return;
      }
      installSave(storage, pending.entries);
    } catch {
      status.textContent =
        "Couldn’t replace the save. Check browser storage and try again.";
      return;
    }
    const { outing, fresh } = pending;
    dialog.close();
    load(outing, fresh);
    if (!fresh) el("play").focus();
  };
}
