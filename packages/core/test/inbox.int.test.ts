import { randomUUID } from "node:crypto";
import * as schema from "@sparkle/db";
import { createLocalPool } from "@sparkle/db";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInboxService, guidHash, type RuleInput } from "../src/index";

const databaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)("Inbox service integration", () => {
  const pool = createLocalPool({
    connectionString:
      databaseUrl ?? "postgres://postgres:postgres@localhost:5432/sparkle_test",
  });
  let queries = 0;
  let failUpdateAfter: number | null = null;
  const db = drizzle(pool, {
    schema,
    logger: {
      logQuery(query) {
        queries++;
        if (
          query.startsWith('update "user_entries"') &&
          failUpdateAfter !== null
        ) {
          if (failUpdateAfter-- === 0) {
            failUpdateAfter = null;
            throw new Error("Injected batch failure");
          }
        }
      },
    },
  });
  const inbox = createInboxService({ db });
  const owner = randomUUID();
  const other = randomUUID();
  let feedId: number;
  let folderId: number;
  const short: RuleInput = {
    name: "Short posts",
    enabled: true,
    definition: {
      version: 1,
      scope: { type: "all" },
      mode: "all",
      conditions: [{ field: "wordCount", operator: "less", value: 200 }],
    },
  };
  async function seed(
    title: string,
    options: Partial<typeof schema.userEntries.$inferInsert> = {},
  ) {
    const guid = randomUUID();
    const [row] = await db
      .insert(schema.userEntries)
      .values({
        userId: owner,
        feedId,
        guid,
        guidHash: guidHash(guid),
        title,
        publishedAt: new Date("2026-01-01"),
        url: "https://example.com/post",
        contentHtml: "word ".repeat(250),
        ...options,
      })
      .returning();
    if (!row) throw new Error("seed missing");
    return row;
  }
  beforeAll(async () => {
    await db.execute(
      sql`DROP TABLE IF EXISTS inbox_rules, read_later_items, user_media, media_objects, user_entries, subscriptions, feeds, categories, api_tokens, user_settings, users CASCADE`,
    );
    await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    const migrationsFolder = new URL("../../db/drizzle", import.meta.url)
      .pathname;
    await migrate(db, { migrationsFolder });
    // A second run exercises migration idempotence on an existing database.
    await migrate(db, { migrationsFolder });
    await db.insert(schema.users).values([
      { id: owner, cognitoSub: owner, username: owner },
      { id: other, cognitoSub: other, username: other },
    ]);
    const [feed] = await db
      .insert(schema.feeds)
      .values({ url: "https://example.com/feed", title: "Example" })
      .returning();
    const [folder] = await db
      .insert(schema.categories)
      .values({ userId: owner, name: "Tech" })
      .returning();
    if (!feed || !folder) throw new Error("setup missing");
    feedId = feed.id;
    folderId = folder.id;
    await db.insert(schema.subscriptions).values([
      { userId: owner, feedId },
      { userId: other, feedId },
    ]);
  });
  afterAll(() => pool.end());
  it("validates ownership, rejects invalid saves, and previews without writing", async () => {
    const a = await seed("Short", {
      contentHtml: "tiny",
      fullContentHtml: "long ".repeat(1000),
    });
    await seed("Long");
    await seed("Foreign", { userId: other, contentHtml: "tiny" });
    const preview = await inbox.preview(owner, short);
    expect(preview.total).toBe(1);
    expect(preview.items[0]?.id).toBe(String(a.id));
    expect(await inbox.listRules(owner)).toEqual([]);
    const rule = await inbox.saveRule(owner, short);
    expect(await inbox.listRules(other)).toEqual([]);
    await expect(inbox.saveRule(other, short, rule.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(inbox.deleteRule(other, rule.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      inbox.saveRule(owner, {
        ...short,
        definition: {
          ...short.definition,
          scope: { type: "folders", ids: ["99999"] },
        },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      inbox.saveRule(owner, { ...short, name: "" }, rule.id),
    ).rejects.toMatchObject({ status: 400 });
    expect((await inbox.listRules(owner))[0]?.name).toBe(short.name);
    expect((await inbox.list(owner, {})).items.map((e) => e.title)).toEqual([
      "Long",
    ]);
    await inbox.saveRule(owner, { ...short, enabled: false }, rule.id);
    expect((await inbox.list(owner, {})).items).toHaveLength(2);
    await inbox.deleteRule(owner, rule.id);
  });
  it("tracks current folder scope and never broadens a deleted target", async () => {
    const scoped: RuleInput = {
      ...short,
      definition: {
        ...short.definition,
        scope: { type: "folders", ids: [String(folderId)] },
      },
    };
    const rule = await inbox.saveRule(owner, scoped);
    expect((await inbox.list(owner, {})).items).toHaveLength(2);
    await db
      .update(schema.subscriptions)
      .set({ categoryId: folderId })
      .where(eq(schema.subscriptions.userId, owner));
    expect((await inbox.list(owner, {})).items).toHaveLength(1);
    await db
      .update(schema.subscriptions)
      .set({ categoryId: null })
      .where(eq(schema.subscriptions.userId, owner));
    await db
      .delete(schema.categories)
      .where(eq(schema.categories.id, folderId));
    expect((await inbox.listRules(owner))[0]?.unavailableTargets).toEqual([
      String(folderId),
    ]);
    expect((await inbox.list(owner, {})).items).toHaveLength(2);
    await inbox.deleteRule(owner, rule.id);
  });
  it("fills visible pages across excluded batches and preserves tied cursor entries in either direction", async () => {
    await db
      .delete(schema.userEntries)
      .where(eq(schema.userEntries.userId, owner));
    await seed("first");
    for (let i = 0; i < 205; i++)
      await seed(`excluded ${i}`, { contentHtml: "tiny" });
    await seed("second");
    await seed("third");
    const rule = await inbox.saveRule(owner, short);
    for (const order of ["asc", "desc"] as const) {
      const titles: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await inbox.list(owner, { order, limit: 1, cursor });
        titles.push(...page.items.map((e) => e.title));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(titles).toEqual(
        order === "asc"
          ? ["first", "second", "third"]
          : ["third", "second", "first"],
      );
    }
    await expect(
      inbox.list(owner, { cursor: "invalid" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await inbox.unreadCount(owner)).toEqual({ unread: 3 });
    expect((await inbox.preview(owner, short)).total).toBe(205);
    await inbox.deleteRule(owner, rule.id);
  });
  it("keeps image and thumbnail conditions independent", async () => {
    const inline = await seed("inline", {
      contentHtml: '<img src="/small.jpg">',
    });
    const splash = await seed("splash", { contentHtml: "none" });
    const [object] = await db
      .insert(schema.mediaObjects)
      .values({
        id: randomUUID(),
        objectKey: randomUUID(),
        sha256: randomUUID(),
        mimeType: "image/png",
        byteSize: 100,
        width: 300,
        height: 300,
        sourceUrl: "https://example.com/img",
      })
      .returning();
    if (!object) throw new Error("media missing");
    await db.insert(schema.userMedia).values({
      id: randomUUID(),
      userId: owner,
      mediaObjectId: object.id,
      entryId: splash.id,
      kind: "article_splash",
    });
    expect(
      (
        await inbox.preview(owner, {
          ...short,
          definition: {
            ...short.definition,
            conditions: [{ field: "images", operator: "has" }],
          },
        })
      ).items.map((e) => e.id),
    ).toEqual([String(inline.id)]);
    expect(
      (
        await inbox.preview(owner, {
          ...short,
          definition: {
            ...short.definition,
            conditions: [{ field: "thumbnail", operator: "has" }],
          },
        })
      ).items.map((e) => e.id),
    ).toEqual([String(splash.id)]);
  });
  it("marks only included unread articles within bounds and supports idempotent retry", async () => {
    const future = await seed("future", {
      publishedAt: new Date("2027-01-01"),
    });
    const rule = await inbox.saveRule(owner, short);
    expect(await inbox.markAllRead(owner, new Date("2026-12-01"))).toBe(3);
    expect(await inbox.markAllRead(owner, new Date("2026-12-01"))).toBe(0);
    const rows = await db
      .select()
      .from(schema.userEntries)
      .where(
        and(
          eq(schema.userEntries.userId, owner),
          eq(schema.userEntries.isRead, false),
        ),
      );
    expect(rows.some((e) => e.id === future.id)).toBe(true);
    expect(rows.filter((e) => e.title.startsWith("excluded"))).toHaveLength(
      205,
    );
    expect(
      (
        await db
          .select()
          .from(schema.userEntries)
          .where(eq(schema.userEntries.userId, other))
      )[0]?.isRead,
    ).toBe(false);
    await inbox.deleteRule(owner, rule.id);
  });
  it("measures retained-account and mostly-excluded scans without per-entry DB queries", async () => {
    await db
      .delete(schema.userEntries)
      .where(eq(schema.userEntries.userId, owner));
    const values = Array.from({ length: 3000 }, (_, i) => ({
      userId: owner,
      feedId,
      guid: `perf-${i}`,
      guidHash: guidHash(`perf-${i}`),
      title: `Post ${i}`,
      contentHtml: i % 100 === 0 ? "word ".repeat(250) : "tiny",
      publishedAt: new Date("2026-01-01"),
    }));
    for (let i = 0; i < values.length; i += 200)
      await db.insert(schema.userEntries).values(values.slice(i, i + 200));
    for (const filtered of [false, true]) {
      const rule = filtered ? await inbox.saveRule(owner, short) : null;
      const timing: Record<string, { ms: number; queries: number }> = {};
      const measure = async (name: string, action: () => Promise<unknown>) => {
        const started = performance.now();
        queries = 0;
        await action();
        timing[name] = { ms: Math.round(performance.now() - started), queries };
      };
      await db
        .update(schema.userEntries)
        .set({ isRead: false })
        .where(eq(schema.userEntries.userId, owner));
      await measure("list", () => inbox.list(owner, { limit: 50 }));
      await measure("preview", async () =>
        expect((await inbox.preview(owner, short)).total).toBe(2970),
      );
      await measure("count", async () =>
        expect((await inbox.unreadCount(owner)).unread).toBe(
          filtered ? 30 : 3000,
        ),
      );
      await measure("markRead", async () =>
        expect(await inbox.markAllRead(owner, new Date())).toBe(
          filtered ? 30 : 3000,
        ),
      );
      console.info("Inbox scan benchmark", {
        entries: 3000,
        enabledRules: filtered ? 1 : 0,
        timing,
      });
      for (const value of Object.values(timing)) {
        expect(value.ms).toBeLessThan(15000);
        expect(value.queries).toBeLessThan(80);
      }
      if (rule) await inbox.deleteRule(owner, rule.id);
    }
  }, 60000);
  it("retries partially completed bulk reads without touching excluded or newly arrived rows", async () => {
    await db
      .delete(schema.userEntries)
      .where(eq(schema.userEntries.userId, owner));
    const values = Array.from({ length: 401 }, (_, i) => ({
      userId: owner,
      feedId,
      guid: `retry-${i}`,
      guidHash: guidHash(`retry-${i}`),
      title: `Retry ${i}`,
      contentHtml: "word ".repeat(250),
      publishedAt: new Date("2026-01-01"),
    }));
    for (let i = 0; i < values.length; i += 200)
      await db.insert(schema.userEntries).values(values.slice(i, i + 200));
    const hidden = await seed("excluded retry", { contentHtml: "tiny" });
    const arrived = await seed("arrived after snapshot", {
      crawledAt: new Date("2099-01-01"),
    });
    const rule = await inbox.saveRule(owner, short);
    failUpdateAfter = 1;
    await expect(inbox.markAllRead(owner, new Date())).rejects.toThrow();
    const read = await db
      .select()
      .from(schema.userEntries)
      .where(
        and(
          eq(schema.userEntries.userId, owner),
          eq(schema.userEntries.isRead, true),
        ),
      );
    expect(read).toHaveLength(200);
    expect(await inbox.markAllRead(owner, new Date())).toBe(201);
    const unread = await db
      .select()
      .from(schema.userEntries)
      .where(
        and(
          eq(schema.userEntries.userId, owner),
          eq(schema.userEntries.isRead, false),
        ),
      );
    expect(unread.map((e) => e.id).sort()).toEqual(
      [hidden.id, arrived.id].sort(),
    );
    await inbox.deleteRule(owner, rule.id);
  });
});
