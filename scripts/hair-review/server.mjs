/** Default hair combinations and edits for the local art workbench. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runReview, studio } from '../studio-review-server.mjs';
import { hairPresets } from '../../public/like520/vector-studio/hairPresets.js';
import { defaultEdits, forCurrentPresets, signature } from './baseline.mjs';
import { preferences } from './review.js';

const keys = ['fronthair','earhair','back1','back2','tuft'];
// Use the same catalog revision as the editor even when an artist adds a
// style while this local process is running.
function catalogIds() {
  return new Set(['shapes','wardrobeHair'].flatMap(file =>
    Object.keys(JSON.parse(readFileSync(resolve(studio, file + '.json'), 'utf8')))));
}

function checkRow(row, used, parts) {
  const i = row?.index;
  if (!Number.isInteger(i) || !hairPresets[i] || used.has(i)) throw Error('款式编号有误');
  used.add(i);
  const {after, edits, preview} = row;
  if (!after || typeof after.name !== 'string' || !after.name.trim() || after.name.length > 36) throw Error('请检查发型名称');
  const before = hairPresets[i];
  const changed = {};
  const style = {name:after.name.trim()};
  for (const slot of keys) {
    const id = after[slot];
    if (id !== null && (typeof id !== 'string' || !id.startsWith(slot + '_') || !parts.has(id))) throw Error('未知的发型部件');
    style[slot] = id;
    if (id !== before[slot]) changed[slot] = {from:before[slot], to:id};
  }
  if (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
      Object.keys(edits).some(id => !keys.some(slot => style[slot] === id))) throw Error('发片和组合不匹配');
  if (!preview || typeof preview !== 'object' || Array.isArray(preview) ||
      Object.keys(preview).some(key => !preferences.includes(key))) throw Error('未知的预览参数');
  if (style.name !== before.name) changed.name = {from:before.name, to:style.name};
  return {index:i, number:i+1, before, after:style, changed, beforeEdits:defaultEdits[i], edits, preview};
}

export const review = {
  name:'hair', section:'hair', title:'发型工作台', signature,
  metadata:{defaults:hairPresets, defaultEdits},
  restore:forCurrentPresets,
  validate(rows) {
    if (rows.length > hairPresets.length) throw Error('组合数量有误');
    const used = new Set(), parts = catalogIds();
    return rows.map(row => checkRow(row, used, parts));
  }
};

runReview(import.meta.url, review, 4178);
