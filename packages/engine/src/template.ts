/**
 * Tiny template language used in prompts, tool inputs and outputs.
 *
 *   {{ticket}}            value of node "ticket" (or an input named "ticket")
 *   {{fetch.title}}       field "title" of that node's output
 *   {{search.items.0}}    array index inside the output
 *
 * Objects are rendered as JSON. Unknown references render as an empty string;
 * graph validation reports them before a run starts.
 */
const REF = /\{\{\s*([a-zA-Z][a-zA-Z0-9_-]*)((?:\.[a-zA-Z0-9_-]+)*)\s*\}\}/g;

export function references(template: string): string[] {
  const ids = new Set<string>();
  for (const match of template.matchAll(REF)) ids.add(match[1]!);
  return [...ids];
}

export function lookup(value: unknown, path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (typeof current === "string") {
      // Outputs of LLM and tool nodes are often JSON text: allow drilling into them.
      try {
        current = JSON.parse(current);
      } catch {
        return undefined;
      }
    }
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function stringify(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

export function render(template: string, context: Record<string, unknown>): string {
  return template.replace(REF, (_all, id: string, dotted: string) => {
    if (!(id in context)) return "";
    const path = dotted ? dotted.slice(1).split(".") : [];
    return stringify(path.length ? lookup(context[id], path) : context[id]);
  });
}
