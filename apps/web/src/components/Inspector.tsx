import { useEffect, useState } from "react";
import type { ProviderInfo } from "../lib/api";
import { KINDS, preview, type FlowNode } from "../lib/model";
import { Icon } from "./Icon";

interface Props {
  node: FlowNode | null;
  upstream: string[];
  providers: ProviderInfo[];
  stats: { blocks: number; connections: number };
  onChange: (id: string, patch: { label?: string; config?: Record<string, unknown> }) => void;
  onDelete: (id: string) => void;
}

export function Inspector({ node, upstream, providers, stats, onChange, onDelete }: Props) {
  const [tab, setTab] = useState<"config" | "result">("config");
  useEffect(() => setTab("config"), [node?.id]);

  if (!node) {
    return (
      <aside className="inspector">
        <div className="insp-empty">
          <div className="insp-empty-icon">
            <Icon name="layers" size={20} />
          </div>
          <h2>No block selected</h2>
          <p>Select a block on the canvas to configure it.</p>
          <dl className="stats">
            <div>
              <dt>Blocks</dt>
              <dd>{stats.blocks}</dd>
            </div>
            <div>
              <dt>Connections</dt>
              <dd>{stats.connections}</dd>
            </div>
          </dl>
          <ul className="shortcuts">
            <li>
              <span>Run or stop</span>
              <kbd>⌘ ↵</kbd>
            </li>
            <li>
              <span>Delete block</span>
              <kbd>⌫</kbd>
            </li>
            <li>
              <span>Pan canvas</span>
              <kbd>Space + drag</kbd>
            </li>
          </ul>
        </div>
      </aside>
    );
  }

  const info = KINDS[node.data.kind];
  const c = node.data.config;
  const set = (key: string, value: unknown) => onChange(node.id, { config: { ...c, [key]: value } });
  const text = (key: string) => String(c[key] ?? "");
  const claude = providers.find((p) => p.id === "claude");
  const run = node.data.run;

  return (
    <aside className="inspector" style={{ ["--kind" as string]: info.color }}>
      <header className="insp-head">
        <span className="node-chip">
          <Icon name={node.data.kind} size={14} />
        </span>
        <input className="insp-title" value={node.data.label} onChange={(e) => onChange(node.id, { label: e.target.value })} aria-label="Block name" />
      </header>
      <div className="insp-ref">
        <span>{info.title}</span>
        <button className="ref-copy" onClick={() => void navigator.clipboard?.writeText(`{{${node.id}}}`)} title="Copy reference">
          <code>{`{{${node.id}}}`}</code>
          <Icon name="copy" size={12} />
        </button>
      </div>

      <div className="seg" role="tablist">
        <button role="tab" aria-selected={tab === "config"} onClick={() => setTab("config")}>
          Configure
        </button>
        <button role="tab" aria-selected={tab === "result"} onClick={() => setTab("result")}>
          Last result {run?.status && run.status !== "running" && <span className={`dot st-${run.status}`} />}
        </button>
      </div>

      {tab === "result" ? (
        <div className="insp-body">
          {!run && <p className="muted">Run the workflow to see what this block produced.</p>}
          {run?.status === "running" && <p className="muted">Running…</p>}
          {run?.status === "skipped" && <p className="muted">Skipped: no active branch led here.</p>}
          {run?.status === "error" && <p className="err-box">{run.error}</p>}
          {run?.status === "done" && (
            <>
              <pre className="result">{preview(run.output)}</pre>
              <dl className="meta">
                <div>
                  <dt>Duration</dt>
                  <dd>{run.ms} ms</dd>
                </div>
                {typeof run.meta?.model === "string" && (
                  <div>
                    <dt>Model</dt>
                    <dd>{run.meta.model}</dd>
                  </div>
                )}
                {typeof run.meta?.outputTokens === "number" && (
                  <div>
                    <dt>Tokens</dt>
                    <dd>
                      {String(run.meta.inputTokens ?? 0)} in / {run.meta.outputTokens} out
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}
        </div>
      ) : (
        <div className="insp-body">
          {node.data.kind === "input" && (
            <>
              <Field label="Variable name" hint={`Also available as {{${text("name") || "name"}}}`}>
                <input value={text("name")} onChange={(e) => set("name", e.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))} />
              </Field>
              <Field label="Value">
                <textarea rows={5} value={text("defaultValue")} onChange={(e) => set("defaultValue", e.target.value)} />
              </Field>
            </>
          )}

          {node.data.kind === "llm" && (
            <>
              <Field label="Model provider" hint={claude && !claude.ready ? "Set ANTHROPIC_API_KEY on the server to enable Claude" : claude?.model}>
                <select value={text("provider")} onChange={(e) => set("provider", e.target.value)}>
                  <option value="mock">Mock (offline)</option>
                  <option value="claude">Claude{claude && !claude.ready ? " (not configured)" : ""}</option>
                </select>
              </Field>
              <Field label="System prompt">
                <textarea rows={3} value={text("system")} onChange={(e) => set("system", e.target.value)} placeholder="Optional instructions" />
              </Field>
              <Field label="Prompt">
                <textarea rows={7} value={text("prompt")} onChange={(e) => set("prompt", e.target.value)} />
              </Field>
              <div className="row">
                <Field label="Effort">
                  <select value={text("effort")} onChange={(e) => set("effort", e.target.value)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </Field>
                <Field label="Max tokens">
                  <input
                    type="number"
                    min={1}
                    max={64000}
                    value={Number(c.maxTokens ?? 1024)}
                    onChange={(e) => set("maxTokens", Math.max(1, Number(e.target.value) || 1))}
                  />
                </Field>
              </div>
            </>
          )}

          {node.data.kind === "tool" && (
            <>
              <Field label="Tool">
                <select value={text("tool")} onChange={(e) => set("tool", e.target.value)}>
                  <option value="http_get">Fetch web page</option>
                  <option value="calculator">Calculator</option>
                  <option value="json_pick">Read JSON field</option>
                </select>
              </Field>
              <Field label={c.tool === "http_get" ? "URL" : c.tool === "calculator" ? "Expression" : "JSON"} hint={c.tool === "calculator" ? "Supports + - * / % ^ and parentheses" : undefined}>
                <textarea rows={3} value={text("input")} onChange={(e) => set("input", e.target.value)} />
              </Field>
              {c.tool === "json_pick" && (
                <Field label="Path" hint="For example items.0.title">
                  <input value={text("path")} onChange={(e) => set("path", e.target.value)} />
                </Field>
              )}
            </>
          )}

          {node.data.kind === "condition" && (
            <>
              <Field label="Value to check">
                <input value={text("value")} onChange={(e) => set("value", e.target.value)} />
              </Field>
              <div className="row">
                <Field label="Rule">
                  <select value={text("operator")} onChange={(e) => set("operator", e.target.value)}>
                    <option value="contains">Contains</option>
                    <option value="equals">Equals</option>
                    <option value="matches">Matches regex</option>
                    <option value="not_empty">Is not empty</option>
                  </select>
                </Field>
                {c.operator !== "not_empty" && (
                  <Field label="Compare to">
                    <input value={text("compareTo")} onChange={(e) => set("compareTo", e.target.value)} />
                  </Field>
                )}
              </div>
              <label className="toggle">
                <input type="checkbox" checked={Boolean(c.caseSensitive)} onChange={(e) => set("caseSensitive", e.target.checked)} />
                <span>Case sensitive</span>
              </label>
            </>
          )}

          {(node.data.kind === "template" || node.data.kind === "output") && (
            <Field label={node.data.kind === "template" ? "Template" : "Value"}>
              <textarea
                rows={7}
                value={text(node.data.kind === "template" ? "template" : "value")}
                onChange={(e) => set(node.data.kind === "template" ? "template" : "value", e.target.value)}
              />
            </Field>
          )}

          {upstream.length > 0 && (
            <div className="refs">
              <span>Available results</span>
              <div>
                {upstream.map((id) => (
                  <button key={id} className="chip" title="Copy" onClick={() => void navigator.clipboard?.writeText(`{{${id}}}`)}>
                    {`{{${id}}}`}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <footer className="insp-foot">
        <button className="btn danger" onClick={() => onDelete(node.id)}>
          <Icon name="trash" size={14} /> Delete block
        </button>
      </footer>
    </aside>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
