/** Position passes for built-in vector garments, separate from character saves. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { animalItems } from '../../public/like520/vector-studio/animalParts.js';
import { basewearItems } from '../../public/like520/vector-studio/basewear.js';
import { fitsBody, headphoneFits, readFigure, studioBodies } from '../../public/like520/vector-studio/figure.js';
import { runReview, studio } from '../studio-review-server.mjs';

const {bodies, clothes} = JSON.parse(readFileSync(resolve(studio, 'figureShapes.json'), 'utf8'));
// The editor adds animal ears/tails and basewear at runtime. Glass legs
// inherit the body contour and don't support placement edits in readFigure.
const templates = [...clothes, ...animalItems, ...basewearItems].filter(item => studioBodies.some(body=>fitsBody(item, body)));
const fingerprint = fits => createHash('sha256').update(JSON.stringify({bodies, templates, fits})).digest('hex');
const signature = fingerprint(headphoneFits);
const beforeFits = fingerprint();

// Once an entire pass is built into the renderer, start the next pass from
// the new positions. Never mutate the artist's saved file or discard mixed work.
function restore(record) {
  if (record.base !== beforeFits || !Array.isArray(record.changes)) return record;
  const applied = Object.entries(headphoneFits).flatMap(([garment, bodies]) =>
    Object.entries(bodies).map(([body,edit]) => ({body, garment, id:garment+':whole', edit})));
  if (applied.length !== record.changes.length ||
      !applied.every(row => record.changes.some(saved => isDeepStrictEqual(saved,row)))) return record;
  return {...record, base:signature, changes:[]};
}
const parts = new Map(templates.flatMap(item => item.parts.map(part => [item.id+':'+part.key, item])));
const fields = new Set(['x','y','width','height','angle','flipX','plane','layer']);

function validate(rows) {
  const seen = new Set();
  return rows.map(row => {
    const {body, garment, id, edit} = row || {};
    const item = parts.get(id);
    if (!studioBodies.includes(body) || !item || item.id !== garment || !fitsBody(item, body)) throw Error('找不到对应的内置服饰部件');
    const key = body+':'+id;
    if (seen.has(key)) throw Error('同一素体的部件位置重复');
    seen.add(key);
    if (!edit || typeof edit !== 'object' || Array.isArray(edit) || !Object.keys(edit).length ||
        Object.keys(edit).some(field => !fields.has(field))) throw Error('仅可保存位置、大小、旋转、翻转与图层');
    // Require a lossless round trip through the actual editor's range checks.
    const clean = readFigure({body, edits:{[id]:edit}}).edits[id];
    if (Object.keys(edit).some(field => clean?.[field] !== edit[field])) throw Error('部件参数超出造型室的可调范围');
    return {body, id, garment, edit};
  });
}

export const review = {name:'fit', section:'clothes', title:'服饰定位工作台', signature, validate, restore};
runReview(import.meta.url, review, 4196);
