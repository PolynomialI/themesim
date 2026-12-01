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

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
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

export async function saveGame(slot: string, data: any): Promise<void> {
  const db = await openDb();
  const blob = await gzip(JSON.stringify(data));
  const meta: SaveMeta = { slot, ...data.meta };
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ meta, blob }, slot);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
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
