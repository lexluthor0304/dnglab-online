/// <reference lib="webworker" />
// Runs inside a dedicated Web Worker. Owns the wasm instance and all the
// long-running CPU work so the main thread can keep painting.
//
// The wasm bundle is the rawler-wasm crate output (wasm-pack --target web).
// Vite resolves the file: dependency from web/package.json.

import init, { convert_raw_to_dng, detect_camera } from "rawler-wasm";
import { crc32 } from "../util/zip";

declare const self: DedicatedWorkerGlobalScope;

type Req =
  | { id: number; kind: "warm" }
  | { id: number; kind: "detect"; file: File }
  | { id: number; kind: "convert"; file: File; options: ConvertOptions; detect: boolean };

type ConvertOptions = {
  lossless?: boolean;
  preview?: boolean;
  thumbnail?: boolean;
  applyScaling?: boolean;
  index?: number;
  artist?: string;
  software?: string;
  filename?: string;
};

let ready: Promise<void> | null = null;
const ensure = (): Promise<void> => (ready ??= init().then(() => undefined));

// Files are read here, one at a time, so a long queue costs no memory.
const read = async (file: File): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer());

self.onmessage = async (ev: MessageEvent<Req>) => {
  const msg = ev.data;
  try {
    await ensure();
    if (msg.kind === "warm") {
      self.postMessage({ id: msg.id, kind: "warm-ok" });
    } else if (msg.kind === "detect") {
      const info = detect_camera(await read(msg.file));
      self.postMessage({ id: msg.id, kind: "detect-result", info });
    } else if (msg.kind === "convert") {
      const bytes = await read(msg.file);
      const info = msg.detect ? detect_camera(bytes) : null;
      const dng = convert_raw_to_dng(bytes, msg.options as unknown as Record<string, unknown>);
      const crc = crc32(dng);
      // Transfer the underlying buffer back so the main thread receives it without a copy.
      self.postMessage({ id: msg.id, kind: "result", dng, crc, info }, [dng.buffer]);
    }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    // A Rust panic or failed allocation traps and leaves the instance in an
    // undefined state; ordinary decode errors don't.
    const fatal = e instanceof WebAssembly.RuntimeError;
    self.postMessage({ id: msg.id, kind: "error", message, fatal });
  }
};
