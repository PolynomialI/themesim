/**
 * Save slots in IndexedDB (gzip-compressed JSON), plus file export/import.
 */
export interface SaveMeta {
  slot: string;
  name: string;
  mode: string;
  date: string;
  guests: number;
  money: number;
  level: number;
  savedAt: number;
}

const DB = 'themesim';
const STORE = 'saves';

let dbP: Promise<IDBDatabase> | null = null;
/** one shared connection, so a save started as the page closes doesn't wait to reopen it */
function openDb(): Promise<IDBDatabase> {
  dbP ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => {
      r.result.onclose = () => (dbP = null);
      res(r.result);
    };
    r.onerror = () => rej(r.error);
  }).catch((e) => {
    dbP = null;
    throw e;
  });
  return dbP;
}

async function gzip(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') return new Blob([text]);
  const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(cs).blob();
}

async function gunzip(blob: Blob): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    const ds = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(ds).text();
  }
  return await blob.text();
}

/** @param compress false skips gzip, for the quick save made as the page is closing */
export async function saveGame(slot: string, data: any, compress = true): Promise<void> {
  const json = JSON.stringify(data);
  const db = await openDb();
  const blob = compress ? await gzip(json) : new Blob([json]);
  const meta: SaveMeta = { slot, ...data.meta };
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ meta, blob }, slot);
    tx.commit?.();
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

const CLOSE_KEY = 'themesim.closeSave';

/**
 * Snapshot written synchronously as the page is hidden or closed. A database write started at
 * that moment can be cut off when the tab closes; this one can't. Too big or blocked: skipped,
 * and the regular autosave (at most 30 seconds old) is used instead.
 */
export function saveCloseSnapshot(data: any): boolean {
  try {
    localStorage.setItem(CLOSE_KEY, JSON.stringify(data));
    return true;
  } catch {
    clearCloseSnapshot();
    return false;
  }
}

export function clearCloseSnapshot() {
  try {
    localStorage.removeItem(CLOSE_KEY);
  } catch {
    /* storage blocked */
  }
}

/** the park to resume: the close-time snapshot when it is newer than the stored autosave */
export async function loadLatestAutosave(): Promise<any> {
  let snap: any = null;
  try {
    const t = localStorage.getItem(CLOSE_KEY);
    if (t) snap = JSON.parse(t);
  } catch {
    snap = null;
  }
  let saved: any = null;
  try {
    saved = await loadGame('autosave');
  } catch (e) {
    if (!snap) throw e;
  }
  if (snap && (!saved || (snap.meta?.savedAt ?? 0) > (saved.meta?.savedAt ?? 0))) return snap;
  return saved;
}

export async function loadGame(slot: string): Promise<any> {
  const db = await openDb();
  const rec = await new Promise<any>((res, rej) => {
    const r = db.transaction(STORE).objectStore(STORE).get(slot);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  if (!rec) throw new Error('Save not found');
  return JSON.parse(await gunzip(rec.blob));
}

export async function listSaves(): Promise<SaveMeta[]> {
  try {
    const db = await openDb();
    return await new Promise<SaveMeta[]>((res, rej) => {
      const out: SaveMeta[] = [];
      const r = db.transaction(STORE).objectStore(STORE).openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (c) {
          out.push(c.value.meta);
          c.continue();
        } else res(out.sort((a, b) => b.savedAt - a.savedAt));
      };
      r.onerror = () => rej(r.error);
    });
  } catch {
    return [];
  }
}

export async function deleteSave(slot: string) {
  const db = await openDb();
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(slot);
    tx.oncomplete = () => res();
  });
}

/**
 * Export a save as a file. Inside the Claude artifact viewer this goes through the
 * `downloads` capability (plain JSON); elsewhere it falls back to a normal download.
 * Resolves 'saved', 'declined' or 'unavailable'.
 */
export async function exportSave(data: any, filename: string): Promise<'saved' | 'declined' | 'unavailable'> {
  const clean = filename.replace(/[^\w\- ]+/g, '').trim() || 'My Park';
  const json = JSON.stringify(data);
  const claude = (window as any).claude;
  if (claude?.use) {
    const dl = await claude.use('downloads').catch(() => null);
    if (!dl) return 'unavailable';
    try {
      await dl.save({ filename: clean + '.json', data: json });
      return 'saved';
    } catch (e: any) {
      return e?.code === 'declined' ? 'declined' : 'unavailable';
    }
  }
  const blob = await gzip(json);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = clean + '.themesim';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'saved';
}

/**
 * Offer any generated file (a screenshot, say) to the viewer: through the artifact viewer's
 * `downloads` capability when present, otherwise a normal browser download.
 */
export async function offerFile(filename: string, data: Blob | string): Promise<'saved' | 'declined' | 'unavailable'> {
  const claude = (window as any).claude;
  if (claude?.use) {
    const dl = await claude.use('downloads').catch(() => null);
    if (!dl) return 'unavailable';
    try {
      await dl.save({ filename, data });
      return 'saved';
    } catch (e: any) {
      return e?.code === 'declined' ? 'declined' : 'unavailable';
    }
  }
  const blob = typeof data === 'string' ? new Blob([data]) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'saved';
}

export async function importSave(file: File): Promise<any> {
  const text = await gunzip(file);
  const data = JSON.parse(text);
  if (!data || !data.v || !data.world || !data.park) throw new Error('Not a ThemeSim save file');
  return data;
}
