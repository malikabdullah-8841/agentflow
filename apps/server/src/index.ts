import cors from "@fastify/cors";
import {
  ClaudeProvider,
  DEFAULT_CLAUDE_MODEL,
  examples,
  hasClaudeCredentials,
  MockProvider,
  runWorkflow,
  validateWorkflow,
  WorkflowSchema,
  WorkflowValidationError,
  type LlmProvider,
  type ProviderId,
} from "@agentflow/engine";
import Fastify from "fastify";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { RunRecorder, RunStore } from "./store.js";

// Own variable name so a PORT meant for the web dev server (or a host platform) does not clash.
const PORT = Number(process.env.AGENTFLOW_PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const DB_PATH = process.env.AGENTFLOW_DB ?? fileURLToPath(new URL("../../../.data/agentflow.db", import.meta.url));

const providers: Partial<Record<ProviderId, LlmProvider>> = { mock: new MockProvider() };
if (hasClaudeCredentials()) providers.claude = new ClaudeProvider();

const store = new RunStore(DB_PATH);

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, bodyLimit: 1_000_000 });
await app.register(cors, { origin: (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",") });
app.addHook("onClose", async () => store.close());

app.get("/api/health", async () => ({ ok: true }));

app.get("/api/providers", async () => [
  { id: "mock", ready: true, label: "Mock (offline)" },
  {
    id: "claude",
    ready: Boolean(providers.claude),
    label: "Claude",
    model: process.env.AGENTFLOW_CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
  },
]);

app.get("/api/examples", async () =>
  Object.entries(examples).map(([key, wf]) => ({ key, name: wf.name, description: wf.description, workflow: wf })),
);

const RunBody = z.object({
  workflow: WorkflowSchema,
  inputs: z.record(z.string(), z.string()).optional(),
});

app.post("/api/validate", async (request, reply) => {
  const parsed = WorkflowSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ issues: zodIssues(parsed.error) });
  return { issues: validateWorkflow(parsed.data) };
});

/**
 * Runs a workflow and streams events as Server-Sent Events.
 * Closing the connection stops the run, including any LLM call in flight.
 */
app.post("/api/run", async (request, reply) => {
  const parsed = RunBody.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ issues: zodIssues(parsed.error) });
  const issues = validateWorkflow(parsed.data.workflow);
  if (issues.length) return reply.code(422).send({ issues });

  const controller = new AbortController();
  reply.raw.on("close", () => {
    if (!reply.raw.writableEnded) controller.abort();
  });

  reply.hijack();
  reply.raw.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
    "access-control-allow-origin": String(reply.getHeader("access-control-allow-origin") ?? ""),
  });

  const send = (event: string, data: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const recorder = new RunRecorder(store, parsed.data.workflow, (err) =>
    request.log.error({ err }, "run history recording failed"),
  );
  try {
    for await (const event of runWorkflow(parsed.data.workflow, {
      providers,
      inputs: parsed.data.inputs,
      signal: controller.signal,
    })) {
      recorder.record(event);
      send(event.type, event);
    }
  } catch (err) {
    const message = err instanceof WorkflowValidationError ? err.message : "the run failed unexpectedly";
    request.log.error({ err }, "run failed");
    send("error", { message });
  } finally {
    reply.raw.end();
  }
});

app.get("/api/runs", async () => store.list());

app.get<{ Params: { id: string } }>("/api/runs/:id", async (request, reply) => {
  const run = store.get(request.params.id);
  if (!run) return reply.code(404).send({ message: "run not found" });
  return run;
});

app.delete<{ Params: { id: string } }>("/api/runs/:id", async (request, reply) => {
  if (!store.delete(request.params.id)) return reply.code(404).send({ message: "run not found" });
  return { ok: true };
});

function zodIssues(error: z.ZodError) {
  return error.issues.map((i) => ({ message: `${i.path.join(".") || "body"}: ${i.message}` }));
}

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`Claude provider: ${providers.claude ? "ready" : "not configured (mock only)"}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
