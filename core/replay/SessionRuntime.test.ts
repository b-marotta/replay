import { describe, expect, it } from "vitest";
import { SessionRuntime } from "./SessionRuntime";

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

describe("SessionRuntime", () => {
  it("keeps simultaneous runs isolated after the UI unsubscribes", async () => {
    const runtime = new SessionRuntime<string>();
    const a = gate(), b = gate();
    const seen: string[] = [];
    const unsubscribe = runtime.subscribe((s) => seen.push(s.sessionId));
    const first = runtime.start("a", async function* () { await a.wait; yield "a1"; });
    const second = runtime.start("b", async function* () { await b.wait; yield "b1"; });
    unsubscribe();
    const count = seen.length;
    b.release();
    expect((await second).events).toEqual(["b1"]);
    expect(runtime.get("a")?.status).toBe("running");
    a.release();
    expect((await first).events).toEqual(["a1"]);
    expect(seen).toHaveLength(count);
  });

  it("cancels only the target session and discards late events", async () => {
    const runtime = new SessionRuntime<string>();
    const a = gate(), b = gate();
    const first = runtime.start("a", async function* () { await a.wait; yield "late"; });
    const second = runtime.start("b", async function* () { await b.wait; yield "ok"; });
    expect(runtime.cancel("a")).toBe(true);
    a.release(); b.release();
    expect((await first).status).toBe("cancelled");
    expect(runtime.get("a")?.events).toEqual([]);
    expect((await second).status).toBe("completed");
  });

  it("rejects duplicate runs and captures errors", async () => {
    const runtime = new SessionRuntime<string>();
    const a = gate();
    const first = runtime.start("a", async function* () { await a.wait; throw new Error("offline"); });
    await expect(runtime.start("a", async function* () { yield "duplicate"; })).rejects.toThrow("Session already running");
    a.release();
    expect(await first).toMatchObject({ status: "failed", error: "offline" });
    expect((await runtime.start("a", async function* () { yield "retry"; })).events).toEqual(["retry"]);
  });

  it("does not allow stale runs to overwrite a replacement", async () => {
    const runtime = new SessionRuntime<string>();
    const a = gate();
    const first = runtime.start("a", async function* () { await a.wait; yield "old"; });
    runtime.cancel("a");
    await runtime.start("a", async function* () { yield "new"; });
    a.release();
    await first;
    expect(runtime.get("a")?.events).toEqual(["new"]);
  });
});
