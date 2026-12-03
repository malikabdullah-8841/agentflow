# AgentFlow

Build AI agent workflows by connecting blocks on a canvas, then run them and watch every step happen live.

![AgentFlow running the support triage example](docs/screenshot.jpg)

AgentFlow is a small, readable take on tools like n8n or LangGraph Studio, focused on LLM workflows:

- **Visual editor** built on React Flow: search and drag blocks, connect them, branch with conditions, light and dark themes.
- **Live runs**: the server streams each step over Server-Sent Events, so blocks light up as they run, finish, skip or fail, and LLM blocks show their text word by word as the model writes it.
- **Claude built in** through the official Anthropic SDK (`claude-opus-5-5` by default), with effort control and refusal fallback.
- **Run history**: every run is recorded in SQLite; a History tab lists past runs and replays any of them on the canvas with the original timing.
- **Works offline**: a deterministic mock model lets every example run with no API key, in tests and in demos.
- **Typed engine** with 40+ tests: graph validation, cycle detection, branching, retries, timeouts and cancellation.

## Quick start

Requires Node.js 20 or newer.

```bash
git clone https://github.com/malikabdullah-8841/agentflow.git
cd agentflow
npm install
npm run dev
```

Open http://localhost:5173, pick an example from **Examples**, and press **Run** (or <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>Enter</kbd>).

To use Claude instead of the mock model, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Then switch any LLM block's provider to **Claude**.

## Blocks

| Block | What it does |
|---|---|
| **Input** | A value you enter before the run. Available as `{{id}}` and `{{name}}`. |
| **LLM** | Sends a prompt to Claude or the mock model. Settings: system prompt, effort (low / medium / high), max tokens. |
| **Tool** | `http_get` fetches a public page as text, `calculator` evaluates arithmetic safely (no `eval`), `json_pick` reads a field from JSON. |
| **Condition** | Checks a value (`contains`, `equals`, `matches` regex, `not empty`) and sends the run down the **yes** or **no** branch. |
| **Template** | Builds text from earlier results. |
| **Output** | A final result. Every output that ran is listed in the Outputs panel. |

Any text field can use results from earlier blocks:

```
{{ticket}}              the whole result of block "ticket"
{{fetch.title}}         a field of an object result
{{search.items.0.url}}  array index; also works on JSON text returned by an LLM
```

## How it works

```mermaid
flowchart LR
  UI["Editor (React + React Flow)"] -- "POST /api/run" --> API["API server (Fastify)"]
  API -- "SSE: node_start / node_end / node_skip / run_end" --> UI
  API --> ENGINE["Engine: validate, topological order, run"]
  ENGINE --> LLM["Claude (Anthropic SDK) or mock"]
  ENGINE --> TOOLS["Tools: http_get, calculator, json_pick"]
```

1. The editor turns the canvas into a JSON workflow and posts it to `/api/run`.
2. The engine validates it (unknown references, broken edges, cycles, wrong branch handles) and sorts blocks topologically.
3. Blocks run in order. A block runs when at least one incoming edge is active; after a condition, only the matching branch is active, so the other branch is skipped.
4. Each step is streamed back as an event. LLM blocks also send `node_delta` events with each piece of text as it arrives (tagged with the retry attempt, so a retried call starts its text again). Closing the connection aborts the run, including an LLM call in flight.
5. While it streams, the server also records the run (workflow, every event with its timestamp, the outcome) in a SQLite file (`.data/agentflow.db`, override with `AGENTFLOW_DB`). The editor's **History** tab lists the last runs; picking one loads that workflow and replays the events with their recorded pacing. The newest 200 runs are kept.

## Project layout

```
packages/engine   Workflow schema, validation, executor, tools, providers, tests
apps/server       Fastify API: /api/run (SSE), /api/runs (history), /api/validate, /api/examples, /api/providers
apps/web          Vite + React editor
```

## Scripts

```bash
npm run dev         # API on :8787 and editor on :5173
npm test            # engine and server tests (Vitest)
npm run typecheck   # all workspaces
npm run build       # production build of the editor
```

## Safety notes

- API keys stay on the server; the browser never sees them.
- `http_get` only fetches `http` and `https` URLs and refuses private and loopback addresses, because it runs on the server.
- The calculator uses its own parser and never evaluates code.

## Roadmap

- [x] Stream Claude's tokens into the LLM block as they arrive
- [x] Run history stored in SQLite, with replay
- [ ] Map block: run part of a workflow once per item in a list
- [ ] Agent block: Claude chooses which tools to call
- [ ] Retrieval block: search a small set of documents (RAG)
- [ ] Evals: test cases per workflow with pass/fail results
- [ ] Docker image and one-click deploy

## License

MIT © 2026 Abdullah Malik
