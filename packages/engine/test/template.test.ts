import { describe, expect, it } from "vitest";
import { references, render } from "../src/template.js";

describe("render", () => {
  const ctx = {
    name: "Ada",
    page: { title: "Docs", items: [{ title: "first" }, { title: "second" }] },
    json: '{"user":{"plan":"pro"}}',
    count: 3,
  };

  it("replaces plain references", () => {
    expect(render("Hi {{name}}, you have {{ count }} tasks", ctx)).toBe("Hi Ada, you have 3 tasks");
  });

  it("reads nested fields and array indexes", () => {
    expect(render("{{page.title}} / {{page.items.1.title}}", ctx)).toBe("Docs / second");
  });

  it("drills into JSON text returned by a previous node", () => {
    expect(render("plan={{json.user.plan}}", ctx)).toBe("plan=pro");
  });

  it("renders objects as JSON and unknown references as empty", () => {
    expect(render("{{page.items.0}}", ctx)).toBe('{\n  "title": "first"\n}');
    expect(render("[{{missing}}]", ctx)).toBe("[]");
  });
});

describe("references", () => {
  it("lists each referenced node id once", () => {
    expect(references("{{a}} {{b.x}} {{a.y}} {{ c }}")).toEqual(["a", "b", "c"]);
  });
});
