import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

class TestDOMPoint {
  x: number; y: number;
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  matrixTransform(m: any) { return new TestDOMPoint(m.a * this.x + m.c * this.y + m.e, m.b * this.x + m.d * this.y + m.f); }
}
class TestDOMMatrix {
  a: number; b: number; c: number; d: number; e: number; f: number;
  constructor(init?: number[]) {
    if (Array.isArray(init)) [this.a, this.b, this.c, this.d, this.e, this.f] = init;
    else { this.a = 1; this.b = 0; this.c = 0; this.d = 1; this.e = 0; this.f = 0; }
  }
  multiply(o: TestDOMMatrix) {
    return new TestDOMMatrix([
      this.a * o.a + this.c * o.b, this.b * o.a + this.d * o.b,
      this.a * o.c + this.c * o.d, this.b * o.c + this.d * o.d,
      this.a * o.e + this.c * o.f + this.e, this.b * o.e + this.d * o.f + this.f,
    ]);
  }
  translate(tx = 0, ty = 0) { return this.multiply(new TestDOMMatrix([1, 0, 0, 1, tx, ty])); }
  scale(sx = 1, sy = sx) { return this.multiply(new TestDOMMatrix([sx, 0, 0, sy, 0, 0])); }
  rotate(deg = 0) {
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return this.multiply(new TestDOMMatrix([c, s, -s, c, 0, 0]));
  }
  inverse() {
    const det = this.a * this.d - this.b * this.c;
    return new TestDOMMatrix([
      this.d / det, -this.b / det, -this.c / det, this.a / det,
      (this.c * this.f - this.d * this.e) / det, (this.b * this.e - this.a * this.f) / det,
    ]);
  }
  transformPoint(p: { x: number; y: number }) { return new TestDOMPoint(p.x, p.y).matrixTransform(this); }
  static fromMatrix(m: any) { return new TestDOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]); }
}

beforeAll(() => {
  (globalThis as any).DOMPoint ??= TestDOMPoint;
  (globalThis as any).DOMMatrix ??= TestDOMMatrix;
});

const STUDIO_DIR = path.resolve('public/like520/vector-studio');
const studioModule = (name: string) => import(path.join(STUDIO_DIR, name).replaceAll('\\', '/'));
const read = (name: string) => JSON.parse(readFileSync(path.join(STUDIO_DIR, name), 'utf8'));
const figureShapes = read('figureShapes.json');
const authoredEntries = read('wardrobeLooks.json');

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('Chibi Vector Studio: curated full looks, category combinations, 灵感搭配 & 02 drape', () => {
  it('圣诞整套与散件在两种素体上共用同一批衣片和染色区，花环保持镂空，风衣后摆在身后', async () => {
    const {figureParts, figurePlane, figurePath, garmentPalette, garmentShelf, readFigure} = await studioModule('figure.js');
    const {expandLook} = await studioModule('wardrobeLooks.js');
    const looks = authoredEntries.filter((e: any) => e.name.startsWith('圣诞 · '));
    const ids = new Set(looks.flatMap((e: any) => Object.values(e.clothes).flat()));
    expect(looks).toHaveLength(4);
    expect(ids.size).toBe(40);
    const items = figureShapes.clothes.filter((g: any) => ids.has(g.id));
    expect(items).toHaveLength(40);
    expect(items.find((g: any) => g.id === 'cloth-359').sleepCap).toBe(true);
    for (const id of ['cloth-320', 'cloth-321', 'cloth-336', 'cloth-337', 'cloth-351']) {
      expect(garmentShelf(items.find((g: any) => g.id === id))).toBe('outer');
    }
    for (const look of looks) {
      expect(look).toMatchObject({tag: 'festive', collection: 'atelier'});
      for (const body of ['01', '02']) {
        const state = readFigure(JSON.parse(JSON.stringify({...expandLook(figureShapes, look).figure, body})));
        const parts = figureParts(figureShapes, state).filter((p: any) => p.garment);
        expect(new Set(parts.map((p: any) => p.garment))).toEqual(new Set(Object.values(look.clothes).flat()));
        for (const part of parts) {
          expect(figurePath(part)).not.toMatch(/NaN|undefined|Infinity/);
          if (['cloth-311', 'cloth-312'].includes(part.garment)) {
            expect(part.rings).toHaveLength(2);
            if (body === '02') expect(part.fit[0]).toBeCloseTo(part.fit[3], 5);
          }
          if (!part.regions?.length) continue;
          const colors = garmentPalette(part, '#234367').regionColors;
          expect(new Set(part.regions.map((r: any) => r.key)).size).toBe(part.regions.length);
          for (const region of part.regions) {
            expect(colors[region.key] ?? region.defaultColor).toMatch(/^#[0-9a-f]{6}$/i);
            if (!['studs', 'buttons'].includes(region.key)) continue;
            const path = body === '02' ? region.curveD02 : region.curveD;
            const points = [...path.split('Z')[0].matchAll(/([\d.]+),([\d.]+)/g)];
            const diameter = (axis: number) => {
              const values = points.map(p => Number(p[axis]));
              return (Math.max(...values) - Math.min(...values)) * (part.fit?.[axis === 1 ? 0 : 3] ?? 1);
            };
            expect(diameter(1)).toBeCloseTo(diameter(2), 2);
          }
        }
        for (const id of ['cloth-320', 'cloth-336']) {
          if (!parts.some((p: any) => p.garment === id)) continue;
          expect(figurePlane(parts.find((p: any) => p.id === id + ':lining'), state)).toBe('back');
        }
      }
    }
  });

  it('收藏恢复后仍能识别圣诞局部组合，单件替换外套只换对应胸针，再换整套不残留', async () => {
    const {readFigure} = await studioModule('figure.js');
    const {expandLook} = await studioModule('wardrobeLooks.js');
    const {garmentSnapshot, wearGarments, wearCombination, outfitCombinations} = await studioModule('personalCloset.js');
    const catalog = authoredEntries.map((e: any) => expandLook(figureShapes, e));
    const data = {...figureShapes, outfits: catalog};
    const holidays = catalog.filter((o: any) => o.name.startsWith('圣诞 · '));
    const groups = new Set();
    const saved = holidays.map((look: any) => {
      const initial = wearGarments(readFigure({body: '01'}), look.figure, 'outfit').figure;
      const snap = garmentSnapshot(initial, initial.clothes);
      const state = readFigure({...JSON.parse(JSON.stringify(snap)), body: '01'});
      for (const group of outfitCombinations(data, state).filter((g: any) => g.outfit)) {
        const combo = catalog.find((o: any) => o.source === group.source);
        expect(group.members).toEqual(Object.values(combo.figure.clothes).flat());
        groups.add(group.source);
      }
      return state;
    });
    expect(groups.size).toBe(8);
    const before = saved[0], previous = before.combinations.find((g: any) => g.source === 'set-ginger-coat');
    const coat = catalog.find((o: any) => o.source === 'set-holly-coat');
    const next = wearCombination(data, before, coat, previous, 'cloth-320', false).figure;
    expect(next.clothes.bow).toEqual(['cloth-314', 'cloth-322', 'cloth-312']);
    expect(next.clothes.coat).toEqual(['cloth-313', 'cloth-316', 'cloth-336']);
    expect(wearGarments(next, holidays[2].figure, 'outfit').figure.clothes).toEqual(holidays[2].figure.clothes);
  });

  it('逐层跨过后发、身体和五官，保存重开后保持手动顺序与辅料的位置', async () => {
    const {figureParts, readFigure} = await studioModule('figure.js');
    const {studioLayers, moveStudioLayer} = await studioModule('trimEditor.js');
    const bow = 'cloth-12:whole';
    let state = readFigure({body:'01', clothes:{back:'cloth-79', sleeve:'cloth-15', bow:'cloth-12', headwear:'cloth-119'},
      trims:[{id:'trim-1', host:bow, kind:'button', points:[[12,18]]}]});
    const rows = () => studioLayers(figureShapes, state, figureParts(figureShapes,state));
    const ids = () => rows().map((r:any) => r.id);
    const other = ids().filter((id:string) => id !== bow);
    const move = (direction: number|string) => {
      const before = structuredClone(state);
      const next = moveStudioLayer(state,figureParts(figureShapes,state),rows(),bow,direction);
      expect(state).toEqual(before);
      state = readFigure(JSON.parse(JSON.stringify(next)));
      expect(ids().filter((id:string) => id !== bow)).toEqual(other);
    };
    move('bottom');
    expect(ids()[0]).toBe(bow);
    for(let i=1;i<=other.length;i++){
      move(1);
      expect(ids().indexOf(bow)).toBe(i);
      if(other[i]==='skin') expect(state.edits[bow].plane).toBe('behindHead');
    }
    for(let i=other.length-1;i>=0;i--){
      move(-1);
      expect(ids().indexOf(bow)).toBe(i);
    }
    move('top');
    expect(ids().at(-1)).toBe(bow);
  });

  it('领结逐层移动时保留叠穿、同层裁片、辅料和其他区域的顺序', async () => {
    const {figureParts, figurePlane, figureLayer, readFigure} = await studioModule('figure.js');
    const {moveFigureLayer} = await studioModule('trimEditor.js');
    const bow = 'cloth-12:whole', copy = 'cloth-12-copy-2:whole';
    const initial = readFigure({
      body: '01',
      clothes: {back: 'cloth-79', sleeve: 'cloth-15', bow: ['cloth-12', 'cloth-12-copy-2'], headwear: 'cloth-119'},
      trims: [{id: 'trim-1', host: bow, kind: 'button', points: [[12, 18]]}],
      edits: {[bow]: {x: 6, color: '#552218'}, 'cloth-119:right': {plane: 'back', layer: 20}},
    });
    const order = (state: any, plane = 'clothes') => {
      const parts = figureParts(figureShapes, state);
      return parts.filter((p: any) => p.slot && figurePlane(p, state) === plane)
        .sort((a: any, b: any) => figureLayer(a, state, parts) - figureLayer(b, state, parts))
        .map((p: any) => p.id);
    };
    const move = (state: any, id: string, direction: number | string) => {
      const before = structuredClone(state);
      const next = moveFigureLayer(state, figureParts(figureShapes, state), id, direction);
      expect(state).toEqual(before);
      const restored = readFigure(JSON.parse(JSON.stringify(next)));
      for (const plane of ['back', 'front']) expect(order(restored, plane)).toEqual(order(initial, plane));
      expect(restored.clothes).toEqual(initial.clothes);
      expect(restored.trims).toEqual(initial.trims);
      return restored;
    };
    const left = 'cloth-15:left', right = 'cloth-15:right', trim = 'trim-1:whole';
    expect(order(initial)).toEqual([left, right, bow, trim, copy]);
    const raised = move(initial, bow, 1);
    expect(order(raised)).toEqual([left, right, trim, bow, copy]);
    expect(raised.edits[bow]).toMatchObject(initial.edits[bow]);
    expect(Object.keys(raised.edits).sort()).toEqual([...Object.keys(initial.edits), trim].sort());
    expect(order(move(raised, bow, -1))).toEqual(order(initial));
    const tied = move(initial, bow, -1);
    expect(order(tied)).toEqual([left, bow, right, trim, copy]);
    expect(order(move(tied, bow, 'top'))).toEqual([left, right, trim, copy, bow]);
    expect(order(move(initial, trim, 'bottom'))).toEqual([trim, left, right, bow, copy]);
    expect(moveFigureLayer(initial, figureParts(figureShapes, initial), copy, 1)).toBe(initial);
  });

  it('layers the removable sash between the trousers and conductor jacket on either body', async () => {
    const { figureParts, figureLayer, readFigure } = await studioModule('figure.js');
    const { expandLook } = await studioModule('wardrobeLooks.js');
    const looks = authoredEntries.filter((l: any) => [l.clothes.coat].flat().includes('cloth-265'));
    expect(looks.map((l: any) => l.name)).toEqual(['夜航指挥家']);
    for (const body of ['01', '02']) {
      const state = readFigure({ ...expandLook(figureShapes, looks[0]).figure, body });
      const parts = figureParts(figureShapes, state);
      const layer = (id: string) => figureLayer(parts.find((p: any) => p.id === id), state, parts);
      const sash = layer('cloth-265:whole');
      expect(sash).toBeGreaterThan(layer('cloth-197:left'));
      expect(sash).toBeGreaterThan(layer('cloth-197:right'));
      expect(sash).toBeLessThan(layer('cloth-254:whole'));
      expect(layer('cloth-254:whole')).toBeLessThan(layer('cloth-256:whole'));
      expect(state.clothes.coat).toEqual(['cloth-254', 'cloth-265']);
    }
  });

  it('authors rich full looks and per-category combinations from valid slots and color regions', async () => {
    const { fitsBody, garmentTemplate, outfitFitsBody, readFigure, wornStyles } = await studioModule('figure.js');
    const { setShelf, wearCombination } = await studioModule('personalCloset.js');
    const { expandLook, lookTag, lookTags } = await studioModule('wardrobeLooks.js');

    const fullLooks = authoredEntries.filter((l: any) => !l.source);
    const categoryCombos = authoredEntries.filter((l: any) => l.source);

    const names = authoredEntries.map((l: any) => l.name);
    expect(new Set(names).size).toBe(names.length);

    const builtIn = figureShapes.outfits.filter((o: any) => !o.source).map((o: any) => o.name);
    expect(fullLooks.map((l: any) => l.name).filter((n: string) => builtIn.includes(n))).toEqual([]);

    const tags = new Set(lookTags.map(([key]: string[]) => key));
    const studioLooks = fullLooks.filter((l: any) => outfitFitsBody(figureShapes, l.clothes, '01'));
    const originalLooks = fullLooks.filter((l: any) => outfitFitsBody(figureShapes, l.clothes, 'original'));
    expect(studioLooks.length).toBeGreaterThanOrEqual(34);
    expect(originalLooks.length).toBeGreaterThanOrEqual(5);
    expect(categoryCombos.length).toBeGreaterThanOrEqual(24);

    const validShelves = new Set(['coat', 'outer', 'bottom', 'collar', 'headwear']);
    const sources = categoryCombos.map((c: any) => c.source);
    expect(new Set(sources).size).toBe(sources.length);

    for (const entry of authoredEntries) {
      if (!entry.source) {
        expect(tags.has(entry.tag), entry.name).toBe(true);
        expect(lookTag(entry)).toBe(entry.tag);
      } else {
        expect(entry.source).toMatch(/^set-[\w-]+$/);
        expect(validShelves.has(entry.shelf), entry.name).toBe(true);
      }
      const ids = Object.values(entry.clothes).flatMap(wornStyles) as string[];
      expect(ids.length, entry.name).toBeGreaterThanOrEqual(entry.source ? 2 : 4);
      if (outfitFitsBody(figureShapes, entry.clothes, '01') && !outfitFitsBody(figureShapes, entry.clothes, 'original')) {
        expect(ids, entry.name).not.toContain('cloth-113');
      }
      for (const [slot, worn] of Object.entries(entry.clothes)) {
        for (const id of wornStyles(worn)) expect(garmentTemplate(figureShapes, id)?.slot, `${entry.name} ${id}`).toBe(slot);
      }
      expect(['01', 'original'].some(body => ids.every(id => fitsBody(garmentTemplate(figureShapes, id), body))), entry.name).toBe(true);
      for (const id of Object.keys(entry.colors || {})) expect(ids, `${entry.name} colours ${id}`).toContain(id);

      const expanded = expandLook(figureShapes, entry);
      expect(expanded.figure.clothes).toEqual(entry.clothes);
      if (entry.source) expect(setShelf(figureShapes, expanded)).toBe(entry.shelf);
      for (const [key, edit] of Object.entries(expanded.figure.edits) as [string, any][]) {
        const [id, partKey] = key.split(':');
        const part = garmentTemplate(figureShapes, id).parts.find((p: any) => p.key === partKey);
        expect(part, `${entry.name} ${key}`).toBeTruthy();
        expect(edit.color ?? '#000000').toMatch(/^#[0-9a-f]{6}$/);
        const regions = new Set((part.regions || []).map((r: any) => r.key));
        for (const region of Object.keys(edit.regionColors || {})) expect(regions.has(region), `${entry.name} ${key} ${region}`).toBe(true);
      }
    }

    const data = { ...figureShapes, outfits: [...figureShapes.outfits, ...categoryCombos.map((c: any) => expandLook(figureShapes, c))] };
    const berrySkirt = data.outfits.find((o: any) => o.source === 'set-berry-skirt');
    const strawberrySkirt = data.outfits.find((o: any) => o.source === 'cloth-62');
    const worn1 = wearCombination(data, { body: '01', symmetry: true, clothes: {}, edits: {} }, berrySkirt, null, '', false);
    expect(worn1.figure.edits['cloth-182:whole']?.color).toBe('#6b8cd0');
    const reloaded = readFigure(worn1.figure);
    expect(reloaded.combinations).toEqual([{ source: 'set-berry-skirt', members: ['cloth-181', 'cloth-182'] }]);
    const worn2 = wearCombination(data, reloaded, strawberrySkirt, reloaded.combinations[0], 'cloth-182', false);
    expect(worn2.figure.edits['cloth-182:whole']).toBeUndefined();
  });

  it('整套配色在所有兼容素体上按预设的明暗关系联动每件衣物和叠穿副本', async () => {
    const { figureParts, outfitFitsBody, paletteTint, readFigure, wornStyles } = await studioModule('figure.js');
    const { expandLook, lookPalette } = await studioModule('wardrobeLooks.js');
    const { wearGarments } = await studioModule('personalCloset.js');
    const { bodysuit } = await studioModule('basewear.js');
    const looks = [
      { name: bodysuit.name, clothes: { coat: bodysuit.id } },
      ...figureShapes.outfits, read('harbor-sailor.json'),
      ...authoredEntries.map((entry: any) => expandLook(figureShapes, entry)),
    ].filter(outfit => !outfit.source);
    expect(looks.length).toBeGreaterThanOrEqual(100);
    for (const outfit of looks) {
      const look = outfit.figure || { clothes: outfit.clothes, edits: {}, trims: [] };
      const bodies = ['01', '02', 'original'].filter(body => outfitFitsBody(figureShapes, look.clothes, body));
      expect(bodies.length, outfit.name).toBeGreaterThan(0);
      for (const body of bodies) {
        const state = wearGarments(readFigure({ body }), look, 'outfit').figure;
        const parts = figureParts(figureShapes, state);
        const lead = wornStyles(look.clothes.coat).findLast((id: string) => id !== 'cloth-176');
        const { main, apply } = lookPalette(look, parts, lead);
        const tone = '#5394bc', label = body + ' ' + outfit.name;
        const paint = paletteTint(state.edits[main.id]?.color || main.color, tone);
        const dyed = apply(state, tone);
        expect(dyed.edits[main.id]?.color || main.color, label).toBe(tone);
        expect(apply(dyed, tone), label).toBe(dyed);
        for (const part of parts.filter((p: any) => p.garment)) {
          const original = state.edits[part.id] || {};
          expect(dyed.edits[part.id]?.color || part.color, label + ' ' + part.id).toBe(paint(original.color || part.color));
          if (original.unifiedRegions) expect(dyed.edits[part.id].unifiedRegions).toBe(true);
        }
      }
    }
  });

  it.each(['01', '02'])('青竹羽织在素体 %s 上配深木底蓝黑绳木屐，旧款配色和特殊身体的鞋子不变', async body => {
    const {figureParts, readFigure} = await studioModule('figure.js');
    const {expandLook, lookPalette} = await studioModule('wardrobeLooks.js');
    const {wearGarments} = await studioModule('personalCloset.js');
    const template = figureShapes.clothes.find((g: any) => g.id === 'cloth-93');
    const look = expandLook(figureShapes, authoredEntries.find((l: any) => l.name === '青竹羽织')).figure;
    const state = wearGarments(readFigure({body}), look, 'outfit').figure;
    const parts = figureParts(figureShapes, state);
    expect(state.clothes.shoe).toBe(template.id);
    const dyed = lookPalette(look, parts, 'cloth-279').apply(state, '#25334f');
    for (const part of template.parts) {
      const key = template.id + ':' + part.key;
      expect(state.edits[key]).toMatchObject({color:'#513729', regionColors:{'tone-1':'#17223b'}});
      expect(dyed.edits[key].regionColors['tone-1']).not.toBe(dyed.edits[key].color);
      expect(part.regions[0].defaultColor).toBe('#7a2433');
    }
    expect(readFigure(JSON.parse(JSON.stringify(state)))).toEqual(state);
    for (const specialBody of ['deer','snake']) {
      const current = readFigure({body,specialBody,clothes:{shoe:'cloth-22'}});
      const special = wearGarments(current, look, 'outfit').figure;
      expect(special.clothes.shoe).toBe('cloth-22');
      expect(figureParts(figureShapes,special).some((p: any) => p.slot === 'shoe')).toBe(false);
    }
  });

  it.each(['#25334f', '#f7a8c4', '#eb5b8d'])('白色睡衣选 %s 后保留褶影、配色辅料、绒边和分区', async tone => {
    const { figureParts, garmentPalette, readFigure, regionColor } = await studioModule('figure.js');
    const { expandLook, lookPalette } = await studioModule('wardrobeLooks.js');
    const { wearGarments } = await studioModule('personalCloset.js');
    const brightness = (color: string) => {
      const [r, g, b] = color.slice(1).match(/../g)!.map(hex => parseInt(hex, 16));
      return .299 * r + .587 * g + .114 * b;
    };
    for (const body of ['01', '02']) {
      for (const [name, lead] of [['莓糖', 'cloth-285'], ['云朵', 'cloth-291']]) {
        const entry = authoredEntries.find((o: any) => o.name === '晚安睡衣 · ' + name);
        const look = expandLook(figureShapes, entry).figure;
        const state = wearGarments(readFigure({ body }), look, 'outfit').figure;
        const parts = figureParts(figureShapes, state);
        const { main, apply } = lookPalette(look, parts, lead);
        const dyed = apply(state, tone);
        const single = garmentPalette(main, tone);
        expect(single.color).toBe(tone);
        expect(dyed.edits[main.id].color).toBe(tone);
        for (const region of main.regions) {
          expect(regionColor(main, region, single)).toBe(regionColor(main, region, dyed.edits[main.id]));
        }
        const white = dyed.edits[name === '云朵' ? 'cloth-289:left' : 'cloth-284:whole'];
        expect(white.color).not.toBe('#ffffff');
        expect(brightness(white.color) - brightness(white.regionColors.shadow)).toBeGreaterThan(5);
        const pastel = dyed.edits[name === '云朵' ? 'cloth-295:whole' : 'cloth-285:left'];
        expect(pastel.color).not.toBe('#feeff7');
        expect(Math.abs(brightness(pastel.color) - brightness(white.color))).toBeGreaterThan(16);
        if (tone === '#25334f') {
          for (const color of [white.color, pastel.color]) {
            expect(parseInt(color.slice(5), 16) - parseInt(color.slice(1, 3), 16)).toBeGreaterThan(30);
          }
        }
        const slipper = parts.find((p: any) => p.slot === 'shoe');
        const fluff = slipper.regions.find((r: any) => r.key === 'fluff');
        expect(regionColor(slipper, fluff, dyed.edits[slipper.id])).toBe('#ffffff');
        expect(apply(dyed, tone)).toBe(dyed);
        expect(readFigure(JSON.parse(JSON.stringify(dyed)))).toEqual(dyed);
      }
    }
  });

  it('交襟礼服的金色滚边随整件换色并能从作品还原', async () => {
    const { figureParts, garmentPalette, readFigure } = await studioModule('figure.js');
    const state = readFigure({ body: '01', clothes: { coat: 'cloth-254' } });
    const coat = figureParts(figureShapes, state).find((p: any) => p.slot === 'coat');
    state.edits[coat.id] = garmentPalette(coat, '#f7a8c4');
    const gold = state.edits[coat.id].regionColors.lapelGold;
    expect(gold).toMatch(/^#[a-f0-9]{6}$/);
    expect(readFigure(JSON.parse(JSON.stringify(state))).edits[coat.id].regionColors.lapelGold).toBe(gold);
  });

  it('晴港水手服换色保留袖口和两道袜纹的配色关系，不影响旧配饰、轮廓、贴图和衣柜往返', async () => {
    const { changeFigure, figureParts, readFigure } = await studioModule('figure.js');
    const { lookPalette } = await studioModule('wardrobeLooks.js');
    const { garmentSnapshot, validateClosetRecord, wearClosetRecord } = await studioModule('personalCloset.js');
    const sailor = read('harbor-sailor.json');
    const current = readFigure({
      body: '01', symmetry: false, clothes: { headwear: 'cloth-29' },
      trims: [{ id: 'trim-1', kind: 'button', host: 'cloth-29:whole', points: [[12, 18]] }],
      edits: { 'trim-1:whole': { color: '#dcba16' }, 'cloth-29:whole': { color: '#672849' },
        'cloth-79:whole': { color: '#381989' }, '01:head': { color: '#ffdece' } },
    });
    const state = wearClosetRecord(figureShapes, current, sailor).figure;
    const skirt = state.edits['cloth-28:whole'];
    skirt.texture = 'data:image/png;base64,iVBORw0KGgo=';
    skirt.points[0][0] += 2;
    const before = structuredClone(state);
    const palette = (s: any) => lookPalette(sailor.figure, figureParts(figureShapes, s), 'cloth-25');
    const { apply } = palette(state);
    const tone = '#f7a8c4', dyed = apply(state, tone), edits = dyed.edits;
    expect(state).toEqual(before);
    expect(apply(dyed, tone)).toBe(dyed);
    const single = changeFigure(figureShapes, dyed, 'cloth-27:left', { color: '#25334f' });
    expect(single.edits['cloth-27:left'].color).toBe('#25334f');
    expect(single.edits['cloth-27:right'].color).toBe(tone);
    expect(palette(single).apply(single, tone).edits['cloth-27:left'].color).toBe(tone);
    const blue = apply(state, '#25334f');
    expect(palette(blue).apply(blue, tone)).toEqual(dyed);
    for (const key of Object.keys(current.edits)) expect(edits[key]).toEqual(current.edits[key]);
    expect(edits['cloth-28:whole']).toMatchObject({ texture: skirt.texture, points: skirt.points, foldDepth: skirt.foldDepth });
    expect(edits['cloth-26:whole'].color).not.toBe(state.edits['cloth-26:whole'].color);
    expect(edits['cloth-12:whole'].regionColors.edge).not.toBe(state.edits['cloth-12:whole'].regionColors.edge);
    for (const side of ['left', 'right']) {
      expect(edits['cloth-27:' + side]).toMatchObject({ color: tone, regionColors: { cuff: edits['cloth-26:whole'].color } });
      const stripes = dyed.trims.filter((t: any) => t.host === 'cloth-19:' + side);
      expect(stripes.map((t: any) => edits[t.id + ':whole'].color)).toEqual([edits['cloth-28:whole'].color, edits['cloth-12:whole'].color]);
    }
    expect(readFigure(JSON.parse(JSON.stringify(dyed)))).toEqual(dyed);
    const item = { ...sailor, figure: garmentSnapshot(dyed, dyed.clothes) };
    const restored = validateClosetRecord(JSON.parse(JSON.stringify(item)), figureShapes);
    expect(wearClosetRecord(figureShapes, readFigure({ body: '02' }), restored).figure.edits).toEqual(item.figure.edits);
  });

  it('builds coordinated random looks that always fit the chosen body', async () => {
    const { garmentTemplate, outfitFitsBody, wornStyles } = await studioModule('figure.js');
    const { inspiredLook } = await studioModule('wardrobeLooks.js');
    const loose = new Set(['cloth-161', 'cloth-163', 'cloth-170', 'cloth-172', 'cloth-174', 'cloth-176']);
    for (const body of ['original', '01', '02']) {
      for (let seed = 1; seed <= 120; seed++) {
        const look = inspiredLook(figureShapes, body, seeded(seed * 31 + body.length));
        const clothes = look.figure.clothes;
        const ids = Object.values(clothes).flatMap(wornStyles) as string[];
        expect(outfitFitsBody(figureShapes, clothes, body), `${body} ${seed}`).toBe(true);
        expect(clothes.coat, `${body} ${seed} needs a top`).toBeTruthy();
        expect(clothes.shoe, `${body} ${seed} needs shoes`).toBeTruthy();
        expect(new Set(ids).size).toBe(ids.length);
        for (const [slot, worn] of Object.entries(clothes)) {
          for (const id of wornStyles(worn)) expect(garmentTemplate(figureShapes, id).slot).toBe(slot);
        }
        if (body !== 'original') {
          expect(wornStyles(clothes.coat).some((id: string) => !loose.has(id))).toBe(true);
          if (ids.includes('cloth-163')) expect(ids).toContain('cloth-162');
          if (ids.includes('cloth-172')) expect(ids).toContain('cloth-171');
          if (ids.includes('cloth-174')) expect(ids).toContain('cloth-173');
        }
        for (const id of ids) {
          const basic = Number(id.slice('cloth-'.length));
          if (basic >= 10 && basic <= 28) {
            expect(Object.keys(look.figure.edits).some(key => key.startsWith(id + ':')), [body, seed, id].join(' ')).toBe(true);
          }
        }
      }
    }
  });

  it('drapes trousers, long coats and skirts straight from the waist on body 02 without hip bulge or ankle pinch', async () => {
    const { changeFigure, figureParts, figurePath, figurePoints, figurePose, readFigure } = await studioModule('figure.js');
    const { sampleRings } = await studioModule('curves.js');

    const outerSpan = (body: string, slot: string, id: string, fracs: number[]) => {
      const state = { body, symmetry: true, clothes: { [slot]: id }, edits: {} };
      const part = figureParts(figureShapes, state).find((p: any) => p.id === id + ':whole');
      const m = figurePose(part, {});
      const ring = sampleRings(figurePath(part, {}))[0].map(([x, y]: number[]) => {
        const q = new TestDOMPoint(x, y).matrixTransform(m);
        return [q.x, q.y];
      });
      const ys = ring.map((pt: number[]) => pt[1]);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      return fracs.map(f => {
        const y = minY + (maxY - minY) * f;
        const hits: number[] = [];
        for (let i = 1; i < ring.length; i++) {
          const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
          if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) hits.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
        }
        return { y, left: Math.min(...hits), right: Math.max(...hits) };
      });
    };

    const pants02 = outerSpan('02', 'bottom', 'cloth-23', [0.05, 0.25, 0.45, 0.65, 0.85, 0.95]);
    const topP = pants02[0], botP = pants02.at(-1)!;
    for (const row of pants02) {
      const t = (row.y - topP.y) / (botP.y - topP.y);
      const expectedLeft = topP.left + (botP.left - topP.left) * t;
      expect(Math.abs(row.left - expectedLeft)).toBeLessThan(0.35);
    }

    const coat02 = outerSpan('02', 'coat', 'cloth-173', [0.4, 0.55, 0.7, 0.85, 0.92]);
    for (let i = 1; i < coat02.length; i++) {
      expect(coat02[i].left).toBeLessThan(coat02[i - 1].left);
      expect(coat02[i].right).toBeGreaterThan(coat02[i - 1].right);
    }

    const lantern01 = outerSpan('01', 'bottom', 'cloth-94', [0.8]);
    const lantern02 = outerSpan('02', 'bottom', 'cloth-94', [0.8]);
    expect(Math.abs(lantern02[0].left - lantern01[0].left)).toBeLessThan(1.2);

    const base = { body: '02', symmetry: true, clothes: { bottom: 'cloth-23' }, edits: {} };
    const part = figureParts(figureShapes, base).find((p: any) => p.id === 'cloth-23:whole');
    const pts = figurePoints(part, {}).map((p: number[]) => [...p]);
    pts[1][0] -= 5;
    const edited = readFigure(changeFigure(figureShapes, base, part.id, { points: pts, edge: 1 }));
    const roundTripped = figurePoints(figureParts(figureShapes, edited).find((p: any) => p.id === part.id), edited.edits[part.id]);
    expect(roundTripped[1][0]).toBeCloseTo(pts[1][0], 2);
    expect(roundTripped[1][1]).toBeCloseTo(pts[1][1], 2);
  });
});
