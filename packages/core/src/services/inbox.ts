import { randomUUID } from "node:crypto";
import * as schema from "@sparkle/db";
import { and, eq, inArray, lte } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { encodeCursor } from "../greader/cursor";
import { entryFacts, parseRule, ruleMatches } from "../rules/match";
import type { RuleDefinition, RuleDto } from "../rules/types";
import {
  createEntriesService,
  type EntryDto,
  type ListEntriesQuery,
} from "./entries";
import { AppError } from "./errors";

export function createInboxService({
  db,
}: {
  db: NodePgDatabase<typeof schema>;
}) {
  const entries = createEntriesService({ db });
  async function targets(userId: string) {
    const [subs, folders] = await Promise.all([
      db
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.userId, userId)),
      db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId)),
    ]);
    return {
      feeds: new Map(
        subs.map((s) => [
          String(s.feedId),
          s.categoryId === null ? null : String(s.categoryId),
        ]),
      ),
      folders: new Set(folders.map((f) => String(f.id))),
    };
  }
  async function listRules(userId: string): Promise<RuleDto[]> {
    const [rows, scope] = await Promise.all([
      db
        .select()
        .from(schema.inboxRules)
        .where(eq(schema.inboxRules.userId, userId)),
      targets(userId),
    ]);
    return rows.map((row) => {
      const definition = row.definition as RuleDefinition;
      const selected = definition.scope;
      return {
        id: row.id,
        name: row.name,
        enabled: row.enabled,
        definition,
        unavailableTargets:
          selected.type === "all"
            ? []
            : selected.ids.filter((id) =>
                selected.type === "feeds"
                  ? !scope.feeds.has(id)
                  : !scope.folders.has(id),
              ),
      };
    });
  }
  async function checked(
    userId: string,
    input: unknown,
    previous?: RuleDefinition,
  ) {
    const value = parseRule(input);
    const available = await targets(userId);
    const scope = value.definition.scope;
    if (
      scope.type !== "all" &&
      scope.ids.some((id) => {
        if (
          previous?.scope.type === scope.type &&
          previous.scope.ids.includes(id)
        )
          return false;
        return scope.type === "feeds"
          ? !available.feeds.has(id)
          : !available.folders.has(id);
      })
    )
      throw new AppError(
        400,
        "Select available feeds or folders before saving.",
      );
    return value;
  }
  async function snapshot(userId: string) {
    const [rules, scope] = await Promise.all([
      listRules(userId),
      targets(userId),
    ]);
    return { rules: rules.filter((r) => r.enabled), scope };
  }
  function excluded(
    entry: EntryDto,
    state: Awaited<ReturnType<typeof snapshot>>,
  ) {
    if (!state.rules.length) return false;
    const facts = entryFacts(entry);
    return state.rules.some((r) =>
      ruleMatches(
        r.definition,
        entry,
        state.scope.feeds.get(entry.feedId) ?? null,
        facts,
      ),
    );
  }
  async function* scan(
    userId: string,
    query: Omit<ListEntriesQuery, "stream"> = {},
  ) {
    let cursor = query.cursor;
    do {
      const page = await entries.list(userId, {
        ...query,
        stream: { type: "all" },
        limit: 200,
        cursor,
      });
      for (const item of page.items) yield item;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  return {
    listRules,
    async saveRule(userId: string, input: unknown, id?: string) {
      const previous = id
        ? (await listRules(userId)).find((r) => r.id === id)
        : undefined;
      if (id && !previous) throw new AppError(404, "Rule not found");
      const value = await checked(userId, input, previous?.definition);
      if (!id && (await listRules(userId)).length >= 100)
        throw new AppError(400, "Maximum of 100 rules reached.");
      const ruleId = id ?? randomUUID();
      if (id) {
        const rows = await db
          .update(schema.inboxRules)
          .set({ ...value, updatedAt: new Date() })
          .where(
            and(
              eq(schema.inboxRules.userId, userId),
              eq(schema.inboxRules.id, id),
            ),
          )
          .returning();
        if (!rows.length) throw new AppError(404, "Rule not found");
      } else
        await db
          .insert(schema.inboxRules)
          .values({ id: ruleId, userId, ...value });
      return { ...value, id: ruleId, unavailableTargets: [] } satisfies RuleDto;
    },
    async deleteRule(userId: string, id: string) {
      const removed = await db
        .delete(schema.inboxRules)
        .where(
          and(
            eq(schema.inboxRules.userId, userId),
            eq(schema.inboxRules.id, id),
          ),
        )
        .returning();
      if (!removed.length) throw new AppError(404, "Rule not found");
    },
    async preview(userId: string, input: unknown) {
      const rule = parseRule(input);
      const scope = await targets(userId);
      let total = 0;
      const items: Array<Pick<EntryDto, "id" | "title" | "feedId">> = [];
      for await (const entry of scan(userId)) {
        if (
          !scope.feeds.has(entry.feedId) ||
          !ruleMatches(
            rule.definition,
            entry,
            scope.feeds.get(entry.feedId) ?? null,
          )
        )
          continue;
        total++;
        if (items.length < 20)
          items.push({
            id: entry.id,
            title: entry.title,
            feedId: entry.feedId,
          });
      }
      return { total, items };
    },
    async list(userId: string, query: Omit<ListEntriesQuery, "stream">) {
      const state = await snapshot(userId);
      if (!state.rules.length)
        return entries.list(userId, { ...query, stream: { type: "all" } });
      const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
      const items: EntryDto[] = [];
      let hasMore = false;
      for await (const entry of scan(userId, query)) {
        if (!state.scope.feeds.has(entry.feedId) || excluded(entry, state))
          continue;
        if (items.length === limit) {
          hasMore = true;
          break;
        }
        items.push(entry);
      }
      const last = items.at(-1);
      return {
        items,
        nextCursor:
          hasMore && last
            ? encodeCursor({
                sortKey: "published",
                direction: query.order ?? "desc",
                primaryAtMs: last.publishedAtMs,
                entryId: last.id,
              })
            : null,
      };
    },
    async unreadCount(userId: string) {
      const state = await snapshot(userId);
      let unread = 0;
      for await (const entry of scan(userId, { unreadOnly: true }))
        if (state.scope.feeds.has(entry.feedId) && !excluded(entry, state))
          unread++;
      return { unread };
    },
    async markAllRead(userId: string, olderThan: Date) {
      const state = await snapshot(userId);
      let updated = 0;
      const ids: number[] = [];
      // Each batch is scoped and idempotent; a failed request can be retried.
      const flush = async () => {
        if (!ids.length) return;
        const rows = await db
          .update(schema.userEntries)
          .set({ isRead: true, readAt: new Date() })
          .where(
            and(
              eq(schema.userEntries.userId, userId),
              eq(schema.userEntries.isRead, false),
              lte(schema.userEntries.publishedAt, olderThan),
              inArray(schema.userEntries.id, ids),
            ),
          )
          .returning({ id: schema.userEntries.id });
        updated += rows.length;
        ids.length = 0;
      };
      const capturedAt = new Date();
      for await (const entry of scan(userId, {
        unreadOnly: true,
        crawledBefore: capturedAt,
      })) {
        if (
          entry.publishedAtMs <= olderThan.getTime() &&
          state.scope.feeds.has(entry.feedId) &&
          !excluded(entry, state)
        )
          ids.push(Number(entry.id));
        if (ids.length >= 200) await flush();
      }
      await flush();
      return updated;
    },
  };
}
