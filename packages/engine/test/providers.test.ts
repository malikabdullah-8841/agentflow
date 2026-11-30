import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { ClaudeProvider, MockProvider, RefusalError } from "../src/providers.js";

const message = (text: string, stop_reason = "end_turn") => ({
  model: "claude-test",
  stop_reason,
  stop_details: null,
  content: [{ type: "text", text }],
  usage: { input_tokens: 12, output_tokens: 3 },
});

/** Just enough of the SDK client for the provider: create() and a stream() that replays chunks. */
function fakeClient(chunks: string[], stop_reason = "end_turn") {
  const calls = { create: 0, stream: 0 };
  const client = {
    beta: {
      messages: {
        async create() {
          calls.create++;
          return message(chunks.join(""), stop_reason);
        },
        stream() {
          calls.stream++;
          let onText: ((delta: string) => void) | undefined;
          return {
            on(event: string, fn: (delta: string) => void) {
              if (event === "text") onText = fn;
              return this;
            },
            async finalMessage() {
              for (const c of chunks) onText?.(c);
              return message(chunks.join(""), stop_reason);
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, calls };
}

const request = { prompt: "hi", effort: "low" as const, maxTokens: 64 };

describe("ClaudeProvider", () => {
  it("streams text pieces when a listener is given", async () => {
    const { client, calls } = fakeClient(["Hel", "lo ", "there"]);
    const seen: string[] = [];
    const result = await new ClaudeProvider(client).complete({ ...request, onText: (t) => seen.push(t) });
    expect(seen).toEqual(["Hel", "lo ", "there"]);
    expect(result).toMatchObject({ text: "Hello there", model: "claude-test", outputTokens: 3 });
    expect(calls).toEqual({ create: 0, stream: 1 });
  });

  it("makes a plain request when nobody is listening", async () => {
    const { client, calls } = fakeClient(["Hello"]);
    const result = await new ClaudeProvider(client).complete(request);
    expect(result.text).toBe("Hello");
    expect(calls).toEqual({ create: 1, stream: 0 });
  });

  it("still reports a refusal at the end of a stream", async () => {
    const { client } = fakeClient(["I can"], "refusal");
    await expect(new ClaudeProvider(client).complete({ ...request, onText: () => {} })).rejects.toBeInstanceOf(RefusalError);
  });
});

describe("MockProvider", () => {
  it("streams the same reply it returns", async () => {
    const seen: string[] = [];
    const result = await new MockProvider(0).complete({ ...request, prompt: "Summarize this.\n\nOne. Two. Three.", onText: (t) => seen.push(t) });
    expect(seen.join("")).toBe(result.text);
    expect(seen.length).toBeGreaterThan(1);
  });
});
