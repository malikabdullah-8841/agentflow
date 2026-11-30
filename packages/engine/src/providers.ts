import Anthropic from "@anthropic-ai/sdk";

export type ProviderId = "claude" | "mock";

export interface CompletionRequest {
  system?: string;
  prompt: string;
  model?: string;
  effort: "low" | "medium" | "high";
  maxTokens: number;
  signal?: AbortSignal;
  /** Called with each piece of text as the model produces it. Without it, the call does not stream. */
  onText?: (text: string) => void;
}

export interface CompletionResult {
  text: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmProvider {
  readonly id: ProviderId;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

/** The model declined. Retrying the same request will not help, so the executor does not retry it. */
export class RefusalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusalError";
  }
}

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/**
 * Claude through the official Anthropic SDK.
 * Credentials come from the environment (ANTHROPIC_API_KEY or an `ant auth login` profile).
 * The SDK already retries 408/409/429/5xx with backoff.
 */
export class ClaudeProvider implements LlmProvider {
  readonly id = "claude" as const;
  private readonly client: Anthropic;

  constructor(
    client?: Anthropic,
    private readonly defaultModel = process.env.AGENTFLOW_CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
  ) {
    this.client = client ?? new Anthropic();
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const params = {
      model: req.model || this.defaultModel,
      max_tokens: req.maxTokens,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user" as const, content: req.prompt }],
      output_config: { effort: req.effort },
      // If a safety classifier declines, the API retries on a suitable model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default" as const,
    };

    let response;
    if (req.onText) {
      const onText = req.onText;
      const stream = this.client.beta.messages.stream(params, { signal: req.signal });
      stream.on("text", (delta) => onText(delta));
      response = await stream.finalMessage();
    } else {
      response = await this.client.beta.messages.create(params, { signal: req.signal });
    }

    if (response.stop_reason === "refusal") {
      throw new RefusalError(`Claude declined this request${response.stop_details?.category ? ` (${response.stop_details.category})` : ""}`);
    }
    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    return {
      text,
      model: response.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }
}

/**
 * Deterministic stand-in for an LLM, so workflows run offline, in tests and in demos.
 * It understands three prompt shapes:
 *  - a line "Options: a, b, c"  -> returns the option that appears in the text (classification)
 *  - a prompt starting "Summarize" -> returns the first sentences of the text
 *  - anything else -> a short echo
 */
export class MockProvider implements LlmProvider {
  readonly id = "mock" as const;

  constructor(private readonly latencyMs = 350) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const text = mockReply(req.prompt);
    if (!req.onText) {
      await sleep(this.latencyMs, req.signal);
      return { text, model: "mock-1" };
    }
    // Stream word by word over roughly the same total time, so the editor shows text arriving.
    const words = text.match(/\S+\s*/g) ?? [text];
    await sleep(Math.round(this.latencyMs * 0.4), req.signal);
    const step = Math.round((this.latencyMs * 0.6) / words.length);
    for (const word of words) {
      await sleep(step, req.signal);
      req.onText(word);
    }
    return { text, model: "mock-1" };
  }
}

export function mockReply(prompt: string): string {
  const optionsLine = prompt.match(/^\s*options\s*:\s*(.+)$/im);
  if (optionsLine) {
    const options = optionsLine[1]!.split(/[,|/]/).map((o) => o.trim()).filter(Boolean);
    const rest = prompt.replace(optionsLine[0], "").toLowerCase();
    // Whole words only (plural allowed), so "no" does not match inside "nothing".
    const hit = options.find((o) => new RegExp(`\\b${escapeRegExp(o.toLowerCase())}s?\\b`).test(rest));
    return hit ?? options[0] ?? "unknown";
  }
  if (/^\s*summari[sz]e/i.test(prompt)) {
    const body = prompt.split(/\n\s*\n|:\s*\n/).slice(1).join(" ").replace(/\s+/g, " ").trim();
    const sentences = body.match(/[^.!?]+[.!?]/g) ?? [body];
    return sentences.slice(0, 2).map((s) => s.trim()).join(" ").slice(0, 400) || "Nothing to summarize.";
  }
  if (/\b(reply|respond|answer)\b/i.test(prompt.split("\n")[0] ?? "")) {
    const message = prompt.split(/\n\s*\n/).slice(1).join(" ").replace(/\s+/g, " ").trim();
    const gist = message.match(/[^.!?]+[.!?]?/)?.[0]?.trim() ?? "";
    return `Hi, thanks for reaching out.${gist ? ` You wrote: "${gist}"` : ""} I've passed this to the team and we'll get back to you within one business day.`;
  }
  const firstLine = prompt.trim().split("\n")[0] ?? "";
  return `Mock reply: ${firstLine.slice(0, 160)}`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error("aborted"));
      },
      { once: true },
    );
  });
}

export function hasClaudeCredentials(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE);
}
