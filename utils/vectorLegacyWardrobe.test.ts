import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const studio = path.resolve('public/like520/vector-studio');
const load = (name: string) => import(path.join(studio, name + '.js').split(path.sep).join('/'));
const shapes = JSON.parse(readFileSync(path.join(studio, 'figureShapes.json'), 'utf8'));
const upload = 'cloth-9' + '5'.repeat(39);
const texture = 'data:image/png;base64,iVBORw0KGgo=';
const trim = (id: string, host: string) => ({id, host, kind: 'button', points: [[12, 18]]});

async function fixture() {
    const {readFigure} = await load('figure');
    const {earlierClothes} = await load('previousParts');
    const data = {...shapes, previousClothes: earlierClothes};
    const saved = readFigure({
        body: '01',
        clothes: {sleeve: 'cloth-53', collar: 'cloth-233', coat: 'cloth-25', bottom: 'cloth-197',
            headwear: upload, shoe: 'cloth-299', legwear: 'cloth-261'},
        edits: {
            'cloth-53:whole': {previousStyle: true},
            'cloth-53:left': {color: '#764521', x: 6, plane: 'front'},
            'cloth-233:whole': {previousStyle: true, x: 3},
            'cloth-25:whole': {previousStyle: true, color: '#ae1183'},
            'cloth-197:whole': {previousStyle: true},
            'cloth-261:whole': {previousStyle: true},
            'cloth-299:whole': {previousStyle: true},
            'trim-1:whole': {color: '#ffccdd'},
            [upload + ':whole']: {garmentArt: {name: '星星', group: 'headwear', body: '01',
                bounds: [2, 4, 26, 30], mount: [1, 0, 0, 1, 9, 2]}, texture},
        },
        trims: [trim('trim-1', 'cloth-53:left'), trim('trim-2', 'cloth-299:whole')],
    }, {saved: true});
    return {saved, data, readFigure};
}

it('旧版单件按现有衣架归类，原上传只在整套保留，已下架款式不复活', async () => {
    const {data, saved, readFigure} = await fixture();
    const {legacyWardrobe} = await load('legacyWardrobe');
    const {garmentShelf} = await load('figure');
    const {items, outfit} = legacyWardrobe(data, readFigure({body: '02'}), saved);
    expect(items.map((item: any) => [item.id, garmentShelf(item)])).toEqual([
        ['cloth-53','coat'], ['cloth-233','outer'], ['cloth-25','coat'], ['cloth-197','bottom'], ['cloth-261','legwear'],
    ]);
    expect(outfit.figure.clothes.headwear).toBe(upload);
    expect(outfit.figure.clothes.shoe).toBeUndefined();
    expect(legacyWardrobe(data, {body: 'original'}, saved)).toEqual({items: []});
    expect(legacyWardrobe(data, saved, null)).toEqual({items: []});
});

it('单件能单穿及叠穿，新旧袖子可共存，保留新款微调、外套顺序与旧版辅料', async () => {
    const {data, saved, readFigure} = await fixture();
    const {legacyWardrobe, wearLegacyPiece, previousStyle, matchesLegacyPiece} = await load('legacyWardrobe');
    const {garmentTemplate} = await load('figure');
    const live = readFigure({
        body: '02', clothes: {sleeve: ['cloth-53', 'cloth-172']},
        edits: {'cloth-53:left': {x: 1}, 'cloth-172:right': {x: 8}},
        trims: [trim('trim-1', 'cloth-172:right')],
    });
    const before = structuredClone({live, saved});
    const item = legacyWardrobe(data, live, saved).items[0];
    for (const append of [false, true]) {
        const {figure, id} = wearLegacyPiece(live, item, 'cloth-53', append);
        const loaded = readFigure(JSON.parse(JSON.stringify(figure)), {saved: true});
        expect(loaded.clothes.sleeve).toEqual(append ? ['cloth-53', 'cloth-172', id] : [id, 'cloth-172']);
        expect(loaded.edits[id + ':left']).toEqual(saved.edits['cloth-53:left']);
        expect(loaded.edits['cloth-53:left']).toEqual({x: 1});
        expect(previousStyle(loaded, id)).toBe(true);
        expect(matchesLegacyPiece(loaded, item, id)).toBe(true);
        expect(matchesLegacyPiece(loaded, item, 'cloth-53')).toBe(false);
        expect(garmentTemplate(data, id, loaded)).toBe(data.previousClothes['cloth-53']);
        expect(garmentTemplate(data, 'cloth-53', loaded)).not.toBe(data.previousClothes['cloth-53']);
        expect(loaded.trims[1].host).toBe(id + ':left');
        expect(loaded.edits[loaded.trims[1].id + ':whole']).toEqual({color: '#ffccdd'});
        loaded.edits[id + ':left'].x = 120;
    }
    expect({live, saved}).toEqual(before);
});

it('新版组合不会借用旧轮廓，叠加时旧袖与其辅料仍独立存在', async () => {
    const {data, saved} = await fixture();
    const {wearCurrentCombination, previousStyle} = await load('legacyWardrobe');
    const outfit = {source:'cloth-53', figure:{
        clothes:{sleeve:'cloth-53'}, edits:{'cloth-53:whole':{x:2}, 'cloth-53:right':{color:'#00cc99'}}, trims:[],
    }};
    for (const stack of [true, false]) {
        const {figure, id} = wearCurrentCombination(data, saved, outfit, null, 'cloth-53', stack);
        expect(previousStyle(figure, id)).toBe(false);
        expect(figure.edits[id + ':whole']).toEqual({x:2});
        expect(figure.edits[id + ':right']).toEqual({color:'#00cc99'});
        expect(figure.edits[id + ':left']).toBeUndefined();
        expect(figure.trims).toHaveLength(stack ? 1 : 0);
        if (stack) expect(previousStyle(figure, 'cloth-53')).toBe(true);
        expect(previousStyle(figure, 'cloth-233')).toBe(true);
    }
});

it('切换回新版仅清理对应旧款实例，原造型仍可恢复，特殊身体跳过隐去的下装', async () => {
    const {data, saved, readFigure} = await fixture();
    const {legacyWardrobe, resetPreviousStyles} = await load('legacyWardrobe');
    const {garmentSnapshot, wearGarments} = await load('personalCloset');
    const initial = structuredClone(saved);
    const modern = resetPreviousStyles(saved, ['cloth-53']);
    expect(modern.edits['cloth-53:left']).toBeUndefined();
    expect(modern.edits['cloth-53:whole']).toBeUndefined();
    expect(modern.edits['trim-1:whole']).toBeUndefined();
    expect(modern.edits['cloth-233:whole']).toEqual(saved.edits['cloth-233:whole']);
    expect(modern.trims).toEqual([]);
    const special = readFigure({...modern, specialBody:'deer', clothes:{bottom:'cloth-63', legwear:'cloth-262'}});
    const {items, outfit} = legacyWardrobe(data, special, saved);
    expect(items.map((item: any) => item.slot)).toEqual(['sleeve', 'collar', 'coat']);
    const look = garmentSnapshot(outfit.figure, outfit.figure.clothes);
    const worn = wearGarments(special, look, 'outfit').figure;
    expect(worn.clothes).toEqual({...saved.clothes, bottom:'cloth-63', legwear:'cloth-262'});
    expect(worn.edits['cloth-53:left']).toEqual(saved.edits['cloth-53:left']);
    expect(worn.edits[upload + ':whole'].texture).toBe(texture);
    expect(saved).toEqual(initial);
});
