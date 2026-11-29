// Runs an async job one at a time. Calls made while a run is in progress are coalesced into ONE
// follow-up run (so a change made during a sync is still picked up), never two syncs in parallel.
// Every caller's promise settles with the result of the run that covers its request.
export interface SerialRunner {
  run(): Promise<void>;
  /** Resolves (never rejects) when nothing is running or queued. */
  idle(): Promise<void>;
  readonly busy: boolean;
}

export function createSerialRunner(job: () => Promise<void>): SerialRunner {
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  const settle = (p: Promise<void>) => p.then(() => undefined, () => undefined);

  const start = (): Promise<void> => {
    const p = job();
    running = p;
    settle(p).then(() => {
      if (running === p) running = null;
    });
    return p;
  };

  return {
    run() {
      if (!running) return start();
      if (!queued) {
        const q = settle(running).then(() => {
          queued = null;
          return start();
        });
        queued = q;
      }
      return queued;
    },
    async idle() {
      while (running || queued) await settle((queued ?? running) as Promise<void>);
    },
    get busy() {
      return running != null;
    },
  };
}
