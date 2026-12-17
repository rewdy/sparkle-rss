import { describe, expect, it } from "vitest";
import {
  conditionMatches,
  entryFacts,
  parseRule,
  ruleMatches,
  words,
} from "../src/rules/match";
import type { RuleCondition, RuleDefinition } from "../src/rules/types";

const entry = {
  feedId: "1",
  title: "Cat café news",
  contentHtml:
    "<p>Ada &amp; Grace</p><p>write posts.</p><script>secret</script>",
  author: " Ada ",
  url: "https://example.com/deals/item",
  articleImage: null,
};
const definition = (
  conditions: RuleCondition[],
  mode: "all" | "any" = "all",
): RuleDefinition => ({ version: 1, scope: { type: "all" }, mode, conditions });
describe("Inbox original-feed predicates", () => {
  it("normalizes readable HTML, entities, blocks, case and Unicode", () => {
    const facts = entryFacts(entry);
    expect(facts.body).toBe("ada & grace write posts.");
    expect(facts.wordCount).toBe(4);
    expect(words("cafe\u0301 don't 中文")).toEqual(["café", "don't", "中文"]);
    expect(
      conditionMatches(
        {
          field: "body",
          operator: "contains",
          match: "phrase",
          value: "GRACE write",
        },
        facts,
      ),
    ).toBe(true);
    expect(
      conditionMatches(
        { field: "body", operator: "contains", match: "any", value: "secret" },
        facts,
      ),
    ).toBe(false);
  });
  it.each([
    ["contains", "any", "catalog dog", false],
    ["contains", "any", "cat dog", true],
    ["contains", "all", "cat dog", false],
    ["contains", "all", "CAT café", true],
    ["not-contains", "all", "cat dog", true],
    ["not-contains", "any", "cat dog", false],
    ["contains", "phrase", "cat café", true],
    ["not-contains", "phrase", "cat café", false],
  ] as const)("matches title %s/%s/%s", (operator, match, value, expected) => {
    expect(
      conditionMatches(
        { field: "title", operator, match, value },
        entryFacts(entry),
      ),
    ).toBe(expected);
  });
  it("pins strict/inclusive numeric boundaries and empty content", () => {
    const f = entryFacts({ ...entry, contentHtml: "word ".repeat(200) });
    expect(
      conditionMatches({ field: "wordCount", operator: "less", value: 200 }, f),
    ).toBe(false);
    expect(
      conditionMatches(
        { field: "wordCount", operator: "greater", value: 200 },
        f,
      ),
    ).toBe(false);
    expect(
      conditionMatches(
        { field: "wordCount", operator: "between", value: 200, upper: 300 },
        f,
      ),
    ).toBe(true);
    expect(entryFacts({ ...entry, contentHtml: "" }).wordCount).toBe(0);
  });
  it("matches author operators including absent authors", () => {
    const f = entryFacts(entry);
    for (const [operator, value, expected] of [
      ["is", "ADA", true],
      ["is-not", "Ada", false],
      ["contains", "da", true],
      ["missing", "", false],
    ] as const)
      expect(conditionMatches({ field: "author", operator, value }, f)).toBe(
        expected,
      );
    expect(
      conditionMatches(
        { field: "author", operator: "missing", value: "" },
        entryFacts({ ...entry, author: " " }),
      ),
    ).toBe(true);
  });
  it("matches exact domains and literal URLs; invalid URLs never match negative conditions", () => {
    const f = entryFacts(entry);
    expect(
      conditionMatches(
        { field: "url", operator: "domain-is", value: "example.com" },
        f,
      ),
    ).toBe(true);
    expect(
      conditionMatches(
        { field: "url", operator: "domain-is-not", value: "sub.example.com" },
        f,
      ),
    ).toBe(true);
    expect(
      conditionMatches(
        { field: "url", operator: "contains", value: "/DEALS/" },
        f,
      ),
    ).toBe(true);
    expect(
      conditionMatches(
        { field: "url", operator: "not-contains", value: "/news/" },
        f,
      ),
    ).toBe(true);
    expect(
      conditionMatches(
        { field: "url", operator: "not-contains", value: "x" },
        entryFacts({ ...entry, url: "broken" }),
      ),
    ).toBe(false);
  });
  it("distinguishes inline images from stored splashes without fetching", () => {
    const f = entryFacts({
      ...entry,
      contentHtml: '<img src="/tiny.png"><img src="javascript:bad">',
    });
    expect(f.images).toBe(true);
    expect(f.thumbnail).toBe(false);
    expect(conditionMatches({ field: "images", operator: "has" }, f)).toBe(
      true,
    );
    expect(
      conditionMatches({ field: "thumbnail", operator: "has-none" }, f),
    ).toBe(true);
    const splashOnly = entryFacts({ ...entry, articleImage: { id: "splash" } });
    expect(splashOnly.images).toBe(false);
    expect(splashOnly.thumbnail).toBe(true);
  });
  it("requires scope before composing conditions", () => {
    const conditions: RuleCondition[] = [
      { field: "images", operator: "has" },
      { field: "thumbnail", operator: "has-none" },
    ];
    expect(ruleMatches(definition(conditions), entry, null)).toBe(false);
    expect(ruleMatches(definition(conditions, "any"), entry, null)).toBe(true);
    expect(
      ruleMatches(
        {
          ...definition(conditions, "any"),
          scope: { type: "feeds", ids: ["2"] },
        },
        entry,
        null,
      ),
    ).toBe(false);
    expect(
      ruleMatches(
        {
          ...definition(conditions, "any"),
          scope: { type: "folders", ids: ["3"] },
        },
        entry,
        "3",
      ),
    ).toBe(true);
  });
  it("rejects malformed and unbounded definitions", () => {
    const valid = {
      name: " Trim ",
      enabled: true,
      definition: definition([
        { field: "wordCount", operator: "less", value: 200 },
      ]),
    };
    expect(parseRule(valid).name).toBe("Trim");
    for (const bad of [
      null,
      {},
      { ...valid, name: " " },
      { ...valid, definition: definition([]) },
      {
        ...valid,
        definition: definition([
          { field: "wordCount", operator: "between", value: 5, upper: 2 },
        ]),
      },
      {
        ...valid,
        definition: definition([
          { field: "url", operator: "domain-is", value: "example.com/path" },
        ]),
      },
      {
        ...valid,
        definition: { ...valid.definition, scope: { type: "feeds", ids: [] } },
      },
    ])
      expect(() => parseRule(bad)).toThrow("Invalid rule");
  });
});
