import Dexie, { type Table } from 'dexie';
import type { Session } from './core/types';

interface BlobRow {
  key: string;
  blob: Blob;
}

class RallyDB extends Dexie {
  sessions!: Table<Session, string>;
  blobs!: Table<BlobRow, string>;
  constructor() {
    super('rallytrack');
    this.version(1).stores({ sessions: 'id, createdAt, fileHash', blobs: 'key' });
  }
}

export const db = new RallyDB();

/** Videos larger than this are not copied into IndexedDB (the user re-attaches the file). */
export const MAX_STORED_VIDEO_BYTES = 300 * 1024 * 1024;

export async function saveSession(s: Session, video?: Blob | null): Promise<Session> {
  let out = s;
  if (video && video.size <= MAX_STORED_VIDEO_BYTES) {
    const key = `video-${s.id}`;
    await db.blobs.put({ key, blob: video });
    out = { ...s, videoBlobKey: key };
  }
  await db.sessions.put(out);
  return out;
}

export const listSessions = () => db.sessions.orderBy('createdAt').reverse().toArray();

export async function getVideoBlob(key?: string): Promise<Blob | undefined> {
  if (!key) return undefined;
  return (await db.blobs.get(key))?.blob;
}

export async function deleteSession(id: string) {
  const s = await db.sessions.get(id);
  if (s?.videoBlobKey) await db.blobs.delete(s.videoBlobKey);
  await db.sessions.delete(id);
}

export const findByHash = (hash: string) => db.sessions.where('fileHash').equals(hash).first();

/** Cheap file fingerprint: size + first/last 1 MB hashed (avoids reading multi-GB files). */
export async function fileFingerprint(file: File): Promise<string> {
  const chunk = 1024 * 1024;
  const head = await file.slice(0, chunk).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - chunk)).arrayBuffer();
  const buf = new Uint8Array(head.byteLength + tail.byteLength + 8);
  buf.set(new Uint8Array(head), 0);
  buf.set(new Uint8Array(tail), head.byteLength);
  new DataView(buf.buffer).setFloat64(head.byteLength + tail.byteLength, file.size);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
