// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import { OSProvider, useOS } from '../context/OSContext';
import { DB } from './db';
import { putImageBlob, getBlobForRef } from './blobRef';
import { createFishingMarketState, FISHING_MARKET_STORAGE_KEY, readFishingMarketState } from './vrWorld/fishingMarket';
import { MARKET_RECORD_ID, readMarketRaw, updateMarketRaw } from './vrWorld/marketStore';
import { restoreSARBackup } from './vrWorld/sarBackup';
import { patchSARClubState, readSARClubState, SAR_CLUB_UPDATE_VERSION } from './vrWorld/sarClub';
import { freshFamiliarity } from './vrWorld/sarFamiliarity/storageTypes';
import { DEFAULT_SAR_GACHA_STATE, SAR_GACHA_STORAGE_KEY } from './vrWorld/sarGacha';
import { createSARModuleShopState, SAR_MODULE_SHOP_STORAGE_KEY } from './vrWorld/sarModuleShop';

function settings() {
    let value!: ReturnType<typeof useOS>;
    function Capture() { value = useOS(); return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return value;
}

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    localStorage.clear();
    await updateMarketRaw(() => JSON.stringify({ ...createFishingMarketState(17), accounts: { user: 72 } }));
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['full', 'text_only', 'media_only'] as const)('round trips the %s archive without duplicating SAR or overwriting progress with media', async mode => {
    const { exportSystem, importSystem } = settings();
    await DB.saveAssetRaw('ls_mirror_v1', { data: { [FISHING_MARKET_STORAGE_KEY]: 'obsolete', theme: 'keep' } });
    const sarFamiliarity = freshFamiliarity();
    const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWWQAAAAASUVORK5CYII=';
    sarFamiliarity.souvenirs.push({ id: 'photo', title: '照片', description: '', npc: 'caian', sceneId: 'C1-01', nodeId: 'finish',
        at: 1, userName: '我', flags: {}, draft: { photo } });
    const fishingClimate = { kind: 'rain', day: '2026-12-27', used: 1 };
    patchSARClubState({ npcPreference: 'show', updateSeenVersion: SAR_CLUB_UPDATE_VERSION });
    await updateMarketRaw(current => JSON.stringify({ ...JSON.parse(current!), sarFamiliarity, fishingClimate }));
    const file = new File([await exportSystem(mode)], 'backup.zip');
    const pack = await readSpaceArchive(file);
    const market = pack.rows('vr_settings').filter(row => row.id === MARKET_RECORD_ID), mirror = pack.rows('assets').filter(row => row.id === 'ls_mirror_v1');
    expect(mirror).toEqual([]);
    expect(pack.manifest.spaces[0].local[FISHING_MARKET_STORAGE_KEY]).toBeUndefined();
    if (mode === 'media_only') expect(market).toEqual([]);
    else expect(JSON.parse(market[0].raw)).toMatchObject({ seed: 17, accounts: { user: 72 } });
    expect(market.length).toBe(mode === 'media_only' ? 0 : 1);
    await updateMarketRaw(() => JSON.stringify(createFishingMarketState(21)));
    patchSARClubState({ updateSeenVersion: 0 });
    await importSystem(file);
    expect(readFishingMarketState().seed).toBe(mode === 'media_only' ? 21 : 17);
    expect(readFishingMarketState().fishingClimate).toEqual(mode === 'media_only' ? undefined : fishingClimate);
    expect(readSARClubState().updateSeenVersion).toBe(mode === 'media_only' ? 0 : SAR_CLUB_UPDATE_VERSION);
    const saved = readFishingMarketState().sarFamiliarity?.souvenirs[0].draft.photo;
    if (mode === 'full') expect(saved).toBeTruthy();
    else expect(saved).toBeFalsy();
    expect(localStorage.getItem(FISHING_MARKET_STORAGE_KEY)).toBeNull();
}, 20000);

it('restores the same Christmas print from a full archive or from text followed by media without reverting newer activity', async () => {
    const { exportSystem, importSystem } = settings();
    const photo = await putImageBlob(new Blob(['Christmas print'], { type: 'image/png' }));
    const event = { version: 1, completed: ['aiven', 'caian'], photo };
    await updateMarketRaw(current => JSON.stringify({ ...JSON.parse(current!), kanataChristmas: event }));
    const archive = async (mode: 'full' | 'text_only' | 'media_only') => new File([await exportSystem(mode)], mode + '.zip');
    const full = await archive('full'), text = await archive('text_only'), media = await archive('media_only');
    const clear = async () => {
        await updateMarketRaw(() => null);
        await DB.deleteBlobAsset(photo.slice('blobref:'.length));
        expect(await getBlobForRef(photo)).toBeNull();
    };
    await clear();
    await importSystem(text);
    expect(readFishingMarketState().kanataChristmas).toEqual(event);
    expect(await getBlobForRef(photo)).toBeNull();
    await updateMarketRaw(current => JSON.stringify({ ...JSON.parse(current!), accounts: { user: 811 } }));
    await importSystem(media);
    expect(readFishingMarketState()).toMatchObject({ accounts: { user: 811 }, kanataChristmas: event });
    expect(await (await getBlobForRef(photo))?.text()).toBe('Christmas print');
    await clear();
    await importSystem(full);
    expect(readFishingMarketState()).toMatchObject({ accounts: { user: 72 }, kanataChristmas: event });
    expect(await (await getBlobForRef(photo))?.text()).toBe('Christmas print');
}, 30000);

it('restores an oversized or damaged save without staging it in localStorage', async () => {
    const raw = '{"damaged":"' + 'x'.repeat(5_100_000);
    await restoreSARBackup({ version: 1, fishingMarketRaw: raw }, { replaceMissing: true });
    expect(await readMarketRaw() === raw).toBe(true);
    expect(localStorage.getItem(FISHING_MARKET_STORAGE_KEY)).toBeNull();
    await restoreSARBackup(undefined, { replaceMissing: true });
    expect(await readMarketRaw()).toBeNull();
});

it('keeps commerce in the migrated save while accepting partial updates from older archives', async () => {
    const moduleShop = createSARModuleShopState();
    const gacha = DEFAULT_SAR_GACHA_STATE;
    const fishingMarket = { ...createFishingMarketState(34), sarCommerce: { gacha, moduleShop } };
    await restoreSARBackup({ version: 1, fishingMarket, moduleShop, gacha }, { replaceMissing: true });
    const partial = { ...moduleShop, inventory: { [moduleShop.market.offerIds[0]]: 33 } };
    await restoreSARBackup({ version: 1, moduleShop: partial }, { replaceMissing: false });
    expect(readFishingMarketState().sarCommerce).toEqual({ gacha, moduleShop: partial });
    for (const key of [SAR_GACHA_STORAGE_KEY, SAR_MODULE_SHOP_STORAGE_KEY]) expect(localStorage.getItem(key)).toBeNull();
});

it('recovers legacy mirror saves and respects explicit market rows and partial imports', async () => {
    const { importSystem } = settings();
    const backupFile = (data: unknown) => new File([JSON.stringify(data)], 'backup.json');
    const full = { characters: [], messages: [], mediaAssets: [] };
    const assets = [{ id: 'ls_mirror_v1', data: { data: { [FISHING_MARKET_STORAGE_KEY]: 'damaged' } } }];
    await importSystem(backupFile({ ...full, assets }));
    expect(await readMarketRaw()).toBe('damaged');
    const vrSettings = [{ id: MARKET_RECORD_ID, raw: JSON.stringify(createFishingMarketState(38)) }];
    await importSystem(backupFile({ ...full, assets, vrSettings }));
    expect(readFishingMarketState().seed).toBe(38);
    await importSystem(backupFile({ ...full, vrSettings, sarLocalState: { version: 1, fishingMarket: createFishingMarketState(39) } }));
    await importSystem(backupFile({ sarLocalState: { version: 1, preferences: { vr_fishing_simple_mode: 'true' } } }));
    expect(readFishingMarketState().seed).toBe(39);
    expect(localStorage.getItem('vr_fishing_simple_mode')).toBe('true');
    expect(localStorage.getItem(FISHING_MARKET_STORAGE_KEY)).toBeNull();
});
