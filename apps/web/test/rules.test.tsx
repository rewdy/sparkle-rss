// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import type { RuleDto } from "../../../packages/core/src/rules/types";
import { api } from "../src/lib/api";
import { parseRoute, qk, streamKey, streamPath } from "../src/lib/keys";
import { invalidateInbox } from "../src/lib/rules";
import { streamParam } from "../src/lib/types";
import { RulesPage } from "../src/pages/Rules";

const rule: RuleDto = {
  id: "rule-1",
  name: "Short posts",
  enabled: true,
  unavailableTargets: [],
  definition: {
    version: 1,
    scope: { type: "all" },
    mode: "all",
    conditions: [{ field: "wordCount", operator: "less", value: 200 }],
  },
};
let qc: QueryClient;
function show(path: string) {
  window.history.replaceState({}, "", path);
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={qc}>
        <Router>
          <RulesPage />
        </Router>
      </QueryClientProvider>
    </MantineProvider>,
  );
}
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  vi.spyOn(api.rules, "list").mockResolvedValue({ rules: [] });
  vi.spyOn(api.rules, "save").mockResolvedValue({ rule });
  vi.spyOn(api.rules, "remove").mockResolvedValue();
  vi.spyOn(api.rules, "preview").mockResolvedValue({
    total: 12,
    items: [{ id: "42", title: "A matching article", feedId: "1" }],
  });
  vi.spyOn(api.subscriptions, "list").mockResolvedValue({ subscriptions: [] });
  vi.spyOn(api.folders, "list").mockResolvedValue({ folders: [] });
});
afterEach(() => {
  cleanup();
  qc.clear();
  vi.restoreAllMocks();
});
describe("Rules UI", () => {
  it("offers creation from the empty list and visible load failures", async () => {
    show("/rules");
    expect(await screen.findByText(/No rules yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create rule" })).toHaveAttribute(
      "href",
      "/rules/new",
    );
  });
  it("prefills only feed scope, previews unsaved drafts, and retains draft after failed save", async () => {
    const user = userEvent.setup();
    vi.mocked(api.rules.save).mockRejectedValue(new Error("Save unavailable"));
    show("/rules/new?feed=1&title=Example&author=Ada");
    await screen.findByRole("textbox", { name: /Rule name/ });
    expect(api.rules.save).not.toHaveBeenCalled();
    await user.type(
      screen.getByRole("textbox", { name: /Rule name/ }),
      "Skip short posts",
    );
    await user.click(
      screen.getByRole("button", { name: "Preview matching articles" }),
    );
    expect(
      await screen.findByText("12 existing articles match"),
    ).toBeInTheDocument();
    expect(api.rules.preview).toHaveBeenCalledWith(
      expect.objectContaining({
        definition: expect.objectContaining({
          scope: { type: "feeds", ids: ["1"] },
        }),
      }),
      expect.any(AbortSignal),
    );
    await user.click(screen.getByRole("button", { name: "Save rule" }));
    expect(await screen.findByText("Save unavailable")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Rule name/ })).toHaveValue(
      "Skip short posts",
    );
    await user.click(
      screen.getByRole("button", { name: "Use article author" }),
    );
    expect(screen.getByDisplayValue("Ada")).toBeInTheDocument();
    expect(
      screen.queryByText("12 existing articles match"),
    ).not.toBeInTheDocument();
    expect(api.rules.save).toHaveBeenCalledTimes(1);
  });
  it("supports all fields, condition removal, and range operands", async () => {
    const user = userEvent.setup();
    show("/rules/new");
    await screen.findByRole("combobox", { name: "Operator" });
    await user.click(screen.getByRole("combobox", { name: "Operator" }));
    await user.click(
      await screen.findByRole("option", { name: "Between (inclusive)" }),
    );
    expect(screen.getByLabelText("Minimum words")).toHaveValue("200");
    expect(screen.getByLabelText("Maximum words")).toHaveValue("200");
    await user.click(screen.getByRole("combobox", { name: "Field" }));
    for (const name of [
      "Title",
      "Feed body",
      "Feed word count",
      "Author",
      "Article URL",
      "Feed body images",
      "Thumbnail",
    ])
      expect(
        screen.getByRole("option", { name, exact: true }),
      ).toBeInTheDocument();
    await user.click(
      screen.getByRole("option", { name: "Thumbnail", exact: true }),
    );
    expect(screen.queryByLabelText("Words")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add condition" }));
    expect(screen.getByText("Condition 2")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Remove condition 1" }),
    );
    expect(screen.queryByText("Condition 2")).not.toBeInTheDocument();
  });
  it("shows unavailable targets and toggles and deletes through explicit actions", async () => {
    const user = userEvent.setup();
    vi.mocked(api.rules.list).mockResolvedValue({
      rules: [{ ...rule, unavailableTargets: ["99"] }],
    });
    show("/rules");
    await screen.findByText(/Unavailable targets/);
    await user.click(screen.getByLabelText("Enable Short posts"));
    await waitFor(() =>
      expect(api.rules.save).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false }),
        rule.id,
      ),
    );
    await user.click(
      screen.getByRole("button", { name: "Delete", exact: true }),
    );
    expect(api.rules.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => expect(api.rules.remove).toHaveBeenCalledWith(rule.id));
  });
  it("surfaces list failures with retry", async () => {
    vi.mocked(api.rules.list).mockRejectedValue(new Error("offline"));
    show("/rules");
    expect(await screen.findByText(/Couldn’t load rules/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
  it("routes Inbox separately and resets only its cursor chain after rule edits", async () => {
    expect(parseRoute("/inbox/e/42")).toEqual({
      stream: { kind: "inbox" },
      entryId: "42",
    });
    expect(parseRoute("/inbox/e/42/end")).toBeNull();
    expect(streamPath({ kind: "inbox" })).toBe("/inbox");
    expect(streamKey({ kind: "inbox" })).toBe("inbox");
    expect(streamParam({ kind: "inbox" })).toBe("inbox");
    qc.setQueryData(qk.entries({ kind: "inbox" }, "all", "desc"), {
      pages: [{ items: [], nextCursor: "stale" }],
    });
    qc.setQueryData(qk.entry("42"), {
      entry: { isRead: true, isStarred: true },
    });
    await invalidateInbox(qc);
    expect(
      qc.getQueryData(qk.entries({ kind: "inbox" }, "all", "desc")),
    ).toBeUndefined();
    expect(qc.getQueryData(qk.entry("42"))).toEqual({
      entry: { isRead: true, isStarred: true },
    });
  });
});
