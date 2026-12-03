import type { NodeKind, RunEvent } from "@agentflow/engine/types";
import { WorkflowSchema } from "@agentflow/engine/types";
import {
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type IsValidConnection,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./components/Icon";
import { Inspector } from "./components/Inspector";
import { Palette } from "./components/Palette";
import { RunPanel, type LogEntry } from "./components/RunPanel";
import {
  deleteRun,
  fetchExamples,
  fetchProviders,
  fetchRun,
  fetchRuns,
  RunRejected,
  runWorkflow,
  type ExampleInfo,
  type Issue,
  type ProviderInfo,
  type RunSummary,
} from "./lib/api";
import {
  defaultConfig,
  fromWorkflow,
  KINDS,
  nextId,
  toWorkflow,
  type FlowEdge,
  type FlowNode,
  type RunState,
} from "./lib/model";
import { AgentNode } from "./nodes/AgentNode";

const STORAGE_KEY = "agentflow:workflow:v1";

/** Waits, but wakes up at once when the signal aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const id = setTimeout(done, ms);
    function done() {
      clearTimeout(id);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}
const THEME_KEY = "agentflow:theme";
const nodeTypes: NodeTypes = { agent: AgentNode };
const edgeDefaults = { markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 } };

export function App() {
  const [name, setName] = useState("Untitled workflow");
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [examples, setExamples] = useState<ExampleInfo[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [replaying, setReplaying] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === "dark" || t === "light") return t;
    } catch {
      /* storage unavailable */
    }
    return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable */
    }
  }, [theme]);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const flow = useReactFlow<FlowNode, FlowEdge>();

  const load = useCallback(
    (wf: unknown) => {
      const parsed = WorkflowSchema.safeParse(wf);
      if (!parsed.success) {
        setError(`That file is not an AgentFlow workflow: ${parsed.error.issues[0]?.message ?? "invalid"}`);
        return;
      }
      const next = fromWorkflow(parsed.data);
      setName(next.name);
      setNodes(next.nodes);
      setEdges(next.edges.map((e) => ({ ...edgeDefaults, ...e })));
      setSelectedId(null);
      setLog([]);
      setIssues([]);
      setError(null);
      requestAnimationFrame(() => flow.fitView({ padding: 0.2, duration: 400 }));
    },
    [flow, setEdges, setNodes],
  );

  const refreshRuns = useCallback(() => {
    fetchRuns().then(setRuns).catch(() => undefined);
  }, []);

  // First load: providers, examples, and the last workflow from this browser (or the first example).
  useEffect(() => {
    fetchProviders().then(setProviders).catch(() => setError("Cannot reach the AgentFlow server. Is `npm run dev` running?"));
    refreshRuns();
    fetchExamples()
      .then((list) => {
        setExamples(list);
        let saved: unknown = null;
        try {
          saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
        } catch {
          saved = null;
        }
        load(saved ?? list[0]?.workflow);
      })
      .catch(() => undefined);
  }, [load, refreshRuns]);

  // Save the design (not the run results) on every change.
  useEffect(() => {
    if (!nodes.length) return;
    const id = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(toWorkflow(name, nodes, edges)));
        setSavedAt(Date.now());
      } catch {
        /* private mode or full storage: saving is a convenience only */
      }
    }, 300);
    return () => clearTimeout(id);
  }, [name, nodes, edges]);

  const setRun = useCallback(
    (id: string, run: RunState | undefined) =>
      setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, run } } : n))),
    [setNodes],
  );

  const resetRun = useCallback(() => {
    setNodes((ns) => ns.map((n) => ({ ...n, data: { ...n.data, run: undefined } })));
    setEdges((es) => es.map((e) => ({ ...e, animated: false, className: undefined })));
    setLog([]);
    setIssues([]);
    setError(null);
  }, [setEdges, setNodes]);

  /** Applies one run event to the canvas and the log. Live runs and replays share it. */
  const applyEvent = useCallback(
    (e: RunEvent, t: number) => {
      if (e.type === "node_delta") {
        // Text pieces arrive many times a second: update the node, keep them out of the log.
        setNodes((ns) =>
          ns.map((n) => {
            if (n.id !== e.nodeId) return n;
            const prev = n.data.run;
            const partial = prev?.attempt === e.attempt ? (prev.partial ?? "") + e.text : e.text;
            return { ...n, data: { ...n.data, run: { status: "running", partial, attempt: e.attempt } } };
          }),
        );
        return;
      }
      setLog((l) => [...l, { event: e, t }]);
      switch (e.type) {
        case "node_start":
          setRun(e.nodeId, { status: "running" });
          setEdges((es) => es.map((ed) => (ed.target === e.nodeId && ed.className === "e-live" ? { ...ed, animated: true } : ed)));
          break;
        case "node_end":
          setRun(e.nodeId, { status: "done", output: e.output, ms: e.ms, meta: e.meta });
          // Light up the edges this result flows into (only the matching branch for conditions).
          setEdges((es) =>
            es.map((ed) =>
              ed.source === e.nodeId && (!ed.sourceHandle || ed.sourceHandle === String(e.output))
                ? { ...ed, className: "e-live" }
                : ed.target === e.nodeId
                  ? { ...ed, animated: false }
                  : ed,
            ),
          );
          break;
        case "node_skip":
          setRun(e.nodeId, { status: "skipped" });
          break;
        case "node_error":
          setRun(e.nodeId, { status: "error", error: e.error, ms: e.ms });
          break;
        case "run_end":
          setEdges((es) => es.map((ed) => ({ ...ed, animated: false })));
          break;
      }
    },
    [setEdges, setNodes, setRun],
  );

  const busy = running || replaying;

  const run = useCallback(async () => {
    if (busy) {
      abortRef.current?.abort();
      return;
    }
    resetRun();
    setPanelOpen(true);
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    const t0 = performance.now();

    try {
      await runWorkflow(toWorkflow(name, nodes, edges), (e) => applyEvent(e, Math.round(performance.now() - t0)), controller.signal);
    } catch (err) {
      if (err instanceof RunRejected) setIssues(err.issues);
      else if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
      abortRef.current = null;
      refreshRuns();
    }
  }, [applyEvent, busy, edges, name, nodes, refreshRuns, resetRun]);

  /** Loads a stored run onto the canvas and plays its events back with their original pacing. */
  const replay = useCallback(
    async (id: string) => {
      if (busy) return;
      let detail: Awaited<ReturnType<typeof fetchRun>>;
      try {
        detail = await fetchRun(id);
      } catch {
        setError("Could not load that run. It may have been deleted.");
        refreshRuns();
        return;
      }
      load(detail.workflow);
      setPanelOpen(true);
      const controller = new AbortController();
      abortRef.current = controller;
      setReplaying(true);
      try {
        let prev = 0;
        for (const { t, event } of detail.events) {
          // Keep the recorded rhythm, but never make the viewer sit through a long pause.
          const gap = Math.min(Math.max(t - prev, 0), 600);
          prev = t;
          if (gap > 0) await pause(gap, controller.signal);
          if (controller.signal.aborted) return;
          applyEvent(event, t);
        }
      } finally {
        setReplaying(false);
        abortRef.current = null;
      }
    },
    [applyEvent, busy, load, refreshRuns],
  );

  // ⌘/Ctrl + Enter runs or stops.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run]);

  const addNode = useCallback(
    (kind: NodeKind, at?: { x: number; y: number }) => {
      setNodes((ns) => {
        const id = nextId(kind, ns);
        const position = at ?? flow.screenToFlowPosition({ x: window.innerWidth / 2 - 120, y: window.innerHeight / 2 - 80 });
        const node: FlowNode = { id, type: "agent", position, data: { kind, label: KINDS[kind].title, config: defaultConfig(kind, id) } };
        setSelectedId(id);
        return [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }];
      });
    },
    [flow, setNodes],
  );

  const onConnect = useCallback(
    (c: Connection) =>
      setEdges((es) =>
        addEdge(
          {
            ...c,
            ...edgeDefaults,
            id: `e_${c.source}_${c.sourceHandle ?? "out"}_${c.target}`,
            ...(c.sourceHandle ? { label: c.sourceHandle === "true" ? "yes" : "no" } : {}),
          },
          es,
        ),
      ),
    [setEdges],
  );

  const isValidConnection: IsValidConnection<FlowEdge> = useCallback(
    (c) => {
      if (c.source === c.target) return false;
      const target = nodes.find((n) => n.id === c.target);
      if (target?.data.kind === "input") return false;
      return !edges.some((e) => e.source === c.source && e.target === c.target && (e.sourceHandle ?? null) === (c.sourceHandle ?? null));
    },
    [edges, nodes],
  );

  const selected = nodes.find((n) => n.id === selectedId) ?? null;

  // Nodes that can reach the selected one: their results can be used in its templates.
  const upstream = useMemo(() => {
    if (!selectedId) return [];
    const seen = new Set<string>();
    const stack = [selectedId];
    while (stack.length) {
      const id = stack.pop()!;
      for (const e of edges) if (e.target === id && !seen.has(e.source)) (seen.add(e.source), stack.push(e.source));
    }
    return nodes.filter((n) => seen.has(n.id)).map((n) => n.id);
  }, [edges, nodes, selectedId]);

  const labels = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n.data.label])), [nodes]);
  const claude = providers.find((p) => p.id === "claude");

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(toWorkflow(name, nodes, edges), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workflow"}.agentflow.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className={`app${panelOpen ? "" : " panel-closed"}`}>
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            <Icon name="layers" size={15} />
          </span>
          <span>AgentFlow</span>
        </div>
        <span className="crumb-sep">/</span>
        <input className="wf-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Workflow name" spellCheck={false} />
        <span className="saved">{savedAt ? "Saved" : ""}</span>

        <span className="spacer" />

        <div className="select-wrap">
          <select
            className="btn"
            aria-label="Load an example"
            value=""
            onChange={(e) => {
              const ex = examples.find((x) => x.key === e.target.value);
              if (ex) load(ex.workflow);
            }}
          >
            <option value="" disabled>
              Examples
            </option>
            {examples.map((ex) => (
              <option key={ex.key} value={ex.key} title={ex.description}>
                {ex.name}
              </option>
            ))}
          </select>
          <Icon name="chevron" size={14} />
        </div>
        <button className="btn" onClick={() => fileRef.current?.click()} title="Import a workflow (.json)">
          <Icon name="upload" size={14} /> Import
        </button>
        <button className="btn" onClick={exportJson} title="Download this workflow as JSON">
          <Icon name="download" size={14} /> Export
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              load(JSON.parse(await file.text()));
            } catch {
              setError("Could not read that file as JSON.");
            }
          }}
        />
        <span className="divider" />
        <span className={`provider ${claude?.ready ? "on" : ""}`} title={claude?.ready ? claude.model : "Set ANTHROPIC_API_KEY on the server to use Claude"}>
          <span className="led" />
          {claude?.ready ? "Claude connected" : "Offline mock"}
        </span>
        <button className="icon-btn" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} aria-label="Toggle theme" title="Toggle theme">
          <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
        </button>
        <button className="icon-btn" onClick={resetRun} disabled={busy} aria-label="Clear results" title="Clear results">
          <Icon name="eraser" size={16} />
        </button>
        <button className={`btn primary run${busy ? " stop" : ""}`} onClick={() => void run()}>
          <Icon name={busy ? "stop" : "play"} size={13} />
          {busy ? "Stop" : "Run"}
          <kbd>⌘↵</kbd>
        </button>
      </header>

      <Palette onAdd={(kind) => addNode(kind)} />

      <main
        className="canvas"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }}
        onDrop={(e) => {
          const kind = e.dataTransfer.getData("application/agentflow-kind") as NodeKind;
          if (kind in KINDS) addNode(kind, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
      >
        <ReactFlow<FlowNode, FlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          isValidConnection={isValidConnection}
          onSelectionChange={({ nodes: sel }) => setSelectedId(sel.length === 1 ? sel[0]!.id : null)}
          defaultEdgeOptions={edgeDefaults}
          deleteKeyCode={["Backspace", "Delete"]}
          fitView
          minZoom={0.2}
          proOptions={{ hideAttribution: true }}
          colorMode={theme}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable nodeColor={(n) => KINDS[(n as FlowNode).data.kind].color} maskColor={theme === "dark" ? "rgba(10,10,12,.72)" : "rgba(240,241,244,.72)"} />
        </ReactFlow>
      </main>

      <Inspector
        node={selected}
        upstream={upstream}
        providers={providers}
        stats={{ blocks: nodes.length, connections: edges.length }}
        onChange={(id, patch) =>
          setNodes((ns) =>
            ns.map((n) =>
              n.id === id ? { ...n, data: { ...n.data, ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.config ? { config: patch.config } : {}) } } : n,
            ),
          )
        }
        onDelete={(id) => {
          setNodes((ns) => ns.filter((n) => n.id !== id));
          setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
          setSelectedId(null);
        }}
      />

      <RunPanel
        log={log}
        issues={issues}
        error={error}
        labels={labels}
        runs={runs}
        replaying={replaying}
        open={panelOpen}
        onToggle={() => setPanelOpen((o) => !o)}
        onReplay={(id) => void replay(id)}
        onDeleteRun={(id) => void deleteRun(id).then(refreshRuns, refreshRuns)}
        onRefreshRuns={refreshRuns}
        onFocus={(id) => {
          const n = nodes.find((x) => x.id === id);
          if (n) flow.setCenter(n.position.x + 120, n.position.y + 60, { zoom: 1.1, duration: 400 });
          setSelectedId(id);
        }}
      />
    </div>
  );
}
