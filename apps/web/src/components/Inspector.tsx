import type { ProviderInfo } from "../lib/api";
import { KINDS, type FlowNode } from "../lib/model";

interface Props {
  node: FlowNode | null;
  upstream: string[];
  providers: ProviderInfo[];
  workflowName: string;
  onRename: (name: string) => void;
  onChange: (id: string, patch: { label?: string; config?: Record<string, unknown> }) => void;
  onDelete: (id: string) => void;
}

export function Inspector({ node, upstream, providers, workflowName, onRename, onChange, onDelete }: Props) {
  if (!node) {
    return (
      <aside className="inspector">
        <h2>Workflow</h2>
        <Field label="Name">
          <input value={workflowName} onChange={(e) => onRename(e.target.value)} />
        </Field>
        <div className="empty">
          <p>Select a block to edit it.</p>
          <p>
            Press <kbd>⌘</kbd> + <kbd>Enter</kbd> to run. Results appear on each block and in the panel below.
          </p>
        </div>
      </aside>
    );
  }

  const c = node.data.config;
  const set = (key: string, value: unknown) => onChange(node.id, { config: { ...c, [key]: value } });
  const text = (key: string) => String(c[key] ?? "");
  const claude = providers.find((p) => p.id === "claude");

  return (
    <aside className="inspector" style={{ ["--kind" as string]: KINDS[node.data.kind].color }}>
      <h2>
        <span className="dot" /> {KINDS[node.data.kind].title}
      </h2>
      <Field label="Label">
        <input value={node.data.label} onChange={(e) => onChange(node.id, { label: e.target.value })} />
      </Field>
      <div className="ref">
        Use as <code>{`{{${node.id}}}`}</code>
      </div>

      {node.data.kind === "input" && (
        <>
          <Field label="Name" hint={`Also available as {{${text("name") || "name"}}}`}>
            <input value={text("name")} onChange={(e) => set("name", e.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))} />
          </Field>
          <Field label="Value">
            <textarea rows={5} value={text("defaultValue")} onChange={(e) => set("defaultValue", e.target.value)} />
          </Field>
        </>
      )}

      {node.data.kind === "llm" && (
        <>
          <Field label="Provider" hint={claude && !claude.ready ? "Claude needs ANTHROPIC_API_KEY on the server" : claude?.model}>
            <select value={text("provider")} onChange={(e) => set("provider", e.target.value)}>
              <option value="mock">Mock (offline)</option>
              <option value="claude">Claude{claude && !claude.ready ? " (not configured)" : ""}</option>
            </select>
          </Field>
          <Field label="System prompt">
            <textarea rows={3} value={text("system")} onChange={(e) => set("system", e.target.value)} />
          </Field>
          <Field label="Prompt">
            <textarea rows={7} value={text("prompt")} onChange={(e) => set("prompt", e.target.value)} />
          </Field>
          <div className="row">
            <Field label="Effort">
              <select value={text("effort")} onChange={(e) => set("effort", e.target.value)}>
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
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
              <option value="http_get">http_get: fetch a web page</option>
              <option value="calculator">calculator: + - * / % ^ ( )</option>
              <option value="json_pick">json_pick: read a JSON field</option>
            </select>
          </Field>
          <Field label={c.tool === "http_get" ? "URL" : c.tool === "calculator" ? "Expression" : "JSON"}>
            <textarea rows={3} value={text("input")} onChange={(e) => set("input", e.target.value)} />
          </Field>
          {c.tool === "json_pick" && (
            <Field label="Path" hint="e.g. items.0.title">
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
          <Field label="Rule">
            <select value={text("operator")} onChange={(e) => set("operator", e.target.value)}>
              <option value="contains">contains</option>
              <option value="equals">equals</option>
              <option value="matches">matches regex</option>
              <option value="not_empty">is not empty</option>
            </select>
          </Field>
          {c.operator !== "not_empty" && (
            <Field label="Compare to">
              <input value={text("compareTo")} onChange={(e) => set("compareTo", e.target.value)} />
            </Field>
          )}
          <label className="check">
            <input type="checkbox" checked={Boolean(c.caseSensitive)} onChange={(e) => set("caseSensitive", e.target.checked)} /> Case sensitive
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
          <span>Earlier results</span>
          <div>
            {upstream.map((id) => (
              <button key={id} className="chip" title="Copy" onClick={() => void navigator.clipboard?.writeText(`{{${id}}}`)}>
                {`{{${id}}}`}
              </button>
            ))}
          </div>
        </div>
      )}

      <button className="danger" onClick={() => onDelete(node.id)}>
        Delete block
      </button>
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
