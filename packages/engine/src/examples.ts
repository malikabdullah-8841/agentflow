import type { WorkflowInput } from "./types.js";

/** Ready-made workflows shown in the editor's "Examples" menu. All of them run offline on the mock provider. */
export const examples: Record<string, WorkflowInput> = {
  "support-triage": {
    name: "Support ticket triage",
    description: "Classify a ticket, then escalate bugs to engineering and draft a reply for everything else.",
    nodes: [
      { id: "ticket", type: "input", label: "Ticket", position: { x: 0, y: 160 }, data: { name: "ticket", defaultValue: "The export button crashes the app every time I click it. This bug is blocking our team." } },
      {
        id: "classify",
        type: "llm",
        label: "Classify",
        position: { x: 300, y: 160 },
        data: {
          provider: "mock",
          system: "You label customer support tickets. Reply with one word only.",
          prompt: "Pick the best label for this ticket.\nOptions: bug, billing, feature, other\n\nTicket: {{ticket}}",
          effort: "low",
          maxTokens: 16,
        },
      },
      { id: "is_bug", type: "condition", label: "Is it a bug?", position: { x: 600, y: 160 }, data: { value: "{{classify}}", operator: "equals", compareTo: "bug" } },
      { id: "escalate", type: "template", label: "Escalation note", position: { x: 900, y: 40 }, data: { template: "Escalated to engineering.\nLabel: {{classify}}\nReport: {{ticket}}" } },
      {
        id: "reply",
        type: "llm",
        label: "Draft reply",
        position: { x: 900, y: 290 },
        data: { provider: "mock", prompt: "Write a short, friendly reply to this customer.\n\n{{ticket}}", effort: "medium", maxTokens: 400 },
      },
      { id: "out_eng", type: "output", label: "Engineering", position: { x: 1200, y: 40 }, data: { value: "{{escalate}}" } },
      { id: "out_customer", type: "output", label: "Customer reply", position: { x: 1200, y: 290 }, data: { value: "{{reply}}" } },
    ],
    edges: [
      { id: "e1", source: "ticket", target: "classify" },
      { id: "e2", source: "classify", target: "is_bug" },
      { id: "e3", source: "is_bug", target: "escalate", sourceHandle: "true" },
      { id: "e4", source: "is_bug", target: "reply", sourceHandle: "false" },
      { id: "e5", source: "escalate", target: "out_eng" },
      { id: "e6", source: "reply", target: "out_customer" },
    ],
  },

  "summarize-page": {
    name: "Summarize a web page",
    description: "Fetch a public page, then summarize it in two sentences.",
    nodes: [
      { id: "url", type: "input", label: "URL", position: { x: 0, y: 120 }, data: { name: "url", defaultValue: "https://example.com" } },
      { id: "fetch", type: "tool", label: "Fetch page", position: { x: 300, y: 120 }, data: { tool: "http_get", input: "{{url}}" } },
      {
        id: "summary",
        type: "llm",
        label: "Summarize",
        position: { x: 600, y: 120 },
        data: { provider: "mock", prompt: "Summarize this page in two sentences.\n\nTitle: {{fetch.title}}\n\n{{fetch.text}}", effort: "medium", maxTokens: 300 },
      },
      { id: "result", type: "output", label: "Summary", position: { x: 900, y: 120 }, data: { value: "{{fetch.title}}\n\n{{summary}}" } },
    ],
    edges: [
      { id: "e1", source: "url", target: "fetch" },
      { id: "e2", source: "fetch", target: "summary" },
      { id: "e3", source: "summary", target: "result" },
    ],
  },

  "order-total": {
    name: "Order total with tax",
    description: "Two inputs, a calculator tool and a template. No LLM, no network.",
    nodes: [
      { id: "qty", type: "input", label: "Quantity", position: { x: 0, y: 40 }, data: { name: "qty", defaultValue: "3" } },
      { id: "price", type: "input", label: "Unit price", position: { x: 0, y: 220 }, data: { name: "price", defaultValue: "24.50" } },
      { id: "total", type: "tool", label: "Total + 17% tax", position: { x: 320, y: 130 }, data: { tool: "calculator", input: "{{qty}} * {{price}} * 1.17" } },
      { id: "big", type: "condition", label: "Over 50?", position: { x: 620, y: 130 }, data: { value: "{{total}}", operator: "matches", compareTo: "^([5-9]\\d|\\d{3,})" } },
      { id: "msg_big", type: "template", label: "Free shipping", position: { x: 920, y: 30 }, data: { template: "Total {{total}}. Shipping is free." } },
      { id: "msg_small", type: "template", label: "Paid shipping", position: { x: 920, y: 230 }, data: { template: "Total {{total}}. Add 5.00 for shipping." } },
      { id: "out1", type: "output", label: "Free shipping message", position: { x: 1220, y: 30 }, data: { value: "{{msg_big}}" } },
      { id: "out2", type: "output", label: "Paid shipping message", position: { x: 1220, y: 230 }, data: { value: "{{msg_small}}" } },
    ],
    edges: [
      { id: "e1", source: "qty", target: "total" },
      { id: "e2", source: "price", target: "total" },
      { id: "e3", source: "total", target: "big" },
      { id: "e4", source: "big", target: "msg_big", sourceHandle: "true" },
      { id: "e5", source: "big", target: "msg_small", sourceHandle: "false" },
      { id: "e6", source: "msg_big", target: "out1" },
      { id: "e7", source: "msg_small", target: "out2" },
    ],
  },
};
