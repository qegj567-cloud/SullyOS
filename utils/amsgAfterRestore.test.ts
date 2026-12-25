import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { cleanUpCloudAfterRestore } from './amsgAfterRestore';
import { AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY as MARK } from './amsgCloudCheckMark';
import { acknowledgeDatabaseLoss, noteDatabaseCreated } from './databaseHealth';
import { IMPORT_IN_PROGRESS_KEY } from './backupImportPolicy';
import { withSharedAssetLock } from './sharedAssetLock';
import * as spaceData from './userSpaceData';
import * as charCleanup from './amsg2CharCleanup';
import { AMSG2_PENDING_SYNC_LS_KEY, AMSG2_PENDING_TOOL_CONFIG_LS_KEY } from './amsgStateSync';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { isSharedSpaceKey, readSpaceLocal, saveUserSpaces } from './userSpaces';

const WORKER = 'https://worker-a.test';
let config: Record<string, unknown>;
const setCharacters = async (space: string, ids: string[]) =>
    commitSpaceRows(await openSpaceDB(space), { characters: ids.map(id => ({ id, name: id })) }, true);
const pending = (space: string) => JSON.parse(readSpaceLocal(space)[AMSG2_PENDING_SYNC_LS_KEY] ?? '[]').sort();
const purged = () => vi.mocked(charCleanup.purgeCloudCharById).mock.calls.map(call => call[0]).sort();
const cancelled = () => vi.mocked(ActiveMsgClient.cancelTask).mock.calls.map(call => call[0]).sort();
const cloudTasks = (tasks: Array<{ uuid: string; charId?: string }>) => vi.mocked(ActiveMsgClient.listAllTasks).mockResolvedValue(tasks);

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_second', name: '乙' }]);
    config = { workerUrl: WORKER, enabled: true };
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockImplementation(async () => config as any);
    vi.spyOn(ActiveMsgClient, 'listAllTasks').mockResolvedValue([]);
    vi.spyOn(ActiveMsgClient, 'listLlmCredentials').mockResolvedValue([]);
    vi.spyOn(ActiveMsgClient, 'cancelTask').mockResolvedValue({ uuid: '', alreadyGone: false });
    vi.spyOn(charCleanup, 'purgeCloudCharById').mockResolvedValue({ status: 'cleared', keys: [] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await setCharacters('default', ['a']);
    await setCharacters('u_second', ['b']);
});
afterEach(() => { vi.restoreAllMocks(); });

const pack = async (mode: 'full' | 'text_only' | 'media_only') =>
    JSZip.loadAsync(await (await exportUserSpaces(mode, 'all')).arrayBuffer());

describe('恢复时登记对账', () => {
    it.each(['full', 'text_only'] as const)('%s：记下当前 Worker，每个用户的角色各进自己的待传底账', async mode => {
        const zip = await pack(mode);
        await setCharacters('default', ['a', 'later']);
        localStorage.setItem('amsg2_pending_tool_config_version', '{"updatedAt":1,"conflict":true}');
        await importUserSpaces(zip);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
        expect(pending('default')).toEqual(['a']);
        expect(pending('u_second')).toEqual(['b']);
        expect(localStorage.getItem(AMSG2_PENDING_TOOL_CONFIG_LS_KEY)).toBe('1');
        expect(localStorage.getItem('amsg2_pending_tool_config_version')).toBeNull();
    });

    it('仅媒体：角色没有换，只刷新快照，不清理', async () => {
        await importUserSpaces(await pack('media_only'));
        expect(localStorage.getItem(MARK)).toBeNull();
        expect(pending('default')).toEqual(['a']);
    });

    it('迁入为新用户、没有连接 Worker：什么都不记', async () => {
        const zip = await pack('full');
        await importUserSpaces(zip, false, { asNewUsers: true });
        expect(localStorage.getItem(MARK)).toBeNull();
        config = { workerUrl: '' };
        await importUserSpaces(zip);
        expect(localStorage.getItem(MARK)).toBeNull();
        expect(pending('default')).toEqual([]);
    });

    it('又一次恢复写到一半中断：上一次留下的标记作废，不拿残缺的名单去清云端', async () => {
        const zip = await pack('full');
        await importUserSpaces(zip);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
        const commit = spaceData.commitSpaceRows;
        vi.spyOn(spaceData, 'commitSpaceRows').mockImplementation(async (db, tables, ...rest) => {
            if ('characters' in tables && db.name.includes('u_second')) throw new Error('中断');
            return commit(db, tables, ...rest);
        });
        await expect(importUserSpaces(zip)).rejects.toThrow('中断');
        expect(localStorage.getItem(MARK)).toBeNull();
    });

    it('检查没通过、还没开始写库的恢复不动上一次的标记；仅媒体的恢复也不动', async () => {
        const media = await pack('media_only');
        localStorage.setItem(MARK, WORKER);
        const broken = await pack('full');
        broken.remove(JSON.parse(await broken.file('user-spaces.json')!.async('string')).spaces[1].stores.characters[0]);
        await expect(importUserSpaces(broken)).rejects.toThrow('备份分片缺失');
        await importUserSpaces(media);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
    });

    it('标记各用户共用，不进备份', () => {
        expect(isSharedSpaceKey(MARK)).toBe(true);
        expect(privateLocalExcluded(MARK)).toBe(true);
    });
});

describe('重启后清理无主角色', () => {
    beforeEach(() => { localStorage.setItem(MARK, WORKER); });

    it('只清所有用户都没有的角色，没写明角色的、解不开的任务和应用自己的提醒不动，做完销账', async () => {
        cloudTasks([
            { uuid: 't-a', charId: 'a' }, { uuid: 't-b', charId: 'b' }, { uuid: 't-gone', charId: 'gone' },
            { uuid: 't-unknown' }, { uuid: 't-locked', error: 'DECRYPT_FAILED' } as any, { uuid: 't-med', charId: 'app:life_record:med' },
        ]);
        vi.mocked(ActiveMsgClient.listLlmCredentials).mockResolvedValue([{ credId: 'char:b/chat' }, { credId: 'char:only-cred/chat' }]);
        await cleanUpCloudAfterRestore();
        expect(cancelled()).toEqual(['t-gone']);
        expect(purged()).toEqual(['gone', 'only-cred']);
        expect(localStorage.getItem(MARK)).toBeNull();
    });

    it('任何一个用户的角色读不出来就整个放弃，标记留着', async () => {
        cloudTasks([{ uuid: 't-b', charId: 'b' }, { uuid: 't-gone', charId: 'gone' }]);
        vi.spyOn(DB, 'getAllCharacters').mockRejectedValue(new Error('读取失败'));
        await expect(cleanUpCloudAfterRestore()).rejects.toThrow('读取失败');
        expect(cancelled()).toEqual([]);
        expect(purged()).toEqual([]);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
    });

    it('Worker 过旧、任务都不带角色编号：停手，更新 Worker 后再做', async () => {
        cloudTasks([{ uuid: 't-1' }, { uuid: 't-2' }]);
        await expect(cleanUpCloudAfterRestore()).rejects.toThrow('Worker 版本过旧');
        expect(cancelled()).toEqual([]);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
    });

    it('主库被浏览器清空重建过：用户确认继续之后也不拿空名单去清', async () => {
        cloudTasks([{ uuid: 't-a', charId: 'a' }]);
        noteDatabaseCreated('AetherOS_Data', true);
        acknowledgeDatabaseLoss();
        await setCharacters('default', []);
        await cleanUpCloudAfterRestore();
        expect(cancelled()).toEqual([]);
        expect(localStorage.getItem(MARK)).toBeNull();
    });

    it('读名单时才发现某个用户的库被清空过，同样不清理', async () => {
        cloudTasks([{ uuid: 't-a', charId: 'a' }]);
        vi.spyOn(DB, 'getAllCharacters').mockImplementation(async () => { noteDatabaseCreated('AetherOS_Data', true); return []; });
        await cleanUpCloudAfterRestore();
        expect(cancelled()).toEqual([]);
        acknowledgeDatabaseLoss();
    });

    it('上次恢复没有完成的提示还在：不清理，标记留着', async () => {
        cloudTasks([{ uuid: 't-gone', charId: 'gone' }]);
        localStorage.setItem(IMPORT_IN_PROGRESS_KEY, '{"phase":"database"}');
        await expect(cleanUpCloudAfterRestore()).rejects.toThrow('没有完成');
        expect(cancelled()).toEqual([]);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
    });

    it('恢复正在进行时等它结束再读名单', async () => {
        cloudTasks([{ uuid: 't-b', charId: 'b' }, { uuid: 't-gone', charId: 'gone' }]);
        await setCharacters('u_second', []);
        let finish!: () => void;
        const restoring = withSharedAssetLock('exclusive', async () => {
            await new Promise<void>(resolve => { finish = resolve; });
            await setCharacters('u_second', ['b']);
        });
        const cleaning = cleanUpCloudAfterRestore();
        await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
        await new Promise(resolve => setTimeout(resolve, 50));
        finish();
        await Promise.all([restoring, cleaning]);
        expect(cancelled()).toEqual(['t-gone']);
    });

    it('有一项没清成就留着标记，其余照清，下次做完再销账', async () => {
        cloudTasks([{ uuid: 't-1', charId: 'gone1' }, { uuid: 't-2', charId: 'gone2' }]);
        vi.mocked(ActiveMsgClient.cancelTask).mockRejectedValueOnce(new Error('断网'));
        await expect(cleanUpCloudAfterRestore()).rejects.toMatchObject({ cause: { message: '断网' } });
        expect(cancelled()).toEqual(['t-1', 't-2']);
        expect(localStorage.getItem(MARK)).toBe(WORKER);
        await cleanUpCloudAfterRestore();
        expect(localStorage.getItem(MARK)).toBeNull();
    });

    it('总开关暂停时不发请求，标记留到重新开启', async () => {
        config = { workerUrl: WORKER, enabled: false };
        await cleanUpCloudAfterRestore();
        expect(ActiveMsgClient.listAllTasks).not.toHaveBeenCalled();
        expect(localStorage.getItem(MARK)).toBe(WORKER);
    });

    it('恢复之后换了 Worker：不拿这份名单去清另一台', async () => {
        config = { workerUrl: 'https://worker-b.test' };
        await cleanUpCloudAfterRestore();
        expect(ActiveMsgClient.listAllTasks).not.toHaveBeenCalled();
        expect(localStorage.getItem(MARK)).toBeNull();
    });

    it('旧 Worker 没有凭据表时按任务清单清理并销账；支持凭据的 Worker 读取失败则下次重来', async () => {
        vi.mocked(ActiveMsgClient.listLlmCredentials).mockRejectedValue(new Error('404'));
        cloudTasks([{ uuid: 't-gone', charId: 'gone' }]);
        config = { workerUrl: WORKER, llmCredentialsSupported: true };
        await expect(cleanUpCloudAfterRestore()).rejects.toThrow('404');
        expect(cancelled()).toEqual([]);
        config = { workerUrl: WORKER };
        await cleanUpCloudAfterRestore();
        expect(purged()).toEqual(['gone']);
        expect(localStorage.getItem(MARK)).toBeNull();
    });
});
