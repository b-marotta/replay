/**
 * Owns asynchronous runs independently of the currently displayed conversation.
 * Instantiate in the long-lived extension host, not in a React component.
 */
export type RunStatus = "running" | "completed" | "cancelled" | "failed";

export interface RunSnapshot<T> {
  readonly sessionId: string;
  readonly runId: number;
  readonly status: RunStatus;
  readonly events: readonly T[];
  readonly error?: string;
}

export type RunProducer<T> = (signal: AbortSignal) => AsyncIterable<T>;

interface Entry<T> {
  snapshot: RunSnapshot<T>;
  controller: AbortController;
}

export class SessionRuntime<T> {
  private sequence = 0;
  private readonly entries = new Map<string, Entry<T>>();
  private readonly listeners = new Set<(snapshot: RunSnapshot<T>) => void>();

  get(sessionId: string): RunSnapshot<T> | undefined {
    return this.entries.get(sessionId)?.snapshot;
  }

  subscribe(listener: (snapshot: RunSnapshot<T>) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private publish(entry: Entry<T>, patch: Partial<RunSnapshot<T>>): void {
    entry.snapshot = { ...entry.snapshot, ...patch };
    for (const listener of this.listeners) {
      try { listener(entry.snapshot); } catch (error) {
        console.error("Replay session listener failed", error);
      }
    }
  }

  async start(sessionId: string, produce: RunProducer<T>): Promise<RunSnapshot<T>> {
    if (!sessionId) throw new Error("Missing session ID");
    if (this.entries.get(sessionId)?.snapshot.status === "running") {
      throw new Error("Session already running");
    }
    const entry: Entry<T> = {
      controller: new AbortController(),
      snapshot: { sessionId, runId: ++this.sequence, status: "running", events: [] },
    };
    this.entries.set(sessionId, entry);
    this.publish(entry, {});
    try {
      if (!entry.controller.signal.aborted) {
        for await (const event of produce(entry.controller.signal)) {
          if (entry.controller.signal.aborted || this.entries.get(sessionId) !== entry) break;
          this.publish(entry, { events: [...entry.snapshot.events, event] });
        }
      }
      if (entry.snapshot.status === "running") {
        this.publish(entry, { status: entry.controller.signal.aborted ? "cancelled" : "completed" });
      }
    } catch (error) {
      if (entry.snapshot.status === "running") {
        this.publish(entry, entry.controller.signal.aborted
          ? { status: "cancelled" }
          : { status: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    }
    return entry.snapshot;
  }

  cancel(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    if (!entry || entry.snapshot.status !== "running") return false;
    entry.controller.abort();
    this.publish(entry, { status: "cancelled" });
    return true;
  }

  forget(sessionId: string): boolean {
    if (this.entries.get(sessionId)?.snapshot.status === "running") return false;
    return this.entries.delete(sessionId);
  }
}
