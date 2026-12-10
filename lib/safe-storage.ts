// Web storage that never throws (Z6-M2, #493). Safari with "Block All
// Cookies", some private modes and full quotas throw on the storage getter
// itself or on a write. Storage here only holds conveniences (language, hints,
// read markers, the night a tab entered), so an unreadable store behaves like
// an empty one and a refused write is dropped: the page keeps working.
type StorageKind = "localStorage" | "sessionStorage";

export function storageGet(kind: StorageKind, key: string): string | null {
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(kind: StorageKind, key: string, value: string): void {
  try {
    window[kind].setItem(key, value);
  } catch {
    /* Unavailable or full: the value lives only in memory for this page. */
  }
}

export function storageRemove(kind: StorageKind, key: string): void {
  try {
    window[kind].removeItem(key);
  } catch {
    /* Unavailable: there is nothing stored to remove. */
  }
}

// Every key currently stored, newest index first so removing while iterating
// is safe. An unreadable store has no keys.
export function storageKeys(kind: StorageKind): string[] {
  try {
    const storage = window[kind];
    const keys: string[] = [];
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key !== null) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}
