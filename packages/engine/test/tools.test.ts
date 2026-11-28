import { describe, expect, it } from "vitest";
import { calculate, htmlToText, httpGet, jsonPick, ToolError } from "../src/tools.js";

describe("calculate", () => {
  it.each([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * 3", 9],
    ["-4 + 10 / 4", -1.5],
    ["2 ^ 3 ^ 2", 512],
    ["10 % 4", 2],
    ["0.1 + 0.2", 0.3],
    ["3 * 24.50 * 1.17", 85.995],
  ])("%s = %d", (expr, expected) => {
    expect(calculate(expr)).toBe(expected);
  });

  it.each(["", "2 +", "(1 + 2", "1 / 0", "alert(1)", "1..2"])("rejects %j", (expr) => {
    expect(() => calculate(expr)).toThrow(ToolError);
  });
});

describe("jsonPick", () => {
  const doc = JSON.stringify({ items: [{ title: "a" }, { title: "b" }], total: 2 });
  it("returns the value at a path", () => {
    expect(jsonPick(doc, "items.1.title")).toBe("b");
    expect(jsonPick(doc, "total")).toBe("2");
  });
  it("fails clearly on bad input", () => {
    expect(() => jsonPick("{not json")).toThrow("input is not valid JSON");
    expect(() => jsonPick(doc, "items.9")).toThrow('nothing at path "items.9"');
  });
});

describe("httpGet", () => {
  const page = "<html><head><title>Hello &amp; welcome</title><style>p{}</style></head><body><p>First.</p><script>x()</script><p>Second.</p></body></html>";
  const fakeFetch = (async () =>
    new Response(page, { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;

  it("returns the title and readable text", async () => {
    const res = await httpGet("https://example.org", { fetchImpl: fakeFetch });
    expect(res.title).toBe("Hello & welcome");
    expect(res.text).toContain("First.");
    expect(res.text).not.toContain("x()");
  });

  it.each(["http://localhost:3000", "http://127.0.0.1/admin", "http://192.168.1.10", "ftp://example.org", "not a url"])(
    "refuses %s",
    async (url) => {
      await expect(httpGet(url, { fetchImpl: fakeFetch })).rejects.toThrow(ToolError);
    },
  );

  it("strips markup and keeps paragraph breaks", () => {
    expect(htmlToText("<h1>Title</h1><p>a&nbsp;b</p>")).toBe("Title\n a b");
  });
});
