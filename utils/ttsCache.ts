/**
 * Shared long-term cache for MiniMax TTS audio.
 *
 * Keying strategy: callers build a plain object describing the request
 * (text + voice settings + model + language_boost, etc.), hash it, and use the
 * resulting string as the IndexedDB key. Two callers that send the same
 * effective request reuse the same cached audio, regardless of which app
 * (Chat / Date / Call / VoiceDesigner) generated it first.
 *
 * Reads never rewrite audio. Chat-only recordings are committed with their
 * message references. Other callers keep a long-lived entry in assets.
 */
import type { MessageTtsLookup } from './messageVoiceStorage';
import { DB } from './db';

// cyrb53: fast non-crypto 64-bit hash. Collisions are astronomically unlikely
// for the number of distinct (text, voice-config) pairs a user will generate.
function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

// Deterministic JSON: sorts object keys so equivalent objects hash identically
// regardless of insertion order.
function stableStringify(value: any): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

export function hashTtsParams(params: any): string {
  return 'tts_' + cyrb53(stableStringify(params));
}

interface TtsCacheEntry {
  blob: Blob;
  createdAt: number;
  version?: string;
}

export async function getCachedTts(key: string, messageLookup?: MessageTtsLookup): Promise<Blob | null> {
  try {
    const entry = (await DB.getAssetRaw(key)) as TtsCacheEntry | null;
    messageLookup?.({ key, version: entry?.version ?? entry?.createdAt });
    if (!entry || !(entry.blob instanceof Blob)) return null;
    return entry.blob;
  } catch {
    messageLookup?.({ key });
    return null;
  }
}

export async function saveCachedTts(key: string, blob: Blob): Promise<void> {
  try {
    await DB.cacheTtsIfMissing(key, { blob, createdAt: Date.now() });
  } catch (e) {
    console.warn('[TTS cache] save failed', e);
  }
}
