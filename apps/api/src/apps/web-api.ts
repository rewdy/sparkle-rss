import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  AppError,
  type EntryDto,
  type SavedImageDto,
  type StreamSelector,
} from "@sparkle/core";
import { Hono } from "hono";
import { z } from "zod";
import { createS3Client } from "../s3";
import { getServices, type Services } from "../services";

type Env = { Variables: { cognitoSub: string; username?: string } };

const MEDIA_URL_EXPIRES_SECONDS = 300;

/**
 * Minimal shape needed to attach a signed URL. Entry payloads and saved
 * read-later items both qualify, so the presigning lives in one place.
 */
type MediaDecorable = { articleImage: EntryDto["articleImage"] };

async function withSignedMediaUrls<T extends MediaDecorable>(
  s: Services,
  userId: string,
  entries: T[],
  bucket: string,
): Promise<T[]> {
  const mediaIds = [
    ...new Set(
      entries.flatMap((entry) =>
        entry.articleImage ? [entry.articleImage.id] : [],
      ),
    ),
  ];
  if (mediaIds.length === 0) return entries;

  const mediaRows = await s.media.getManyForUser(userId, mediaIds);
  const uniqueMediaRows = [
    ...new Map(mediaRows.map((media) => [media.id, media])).values(),
  ];
  const byId = new Map(uniqueMediaRows.map((media) => [media.id, media]));
  const urlExpiresAtMs = Date.now() + MEDIA_URL_EXPIRES_SECONDS * 1000;
  const s3 = createS3Client();
  const urlById = new Map(
    await Promise.all(
      uniqueMediaRows.map(
        async (media) =>
          [
            media.id,
            await getSignedUrl(
              s3,
              new GetObjectCommand({ Bucket: bucket, Key: media.objectKey }),
              { expiresIn: MEDIA_URL_EXPIRES_SECONDS },
            ),
          ] as const,
      ),
    ),
  );

  return entries.map((entry) => {
    if (!entry.articleImage) return entry;
    const media = byId.get(entry.articleImage.id);
    const url = urlById.get(entry.articleImage.id);
    if (!media || !url) return { ...entry, articleImage: null };
    return {
      ...entry,
      articleImage: {
        ...entry.articleImage,
        url,
        urlExpiresAtMs,
      },
    } as T;
  });
}

/**
 * Marks which of the given entries are in the caller's read-later queue. Kept
 * out of the entry service because greader shares it and has no such concept.
 */
async function withReadLaterFlags<T extends { id: string }>(
  s: Services,
  userId: string,
  entries: T[],
): Promise<T[]> {
  if (entries.length === 0) return entries;
  const ids = entries
    .map((entry) => Number(entry.id))
    .filter((id) => Number.isInteger(id));
  const inQueue = await s.readLater.entryIdsInQueue(userId, ids);
  return entries.map((entry) => ({
    ...entry,
    isReadLater: inQueue.has(Number(entry.id)),
  }));
}

const streamSchema = z
  .string()
  .transform((value): StreamSelector | { type: "inbox" } => {
    if (value === "inbox") return { type: "inbox" };
    if (value === "all" || value === "") return { type: "all" };
    if (value === "starred") return { type: "starred" };
    if (value.startsWith("feed:")) {
      const feedId = Number(value.slice(5));
      if (!Number.isInteger(feedId) || feedId <= 0)
        throw new AppError(400, "invalid feed stream");
      return { type: "feed", feedId };
    }
    if (value.startsWith("folder:")) {
      const categoryId = Number(value.slice(7));
      if (!Number.isInteger(categoryId) || categoryId <= 0)
        throw new AppError(400, "invalid folder stream");
      return { type: "folder", categoryId };
    }
    throw new AppError(400, `unknown stream: ${value}`);
  });

const idArray = z.array(z.number().int().positive()).max(1000);

/** Read-later items are addressed by their own uuid, not an entry id. */
const savedIdArray = z.array(z.uuid()).max(1000);

export function createWebApiApp(): Hono<Env> {
  const app = new Hono<Env>();

  /** Resolves the caller to our internal user id (auto-provisioned on first login). */
  async function userIdOf(
    s: Services,
    c: { get: (k: "cognitoSub" | "username") => string },
  ): Promise<string> {
    const user = await s.users.ensureByCognitoSub(
      c.get("cognitoSub"),
      c.get("username") ?? c.get("cognitoSub").slice(0, 24),
      "",
    );
    return user.id;
  }

  app.get("/ping", (c) => c.json({ ok: true, ts: Date.now() }));

  app.get("/rules", async (c) => {
    const s = await getServices();
    return c.json({ rules: await s.inbox.listRules(await userIdOf(s, c)) });
  });
  app.post("/rules/preview", async (c) => {
    const s = await getServices();
    return c.json(
      await s.inbox.preview(
        await userIdOf(s, c),
        await c.req.json().catch(() => {
          throw new AppError(400, "Invalid rule JSON");
        }),
      ),
    );
  });
  app.post("/rules", async (c) => {
    const s = await getServices();
    return c.json(
      {
        rule: await s.inbox.saveRule(
          await userIdOf(s, c),
          await c.req.json().catch(() => {
            throw new AppError(400, "Invalid rule JSON");
          }),
        ),
      },
      201,
    );
  });
  app.put("/rules/:id", async (c) => {
    const id = z.string().uuid().parse(c.req.param("id"));
    const s = await getServices();
    return c.json({
      rule: await s.inbox.saveRule(
        await userIdOf(s, c),
        await c.req.json().catch(() => {
          throw new AppError(400, "Invalid rule JSON");
        }),
        id,
      ),
    });
  });
  app.delete("/rules/:id", async (c) => {
    const id = z.string().uuid().parse(c.req.param("id"));
    const s = await getServices();
    await s.inbox.deleteRule(await userIdOf(s, c), id);
    return c.body(null, 204);
  });
  app.get("/inbox/unread-count", async (c) => {
    const s = await getServices();
    return c.json(await s.inbox.unreadCount(await userIdOf(s, c)));
  });

  // --- me ------------------------------------------------------------------
  app.get("/me", async (c) => {
    const s = await getServices();
    const user = await s.users.ensureByCognitoSub(
      c.get("cognitoSub"),
      c.get("username") ?? c.get("cognitoSub").slice(0, 24),
      "",
    );
    return c.json({
      userId: user.id,
      username: user.username,
      email: user.email,
    });
  });

  // --- folders ---------------------------------------------------------------
  app.get("/folders", async (c) => {
    const s = await getServices();
    return c.json({ folders: await s.folders.list(await userIdOf(s, c)) });
  });

  app.post("/folders", async (c) => {
    const body = z
      .object({ name: z.string().min(1).max(120) })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json(
      { folder: await s.folders.create(await userIdOf(s, c), body.name) },
      201,
    );
  });

  app.patch("/folders/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) throw new AppError(400, "invalid folder id");
    const body = z
      .object({ name: z.string().min(1).max(120) })
      .parse(await c.req.json());
    const s = await getServices();
    await s.folders.rename(await userIdOf(s, c), id, body.name);
    return c.body(null, 204);
  });

  app.delete("/folders/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) throw new AppError(400, "invalid folder id");
    const s = await getServices();
    await s.folders.delete(await userIdOf(s, c), id);
    return c.body(null, 204);
  });

  // --- subscriptions ---------------------------------------------------------
  app.post("/subscriptions/discover", async (c) => {
    const s = await getServices();
    await userIdOf(s, c);
    const body = z.object({ url: z.string().url() }).parse(await c.req.json());
    return c.json({ feed: await s.subscriptions.discover(body.url) });
  });

  app.get("/subscriptions", async (c) => {
    const s = await getServices();
    return c.json({
      subscriptions: await s.subscriptions.list(await userIdOf(s, c)),
    });
  });

  app.post("/subscriptions", async (c) => {
    const body = z
      .object({
        url: z.string().url(),
        title: z.string().max(300).optional(),
        folderId: z.number().int().positive().nullable().optional(),
      })
      .parse(await c.req.json());
    const s = await getServices();
    const result = await s.subscriptions.subscribe(
      await userIdOf(s, c),
      body.url,
      {
        title: body.title,
        categoryId: body.folderId ?? null,
      },
    );
    return c.json(
      { subscription: result.subscription, created: result.created },
      201,
    );
  });

  app.patch("/subscriptions/:feedId", async (c) => {
    const feedId = Number(c.req.param("feedId"));
    if (!Number.isInteger(feedId)) throw new AppError(400, "invalid feed id");
    const body = z
      .object({
        fetchFullArticles: z.boolean().optional(),
        title: z.string().max(300).nullable().optional(),
        folderId: z.number().int().positive().nullable().optional(),
      })
      .parse(await c.req.json());
    const s = await getServices();
    const subscription = await s.subscriptions.edit(
      await userIdOf(s, c),
      feedId,
      {
        title: body.title,
        fetchFullArticles: body.fetchFullArticles,
        categoryId: body.folderId,
      },
    );
    return c.json({ subscription });
  });

  app.delete("/subscriptions/:feedId", async (c) => {
    const feedId = Number(c.req.param("feedId"));
    if (!Number.isInteger(feedId)) throw new AppError(400, "invalid feed id");
    const s = await getServices();
    await s.subscriptions.unsubscribe(await userIdOf(s, c), feedId);
    return c.body(null, 204);
  });

  // --- entries ---------------------------------------------------------------
  app.get("/entries", async (c) => {
    const q = c.req.query();
    const parsed = z
      .object({
        stream: streamSchema,
        filter: z.enum(["all", "unread"]).default("all"),
        sort: z.enum(["asc", "desc"]).default("desc"),
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().optional(),
        ot: z.coerce.date().optional(),
        nt: z.coerce.date().optional(),
        pubFrom: z.coerce.date().optional(),
      })
      .parse({
        stream: q.stream ?? "all",
        filter: q.filter,
        sort: q.sort,
        limit: q.limit,
        cursor: q.cursor,
        ot: q.ot,
        nt: q.nt,
        pubFrom: q.pubFrom,
      });

    const s = await getServices();
    const userId = await userIdOf(s, c);
    const query = {
      unreadOnly: parsed.filter === "unread",
      order: parsed.sort,
      limit: parsed.limit,
      cursor: parsed.cursor,
      crawledAfter: parsed.ot,
      crawledBefore: parsed.nt,
      publishedFrom: parsed.pubFrom,
    };
    const page =
      parsed.stream.type === "inbox"
        ? await s.inbox.list(userId, query)
        : await s.entries.list(userId, { ...query, stream: parsed.stream });
    const bucket = process.env.MEDIA_BUCKET;
    const contentItems = await s.articleContent.decorate(userId, page.items);
    const items = bucket
      ? await withSignedMediaUrls(s, userId, contentItems, bucket)
      : contentItems;
    return c.json({
      ...page,
      items: await withReadLaterFlags(s, userId, items),
    });
  });

  app.get("/entries/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0)
      throw new AppError(400, "invalid entry id");
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const [entry] = await s.entries.getByIds(userId, [id]);
    if (!entry) throw new AppError(404, "entry not found");
    const bucket = process.env.MEDIA_BUCKET;
    const [projected] = await s.articleContent.decorate(userId, [entry]);
    const webEntry = projected ?? entry;
    const decorated = bucket
      ? ((await withSignedMediaUrls(s, userId, [webEntry], bucket)).at(0) ??
        webEntry)
      : webEntry;
    const [flagged] = await withReadLaterFlags(s, userId, [decorated]);
    return c.json({ entry: flagged });
  });

  app.post("/entries/:id/content", async (c) => {
    const id = z.coerce
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .parse(c.req.param("id"));
    const body = z
      .object({ trigger: z.enum(["manual", "automatic"]) })
      .strict()
      .parse(await c.req.json());
    const s = await getServices();
    const result = await s.articleContent.ensure(
      await userIdOf(s, c),
      id,
      body.trigger,
    );
    if (result.retryAfter !== null)
      c.header("Retry-After", String(result.retryAfter));
    return c.json(result, result.status);
  });

  app.get("/media/:id", async (c) => {
    const s = await getServices();
    const mediaId = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/iu.test(mediaId))
      throw new AppError(400, "invalid media id");
    const bucket = process.env.MEDIA_BUCKET;
    if (!bucket) throw new AppError(503, "media storage unavailable");
    const media = await s.media.getForUser(await userIdOf(s, c), mediaId);
    if (!media) throw new AppError(404, "media not found");
    const url = await getSignedUrl(
      createS3Client(),
      new GetObjectCommand({ Bucket: bucket, Key: media.objectKey }),
      { expiresIn: MEDIA_URL_EXPIRES_SECONDS },
    );
    return c.redirect(url, 302);
  });

  app.patch("/entries/read", async (c) => {
    const body = z
      .object({ ids: idArray, read: z.boolean() })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json({
      updated: await s.entries.setReadState(
        await userIdOf(s, c),
        body.ids,
        body.read,
      ),
    });
  });

  app.patch("/entries/starred", async (c) => {
    const body = z
      .object({ ids: idArray, starred: z.boolean() })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json({
      updated: await s.entries.setStarred(
        await userIdOf(s, c),
        body.ids,
        body.starred,
      ),
    });
  });

  app.post("/entries/mark-all-read", async (c) => {
    const body = z
      .object({
        stream: streamSchema.optional(),
        olderThan: z.coerce.date().optional(),
      })
      .parse(await c.req.json().catch(() => ({})));
    const s = await getServices();
    return c.json({
      updated:
        body.stream?.type === "inbox"
          ? await s.inbox.markAllRead(
              await userIdOf(s, c),
              body.olderThan ?? new Date(),
            )
          : await s.entries.markAllRead(
              await userIdOf(s, c),
              body.stream ?? { type: "all" },
              body.olderThan ?? new Date(),
            ),
    });
  });

  // --- read later ------------------------------------------------------------
  const imageSourceSchema = z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("entry"),
      id: z
        .string()
        .regex(/^[1-9]\d*$/)
        .refine((value) => Number.isSafeInteger(Number(value))),
    }),
    z.object({ kind: z.literal("read-later"), id: z.uuid() }),
  ]);
  async function signedImage(s: Services, userId: string, item: SavedImageDto) {
    const bucket = process.env.MEDIA_BUCKET;
    if (!bucket) throw new AppError(503, "media storage unavailable");
    const [decorated] = await withSignedMediaUrls(
      s,
      userId,
      [{ articleImage: item.image }],
      bucket,
    );
    if (!decorated?.articleImage)
      throw new AppError(404, "saved image not found");
    return { ...item, image: decorated.articleImage };
  }

  app.get("/saved", async (c) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().optional(),
        sort: z.enum(["asc", "desc"]).default("desc"),
      })
      .parse(c.req.query());
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const page = await s.savedLibrary.list(userId, query);
    const items = await Promise.all(
      page.items.map(async (item) => {
        if (item.kind === "image")
          return { ...item, item: await signedImage(s, userId, item.item) };
        const projected = await s.articleContent.decorate(userId, [item.entry]);
        let [entry] = await withReadLaterFlags(s, userId, projected);
        if (!entry) throw new AppError(404, "entry not found");
        if (process.env.MEDIA_BUCKET)
          [entry] = await withSignedMediaUrls(
            s,
            userId,
            [entry],
            process.env.MEDIA_BUCKET,
          );
        return { ...item, entry };
      }),
    );
    return c.json({ ...page, items });
  });
  app.post("/saved-images", async (c) => {
    if (!process.env.MEDIA_BUCKET)
      throw new AppError(503, "media storage unavailable");
    const body = z
      .object({
        source: imageSourceSchema,
        imageUrl: z.string().min(1).max(8000),
      })
      .parse(await c.req.json());
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const item = await s.savedImages.save(userId, body.source, body.imageUrl);
    return c.json({ item: await signedImage(s, userId, item) }, 201);
  });
  app.get("/saved-images", async (c) => {
    const source = imageSourceSchema.parse({
      kind: c.req.query("sourceKind"),
      id: c.req.query("sourceId"),
    });
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const items = await s.savedImages.listForSource(userId, source);
    // Reader state only needs provenance and IDs; avoid signing every saved
    // image in an article just to render its saved buttons.
    return c.json({ items });
  });
  app.get("/saved-images/:id", async (c) => {
    const id = z.uuid().parse(c.req.param("id"));
    const s = await getServices();
    const userId = await userIdOf(s, c);
    return c.json({
      item: await signedImage(s, userId, await s.savedImages.get(userId, id)),
    });
  });
  app.delete("/saved-images/:id", async (c) => {
    const id = z.uuid().parse(c.req.param("id"));
    const s = await getServices();
    await s.savedImages.remove(await userIdOf(s, c), id);
    return c.body(null, 204);
  });

  // Web-API only by design: the queue (and especially off-feed saved URLs) is
  // never exposed through /api/greader.php. See docs/10-read-later.md.
  app.get("/read-later", async (c) => {
    const q = c.req.query();
    const parsed = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().optional(),
      })
      .parse({ limit: q.limit, cursor: q.cursor });
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const page = await s.readLater.list(userId, parsed);
    const bucket = process.env.MEDIA_BUCKET;
    const projected = await s.articleContent.decorate(userId, page.items);
    if (!bucket) return c.json({ ...page, items: projected });
    return c.json({
      ...page,
      items: await withSignedMediaUrls(s, userId, projected, bucket),
    });
  });

  // Saves an off-feed article by URL, extracting a readable copy inline.
  app.post("/read-later", async (c) => {
    const body = z
      .object({
        url: z.string().min(1).max(2000),
        title: z.string().max(300).optional(),
        excerpt: z.string().max(2000).optional(),
      })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json(
      {
        item: await s.readLater.saveUrlWithExtraction(
          await userIdOf(s, c),
          body,
        ),
      },
      201,
    );
  });

  app.get("/read-later/count", async (c) => {
    const s = await getServices();
    return c.json(await s.readLater.count(await userIdOf(s, c)));
  });

  app.patch("/read-later/entries", async (c) => {
    const body = z
      .object({ ids: idArray, save: z.boolean() })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json({
      updated: await s.readLater.saveEntries(
        await userIdOf(s, c),
        body.ids,
        body.save,
      ),
    });
  });

  app.patch("/read-later/read", async (c) => {
    const body = z
      .object({ ids: savedIdArray, read: z.boolean() })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json({
      updated: await s.readLater.setReadState(
        await userIdOf(s, c),
        body.ids,
        body.read,
      ),
    });
  });

  app.delete("/read-later", async (c) => {
    const body = z.object({ ids: savedIdArray }).parse(await c.req.json());
    const s = await getServices();
    return c.json({
      removed: await s.readLater.remove(await userIdOf(s, c), body.ids),
    });
  });

  app.get("/unread-counts", async (c) => {
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const [byFeed, subs] = await Promise.all([
      s.entries.unreadCountsByFeed(userId),
      s.subscriptions.list(userId),
    ]);
    const feeds = subs.map((sub) => {
      const counts = byFeed.get(Number(sub.feedId));
      return {
        feedId: sub.feedId,
        count: counts?.count ?? 0,
        newestMs: counts?.newestMs ?? null,
      };
    });
    const total = feeds.reduce((sum, f) => sum + f.count, 0);
    const folderCounts = subs.reduce<Map<string, number>>((acc, sub) => {
      if (sub.categoryId) {
        acc.set(
          sub.categoryId,
          (acc.get(sub.categoryId) ?? 0) +
            (byFeed.get(Number(sub.feedId))?.count ?? 0),
        );
      }
      return acc;
    }, new Map());
    return c.json({
      total,
      feeds,
      folders: [...folderCounts.entries()].map(([folderId, count]) => ({
        folderId,
        count,
      })),
    });
  });

  // --- opml ------------------------------------------------------------------
  app.get("/opml/export", async (c) => {
    const s = await getServices();
    const subs = await s.subscriptions.list(await userIdOf(s, c));
    const xml = await s.opml.exportOpml(await userIdOf(s, c), subs);
    c.header("Content-Type", "application/xml; charset=UTF-8");
    c.header(
      "Content-Disposition",
      'attachment; filename="sparkle-subscriptions.opml"',
    );
    return c.body(xml);
  });

  app.post("/opml/import", async (c) => {
    const raw = await c.req.text();
    if (!raw.trim()) throw new AppError(400, "empty OPML body");
    const s = await getServices();
    const userId = await userIdOf(s, c);
    const items = await s.opml.parseImport(raw);
    let imported = 0;
    const errors: Array<{ url: string; error: string }> = [];
    for (const item of items.slice(0, 500)) {
      try {
        const categoryId =
          item.folderName !== null
            ? await s.opml.ensureFolderByName(userId, item.folderName)
            : null;
        await s.subscriptions.subscribeDirect(userId, item.feedUrl, {
          title: item.title,
          categoryId,
          siteUrl: item.siteUrl ?? undefined,
        });
        imported += 1;
      } catch (error) {
        errors.push({ url: item.feedUrl, error: (error as Error).message });
      }
    }
    return c.json({ found: items.length, imported, errors });
  });

  // --- settings --------------------------------------------------------------
  app.get("/settings", async (c) => {
    const s = await getServices();
    return c.json({ data: await s.settings.get(await userIdOf(s, c)) });
  });

  app.put("/settings", async (c) => {
    const body = z
      .object({
        data: z.looseObject({
          homeView: z.enum(["all", "unread", "today"]).optional(),
        }),
      })
      .parse(await c.req.json());
    const s = await getServices();
    return c.json({
      data: await s.settings.merge(await userIdOf(s, c), body.data),
    });
  });

  // --- api tokens ------------------------------------------------------------
  app.get("/me/api-tokens", async (c) => {
    const s = await getServices();
    return c.json({ tokens: await s.apiTokens.list(await userIdOf(s, c)) });
  });

  app.post("/me/api-tokens", async (c) => {
    const body = z
      .object({ label: z.string().max(120).default("") })
      .parse(await c.req.json().catch(() => ({})));
    const s = await getServices();
    return c.json(
      await s.apiTokens.mint(await userIdOf(s, c), body.label),
      201,
    );
  });

  app.delete("/me/api-tokens/:id", async (c) => {
    const s = await getServices();
    await s.apiTokens.revoke(await userIdOf(s, c), c.req.param("id"));
    return c.body(null, 204);
  });

  return app;
}
