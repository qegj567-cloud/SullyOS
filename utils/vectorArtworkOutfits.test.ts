import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const studio = path.resolve('public/like520/vector-studio');
const load = (name: string) => import(path.join(studio, name + '.js').split(path.sep).join('/'));
const { artworkOutfits, stageArtworkSet } = await load('artworkOutfits');
const { fitsBody, garmentShelf, readFigure } = await load('figure');
const { uploadedGarments } = await load('customArtwork');
const { deleteUploadedGarment, garmentSnapshot, validateClosetRecord, wearClosetRecord, wearGarments } = await load('personalCloset');
const shapes = JSON.parse(readFileSync(path.join(studio, 'figureShapes.json'), 'utf8'));
const setId = 'ab5280fe-8816-482c-ad1c-33277a67c181';
const otherSet = 'ab5280fe-8816-482c-ad1c-33277a67c182';
const id = (n: number) => 'cloth-9' + String(n).padStart(39, '0');
const art = (n: number, group: string, key = setId) => ({
    id: id(n),
    texture: 'data:image/png;base64,iVBORw0KGgo=',
    meta: {
        setId: key, setName: '纸星', name: '图层 ' + n, group, body: '01',
        bounds: [2, 4, 26, 30], mount: [1, 0, 0, 1, 9, 2],
    },
});
const add = (state: unknown, entries: ReturnType<typeof art>[]) => {
    const { figure, outfit } = stageArtworkSet(state, entries);
    return wearGarments(figure, garmentSnapshot(figure, outfit.clothes), 'outfit').figure;
};
const reopen = (state: unknown) => readFigure(JSON.parse(JSON.stringify(state)), {saved: true});

it('整套导入后每一张仍能独立选用，外套盖住上装，同部位保留选图顺序', () => {
    const before = readFigure({body: '01', clothes: {headwear: 'cloth-119'}});
    const wearing = add(before, [art(1, 'outer'), art(2, 'coat'), art(3, 'coat'), art(4, 'sleeve'), art(5, 'bottom')]);
    const clothes = {coat: [id(2), id(3), id(1)], sleeve: id(4), bottom: id(5)};
    expect(before.edits).toEqual({});
    expect(wearing.clothes).toEqual({...before.clothes, ...clothes});
    const opened = reopen(wearing);
    expect(artworkOutfits(opened)).toEqual([{setId, name: '纸星', clothes}]);
    const garments = uploadedGarments(opened);
    expect(garments.map(garmentShelf).sort()).toEqual(['bottom','coat','coat','coat','outer']);
    expect(garments.every((item: unknown) => fitsBody(item, '02') && !fitsBody(item, 'original'))).toBe(true);
    const edits = Object.fromEntries(Object.entries(opened.edits).reverse());
    expect(artworkOutfits({...opened, edits})[0].clothes).toEqual(clothes);
    expect(artworkOutfits({...opened, body: 'original'})).toEqual([]);
});

it('同名导入、拆件、复制和删件不串套，换回时按现有整套规则清除已配的衣领和袖子', () => {
    const first = add(readFigure({body:'01'}), [art(1,'coat'), art(2,'collar'), art(3,'sleeve')]);
    const both = add(first, [art(4,'coat',otherSet)]);
    expect(both.clothes).toEqual({coat:id(4)});
    expect(artworkOutfits(both)).toHaveLength(2);
    const changed = wearGarments(both, {clothes:{coat:'cloth-25'}, edits:{}, trims:[]}, 'outfit').figure;
    const recipe = artworkOutfits(changed).find((o: {setId: string}) => o.setId === setId);
    const reapplied = wearGarments(changed, garmentSnapshot(changed, recipe.clothes), 'outfit').figure;
    expect(reapplied.clothes).toEqual(first.clothes);
    const copy = wearGarments(reapplied, garmentSnapshot(reapplied, {coat:id(1)}), 'item').figure;
    expect(copy.clothes.coat).toHaveLength(2);
    expect(artworkOutfits(copy).find((o: {setId: string}) => o.setId === setId).clothes).toEqual(first.clothes);
    const remaining = reopen(deleteUploadedGarment(deleteUploadedGarment(copy, id(1)), id(4)));
    expect(artworkOutfits(remaining)).toEqual([{setId, name:'纸星', clothes:{collar:id(2),sleeve:id(3)}}]);
    expect(copy.clothes).toEqual({...first.clothes, coat:[id(1),id(1)+'-copy-2']});
});

it('导出衣柜整套后能在 02 恢复，特殊身体隐藏下装而不改动原搭配', () => {
    const first = add(readFigure({body:'01'}), [art(1,'coat'),art(2,'shoe')]);
    const figure = garmentSnapshot(first,first.clothes);
    const json = JSON.stringify({version:1,kind:'outfit',name:'纸星',figure});
    const record = validateClosetRecord(JSON.parse(json), shapes);
    const restored = wearClosetRecord(shapes, readFigure({body:'02'}),record).figure;
    expect(artworkOutfits(restored)).toEqual(artworkOutfits(first));
    const special = {...restored,specialBody:'deer',clothes:{shoe:'cloth-190'}};
    const [look] = artworkOutfits(special);
    expect(look.clothes).toEqual({coat:id(1)});
    const result = wearGarments(special,garmentSnapshot(special,look.clothes),'outfit').figure;
    expect(result.clothes).toEqual({shoe:'cloth-190',coat:id(1)});
    expect(artworkOutfits({...result,specialBody:undefined})).toEqual(artworkOutfits(first));
    expect(artworkOutfits(deleteUploadedGarment(special,id(1)))).toEqual([]);
});

it('损坏的分组信息退回单件，整批中有无效部件不写入半套', () => {
    const entry = art(1,'headwear','invalid');
    const state = readFigure({body:'01',edits:{[entry.id+':whole']:{garmentArt:entry.meta,texture:entry.texture}}});
    expect(artworkOutfits(state)).toEqual([]);
    expect(uploadedGarments(state)).toHaveLength(1);
    expect(()=>stageArtworkSet(state,[art(2,'coat'),art(3,'unknown')])).toThrow();
    expect(()=>stageArtworkSet(state,[art(2,'coat'),art(2,'back')])).toThrow();
    expect(()=>stageArtworkSet(state,[art(2,'coat'),art(3,'sleeve',otherSet)])).toThrow();
    expect(()=>stageArtworkSet(state,Array.from({length:17},(_,i)=>art(i+2,'back')))).toThrow();
    expect(uploadedGarments(state)).toHaveLength(1);
});

it('旧衣柜只带副本也可重穿，原件和副本同时存在时只取一次原件', () => {
    const piece = art(1,'back');
    const copy = piece.id+'-copy-2';
    const edit = {garmentArt:piece.meta,texture:piece.texture};
    const figure = readFigure({body:'01',edits:{[copy+':whole']:edit}});
    expect(artworkOutfits(figure)[0].clothes).toEqual({back:copy});
    const full = readFigure({...figure,edits:{...figure.edits,[piece.id+':whole']:edit}});
    expect(artworkOutfits(full)[0].clothes).toEqual({back:piece.id});
});

it('十一号能从手册定位整套素材包的导入步骤', async () => {
    const { buildHelpDeskKnowledge } = await import('./sullyHelpDesk');
    const lookup = buildHelpDeskKnowledge([], []);
    const answer = lookup([{role:'user',content:'造型室怎么导入画师分享的整套衣服？'}]);
    expect(answer).toContain('添加素材 → 导入素材包');
});
