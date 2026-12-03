import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { examples, MockProvider, runWorkflow, WorkflowSchema } from "@agentflow/engine";
import { afterEach, describe, expect, it } from "vitest";
import { RunRecorder, RunStore } from "../src/store.js";

const providers = { mock: new MockProvider(0) };

/** Runs a workflow through the engine and records every event, like /api/run does. */
async function recordRun(store: RunStore, input: unknown) {
  const workflow = WorkflowSchema.parse(input);
  const recorder = new RunRecorder(store, workflow);
  let runId = "";
  for await (const event of runWorkflow(workflow, { providers })) {
    if (event.type === "run_start") runId = event.runId;
    recorder.record(event);
  }
  return runId;
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

describe("RunStore", () => {
  it("records a successful run with its events and outputs", async () => {
    const store = new RunStore(":memory:");
    const runId = await recordRun(store, examples["order-total"]);

    const runs = store.list();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: runId, status: "success", nodeCount: 8 });
    expect(runs[0]!.ms).toBeGreaterThanOrEqual(0);

    const detail = store.get(runId)!;
    expect(detail.workflow.name).toBe(detail.name);
    expect(detail.outputs).toEqual({ "Free shipping message": "Total 85.995. Shipping is free." });
    expect(detail.events[0]!.event.type).toBe("run_start");
    expect(detail.events.at(-1)!.event.type).toBe("run_end");
    // Timestamps never go backwards, so a replay can trust them.
    for (let i = 1; i < detail.events.length; i++) expect(detail.events[i]!.t).toBeGreaterThanOrEqual(detail.events[i - 1]!.t);
  });

  it("records a failed run as error", async () => {
    const store = new RunStore(":memory:");
    const runId = await recordRun(store, {
      nodes: [{ id: "a", type: "tool", data: { tool: "calculator", input: "1 / 0" } }],
    });
    expect(store.get(runId)).toMatchObject({ status: "error", outputs: {} });
  });

  it("lists newest runs first and drops the oldest beyond the cap", async () => {
    const store = new RunStore(":memory:", 2);
    const first = await recordRun(store, examples["order-total"]);
    const second = await recordRun(store, examples["order-total"]);
    const third = await recordRun(store, examples["order-total"]);

    const ids = store.list().map((r) => r.id);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(second);
    expect(ids).toContain(third);
    expect(store.get(first)).toBeNull();
  });

  it("deletes a run together with its events", async () => {
    const store = new RunStore(":memory:");
    const runId = await recordRun(store, examples["order-total"]);
    expect(store.delete(runId)).toBe(true);
    expect(store.get(runId)).toBeNull();
    expect(store.list()).toEqual([]);
    expect(store.delete(runId)).toBe(false);
  });

  it("marks runs left running by a dead process as aborted", () => {
    const dir = mkdtempSync(join(tmpdir(), "agentflow-store-"));
    cleanup = () => rmSync(dir, { recursive: true, force: true });
    const path = join(dir, "runs.db");

    const workflow = WorkflowSchema.parse(examples["order-total"]);
    const first = new RunStore(path);
    first.start("stale", workflow, Date.now());
    first.close();

    const second = new RunStore(path);
    expect(second.get("stale")!.status).toBe("aborted");
    second.close();
  });

  it("keeps the run going when recording breaks", () => {
    const store = new RunStore(":memory:");
    store.close(); // every write from now on throws
    const errors: unknown[] = [];
    const recorder = new RunRecorder(store, WorkflowSchema.parse(examples["order-total"]), (err) => errors.push(err));
    recorder.record({ type: "run_start", runId: "r1", order: [], at: Date.now() });
    recorder.record({ type: "run_end", status: "success", outputs: {}, ms: 1 });
    expect(errors).toHaveLength(1); // reported once, then silent
  });
});
