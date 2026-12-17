import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const studio = path.resolve('public/like520/vector-studio');
const load = (name: string) => import(path.join(studio, name + '.js').split(path.sep).join('/'));
const shapes = JSON.parse(readFileSync(path.join(studio, 'figureShapes.json'), 'utf8'));
const button = (id: string, host: string) => ({id, host, kind: 'button', points: [[12, 18]]});

afterEach(() => vi.unstubAllGlobals());

it('换整套只替换提供的槽，保持未换的副本、分片、辅料与组合，保存后仍一致', async () => {
    const {readFigure} = await load('figure');
    const {wearClosetRecord, validateClosetRecord} = await load('personalCloset');
    const head = 'cloth-119-copy-2';
    const current = readFigure({
        body: '01',
        clothes: {headwear: ['cloth-119', head], coat: ['cloth-254', 'cloth-265'], back: 'cloth-79'},
        edits: {
            'cloth-119:left': {removed: true},
            'cloth-119:right': {x: 6, angle: 12, layer: 8, plane: 'back', color: '#332211'},
            [head + ':right']: {width: 127, regionColors: {'tone-1': '#acacac'}},
            'trim-1:whole': {color: '#bb9955'},
            'cloth-254:whole': {color: '#ee33aa'},
            '01:head': {color: '#faeecc'},
        },
        trims: [button('trim-1', head + ':right'), button('trim-2', 'cloth-254:whole')],
        combinations: [{source: 'set-existing', members: [head, 'cloth-254', 'cloth-265']}],
    });
    const saved = validateClosetRecord({version: 1, kind: 'outfit', name: '礼服', figure: {
        clothes: {coat: 'cloth-254', bottom: 'cloth-197'},
        trims: [button('trim-1', 'cloth-254:whole')],
        edits: {'trim-1:whole': {color: '#ee5588'}},
        combinations: [{source: 'set-new', members: ['cloth-254', 'cloth-197']}],
    }}, shapes);
    const before = structuredClone(current);
    const applied = wearClosetRecord(shapes, current, saved).figure;
    const result = readFigure(JSON.parse(JSON.stringify(applied)));
    expect(result.clothes).toEqual({...before.clothes, coat: 'cloth-254', bottom: 'cloth-197'});
    expect(result.edits['cloth-254:whole']).toBeUndefined();
    for (const [key, value] of Object.entries(before.edits)) {
        if (key !== 'cloth-254:whole') expect(result.edits[key]).toEqual(value);
    }
    expect(result.trims).toHaveLength(2);
    expect(result.trims[0]).toEqual(before.trims[0]);
    expect(result.edits[result.trims[1].id + ':whole'].color).toBe('#ee5588');
    expect(result.combinations).toEqual([...saved.figure.combinations, {source: 'set-existing', members: [head]}]);
    expect(current).toEqual(before);
});

it('连衣裙不给旧裤子留叠层，明示的下装仍生效，卸下的配饰不会从编辑记录复活', async () => {
    const {wearGarments, removeWorn, withWornClothes} = await load('personalCloset');
    const {createSullyProject} = await load('sullyLook');
    const current = removeWorn(createSullyProject().figure, new Set(['cloth-119']));
    const wear = (state: unknown, clothes: object) => wearGarments(state, {clothes, edits: {}, trims: []}, 'outfit').figure;
    expect(current.edits['cloth-119:whole']).toBeDefined();
    const dress = wear(current, {coat: ['cloth-160', 'cloth-161']});
    expect(dress.clothes.headwear).toBeUndefined();
    expect(dress.clothes.bottom).toBeUndefined();
    expect(dress.clothes.back).toBe('cloth-79');
    expect(wear(current, {coat: 'cloth-160', bottom: 'cloth-63'}).clothes.bottom).toBe('cloth-63');
    expect(wear(current, {coat: 'cloth-185'}).clothes.sleeve).toBeUndefined();
    expect(wear(current, {back: []}).clothes.back).toBeUndefined();
    expect(wear(withWornClothes(current, {}), {shoe: 'cloth-190'}).clothes).toEqual({shoe: 'cloth-190'});
});

it('自制头饰的贴图、挂点与编辑随衣柜存档往返，替换后不自动戴回', async () => {
    const {wearGarments, garmentSnapshot, validateClosetRecord, wearClosetRecord} = await load('personalCloset');
    const {readFigure} = await load('figure');
    const id = 'cloth-9' + '3'.repeat(39);
    const custom = {
        garmentArt: {name: '纸星', group: 'headwear', body: '01', bounds: [2, 4, 26, 30], mount: [1, 0, 0, 1, 9, 2]},
        texture: 'data:image/png;base64,iVBORw0KGgo=',
        x: 12, angle: -3, plane: 'front',
    };
    const base = readFigure({body: '01', clothes: {headwear: id}, edits: {[id + ':whole']: custom}});
    const apply = (state: unknown, clothes: object) => wearGarments(state, {clothes, edits: {}, trims: []}, 'outfit').figure;
    const worn = apply(base, {coat: 'cloth-254'});
    const record = validateClosetRecord({version: 1, kind: 'outfit', name: '星夜', figure: garmentSnapshot(worn, worn.clothes)}, shapes);
    const restored = wearClosetRecord(shapes, readFigure({body: '02'}), record).figure;
    expect(restored.clothes.headwear).toBe(id);
    expect(restored.edits[id + ':whole']).toMatchObject(custom);
    const changed = apply(restored, {headwear: 'cloth-119'});
    expect(apply(changed, {coat: 'cloth-25'}).clothes.headwear).toBe('cloth-119');
});

it('删除自制衣服同时清理在穿副本和辅料，保留其他衣物、撤销快照与衣柜收藏', async () => {
    const {deleteUploadedGarment, garmentSnapshot} = await load('personalCloset');
    const {readFigure} = await load('figure');
    const id = 'cloth-9' + '8'.repeat(39), copy = id + '-copy-2';
    const upload = {
        garmentArt: {name: '头饰', group: 'headwear', body: '01', bounds: [2, 4, 26, 30], mount: [1, 0, 0, 1, 9, 2]},
        texture: 'data:image/png;base64,iVBORw0KGgo=',
    };
    const state = readFigure({
        body: '01', clothes: {headwear: [id, copy, 'cloth-119']},
        edits: {[id + ':whole']: upload, [copy + ':whole']: upload, 'trim-1:whole': {color: '#bb9955'}},
        trims: [button('trim-1', id + ':whole'), button('trim-2', copy + ':whole'), button('trim-3', 'cloth-119:left')],
    });
    const before = structuredClone(state);
    const saved = garmentSnapshot(state, {headwear: id});
    const result = readFigure(JSON.parse(JSON.stringify(deleteUploadedGarment(state, id))));
    expect(result.clothes).toEqual({headwear: 'cloth-119'});
    expect(result.edits).toEqual({});
    expect(result.trims).toEqual([before.trims[2]]);
    expect(state).toEqual(before);
    expect(saved.edits[id + ':whole']).toMatchObject(upload);
});

function useLocalAssets() {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('fetch', async (url: URL) => {
        const file = path.basename(url.pathname);
        const source = file === 'manifest.json' ? path.resolve(studio, '../parts', file) : path.join(studio, file);
        return new Response(readFileSync(source, 'utf8'));
    });
}

it('挑穿搭切换发型和素体时也保留猫耳和尾巴，只有带头饰的款式才会替换猫耳', async () => {
    useLocalAssets();
    const {createSullyProject, seedQuickVectorProject} = await load('petRuntime');
    const base = createSullyProject();
    base.figure.edits['cloth-119:whole'].x = 8;
    base.figure.edits['cloth-79:whole'].tailBend = -18;
    const keep = await seedQuickVectorProject('白帆', base, {body: '01'});
    const reset = await seedQuickVectorProject('白帆', base, {body: '02', resetFace: true});
    expect(keep.selected).toEqual(base.selected);
    expect(reset.selected.fronthair).not.toBe(base.selected.fronthair);
    expect(reset.figure.body).toBe('02');
    for (const worn of [keep, reset]) {
        expect(worn.figure.clothes).toMatchObject({headwear: 'cloth-119', back: 'cloth-79', coat: 'cloth-25'});
        expect(worn.figure.edits['cloth-119:whole']).toMatchObject({x: 8, color: '#29262d'});
        expect(worn.figure.edits['cloth-79:whole']).toMatchObject({tailBend: -18, color: '#2a2630'});
    }
    const next = await seedQuickVectorProject('樱花野餐日', reset);
    expect(next.figure.clothes.headwear).toBe('cloth-82');
    expect(next.figure.clothes.back).toBe('cloth-79');
    expect(base.figure.clothes.coat).toEqual(['cloth-254', 'cloth-265']);
});

it('少年衣橱在两种素体共用十二套，保留猫尾和原单品，06 使用 01 的直筒裤型', async () => {
    useLocalAssets();
    const {listQuickVectorLooks, seedQuickVectorProject, createSullyProject} = await load('petRuntime');
    const {menswear} = await import(path.resolve('art/studio-menswear/src/wardrobe.mjs').replaceAll('\\', '/'));
    const catalog = JSON.parse(readFileSync(path.join(studio, 'wardrobeLooks.json'), 'utf8'));
    expect(catalog.filter((look: any) => look.collection === 'menswear')).toEqual(menswear);
    expect(menswear).toHaveLength(12);
    expect(menswear[5].name).toBe('枫坂放课·直筒');
    expect(catalog.some((look: any) => look.name === '枫坂放课')).toBe(false);
    for (const side of ['left', 'right']) {
        const leg = (index: number) => menswear[index].edits[menswear[index].clothes.bottom + ':' + side];
        expect(leg(5).points).toEqual(leg(0).points);
        expect(leg(5).bends).toEqual(leg(0).bends);
    }
    const base = createSullyProject();
    base.figure.edits['cloth-25:whole'] = {color: '#b35566'};
    for (const body of ['01', '02', 'original']) {
        const cards = (await listQuickVectorLooks(false, body)).filter((item: any) => item.collection === 'menswear');
        expect(cards.map((item: any) => item.name)).toEqual(body === 'original' ? [] : menswear.map((look: any) => look.name));
        if (body === 'original') continue;
        const next = await seedQuickVectorProject('月光圆舞', base, {body});
        expect(next.figure.clothes.back).toBe('cloth-79');
        expect(next.figure.edits['cloth-25:whole']).toEqual(base.figure.edits['cloth-25:whole']);
        next.figure.clothes.bow.push('cloth-12');
        // A hand-edited import may put an unrelated accessory in the group.
        next.figure.combinations.find((group: any) => group.source === 'set-coat-details').members.push('cloth-79');
        const changed = await seedQuickVectorProject('栗色课间', next);
        expect(changed.figure.clothes.back).toBe('cloth-79');
        expect(changed.figure.clothes.collar).toBeUndefined();
        expect(changed.figure.clothes.bow).toBe('cloth-12');
        expect(Object.keys(changed.figure.edits).some(key => key.startsWith('cloth-25-copy-'))).toBe(false);
    }
});

it('原始素体只列出适配整套，随机换装与重置五官都保留体型，主动切换后才使用另一套衣柜', async () => {
    useLocalAssets();
    const {listQuickVectorLooks, seedQuickVectorProject} = await load('petRuntime');
    const {newProject} = await load('geometry');
    const [original, regular] = await Promise.all([listQuickVectorLooks(true, 'original'), listQuickVectorLooks()]);
    const name = '薄雾晨班·二头身';
    const card = original.find((entry: {name: string}) => entry.name === name);
    expect(card).toMatchObject({body: 'original', preview: expect.any(Function)});
    expect(regular).not.toContainEqual(expect.objectContaining({name}));
    expect(regular).toContainEqual(expect.objectContaining({body: '01', name: '白帆'}));
    expect(original).not.toContainEqual(expect.objectContaining({name: '白帆'}));
    const base = newProject();
    base.figure = (await load('figure')).newFigure('original');
    base.selected.skin = 'skin_02';
    base.edits.skin_02 = {body: {color: '#cfaf9f'}, head: {color: '#cfaf9f'}};
    base.figure.clothes = {headwear: 'cloth-119', back: 'cloth-79'};
    base.figure.edits['cloth-119:whole'] = {color: '#553a36', x: 9};
    const worn = await seedQuickVectorProject(name, base, {resetFace: true});
    expect(worn.figure.body).toBe('original');
    expect(worn.figure.clothes).toMatchObject({...base.figure.clothes, coat: 'cloth-141'});
    expect(worn.figure.edits['cloth-119:whole']).toMatchObject(base.figure.edits['cloth-119:whole']);
    expect(worn.selected.skin).toBe('skin_02');
    expect(worn.edits.skin_02).toMatchObject(base.edits.skin_02);
    const next = await seedQuickVectorProject(undefined, worn);
    expect(next.figure.body).toBe('original');
    await expect(seedQuickVectorProject('白帆', worn)).rejects.toThrow('当前素体');
    const small = await seedQuickVectorProject('白帆', worn, {body: '02'});
    expect(small.figure.body).toBe('02');
    expect(small.figure.clothes.headwear).toBeUndefined();
    const restored = await seedQuickVectorProject(name, small, {body: 'original'});
    expect(restored.figure.clothes).toEqual(worn.figure.clothes);
    expect(restored.figure.edits['cloth-119:whole']).toMatchObject(base.figure.edits['cloth-119:whole']);
    expect((await seedQuickVectorProject('白帆')).figure.body).toBe('01');
});
