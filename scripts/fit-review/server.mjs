/** Position passes for built-in vector garments, separate from character saves. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { animalItems } from '../../public/like520/vector-studio/animalParts.js';
import { basewearItems } from '../../public/like520/vector-studio/basewear.js';
import { fitsBody, readFigure, studioBodies } from '../../public/like520/vector-studio/figure.js';
import { runReview, studio } from '../studio-review-server.mjs';

const {bodies, clothes} = JSON.parse(readFileSync(resolve(studio, 'figureShapes.json'), 'utf8'));
// The editor adds animal ears/tails and basewear at runtime. Glass legs
// inherit the body contour and don't support placement edits in readFigure.
const templates = [...clothes, ...animalItems, ...basewearItems].filter(item => studioBodies.some(body=>fitsBody(item, body)));
const signature = createHash('sha256').update(JSON.stringify({bodies, templates})).digest('hex');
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

export const review = {name:'fit', section:'clothes', title:'服饰定位工作台', signature, validate};
runReview(import.meta.url, review, 4196);
