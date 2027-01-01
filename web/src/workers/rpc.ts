// Hand-rolled postMessage RPC, replaces the need for Comlink.

export type WorkerResponse =
  | { id: number; kind: "warm-ok" }
  | { id: number; kind: "detect-result"; info: string }
  | { id: number; kind: "result"; dng: Uint8Array<ArrayBuffer>; crc: number; info: string | null }
  | { id: number; kind: "error"; message: string; fatal: boolean };

/** `fatal` means the worker's wasm instance is unusable and must be replaced. */
export class WorkerError extends Error {
  constructor(message: string, readonly fatal: boolean) {
    super(message);
  }
}

type Pending = {
  resolve: (value: WorkerResponse) => void;
  reject: (reason: Error) => void;
};

export class WorkerRpc {
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor(private readonly worker: Worker) {
    worker.addEventListener("message", (ev: MessageEvent<WorkerResponse>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.kind === "error") {
        p.reject(new WorkerError(ev.data.message, ev.data.fatal));
      } else {
        p.resolve(ev.data);
      }
    });
    worker.addEventListener("error", (ev) => this.rejectAll(ev.message || "worker error"));
  }

  call(payload: object): Promise<WorkerResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, ...payload });
    });
  }

  /** Stop the worker at once and release its wasm memory. */
  terminate(): void {
    this.worker.terminate();
    this.rejectAll("cancelled");
  }

  private rejectAll(message: string): void {
    for (const p of this.pending.values()) p.reject(new WorkerError(message, true));
    this.pending.clear();
  }
}
