import { createContext, use, useSyncExternalStore, type ReactNode } from "react";
import type { Backend, Table, TableSnapshot } from "./backend.ts";

const BackendContext = createContext<Backend | null>(null);

export function BackendProvider({ backend, children }: { backend: Backend; children?: ReactNode }) {
  return <BackendContext value={backend}>{children}</BackendContext>;
}

export function useBackend(): Backend {
  const backend = use(BackendContext);
  if (!backend) throw new Error("There is no BackendProvider");
  return backend;
}

/** Connects to the table while the component is shown. */
export function useTable<Content>(table: Table<Content>): TableSnapshot<Content> {
  return useSyncExternalStore(table.subscribe, table.getSnapshot);
}
