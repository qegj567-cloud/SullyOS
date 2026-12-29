import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DB, openDB } from './db';
import { getBlobForRef, putImageBlob } from './blobRef';
import { mergeSullyIcons, sullyIconUpgradeKey, upgradeBuiltinSullyIcons } from './builtinAppearanceUpgrade';

const SULLY_BIBI_UPGRADE_KEY = 'builtin_sully_bibi_icon_v1';
const newIcons = ['companion', 'space_manager', 'app_manager', 'life_record', 'desktop_pet'];
const bytes = (name: string) => readFileSync(new URL('../public/themes/sully/' + name, import.meta.url));
const iconResponse = () => new Response(bytes('icon-friend_feed.webp'), { headers: { 'Content-Type': 'image/webp' } });
const fetchMock = vi.fn();
beforeEach(async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite');tx.objectStore('assets').clear();
        tx.oncomplete = () => resolve();tx.onerror = () => reject(tx.error);
    });
    fetchMock.mockReset().mockImplementation(iconResponse);vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
// Existing installations with only Bibi missing keep their previous behaviour.
async function upgradeBuiltinSullyBibiIcon(icons: Record<string, string>) {
    const filled = Object.fromEntries(newIcons.map(id => [id, 'user-icon']));
    return (await upgradeBuiltinSullyIcons({ ...filled, ...icons })).friend_feed ?? null;
}
async function oldIcons() {
    const icons: Record<string, string> = {};
    for (const key of ['chat', 'character', 'appearance']) {
        icons[key] = await putImageBlob(new Blob([bytes('icon-' + key + '.webp')], { type: 'image/webp' }));
        await DB.saveAsset('icon_' + key, icons[key]);
    }
    return icons;
}
it('recognizes stored original image bytes, persists the new portable icon once, and preserves all existing assets', async () => {
    const icons = await oldIcons();await DB.saveAsset('wallpaper', 'my-wallpaper');
    const before = await DB.getRawStoreData('assets');
    const added = await upgradeBuiltinSullyBibiIcon(icons);
    expect(added).toMatch(/^blobref:/);expect(await DB.getAsset('icon_friend_feed')).toBe(added);
    expect(Buffer.from(await (await getBlobForRef(added!))!.arrayBuffer())).toEqual(bytes('icon-friend_feed.webp'));
    expect(await DB.getAsset(SULLY_BIBI_UPGRADE_KEY)).toBe('1');
    for (const row of before) expect(await DB.getAsset(row.id)).toBe(row.data);
    expect(icons.friend_feed).toBeUndefined();
    // Deliberately removed after upgrade: never resurrect it.
    await DB.deleteAsset('icon_friend_feed');
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeNull();expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('allows one customised anchor but requires two original icons, without fetching custom URLs', async () => {
    const icons = await oldIcons();icons.appearance = 'https://private.invalid/image';await DB.saveAsset('icon_appearance', icons.appearance);
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);expect(fetchMock.mock.calls[0][0]).toBe('/themes/sully/icon-friend_feed.webp');
});
it('does not alter another theme or an existing customised Bibi icon', async () => {
    expect(await upgradeBuiltinSullyBibiIcon({ chat: '/other-theme/chat.png', character: 'https://private.invalid/character' })).toBeNull();
    const icons = await oldIcons();icons.friend_feed = 'my-own-icon';await DB.saveAsset('icon_friend_feed', icons.friend_feed);
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeNull();expect(await DB.getAsset('icon_friend_feed')).toBe('my-own-icon');expect(fetchMock).not.toHaveBeenCalled();
});
it.each(['offline', 'invalid-image'])('does not mark failed downloads as upgraded (%s), and retries successfully', async mode => {
    const icons = await oldIcons();
    if (mode === 'offline') fetchMock.mockRejectedValueOnce(new Error('offline'));
    else fetchMock.mockResolvedValueOnce(new Response('wrong bytes', {headers:{'Content-Type':'image/png'}}));
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeNull();
    expect(await DB.getAsset(SULLY_BIBI_UPGRADE_KEY)).toBeNull();expect(await DB.getAsset('icon_friend_feed')).toBeNull();
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeTruthy();
});
it.each(['icon_friend_feed', 'icon_chat', SULLY_BIBI_UPGRADE_KEY])('does not overwrite a concurrent change to %s', async key => {
    const icons = await oldIcons();
    fetchMock.mockImplementationOnce(async () => {await DB.saveAsset(key, 'user-change');return iconResponse();});
    expect(await upgradeBuiltinSullyBibiIcon(icons)).toBeNull();expect(await DB.getAsset(key)).toBe('user-change');
    if(key !== 'icon_friend_feed') expect(await DB.getAsset('icon_friend_feed')).toBeNull();
});
it('commits at most once when two tabs upgrade together', async () => {
    const icons = await oldIcons();
    const result = await Promise.all([upgradeBuiltinSullyBibiIcon(icons),upgradeBuiltinSullyBibiIcon(icons)]);
    expect(result.filter(Boolean)).toHaveLength(1);expect(await DB.getAsset('icon_friend_feed')).toBe(result.find(Boolean));
});
it('merges only untouched slots into the current desktop', () => {
    const snapshot = {chat:'a', character:'b', appearance:'c'};
    const added = { friend_feed:'art', companion:'camera' };
    const current = {...snapshot, bank:'custom', companion:'manual'};
    expect(mergeSullyIcons(current, snapshot, added)).toEqual({...current, friend_feed:'art'});
    const changed = {...snapshot, chat:'new'};
    expect(mergeSullyIcons(changed, snapshot, added)).toBe(changed);
});

const artwork = (url: string) => new Response(bytes(url.split('/').pop()!), { headers: { 'Content-Type': 'image/webp' } });

it('fills all five slots even when the Bibi upgrade finished earlier, with portable original bytes', async () => {
    const snapshot = await oldIcons();
    await DB.saveAsset(SULLY_BIBI_UPGRADE_KEY, '1');
    fetchMock.mockImplementation(artwork);
    const added = await upgradeBuiltinSullyIcons(snapshot);
    expect(Object.keys(added).sort()).toEqual([...newIcons].sort());
    for (const id of newIcons) {
        expect(await DB.getAsset('icon_' + id)).toBe(added[id]);
        expect(Buffer.from(await (await getBlobForRef(added[id]))!.arrayBuffer())).toEqual(bytes('icon-' + id + '.webp'));
    }
    expect(await DB.getAsset('icon_friend_feed')).toBeNull();
    expect(await DB.getAsset('icon_app_market')).toBeNull();
    await DB.deleteAsset('icon_space_manager');
    expect(await upgradeBuiltinSullyIcons(snapshot)).toEqual({});
    expect(fetchMock).toHaveBeenCalledTimes(5);
});

it('skips personalised and manually removed slots, retries only the failed icon', async () => {
    const snapshot = { ...await oldIcons(), friend_feed: 'custom', desktop_pet: 'https://private.invalid/pet' };
    await DB.saveAsset('icon_desktop_pet', snapshot.desktop_pet);
    await DB.saveAsset(sullyIconUpgradeKey('companion')!, '1');
    fetchMock.mockImplementation((url: string) => url.endsWith('life_record.webp') ? iconResponse() : artwork(url));
    expect(Object.keys(await upgradeBuiltinSullyIcons(snapshot)).sort()).toEqual(['app_manager', 'space_manager']);
    expect(await DB.getAsset('icon_desktop_pet')).toBe(snapshot.desktop_pet);
    expect(await DB.getAsset('icon_companion')).toBeNull();
    expect(await DB.getAsset(sullyIconUpgradeKey('life_record')!)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock.mockClear().mockImplementation(artwork);
    expect(Object.keys(await upgradeBuiltinSullyIcons(snapshot))).toEqual(['life_record']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sullyIconUpgradeKey('app_market')).toBeUndefined();
});

it('a concurrent user edit wins without cancelling the remaining icons', async () => {
    const snapshot = await oldIcons();
    fetchMock.mockImplementation(async (url: string) => {
        if (url.endsWith('app_manager.webp')) await DB.saveAsset('icon_app_manager', 'my image');
        return artwork(url);
    });
    const result = await upgradeBuiltinSullyIcons(snapshot);
    expect(result.app_manager).toBeUndefined();
    expect(result.companion).toMatch(/^blobref:/);
    expect(await DB.getAsset('icon_app_manager')).toBe('my image');
    expect(await DB.getAsset(sullyIconUpgradeKey('app_manager')!)).toBeNull();
});
