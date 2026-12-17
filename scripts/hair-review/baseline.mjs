import { createHash } from 'node:crypto';
import { hairPresets, hairPresetEdits } from '../../public/like520/vector-studio/hairPresets.js';
import { same } from './review.js';

export const defaultEdits = hairPresets.map(preset => hairPresetEdits(preset));

function fingerprint(presets, edits) {
  // Before per-look edits existed the signature covered only slot IDs and names.
  const data = edits.some(row => Object.keys(row).length) ? {presets, edits} : presets;
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
export const signature = fingerprint(hairPresets, defaultEdits);

// Recognize an entirely incorporated pass without rewriting the artist's files.
// Rebuild the prior baseline to verify even the looks absent from the diff.
export function forCurrentPresets(record) {
  if (record.base === signature) return record;
  const previous = hairPresets.slice(), previousEdits = defaultEdits.slice();
  const seen = new Set();
  for (const row of record.changes) {
    const i = row.index;
    if (!Number.isInteger(i) || !hairPresets[i] || seen.has(i) ||
        !same(row.after, hairPresets[i]) || !same(row.edits, defaultEdits[i]) ||
        !same(row.preview, {})) return record;
    seen.add(i);
    previous[i] = row.before;
    previousEdits[i] = row.beforeEdits ?? {};
  }
  if (fingerprint(previous, previousEdits) !== record.base) return record;
  return {...record, base:signature, changes:[]};
}
