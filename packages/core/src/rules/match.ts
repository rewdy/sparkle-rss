import { parseHTML } from "linkedom";
import { AppError } from "../services/errors";
import type { RuleCondition, RuleDefinition, RuleInput } from "./types";

const segmenter = new Intl.Segmenter("en", { granularity: "word" });
export function normalizeText(text: string): string {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase();
}
export function words(text: string): string[] {
  return Array.from(segmenter.segment(normalizeText(text)))
    .filter((s) => s.isWordLike)
    .map((s) => s.segment);
}
function httpUrl(value: string, base?: string): URL | null {
  try {
    const url = new URL(value, base);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}
export interface RuleEntry {
  feedId: string;
  title: string;
  contentHtml: string;
  author: string;
  url: string;
  articleImage: unknown;
}
export function entryFacts(entry: RuleEntry) {
  const { document } = parseHTML(
    `<html><body>${entry.contentHtml}</body></html>`,
  );
  for (const node of document.querySelectorAll(
    "script,style,noscript,template",
  ))
    node.remove();
  let images = false;
  for (const img of document.querySelectorAll("img")) {
    const src = img.getAttribute("src")?.trim();
    if (src && httpUrl(src, entry.url)) images = true;
  }
  for (const node of document.querySelectorAll(
    "p,div,br,hr,li,h1,h2,h3,h4,h5,h6,blockquote,section,article,tr,td,th,pre",
  ))
    node.appendChild(document.createTextNode(" "));
  const body = normalizeText(document.body.textContent ?? "");
  return {
    title: normalizeText(entry.title),
    body,
    wordCount: words(body).length,
    author: normalizeText(entry.author),
    url: httpUrl(entry.url),
    images,
    thumbnail: Boolean(entry.articleImage),
  };
}
export function conditionMatches(
  c: RuleCondition,
  f: ReturnType<typeof entryFacts>,
): boolean {
  if (c.field === "images" || c.field === "thumbnail")
    return c.operator === "has" ? f[c.field] : !f[c.field];
  if (c.field === "wordCount")
    return c.operator === "less"
      ? f.wordCount < c.value
      : c.operator === "greater"
        ? f.wordCount > c.value
        : f.wordCount >= c.value && f.wordCount <= (c.upper ?? c.value);
  if (c.field === "title" || c.field === "body") {
    const text = f[c.field];
    const tokens = new Set(words(text));
    const terms = words(c.value);
    const match =
      c.match === "phrase"
        ? text.includes(normalizeText(c.value))
        : c.match === "all"
          ? terms.every((w) => tokens.has(w))
          : terms.some((w) => tokens.has(w));
    return c.operator === "contains" ? match : !match;
  }
  if (c.field === "author") {
    const v = normalizeText(c.value);
    return c.operator === "missing"
      ? !f.author
      : c.operator === "is"
        ? f.author === v
        : c.operator === "is-not"
          ? f.author !== v
          : f.author.includes(v);
  }
  if (c.field === "url") {
    if (!f.url) return false;
    const v = normalizeText(c.value);
    const match = c.operator.startsWith("domain-")
      ? f.url.hostname.toLowerCase() === v
      : f.url.href.toLowerCase().includes(v);
    return c.operator === "domain-is-not" || c.operator === "not-contains"
      ? !match
      : match;
  }
  return false;
}
export function ruleMatches(
  def: RuleDefinition,
  entry: RuleEntry,
  folderId: string | null,
  facts = entryFacts(entry),
): boolean {
  const scope = def.scope;
  if (
    scope.type !== "all" &&
    !scope.ids.includes(
      scope.type === "feeds" ? entry.feedId : (folderId ?? ""),
    )
  )
    return false;
  return def.mode === "all"
    ? def.conditions.every((c) => conditionMatches(c, facts))
    : def.conditions.some((c) => conditionMatches(c, facts));
}

/** Parse untrusted JSON in core as well as at HTTP entry points. */
export function parseRule(input: unknown): RuleInput {
  const fail = (): never => {
    throw new AppError(
      400,
      "Invalid rule: check name, scope, conditions, and operands.",
    );
  };
  if (!input || typeof input !== "object") return fail();
  const r = input as Record<string, unknown>;
  if (
    typeof r.name !== "string" ||
    !r.name.trim() ||
    r.name.trim().length > 100 ||
    typeof r.enabled !== "boolean"
  )
    return fail();
  if (!r.definition || typeof r.definition !== "object") return fail();
  const d = r.definition as Record<string, unknown>;
  if (
    d.version !== 1 ||
    !["all", "any"].includes(String(d.mode)) ||
    !d.scope ||
    typeof d.scope !== "object" ||
    !Array.isArray(d.conditions) ||
    !d.conditions.length ||
    d.conditions.length > 20
  )
    return fail();
  const scope = d.scope as Record<string, unknown>;
  if (!["all", "feeds", "folders"].includes(String(scope.type))) return fail();
  if (
    scope.type !== "all" &&
    (!Array.isArray(scope.ids) ||
      !scope.ids.length ||
      scope.ids.length > 100 ||
      !scope.ids.every(
        (id) =>
          typeof id === "string" &&
          /^[1-9]\d*$/.test(id) &&
          Number.isSafeInteger(Number(id)),
      ))
  )
    return fail();
  for (const raw of d.conditions) {
    if (!raw || typeof raw !== "object") return fail();
    const c = raw as Record<string, unknown>;
    if (c.field === "images" || c.field === "thumbnail") {
      if (!["has", "has-none"].includes(String(c.operator))) return fail();
      continue;
    }
    if (c.field === "wordCount") {
      if (
        !["less", "greater", "between"].includes(String(c.operator)) ||
        !Number.isSafeInteger(c.value) ||
        Number(c.value) < 0 ||
        (c.operator === "between" &&
          (!Number.isSafeInteger(c.upper) || Number(c.upper) < Number(c.value)))
      )
        return fail();
      continue;
    }
    if (typeof c.value !== "string" || c.value.length > 500) return fail();
    if (c.field === "author" && c.operator === "missing") continue;
    if (!c.value.trim()) return fail();
    if (c.field === "title" || c.field === "body") {
      if (
        !["contains", "not-contains"].includes(String(c.operator)) ||
        !["any", "all", "phrase"].includes(String(c.match)) ||
        (c.match !== "phrase" &&
          (!words(c.value).length || words(c.value).length > 50))
      )
        return fail();
    } else if (c.field === "author") {
      if (!["is", "is-not", "contains"].includes(String(c.operator)))
        return fail();
    } else if (c.field === "url") {
      if (
        !["domain-is", "domain-is-not", "contains", "not-contains"].includes(
          String(c.operator),
        )
      )
        return fail();
      if (String(c.operator).startsWith("domain-")) {
        const value = c.value.trim().toLowerCase();
        const parsed = httpUrl(`https://${value}`);
        if (
          !parsed ||
          parsed.hostname !== value ||
          parsed.port ||
          parsed.pathname !== "/" ||
          parsed.search ||
          parsed.hash ||
          parsed.username
        )
          return fail();
      }
    } else return fail();
  }
  return {
    name: r.name.trim(),
    enabled: r.enabled,
    definition: structuredClone(d) as unknown as RuleDefinition,
  };
}
