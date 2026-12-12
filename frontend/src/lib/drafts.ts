/**
 * Drafts: recordings kept in this browser only (IndexedDB), for the version of QuietCast that runs
 * without a server (e.g. on Vercel). Nothing is uploaded. Clearing the site's data deletes them.
 */
import type { RecordingMode } from "./api";

export interface Draft {
  id: string;
  title: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
  width: number | null;
  height: number | null;
  mode: RecordingMode;
  createdAt: string;
  /** Small JPEG for the drafts grid */
  thumb: Blob | null;
}

const DB_NAME = "quietcast";
const STORE = "drafts";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("This browser cannot store drafts"));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? req.error);
      t.onabort = () =>
        reject(
          t.error?.name === "QuotaExceededError"
            ? new Error("The browser has no room left for this draft. Download it, or delete old drafts.")
            : (t.error ?? new Error("Saving the draft was cancelled")),
        );
    });
  } finally {
    db.close();
  }
}

export async function listDrafts(): Promise<Draft[]> {
  const all = await tx<Draft[]>("readonly", (s) => s.getAll() as IDBRequest<Draft[]>);
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveDraft(d: Omit<Draft, "id" | "createdAt"> & Partial<Pick<Draft, "id" | "createdAt">>): Promise<Draft> {
  const draft: Draft = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...d };
  // ask the browser not to clear our storage when space runs low (it may say no)
  void navigator.storage?.persist?.().catch(() => {});
  await tx("readwrite", (s) => s.put(draft));
  return draft;
}

export async function updateDraft(d: Draft): Promise<Draft> {
  await tx("readwrite", (s) => s.put(d));
  return d;
}

export async function deleteDraft(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}

/** How much this site stores and may store, in bytes (if the browser tells). */
export async function storageUse(): Promise<{ used: number; quota: number } | null> {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  return e && e.quota ? { used: e.usage ?? 0, quota: e.quota } : null;
}
