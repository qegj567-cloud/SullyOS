import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DB, openDB } from '../db';
import { loadCharacterContextRange } from '../chatContextRange';
import type { CharacterProfile } from '../../types';
import { advanceProcessedWaterline, getReliableMemoryPalaceHighWaterMark, setReliableMemoryPalaceHighWaterMark } from './highWaterMark';
import { getMemoryPalaceOneShotPendingCount, lockMemoryForTurnRevision } from './pipeline';
import { calibrateWaterline, loadCalibrationMemories, WaterlineBusyError, WaterlineChangedError } from './waterlineCalibration';
import { readLegacyFullData } from '../../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, writeV2Backup } from '../../test/fixtures/legacyBackupWriter';

const send = (charId: string, content: string) => DB.saveMessage({ charId, role: 'user', type: 'text', content });

describe('手动线校准', () => {
    it('按宫殿事件日期取三条，包括后来补录的旧事时仍然按日期排序', async () => {
        const db = await openDB();
        const tx = db.transaction('memory_nodes', 'readwrite');
        const store = tx.objectStore('memory_nodes');
        for (const [id, createdAt] of [30, 20, 40, 10].entries()) {
            store.put({ id: 'node-' + id, charId: 'dates', createdAt, lastAccessedAt: id, content: '事件' + createdAt });
        }
        store.put({ id: 'foreign', charId: 'other', createdAt: 100, content: '另一个角色' });
        store.put({ id: 'group', charId: 'dates', groupId: 'g', createdAt: 100, content: '群聊' });
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
        expect((await loadCalibrationMemories('dates')).map(m => m.createdAt)).toEqual([40, 30, 20]);
        expect(await loadCalibrationMemories('missing')).toEqual([]);
    });

    it('选中消息算已处理，新消息保留，晚结束的旧任务不能拉回水位；校准进度随备份恢复', async () => {
        const charId = 'line-roundtrip';
        const old = await send(charId, '已经整理');
        await setReliableMemoryPalaceHighWaterMark(charId, old);
        await send(charId, '手动总结了第一句');
        await send('someone-else', '穿插的其他角色消息');
        const end = await send(charId, '手动总结到这里');
        const selected = await DB.getMessagesByCharId(charId);
        const next = await send(charId, '选点后新来的消息');
        await calibrateWaterline(charId, old, selected);
        await advanceProcessedWaterline(charId, old);
        expect(await getMemoryPalaceOneShotPendingCount(charId)).toBe(1);
        const profile = { id: charId, contextRangeMode: 'adaptive', autoArchiveEnabled: true } as CharacterProfile;
        expect((await loadCharacterContextRange(profile)).messages.map(m => m.id)).toEqual([next]);
        expect(await DB.getMessagesByCharId(charId, true)).toHaveLength(4);

        const zip = new JSZip();
        const manifest = await writeV2Backup(zip, await readLegacyFullData());
        const archive = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        localStorage.removeItem('mp_lastMsgId_' + charId);
        await DB.deleteAsset('mp_hwm_v1_' + charId);
        await DB.importFullData(await assembleV2Backup(archive, manifest) as Parameters<typeof DB.importFullData>[0]);
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(end);
        expect(await getMemoryPalaceOneShotPendingCount(charId)).toBe(1);
    });

    it('锁、选段缺口、原文变动和过期的确认都保留已有水位', async () => {
        const charId = 'line-stale';
        await send(charId, '第一条');
        await send(charId, '第二条');
        const rows = await DB.getMessagesByCharId(charId, true);
        const release = lockMemoryForTurnRevision(charId)!;
        try { await expect(calibrateWaterline(charId, 0, rows)).rejects.toBeInstanceOf(WaterlineBusyError); }
        finally { release(); }
        await expect(calibrateWaterline(charId, 0, rows.slice(1))).rejects.toBeInstanceOf(WaterlineChangedError);
        await expect(calibrateWaterline('another', 0, rows)).rejects.toBeInstanceOf(WaterlineChangedError);
        await expect(calibrateWaterline(charId, 0, [{ ...rows[0], content: '旧正文' }, rows[1]])).rejects.toBeInstanceOf(WaterlineChangedError);
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(0);
        await advanceProcessedWaterline(charId, rows[0].id);
        await expect(calibrateWaterline(charId, 0, rows)).rejects.toBeInstanceOf(WaterlineChangedError);
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(rows[0].id);
    });
});
