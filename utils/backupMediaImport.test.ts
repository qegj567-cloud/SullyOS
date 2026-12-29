// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { ActiveMsgStore } from './activeMsgStore';
import { AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY } from './amsgCloudCheckMark';
import { IMPORT_IN_PROGRESS_KEY } from './backupImportPolicy';
import { DB, openDB } from './db';
import * as localDocuments from './localDocuments';
import { SAR_CLUB_STORAGE_KEY } from './vrWorld/sarClub';
import { FISHING_MARKET_STORAGE_KEY } from './vrWorld/fishingMarket';

// Capture the same importSystem callback used by Settings without starting background app jobs.
function settingsImport() {
    let importSystem!: ReturnType<typeof useOS>['importSystem'];
    function Capture() { importSystem = useOS().importSystem; return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return importSystem;
}
const backupFile = (data: unknown) => new File([JSON.stringify(data)], 'backup.json');

it('fills the matching photo from a pre-mode media archive and preserves memory progress, receipts and SAR saves', async () => {
    const photo = { id: 9, charId: 'c', type: 'image', role: 'user', timestamp: 100, content: '' };
    const text = { ...photo, id: 10, type: 'text', content: '本机正文' };
    const db = await openDB();
    const tx = db.transaction('messages', 'readwrite');
    tx.objectStore('messages').put(photo);
    tx.objectStore('messages').put(text);
    await new Promise<void>((ok, fail) => { tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error); });
    const saved = {
        mp_digestRounds_c: '35', mp_lastDigest_c: '125',
        os_mp_recall_receipts_c: '[{"ts":2,"ids":["node"]}]',
        mp_digestRounds_other: '14',
        [SAR_CLUB_STORAGE_KEY]: '{"version":1,"caianMet":true}',
        [FISHING_MARKET_STORAGE_KEY]: '{"version":1,"inventory":[{"id":"fish"}]}',
        vr_sar_session_theme_v1: 'dark',
    };
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    const restored = { ...photo, content: 'data:image/png;base64,YQ==' };
    const importSystem = settingsImport();
    const patch = { mediaAssets: [], messages: [restored, { ...restored, id: text.id }] };
    await importSystem(backupFile(patch));
    expect(await DB.getRawStoreData('messages')).toEqual([restored, text]);
    for (const [key, value] of Object.entries(saved)) expect(localStorage.getItem(key), key).toBe(value);

    // Even a media backup carrying stale optional sections cannot replace current progress or SAR.
    await importSystem(backupFile({ ...patch, memoryPalaceProgress: {},
        sarLocalState: { version: 1, club: {}, preferences: { vr_sar_session_theme_v1: 'light' } } }));
    for (const [key, value] of Object.entries(saved)) expect(localStorage.getItem(key), key).toBe(value);

    // An older full history still deliberately clears progress absent from that history.
    await importSystem(backupFile({ characters: [], messages: [], mediaAssets: [] }));
    for (const key of Object.keys(saved)) expect(localStorage.getItem(key), key).toBeNull();
});

it('单用户旧包恢复后同样登记主动消息的云端对账，仅媒体的包不登记', async () => {
    const config = vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ workerUrl: 'https://w.test' } as any);
    localStorage.removeItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY);
    const importSystem = settingsImport();
    await importSystem(backupFile({ mediaAssets: [], messages: [] }));
    expect(localStorage.getItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY)).toBeNull();
    await importSystem(backupFile({ characters: [{ id: 'kept', name: '小明', memories: [] }], messages: [], mediaAssets: [] }));
    expect(localStorage.getItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY)).toBe('https://w.test');
    expect(JSON.parse(localStorage.getItem('amsg2_pending_sync_char_ids')!)).toEqual(['kept']);
    // 又恢复一次、写到一半中断：上一次的登记作废
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // 动第一张表之前，两个标记的改动已经等到提交
    let committed: Array<string | null> = [];
    const flush = vi.spyOn(localDocuments, 'flushLocalDocuments').mockImplementation(async () => {
        committed = [AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY, IMPORT_IN_PROGRESS_KEY].map(key => localStorage.getItem(key));
    });
    const write = vi.spyOn(DB, 'importFullData').mockImplementation(async () => {
        expect(committed).toEqual([null, expect.stringContaining('"phase":"database"')]);
        throw new Error('中断');
    });
    await expect(importSystem(backupFile({ characters: [], messages: [], mediaAssets: [] }))).rejects.toThrow('中断');
    expect(localStorage.getItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY)).toBeNull();
    write.mockRestore();
    flush.mockRestore();
    config.mockRestore();
});
