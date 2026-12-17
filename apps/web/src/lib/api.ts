import type {
  RuleDto,
  RuleInput,
} from "../../../../packages/core/src/rules/types";
import {
  accessToken,
  devAuthBypassed,
  redirectToLogin,
  renewToken,
  SessionExpiredError,
} from "./auth";
import { localMidnightIso } from "./keys";
import type {
  ContentResult,
  Entry,
  EntryPage,
  EntryStreamDescriptor,
  Folder,
  ImageSource,
  Me,
  SavedImage,
  SavedPage,
  StreamDescriptor,
  Subscription,
  UnreadCounts,
} from "./types";
import { streamParam } from "./types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Shared fetch core: attaches auth, retries once on 401 after a silent renew. */
async function authedFetch(
  path: string,
  init?: RequestInit,
  json?: boolean,
): Promise<Response> {
  const doFetch = (token: string) =>
    fetch(path, {
      ...init,
      headers: {
        ...(json ? { Accept: "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...(devAuthBypassed ? { "X-Dev-User": "dev-user" } : {}),
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });

  let res = await doFetch(await accessToken());
  if (res.status === 401) {
    // Credentials were rejected server-side: renew once and retry.
    try {
      res = await doFetch(await renewToken());
    } catch (e) {
      // Only a genuinely expired session sends the user back to /login; a
      // transient renewal failure is left to the caller / next retry.
      if (e instanceof SessionExpiredError) redirectToLogin();
      throw e;
    }
  }
  return res;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authedFetch(path, init, true);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new ApiError(
      res.status,
      body?.message ?? `${res.status} ${res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

function raw(path: string, init?: RequestInit): Promise<Response> {
  return authedFetch(path, init, false);
}

export const api = {
  rules: {
    list: (): Promise<{ rules: RuleDto[] }> => request("/api/v1/rules"),
    save: (input: RuleInput, id?: string): Promise<{ rule: RuleDto }> =>
      request(id ? `/api/v1/rules/${id}` : "/api/v1/rules", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    remove: (id: string): Promise<void> =>
      raw(`/api/v1/rules/${id}`, { method: "DELETE" }).then(assertNoContent),
    preview: (
      input: RuleInput,
      signal?: AbortSignal,
    ): Promise<{
      total: number;
      items: Array<{ id: string; title: string; feedId: string }>;
    }> =>
      request("/api/v1/rules/preview", {
        method: "POST",
        body: JSON.stringify(input),
        signal,
      }),
  },
  inboxCount: (): Promise<{ unread: number }> =>
    request("/api/v1/inbox/unread-count"),
  articleContent: {
    fetch: async (
      id: string,
      trigger: "manual" | "automatic",
    ): Promise<ContentResult> => {
      const response = await raw(`/api/v1/entries/${id}/content`, {
        method: "POST",
        body: JSON.stringify({ trigger }),
      });
      const data = await response.json();
      if (![200, 202, 429, 502].includes(response.status) || !data.content)
        throw new ApiError(
          response.status,
          data.message ?? "Full content could not be loaded.",
        );
      return data as ContentResult;
    },
  },
  saved: {
    list: (opts: {
      sort: "asc" | "desc";
      limit?: number;
      cursor?: string;
    }): Promise<SavedPage> => {
      const params = new URLSearchParams({
        sort: opts.sort,
        limit: String(opts.limit ?? 50),
      });
      if (opts.cursor) params.set("cursor", opts.cursor);
      return request(`/api/v1/saved?${params}`);
    },
  },
  savedImages: {
    listForSource: (
      source: ImageSource,
    ): Promise<{ items: Array<Pick<SavedImage, "id" | "imageSourceUrl">> }> =>
      request(
        `/api/v1/saved-images?${new URLSearchParams({ sourceKind: source.kind, sourceId: source.id })}`,
      ),
    get: (id: string): Promise<{ item: SavedImage }> =>
      request(`/api/v1/saved-images/${id}`),
    save: (input: {
      source: ImageSource;
      imageUrl: string;
    }): Promise<{ item: SavedImage }> =>
      request("/api/v1/saved-images", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    remove: (id: string): Promise<void> =>
      raw(`/api/v1/saved-images/${id}`, { method: "DELETE" }).then(
        assertNoContent,
      ),
  },
  me: (): Promise<Me> => request("/api/v1/me"),
  folders: {
    list: (): Promise<{ folders: Folder[] }> => request("/api/v1/folders"),
    create: (name: string): Promise<{ folder: Folder }> =>
      request("/api/v1/folders", {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    rename: (id: string, name: string): Promise<void> =>
      raw(`/api/v1/folders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }).then(assertNoContent),
    remove: (id: string): Promise<void> =>
      raw(`/api/v1/folders/${id}`, { method: "DELETE" }).then(assertNoContent),
  },
  subscriptions: {
    discover: (
      url: string,
      signal?: AbortSignal,
    ): Promise<{
      feed: { feedUrl: string; siteUrl: string; title: string | null };
    }> =>
      request("/api/v1/subscriptions/discover", {
        method: "POST",
        body: JSON.stringify({ url }),
        signal,
      }),
    list: (): Promise<{ subscriptions: Subscription[] }> =>
      request("/api/v1/subscriptions"),
    subscribe: (
      url: string,
      opts: { title?: string; folderId?: number | null } = {},
    ): Promise<{ subscription: Subscription }> =>
      request("/api/v1/subscriptions", {
        method: "POST",
        body: JSON.stringify({ url, ...opts }),
      }),
    edit: (
      feedId: string,
      changes: {
        title?: string | null;
        folderId?: number | null;
        fetchFullArticles?: boolean;
      },
    ): Promise<{ subscription: Subscription }> =>
      request(`/api/v1/subscriptions/${feedId}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      }),
    unsubscribe: (feedId: string): Promise<void> =>
      raw(`/api/v1/subscriptions/${feedId}`, { method: "DELETE" }).then(
        assertNoContent,
      ),
  },
  entries: {
    list: (
      stream: StreamDescriptor,
      opts: {
        filter?: "all" | "unread";
        sort?: "asc" | "desc";
        limit?: number;
        cursor?: string;
      } = {},
    ): Promise<EntryPage> => {
      // Read later is a separate resource, but its items are entry-shaped so
      // the list/reading-pane components can render them unchanged.
      if (stream.kind === "readLater") {
        const saved = new URLSearchParams({
          limit: String(opts.limit ?? 50),
        });
        if (opts.cursor) saved.set("cursor", opts.cursor);
        return request(`/api/v1/read-later?${saved.toString()}`);
      }
      const q = new URLSearchParams({
        stream: streamParam(stream),
        // 'unread' stream implies the unread filter; 'today' adds the pubFrom bound
        filter: stream.kind === "unread" ? "unread" : (opts.filter ?? "all"),
        sort: opts.sort ?? "desc",
        limit: String(opts.limit ?? 50),
      });
      if (stream.kind === "today") q.set("pubFrom", localMidnightIso());
      if (opts.cursor) q.set("cursor", opts.cursor);
      return request(`/api/v1/entries?${q.toString()}`);
    },
    get: (id: string): Promise<{ entry: Entry }> =>
      request(`/api/v1/entries/${id}`),
    setRead: (ids: string[], read: boolean): Promise<{ updated: number }> =>
      request("/api/v1/entries/read", {
        method: "PATCH",
        body: JSON.stringify({ ids: ids.map(Number), read }),
      }),
    setStarred: (
      ids: string[],
      starred: boolean,
    ): Promise<{ updated: number }> =>
      request("/api/v1/entries/starred", {
        method: "PATCH",
        body: JSON.stringify({ ids: ids.map(Number), starred }),
      }),
    markAllRead: (
      stream: EntryStreamDescriptor,
      olderThan?: Date,
    ): Promise<{ updated: number }> =>
      request("/api/v1/entries/mark-all-read", {
        method: "POST",
        body: JSON.stringify({
          stream: streamParam(stream),
          olderThan: (olderThan ?? new Date()).toISOString(),
        }),
      }),
  },
  readLater: {
    count: (): Promise<{ total: number; unread: number }> =>
      request("/api/v1/read-later/count"),
    saveUrl: (input: {
      url: string;
      title?: string;
      excerpt?: string;
    }): Promise<{ item: Entry }> =>
      request("/api/v1/read-later", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    saveEntries: (ids: string[], save: boolean): Promise<{ updated: number }> =>
      request("/api/v1/read-later/entries", {
        method: "PATCH",
        body: JSON.stringify({ ids: ids.map(Number), save }),
      }),
    setRead: (ids: string[], read: boolean): Promise<{ updated: number }> =>
      request("/api/v1/read-later/read", {
        method: "PATCH",
        body: JSON.stringify({ ids, read }),
      }),
    remove: (ids: string[]): Promise<{ removed: number }> =>
      request("/api/v1/read-later", {
        method: "DELETE",
        body: JSON.stringify({ ids }),
      }),
  },
  unreadCounts: (): Promise<UnreadCounts> => request("/api/v1/unread-counts"),
  settings: {
    get: (): Promise<{ data: Record<string, unknown> }> =>
      request("/api/v1/settings"),
    put: (
      data: Record<string, unknown>,
    ): Promise<{ data: Record<string, unknown> }> =>
      request("/api/v1/settings", {
        method: "PUT",
        body: JSON.stringify({ data }),
      }),
  },
  tokens: {
    list: () =>
      request("/api/v1/me/api-tokens") as Promise<{
        tokens: Array<{ id: string; label: string; createdAtMs: number }>;
      }>,
    mint: (label: string): Promise<{ record: { id: string }; token: string }> =>
      request("/api/v1/me/api-tokens", {
        method: "POST",
        body: JSON.stringify({ label }),
      }),
    revoke: (id: string): Promise<void> =>
      raw(`/api/v1/me/api-tokens/${id}`, { method: "DELETE" }).then(
        assertNoContent,
      ),
  },
  opml: {
    exportBlob: async (): Promise<Blob> => {
      const res = await raw("/api/v1/opml/export");
      return res.blob();
    },
    importText: async (
      xml: string,
    ): Promise<{
      found: number;
      imported: number;
      errors: Array<{ url: string; error: string }>;
    }> => {
      const res = await raw("/api/v1/opml/import", {
        method: "POST",
        body: xml,
      });
      if (!res.ok) throw new ApiError(res.status, "import failed");
      return (await res.json()) as never;
    },
  },
};

function assertNoContent(res: Response): void {
  if (!res.ok && res.status !== 204)
    throw new ApiError(res.status, res.statusText);
}
