// Tool-page entry. Keeps a queue of RAW files and feeds it to a small pool of
// convert workers.

import { attachDropZone } from "../ui/DropZone";
import { ProgressBar } from "../ui/ProgressBar";
import { mountAdSlot } from "../ui/AdSlot";
import { initChrome } from "./common";
import { WorkerError, WorkerRpc } from "../workers/rpc";
import { buildZip } from "../util/zip";
import { t } from "../i18n/t";

const LARGE_FILE_BYTES = 300 * 1024 * 1024;
// Above this size a conversion's transient memory (roughly 7× the file) is
// too much to have several of them at once.
const SERIAL_FILE_BYTES = 100 * 1024 * 1024;

// Companions commonly selected along with the RAWs. Everything else is
// handed to rawler, which knows better than an extension list.
const NOT_RAW_RE = /\.(jpe?g|png|gif|webp|hei[cf]|hif|avif|xmp|mp4|mov|avi|wav|thm|txt|pdf|zip)$/i;

type Item = {
  file: File;
  state: "queued" | "converting" | "done" | "failed";
  /** Camera name; null until detection was tried, "" if it failed. */
  info: string | null;
  error: string;
  dng: Blob | null;
  crc: number;
  row: HTMLLIElement;
};

initChrome();

const dropzone   = document.getElementById("dropzone") as HTMLElement;
const fileList   = document.getElementById("file-list") as HTMLUListElement;
const summaryEl  = document.getElementById("summary") as HTMLElement;
const optionsEl  = document.getElementById("options") as HTMLFormElement;
const convertBtn = document.getElementById("convert-btn") as HTMLButtonElement;
const resetBtn   = document.getElementById("reset-btn") as HTMLButtonElement;
const downloadBtn = document.getElementById("download") as HTMLButtonElement;
const statusPill = document.getElementById("status-pill") as HTMLElement;
const bannerHost = document.getElementById("banners") as HTMLElement;
const progress   = new ProgressBar(document.getElementById("progress") as HTMLElement);

const sidebar = document.getElementById("sidebar-ad");
if (sidebar) mountAdSlot(sidebar, { slot: "0000000000", className: "sidebar" });

let items: Item[] = [];
let running = false;
/** Bumped by clear(); work started under an older number is discarded. */
let generation = 0;
let detecting: Promise<void> | null = null;

// ---------------- Worker pool ----------------

// Slot 0 is warmed at page load and also does camera detection; the others
// exist only while a batch runs.
const slots: Array<WorkerRpc | undefined> = [];

async function callSlot(i: number, payload: object) {
  const rpc = (slots[i] ??= new WorkerRpc(
    new Worker(new URL("../workers/convert.worker.ts", import.meta.url), { type: "module" }),
  ));
  try {
    return await rpc.call(payload);
  } catch (e) {
    if (e instanceof WorkerError && e.fatal) {
      rpc.terminate();
      if (slots[i] === rpc) slots[i] = undefined;
    }
    throw e;
  }
}

function releaseSlots(from: number): void {
  for (const rpc of slots.splice(from)) rpc?.terminate();
}

function poolSize(queue: Item[]): number {
  const memoryGb = (navigator as { deviceMemory?: number }).deviceMemory; // Chromium only
  const constrained = (memoryGb !== undefined && memoryGb <= 4) || matchMedia("(pointer: coarse)").matches;
  if (constrained || queue.some((it) => it.file.size > SERIAL_FILE_BYTES)) return 1;
  const cores = Math.floor((navigator.hardwareConcurrency || 2) / 2);
  return Math.max(1, Math.min(cores, memoryGb === undefined ? 2 : 3, queue.length));
}

setStatus("warming");
callSlot(0, { kind: "warm" })
  .then(() => { if (!running) setStatus("ready"); })
  .catch((e) => {
    setStatus("error");
    showBanner(t("warn.unsupportedBrowser") + " " + (e as Error).message, "error");
  });

// ---------------- Queue ----------------

attachDropZone(dropzone, { onFiles: addFiles });
resetBtn.addEventListener("click", clear);
convertBtn.addEventListener("click", () => void convertAll());
downloadBtn.addEventListener("click", downloadResults);
window.addEventListener("beforeunload", (e) => { if (running) e.preventDefault(); });

function addFiles(files: File[]): void {
  bannerHost.replaceChildren();
  const raws = files.filter((f) => !NOT_RAW_RE.test(f.name));
  if (raws.length < files.length) {
    showBanner(t("warn.skipped", { n: files.length - raws.length }), "warn");
  }
  if (raws.some((f) => f.size > LARGE_FILE_BYTES)) showBanner(t("warn.largeFile"), "warn");

  for (const file of raws) {
    const row = document.createElement("li");
    const item: Item = { file, state: "queued", info: null, error: "", dng: null, crc: 0, row };
    items.push(item);
    fileList.appendChild(row);
    renderRow(item);
  }
  render();
  detecting ??= detectCameras().finally(() => { detecting = null; });
}

/** Label queued files with their camera while nothing else is going on. */
async function detectCameras(): Promise<void> {
  for (;;) {
    const item = items.find((it) => it.state === "queued" && it.info === null);
    if (running || !item) return;
    try {
      const res = await callSlot(0, { kind: "detect", file: item.file });
      item.info = res.kind === "detect-result" ? res.info : "";
    } catch {
      item.info = ""; // the conversion itself will report what is wrong
    }
    renderRow(item);
  }
}

async function convertAll(): Promise<void> {
  if (running) return;
  running = true;
  const gen = generation;

  for (const item of items) {
    if (item.state === "failed") setState(item, "queued");
  }
  const fd = new FormData(optionsEl);
  const options = {
    lossless:     fd.get("lossless")     === "on",
    preview:      fd.get("preview")      === "on",
    thumbnail:    fd.get("thumbnail")    === "on",
    applyScaling: fd.get("applyScaling") === "on",
  };
  setStatus("busy");
  render();

  // Let an in-flight detection finish so that slot 0 is ours alone.
  await detecting;
  if (gen !== generation) return;

  const size = poolSize(items.filter((it) => it.state === "queued"));
  await Promise.all(Array.from({ length: size }, (_, i) => drainQueue(i, options, gen)));
  if (gen !== generation) return;

  running = false;
  releaseSlots(1);
  setStatus(items.some((it) => it.state === "failed") ? "error" : "ready");
  render();
  if (items.length === 1 && items[0].state === "done") downloadResults();
}

/** Convert queued files one after another on one worker until none is left. */
async function drainQueue(slot: number, options: object, gen: number): Promise<void> {
  for (;;) {
    const item = items.find((it) => it.state === "queued");
    if (gen !== generation || !item) return;
    setState(item, "converting");
    try {
      const res = await callSlot(slot, {
        kind: "convert",
        file: item.file,
        options: { ...options, filename: item.file.name },
        detect: item.info === null,
      });
      if (gen !== generation) return;
      if (res.kind !== "result") throw new Error("unexpected response");
      item.info ??= res.info;
      item.crc = res.crc;
      item.dng = new Blob([res.dng], { type: "image/x-adobe-dng" });
      setState(item, "done");
    } catch (e: unknown) {
      if (gen !== generation) return;
      item.error = e instanceof Error ? e.message : String(e);
      setState(item, "failed");
    }
    render();
  }
}

/** Empty the list, cancelling a running batch. */
function clear(): void {
  generation++;
  if (running) {
    running = false;
    releaseSlots(0);
    setStatus("ready");
  }
  items = [];
  fileList.replaceChildren();
  bannerHost.replaceChildren();
  render();
}

// ---------------- Downloads ----------------

const dngName = (item: Item): string => item.file.name.replace(/\.[^.]+$/, "") + ".dng";

function downloadResults(): void {
  const entries = items.flatMap((it) => (it.dng ? [{ name: dngName(it), blob: it.dng, crc: it.crc }] : []));
  if (entries.length === 1) save(entries[0].blob, entries[0].name);
  else if (entries.length > 1) save(buildZip(entries), "dnglab-online.zip");
}

function save(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  // The browser needs the URL until the download has started.
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// ---------------- Rendering ----------------

function setState(item: Item, state: Item["state"]): void {
  item.state = state;
  renderRow(item);
}

function renderRow(item: Item): void {
  const { row, state } = item;
  row.className = state;

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = item.file.name;

  const meta = document.createElement("span");
  meta.className = "meta";
  const sizeMb = (item.file.size / (1024 * 1024)).toFixed(1) + " MB";
  meta.textContent = item.info ? `${item.info} · ${sizeMb}` : sizeMb;

  const status = document.createElement("span");
  status.className = "state";
  status.textContent =
    state === "converting" ? t("tool.converting")
    : state === "failed"   ? `${t("file.failed")}: ${item.error}`
    :                        t("file." + state);

  const cells: HTMLElement[] = [name, meta, status];
  if (state === "done") {
    cells.push(rowButton("↓", t("tool.download"), item, () => save(item.dng!, dngName(item))));
  }
  if (state !== "converting") {
    cells.push(rowButton("×", t("tool.remove"), item, () => {
      items = items.filter((it) => it !== item);
      row.remove();
      render();
    }));
  }
  row.replaceChildren(...cells);
}

function rowButton(glyph: string, label: string, item: Item, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = glyph;
  btn.title = label;
  btn.setAttribute("aria-label", `${label}: ${item.file.name}`);
  btn.addEventListener("click", onClick);
  return btn;
}

/** Everything around the list: buttons, progress bar and the summary line. */
function render(): void {
  const total = items.length;
  const count = (state: Item["state"]) => items.filter((it) => it.state === state).length;
  const done = count("done");
  const failed = count("failed");

  fileList.hidden = optionsEl.hidden = resetBtn.hidden = total === 0;
  optionsEl.inert = running;
  convertBtn.disabled = running || done === total;
  convertBtn.textContent = t(running ? "tool.converting" : "tool.convert");
  downloadBtn.hidden = running || done === 0;
  downloadBtn.textContent = t(done > 1 ? "tool.downloadAll" : "tool.download");

  summaryEl.textContent = total > 1 && (running || done + failed > 0)
    ? t("batch.done", { done, total }) + (failed ? ` · ${t("batch.failed", { n: failed })}` : "")
    : "";

  if (total === 0 || (!running && done === 0)) progress.hide();
  else if (running && done + failed === 0) progress.indeterminate();
  else progress.set(((done + failed) / total) * 100);
}

function showBanner(text: string, kind: "warn" | "error" | "info"): void {
  const div = document.createElement("div");
  div.className = "banner" + (kind === "error" ? " error" : kind === "info" ? " info" : "");
  div.textContent = text;
  bannerHost.appendChild(div);
}

function setStatus(s: "warming" | "ready" | "busy" | "error"): void {
  statusPill.className = "pill " + s;
  statusPill.textContent = t("status." + s);
}
