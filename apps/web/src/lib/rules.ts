import type { QueryClient } from "@tanstack/react-query";
import { qk } from "./keys";

/** A changed definition or scope invalidates the entire cursor chain. */
export async function invalidateInbox(qc: QueryClient): Promise<void> {
  await Promise.all([
    qc.resetQueries({ queryKey: ["entries", "inbox"] }),
    qc.invalidateQueries({ queryKey: qk.inboxCount }),
  ]);
}
