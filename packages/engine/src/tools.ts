import { lookup, stringify } from "./template.js";

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

/* ------------------------------------------------------------------ */
/* calculator: a small recursive-descent parser. No eval, no Function. */
/* ------------------------------------------------------------------ */

type Token = { kind: "num"; value: number } | { kind: "op"; value: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]!)) j++;
      const text = src.slice(i, j);
      const value = Number(text);
      if (!Number.isFinite(value) || (text.match(/\./g)?.length ?? 0) > 1) throw new ToolError(`bad number "${text}"`);
      tokens.push({ kind: "num", value });
      i = j;
    } else if ("+-*/%^()".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i++;
    } else {
      throw new ToolError(`unexpected character "${ch}" in expression`);
    }
  }
  return tokens;
}

export function calculate(expression: string): number {
  const tokens = tokenize(expression);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = (op: string) => {
    const t = tokens[pos];
    if (t?.kind === "op" && t.value === op) {
      pos++;
      return true;
    }
    return false;
  };

  // expr := term (("+" | "-") term)*
  const expr = (): number => {
    let left = term();
    for (;;) {
      if (take("+")) left += term();
      else if (take("-")) left -= term();
      else return left;
    }
  };
  // term := power (("*" | "/" | "%") power)*
  const term = (): number => {
    let left = power();
    for (;;) {
      if (take("*")) left *= power();
      else if (take("/")) {
        const right = power();
        if (right === 0) throw new ToolError("division by zero");
        left /= right;
      } else if (take("%")) left %= power();
      else return left;
    }
  };
  // power := unary ("^" power)?   (right associative)
  const power = (): number => {
    const base = unary();
    return take("^") ? base ** power() : base;
  };
  // unary := ("-" | "+") unary | primary
  const unary = (): number => {
    if (take("-")) return -unary();
    if (take("+")) return unary();
    return primary();
  };
  const primary = (): number => {
    const t = peek();
    if (t?.kind === "num") {
      pos++;
      return t.value;
    }
    if (take("(")) {
      const v = expr();
      if (!take(")")) throw new ToolError("missing closing parenthesis");
      return v;
    }
    throw new ToolError(t ? `unexpected "${t.value}"` : "expression ended early");
  };

  if (!tokens.length) throw new ToolError("empty expression");
  const result = expr();
  if (pos !== tokens.length) throw new ToolError(`unexpected "${String(tokens[pos]!.value)}"`);
  // Round away floating point noise like 0.1 + 0.2 = 0.30000000000000004.
  return Math.round(result * 1e10) / 1e10;
}

/* ------------------------------------------------------------------ */
/* http_get: fetch a public page and return readable text.             */
/* ------------------------------------------------------------------ */

const PRIVATE_HOST = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i;
export const MAX_TEXT = 12_000;

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

export async function httpGet(
  rawUrl: string,
  { signal, fetchImpl = fetch }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<{ url: string; status: number; title: string; text: string; truncated: boolean }> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new ToolError(`not a valid URL: "${rawUrl}"`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ToolError("only http and https URLs are allowed");
  // The server runs this tool, so refuse obvious internal addresses.
  if (PRIVATE_HOST.test(url.hostname)) throw new ToolError(`refusing to fetch a private address (${url.hostname})`);

  const res = await fetchImpl(url, { signal, redirect: "follow", headers: { "user-agent": "AgentFlow/0.1 (+https://github.com)" } });
  if (!res.ok) throw new ToolError(`GET ${url.href} returned ${res.status}`);
  const body = await res.text();
  const isHtml = (res.headers.get("content-type") ?? "").includes("html") || /<html/i.test(body.slice(0, 500));
  const title = isHtml ? htmlToText(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "") : "";
  const text = isHtml ? htmlToText(body) : body.trim();
  return { url: url.href, status: res.status, title, text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT };
}

/* ------------------------------------------------------------------ */
/* json_pick: read one value out of a JSON document.                   */
/* ------------------------------------------------------------------ */

export function jsonPick(json: string, path = ""): string {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch {
    throw new ToolError("input is not valid JSON");
  }
  const keys = path.split(".").filter(Boolean);
  const value = keys.length ? lookup(doc, keys) : doc;
  if (value === undefined) throw new ToolError(`nothing at path "${path}"`);
  return stringify(value);
}
