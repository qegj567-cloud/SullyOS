import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { LocalDocuments, LOCAL_DOCUMENT_DB } from './localDocuments';
import { createSpaceStorage, isSharedSpaceKey, MCP_UNASSIGNED_CHATS, storageKeys } from './userSpaces';

const album = 'sully_music_local_album_v1', queue = 'sully_music_state_v1';
const oldDraft = 'like520_cc_draft_k_u_two:avatar', draft = 'like520_cc_draft_k_avatar';
const theme = 'os_theme', credentials = 'os_api_config';
const other = 'sully_space:u_two:';
const legacySwitch = 'vr_fishing_simple_mode';
const options = (space = 'default') => ({
    space, prefix: 'sully_space:', isShared: isSharedSpaceKey,
    mirrored: new Set([theme, album, queue, credentials]), change: vi.fn(), failure: vi.fn(),
});
const open = async (id = 'default') => {
    const store = new LocalDocuments(localStorage);
    await store.initialize(options(id));
    return { store, view: createSpaceStorage(store.storage(), id) };
};

beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    localStorage.clear();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('local documents', () => {
    it('moves old values verbatim even when localStorage rejects writes, preserving settings and all masks', async () => {
        const damaged = '{not json';
        localStorage.setItem(other + theme, 'inactive');
        localStorage.setItem(oldDraft, 'original');
        localStorage.setItem(theme, damaged);
        localStorage.setItem(legacySwitch, 'true');
        localStorage.setItem(credentials, 'shared');
        localStorage.setItem('sully_music_api_cache_v1', 'expired');
        localStorage.setItem(other + 'sully_char_lyric_v1_87', 'cache');
        localStorage.setItem('vr_fishing_market_v1', 'separate');
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        const { store, view } = await open();
        expect(view.getItem(theme)).toBe(damaged);
        expect(view.getItem(credentials)).toBe('shared');
        expect(view.getItem(draft)).toBeNull();
        expect(localStorage.getItem(legacySwitch)).toBe('true');
        expect(localStorage.getItem('vr_fishing_market_v1')).toBe('separate');
        expect(localStorage.length).toBe(2);
        const unopened: string[] = [];
        for await (const value of store.values()) unopened.push(value);
        expect(unopened).toContain('inactive');
        expect(storageKeys(view)).not.toContain(other + theme);
        view.setItem(album, '歌'.repeat(3000000));
        await store.flush();
        const second = await open('u_two');
        expect(second.view.getItem(theme)).toBe('inactive');
        expect(second.view.getItem(draft)).toBe('original');
        expect(second.view.getItem(album)).toBeNull();
        expect(second.view.getItem(credentials)).toBe('shared');
        expect((await open()).view.getItem(album)?.length).toBe(3000000);
    });

    it('a migration abort leaves all non-cache keys intact for retry', async () => {
        localStorage.setItem(album, 'keep');
        localStorage.setItem(other + theme, 'other');
        const method = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, row: any) {
            const result = method.call(this, row);
            this.transaction.abort();
            return result;
        });
        await expect(open()).rejects.toThrow();
        expect(localStorage.getItem(album)).toBe('keep');
        expect(localStorage.getItem(other + theme)).toBe('other');
        spy.mockRestore();
        expect((await open()).view.getItem(album)).toBe('keep');
        expect((await open('u_two')).view.getItem(theme)).toBe('other');
    });

    it('keeps a conflicting legacy copy until its owner is explicitly deleted', async () => {
        const a = await open('u_two');
        a.view.setItem(theme, 'new');
        a.view.setItem(draft, 'edited');
        await a.store.flush();
        localStorage.setItem(other + theme, 'legacy');
        localStorage.setItem(oldDraft, 'unverified');
        localStorage.setItem(theme, 'default');
        const b = await open('u_two');
        expect(b.view.getItem(theme)).toBe('new');
        expect(b.view.getItem(draft)).toBe('edited');
        expect(localStorage.getItem(other + theme)).toBe('legacy');
        expect(localStorage.getItem(oldDraft)).toBe('unverified');
        await b.store.reset('u_two');
        const c = await open('u_two');
        expect(c.view.getItem(theme)).toBeNull();
        expect(c.view.getItem(draft)).toBeNull();
        expect((await open()).view.getItem(theme)).toBe('default');
    });

    it('aborting the second write rolls both keys back for all waiters, then retries normally', async () => {
        const { store, view } = await open();
        view.setItem(album, 'original');
        view.setItem(queue, 'first');
        await store.flush();
        const method = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, row: any) {
            if (row.key === queue) throw new DOMException('full', 'QuotaExceededError');
            return method.call(this, row);
        });
        view.setItem(album, 'bad');
        view.setItem(queue, 'bad');
        expect(view.getItem(album)).toBe('bad');
        const waits = await Promise.allSettled([store.flush(), store.flush()]);
        expect(waits.map(r => r.status)).toEqual(['rejected', 'rejected']);
        expect(view.getItem(album)).toBe('original');
        expect(view.getItem(queue)).toBe('first');
        expect((await open()).view.getItem(album)).toBe('original');
        expect(localStorage.length).toBe(0);
        spy.mockRestore();
        view.setItem(album, 'ok');
        await store.flush();
        expect((await open()).view.getItem(album)).toBe('ok');
    });

    it('reports the original error with redacted key names, and keeps the reason after a later write succeeds', async () => {
        const store = new LocalDocuments(localStorage), opts = options();
        await store.initialize(opts);
        const view = createSpaceStorage(store.storage(), 'default');
        const full = new DOMException('full', 'QuotaExceededError');
        const method = IDBObjectStore.prototype.put;
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, row: any) {
            if (row.value === 'bad') throw full;
            return method.call(this, row);
        });
        view.setItem('like520_cc_draft_char_小明', 'bad');
        view.setItem(theme, 'bad');
        const wait = store.flush();
        // 失败批次还没结束时又来一笔能成功的写入，等待方仍要拿到第一笔的原因。
        view.setItem('chat_draft_one', 'ok');
        await expect(wait).rejects.toMatchObject({ cause: full });
        expect(opts.failure.mock.calls).toEqual([[full, ['like520_cc_draft_…（3 字符）', 'os_theme（3 字符）']]]);
        expect(view.getItem('chat_draft_one')).toBe('ok');
    });

    it('reconnects and retries once when the connection died without a close event', async () => {
        const store = new LocalDocuments(localStorage), opts = options();
        await store.initialize(opts);
        const view = createSpaceStorage(store.storage(), 'default');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const lost = new DOMException('Connection to Indexed Database server lost', 'UnknownError');
        const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw lost; });
        view.setItem(theme, 'kept');
        await store.flush();
        expect((await open()).view.getItem(theme)).toBe('kept');
        expect(opts.failure).not.toHaveBeenCalled();
        expect(warn.mock.calls.some(args => args.includes(lost))).toBe(true);
        // 两次都失败时，两次的原因都要留下。
        transaction.mockImplementationOnce(() => { throw lost; })
            .mockImplementationOnce(() => { throw new DOMException('closing', 'InvalidStateError'); });
        view.setItem(theme, 'lost');
        await expect(store.flush()).rejects.toThrow();
        expect(String(opts.failure.mock.calls[0][0])).toMatch(/InvalidStateError: closing.*UnknownError: Connection to Indexed Database server lost/);
        expect(view.getItem(theme)).toBe('kept');
    });

    it('reports a database that never answers instead of waiting forever, then can open again', async () => {
        vi.useFakeTimers();
        try {
            vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => ({}) as IDBOpenDBRequest);
            const waiting = expect(open()).rejects.toThrow('连接超时');
            await vi.advanceTimersByTimeAsync(20_000);
            await waiting;
        } finally { vi.useRealTimers(); }
        await expect(open()).resolves.toBeTruthy();
    });

    it('updates only changed keys across sessions and keeps writes made during commit', async () => {
        const a = await open(), b = await open();
        a.view.setItem(theme, 'draft');
        const first = a.store.flush();
        a.view.setItem(theme, 'final');
        b.view.setItem('chat_draft_one', 'unsent');
        await Promise.all([first, a.store.flush(), b.store.flush()]);
        await a.store.prepare(['default']);
        expect(a.view.getItem(theme)).toBe('final');
        expect(a.view.getItem('chat_draft_one')).toBe('unsent');
        expect((await open()).view.getItem(theme)).toBe('final');
    });

    it('deletions survive a stale mirror, deleting one mask keeps the other and shared values', async () => {
        const { store, view } = await open();
        await store.prepare(['u_two']);
        const two = createSpaceStorage(store.storage(), 'u_two');
        view.setItem(theme, 'a');
        view.setItem(credentials, 'shared');
        two.setItem(theme, 'b');
        two.setItem('chat_draft_1', 'draft');
        await store.flush();
        view.removeItem(theme);
        await store.flush();
        expect(storageKeys(view)).not.toContain(theme);
        expect((await open()).store.has('default', theme)).toBe(true);
        await store.reset('u_two');
        const reloaded = await open('u_two');
        expect(reloaded.view.getItem(theme)).toBeNull();
        expect(reloaded.view.getItem('chat_draft_1')).toBeNull();
        expect(reloaded.view.getItem(credentials)).toBe('shared');
        await store.reset();
        expect((await open()).view.getItem(credentials)).toBeNull();
    });

    it('preserves independent selections while switching the author of a shared setting', async () => {
        const server = (id: string) => JSON.stringify([{ id: 'tool', charIds: [id] }]);
        localStorage.setItem('aetheros.mcp.servers', server('first'));
        const b = await open('u_two');
        b.view.setItem('aetheros.mcp.servers', server('second'));
        await b.store.flush();
        expect((await open()).view.getItem('aetheros.mcp.servers')).toBe(server('first'));
        expect((await open('u_two')).view.getItem('aetheros.mcp.servers')).toBe(server('second'));
        expect(localStorage.getItem('aetheros.mcp.servers')).toBeNull();
        expect((await indexedDB.databases()).map(r => r.name)).toContain(LOCAL_DOCUMENT_DB);
    });

    it('另一位用户重新打开后新增工具，默认用户的选择仍在，新工具对默认用户是暂不分配', async () => {
        const key = 'aetheros.mcp.servers';
        const first = await open();
        first.view.setItem(key, JSON.stringify([{ id: 'tool', charIds: ['first'] }]));
        await first.store.flush();
        const b = await open('u_two');
        b.view.setItem(key, JSON.stringify([...JSON.parse(b.view.getItem(key)!), { id: 'new', charIds: [] }]));
        await b.store.flush();
        const chats = async (id?: string) => JSON.parse((await open(id)).view.getItem(key)!).map((s: any) => s.charIds);
        expect(await chats()).toEqual([['first'], [...MCP_UNASSIGNED_CHATS]]);
        expect(await chats('u_two')).toEqual([[...MCP_UNASSIGNED_CHATS], []]);
    });
});
