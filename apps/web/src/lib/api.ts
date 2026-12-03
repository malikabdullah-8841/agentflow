import type { RunEvent, WorkflowInput } from "@agentflow/engine/types";

export interface Issue {
  nodeId?: string;
  edgeId?: string;
  message: string;
}

export interface ProviderInfo {
  id: "mock" | "claude";
  ready: boolean;
  label: string;
  model?: string;
}

export interface ExampleInfo {
  key: string;
  name: string;
  description?: string;
  workflow: WorkflowInput;
}

export type RunStatus = "running" | "success" | "error" | "aborted";

export interface RunSummary {
  id: string;
  name: string;
  status: RunStatus;
  startedAt: number;
  /** Total duration; null while the run is still going. */
  ms: number | null;
  nodeCount: number;
}

export interface StoredEvent {
  /** Milliseconds since the run started; replay keeps this pacing. */
  t: number;
  event: RunEvent;
}

export interface RunDetail extends RunSummary {
  workflow: WorkflowInput;
  outputs: Record<string, unknown> | null;
  events: StoredEvent[];
}

export class RunRejected extends Error {
  constructor(public readonly issues: Issue[]) {
    super(issues.map((i) => i.message).join("\n"));
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return (await res.json()) as T;
}

export const fetchProviders = () => getJson<ProviderInfo[]>("/api/providers");
export const fetchExamples = () => getJson<ExampleInfo[]>("/api/examples");
export const fetchRuns = () => getJson<RunSummary[]>("/api/runs");
export const fetchRun = (id: string) => getJson<RunDetail>(`/api/runs/${encodeURIComponent(id)}`);

export async function deleteRun(id: string): Promise<void> {
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`deleting the run failed (${res.status})`);
}

/**
 * Starts a run and calls onEvent for every Server-Sent Event the server streams back.
 * Uses fetch (not EventSource) because the run needs a POST body and an abort signal.
 */
export async function runWorkflow(
  workflow: WorkflowInput,
  onEvent: (event: RunEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workflow }),
    signal,
  });
  if (res.status === 400 || res.status === 422) {
    const body = (await res.json()) as { issues: Issue[] };
    throw new RunRejected(body.issues);
  }
  if (!res.ok || !res.body) throw new Error(`run failed to start (${res.status})`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let split: number;
    while ((split = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      const event = /^event: (.+)$/m.exec(chunk)?.[1];
      const data = /^data: (.+)$/m.exec(chunk)?.[1];
      if (!data) continue;
      const payload = JSON.parse(data) as RunEvent | { message: string };
      if (event === "error") throw new Error((payload as { message: string }).message);
      onEvent(payload as RunEvent);
    }
  }
}
