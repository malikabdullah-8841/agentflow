import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { RunEvent, Workflow } from "@agentflow/engine";
import Database from "better-sqlite3";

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
  /** Milliseconds since the run started, so a replay can keep the original pacing. */
  t: number;
  event: RunEvent;
}

export interface RunDetail extends RunSummary {
  workflow: Workflow;
  outputs: Record<string, unknown> | null;
  events: StoredEvent[];
}

interface RunRow {
  id: string;
  name: string;
  status: RunStatus;
  started_at: number;
  ms: number | null;
  node_count: number;
  workflow?: string;
  outputs?: string | null;
}

/**
 * Keeps every run (workflow, events, outcome) in a SQLite file so the editor
 * can show past runs and replay them. All methods are synchronous.
 */
export class RunStore {
  private readonly db: Database.Database;

  constructor(
    path: string,
    /** Oldest runs beyond this count are dropped whenever a new one starts. */
    private readonly maxRuns = 200,
  ) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        status     TEXT NOT NULL,
        workflow   TEXT NOT NULL,
        outputs    TEXT,
        started_at INTEGER NOT NULL,
        ms         INTEGER,
        node_count INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS run_events (
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        seq    INTEGER NOT NULL,
        t      INTEGER NOT NULL,
        event  TEXT NOT NULL,
        PRIMARY KEY (run_id, seq)
      );
      CREATE INDEX IF NOT EXISTS runs_started_at ON runs(started_at DESC);
    `);
    // Rows still "running" belong to a previous process that never finished them.
    this.db.prepare("UPDATE runs SET status = 'aborted' WHERE status = 'running'").run();
  }

  start(id: string, workflow: Workflow, startedAt: number): void {
    this.db
      .prepare("INSERT INTO runs (id, name, status, workflow, started_at, node_count) VALUES (?, ?, 'running', ?, ?, ?)")
      .run(id, workflow.name, JSON.stringify(workflow), startedAt, workflow.nodes.length);
    this.db
      .prepare("DELETE FROM runs WHERE id IN (SELECT id FROM runs ORDER BY started_at DESC, rowid DESC LIMIT -1 OFFSET ?)")
      .run(this.maxRuns);
  }

  addEvent(runId: string, seq: number, t: number, event: RunEvent): void {
    this.db.prepare("INSERT INTO run_events (run_id, seq, t, event) VALUES (?, ?, ?, ?)").run(runId, seq, t, JSON.stringify(event));
  }

  finish(runId: string, status: Exclude<RunStatus, "running">, outputs: Record<string, unknown>, ms: number): void {
    this.db.prepare("UPDATE runs SET status = ?, outputs = ?, ms = ? WHERE id = ?").run(status, JSON.stringify(outputs), ms, runId);
  }

  list(limit = 50): RunSummary[] {
    const rows = this.db
      .prepare("SELECT id, name, status, started_at, ms, node_count FROM runs ORDER BY started_at DESC, rowid DESC LIMIT ?")
      .all(limit) as RunRow[];
    return rows.map(summary);
  }

  get(id: string): RunDetail | null {
    const row = this.db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
    if (!row) return null;
    const events = this.db.prepare("SELECT t, event FROM run_events WHERE run_id = ? ORDER BY seq").all(id) as {
      t: number;
      event: string;
    }[];
    return {
      ...summary(row),
      workflow: JSON.parse(row.workflow!) as Workflow,
      outputs: row.outputs ? (JSON.parse(row.outputs) as Record<string, unknown>) : null,
      events: events.map((e) => ({ t: e.t, event: JSON.parse(e.event) as RunEvent })),
    };
  }

  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM runs WHERE id = ?").run(id).changes > 0;
  }

  close(): void {
    this.db.close();
  }
}

function summary(row: RunRow): RunSummary {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    startedAt: row.started_at,
    ms: row.ms,
    nodeCount: row.node_count,
  };
}

/**
 * Feeds one run's events into the store. The first event opens the run, run_end
 * closes it. A storage error stops the recording but never the run itself.
 */
export class RunRecorder {
  private seq = 0;
  private runId: string | null = null;
  private startedAt = 0;
  private broken = false;

  constructor(
    private readonly store: RunStore,
    private readonly workflow: Workflow,
    private readonly onError: (err: unknown) => void = () => {},
  ) {}

  record(event: RunEvent): void {
    if (this.broken) return;
    try {
      if (event.type === "run_start") {
        this.runId = event.runId;
        this.startedAt = event.at;
        this.store.start(event.runId, this.workflow, event.at);
      }
      if (!this.runId) return;
      this.store.addEvent(this.runId, this.seq++, Math.max(0, Date.now() - this.startedAt), event);
      if (event.type === "run_end") this.store.finish(this.runId, event.status, event.outputs, event.ms);
    } catch (err) {
      this.broken = true;
      this.onError(err);
    }
  }
}
