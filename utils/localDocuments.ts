import { isLocalDocumentKey, isObsoleteMusicCacheKey, parseLegacyCreatorDraftKey } from './localDocumentKeys';

/** One record per physical space key. Keep the original string, even if its JSON is damaged. */
export const LOCAL_DOCUMENT_DB = 'SullyOS_LocalDocuments';
const TABLE = 'documents';
type Value = string | null;
type Row = { scope: string; key: string; value: Value };
type Options = {
    space: string;
    isShared: (key: string) => boolean;
    prefix: string;
    mirrored: ReadonlySet<string>;
    change: (key: string, oldValue: Value, newValue: Value) => void;
    failure: (error: unknown) => void;
};
const SHARED = '*';
const DEFAULT = 'default';
const range = (scope: string) => IDBKeyRange.bound([scope], [scope, []]);
const transactionDone = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('本地数据未能写入，原记录已保留。'));
});
function checked(row: Row) {
    if (row.value !== null && typeof row.value !== 'string') throw new Error('本地数据格式异常，已停止覆盖。');
    return row.value;
}

export class LocalDocuments {
    private connection?: Promise<IDBDatabase>;
    private options?: Options;
    private channel?: BroadcastChannel;
    private scopes = new Set<string>();
    private committed = new Map<string, Value>();
    private dirty = new Map<string, Value>();
    private writing?: Promise<void>;
    private failure?: Error;
    private failureVersion = 0;
    private ready = false;
    private scheduled = false;
    constructor(private native: Storage) {}

    private open() {
        if (!this.connection) this.connection = new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(LOCAL_DOCUMENT_DB, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(TABLE, { keyPath: ['scope', 'key'] });
            req.onerror = () => { this.connection = undefined; reject(req.error); };
            req.onsuccess = () => {
                const db = req.result;
                db.onversionchange = db.onclose = () => { this.connection = undefined; db.close(); };
                resolve(db);
            };
        });
        return this.connection;
    }

    private parts(key: string) {
        const { prefix, isShared } = this.options!;
        if (key.startsWith(prefix)) {
            const colon = key.indexOf(':', prefix.length);
            if (colon > prefix.length) return { scope: key.slice(prefix.length, colon), name: key.slice(colon + 1) };
        }
        return { scope: isShared(key) ? SHARED : DEFAULT, name: key };
    }

    private managed(key: string) {
        return this.ready && isLocalDocumentKey(this.parts(key).name);
    }

    has(space: string, name: string) {
        if (!this.ready) return false;
        const { prefix, isShared } = this.options!;
        const key = space === DEFAULT || isShared(name) ? name : prefix + space + ':' + name;
        return this.dirty.has(key) || this.committed.has(key);
    }
    get active() { return this.ready; }

    private rememberRemoval(key: string) {
        return this.options!.mirrored.has(this.parts(key).name) || this.native.getItem(key) !== null;
    }

    private rawKeys() {
        return Array.from({ length: this.native.length }, (_, index) => this.native.key(index)!).filter(k => k != null);
    }

    keys() {
        const keys = new Set(this.rawKeys());
        if (this.ready) {
            for (const [key, value] of this.committed) value === null ? keys.delete(key) : keys.add(key);
            for (const [key, value] of this.dirty) value === null ? keys.delete(key) : keys.add(key);
        }
        return Array.from(keys);
    }

    private get(key: string): Value {
        if (this.managed(key)) {
            if (this.dirty.has(key)) return this.dirty.get(key)!;
            if (this.committed.has(key)) return this.committed.get(key)!;
        }
        return this.native.getItem(key);
    }

    /** Store mutations from one turn together, including the shared and private halves of a setting. */
    private set(key: string, value: Value) {
        if (!this.managed(key)) {
            if (value === null) this.native.removeItem(key);
            else this.native.setItem(key, value);
            return;
        }
        if (this.get(key) === value && (value !== null || !this.rememberRemoval(key) || this.committed.has(key))) return;
        this.dirty.set(key, value);
        if (!this.scheduled && !this.writing) {
            this.scheduled = true;
            queueMicrotask(() => { this.scheduled = false; this.startWrite(); });
        }
    }

    /** The outer user-space view still handles key isolation, merging and storage events. */
    storage(): Storage {
        const owner = this;
        return {
            get length() { return owner.keys().length; },
            key: index => owner.keys()[index] ?? null,
            getItem: key => owner.get(String(key)),
            setItem: (key, value) => owner.set(String(key), String(value)),
            removeItem: key => owner.set(String(key), null),
            clear() {
                for (const key of owner.keys()) if (owner.managed(key)) owner.set(key, null);
                owner.native.clear();
            },
        };
    }

    private announce(keys: string[] | null) {
        try { this.channel?.postMessage(keys); } catch { /* refresh on pageshow */ }
    }

    private startWrite() {
        if (this.writing || !this.dirty.size) return;
        // 后续重试要按本次事务的结果判断。仍在等待失败批次的调用方用版本号识别失败。
        this.failure = undefined;
        const batch = new Map(this.dirty);
        this.writing = this.commit(batch).catch(error => {
            this.failure = new Error('本次更改未能保存到 IndexedDB，原数据已保留。请先备份并检查可用空间。', { cause: error });
            this.failureVersion++;
            const reverted: [string, Value, Value][] = [];
            for (const [key, value] of batch) {
                if (this.dirty.get(key) !== value) continue;
                this.dirty.delete(key);
                reverted.push([key, value, this.get(key)]);
            }
            this.options?.failure(this.failure);
            for (const event of reverted) this.options?.change(...event);
        }).finally(() => {
            this.writing = undefined;
            this.startWrite();
        });
    }

    private async commit(batch: Map<string, Value>) {
        const db = await this.open();
        const tx = db.transaction(TABLE, 'readwrite');
        const done = transactionDone(tx);
        const store = tx.objectStore(TABLE);
        const deleted = new Set<string>();
        try {
            for (const [key, value] of batch) {
                const { scope } = this.parts(key);
                if (value === null && !this.rememberRemoval(key)) {
                    store.delete([scope, key]);
                    deleted.add(key);
                } else store.put({ scope, key, value } satisfies Row);
            }
        } catch (error) {
            tx.abort();
            await done.catch(() => {});
            throw error;
        }
        await done;
        for (const [key, value] of batch) {
            if (deleted.has(key)) this.committed.delete(key);
            else this.committed.set(key, value);
            if (this.dirty.get(key) === value) this.dirty.delete(key);
        }
        this.announce([...batch.keys()]);
    }

    async flush() {
        const version = this.failureVersion;
        this.startWrite();
        while (this.writing) await this.writing;
        if (this.failure || version !== this.failureVersion) {
            const error = this.failure ?? new Error('本次更改未能保存到 IndexedDB，原数据已保留。');
            this.failure = undefined;
            throw error;
        }
    }

    /** Existing rows always win. Never delete an unverified or concurrently changed old value. */
    private async migrate() {
        const old = new Map<string, { source: string; value: string }>();
        for (const source of this.rawKeys()) {
            // Old embedded creator frames wrote an unscoped key with the space ID inside it.
            const legacy = parseLegacyCreatorDraftKey(source);
            const key = legacy ? this.options!.prefix + legacy.spaceId + ':' + legacy.key : source;
            const { name } = this.parts(key);
            if (isObsoleteMusicCacheKey(name)) {
                this.native.removeItem(source);
            } else if (isLocalDocumentKey(name)) {
                const value = this.native.getItem(source);
                if (value !== null && (key === source || !old.has(key))) old.set(key, { source, value });
            }
        }
        if (!old.size) return;
        const db = await this.open();
        const tx = db.transaction(TABLE, 'readwrite');
        const done = transactionDone(tx);
        const store = tx.objectStore(TABLE);
        const verified = new Set<string>();
        for (const [key, { value }] of old) {
            const { scope } = this.parts(key);
            const get = store.get([scope, key]);
            get.onsuccess = () => {
                if (get.result !== undefined) {
                    if (get.result.value === value) verified.add(key);
                    return;
                }
                store.put({ scope, key, value } satisfies Row);
                const verify = store.get([scope, key]);
                verify.onsuccess = () => {
                    if (verify.result?.value !== value) tx.abort();
                    else verified.add(key);
                };
            };
        }
        await done;
        for (const key of verified) {
            try {
                const { source, value } = old.get(key)!;
                if (this.native.getItem(source) === value) this.native.removeItem(source);
            } catch { /* retry after the next successful verification */ }
        }
    }

    private async refresh(scopes: Set<string>, notify: boolean, keys?: string[]) {
        const db = await this.open();
        const tx = db.transaction(TABLE, 'readonly');
        const done = transactionDone(tx);
        const store = tx.objectStore(TABLE);
        const next = new Map<string, Value | undefined>();
        if (keys) {
            for (const key of keys) {
                const { scope } = this.parts(key);
                if (!scopes.has(scope) || !this.managed(key)) continue;
                const req = store.get([scope, key]);
                req.onsuccess = () => next.set(key, req.result === undefined ? undefined : checked(req.result));
            }
        } else {
            for (const key of this.committed.keys()) if (scopes.has(this.parts(key).scope)) next.set(key, undefined);
            for (const scope of scopes) {
                const req = store.getAll(range(scope));
                req.onsuccess = () => {
                    for (const row of req.result as Row[]) {
                        const part = this.parts(row.key);
                        if (scope === part.scope && isLocalDocumentKey(part.name)) next.set(row.key, checked(row));
                    }
                };
            }
        }
        await done;
        const events: [string, Value, Value][] = [];
        for (const [key, value] of next) {
            const before = this.committed.get(key) ?? null;
            if (value === undefined) this.committed.delete(key);
            else this.committed.set(key, value);
            if (notify && before !== (value ?? null) && !this.dirty.has(key)) events.push([key, before, value ?? null]);
        }
        for (const event of events) this.options?.change(...event);
    }

    async initialize(options: Options, rescue = false) {
        if (this.ready) return;
        this.options = options;
        this.scopes.add(SHARED);
        this.scopes.add(options.space);
        if (!rescue) await this.migrate();
        await this.refresh(this.scopes, false);
        this.ready = true;
        if (options.space !== DEFAULT) await this.prepareSelections([DEFAULT]);
        if (rescue || typeof window === 'undefined') return;
        const reload = (keys?: string[]) => {
            void this.refresh(this.scopes, true, keys).catch(error => options.failure(error));
        };
        try {
            if (window.BroadcastChannel) {
                this.channel = new window.BroadcastChannel(LOCAL_DOCUMENT_DB);
                this.channel.onmessage = e => {
                    if (e.data === null) reload();
                    else if (Array.isArray(e.data) && e.data.every(k => typeof k === 'string')) reload(e.data);
                };
            }
        } catch { /* browsers without BroadcastChannel refresh when focused */ }
        window.addEventListener('pageshow', event => { if (event.persisted) reload(); });
        if (!this.channel) window.addEventListener('focus', () => reload());
        window.addEventListener('pagehide', () => this.startWrite());
    }

    async prepare(ids: string[]) {
        if (!this.ready) return;
        await this.flush();
        const scopes = new Set([...ids, SHARED]);
        for (const scope of scopes) this.scopes.add(scope);
        await this.refresh(scopes, false);
    }

    async prepareSelections(ids: string[]) {
        if (!this.ready) return;
        const keys = ids.flatMap(id => ['os_user_location_privacy_v1', 'aetheros.mcp.servers', 'os_realtime_config']
            .map(k => (id === DEFAULT ? '' : this.options!.prefix + id + ':') + 'space_selection:' + k));
        await this.refresh(new Set(ids), false, keys);
    }

    async reset(space?: string) {
        if (!this.ready) return;
        await this.flush();
        // 只有明确删除用户或重置全部数据时才一并清掉冲突的旧副本，防止下次启动再次迁入。
        for (const key of this.rawKeys()) {
            const owner = parseLegacyCreatorDraftKey(key)?.spaceId ?? this.parts(key).scope;
            if ((!space || owner === space) && this.managed(key)) this.native.removeItem(key);
        }
        const db = await this.open();
        const tx = db.transaction(TABLE, 'readwrite');
        const done = transactionDone(tx);
        if (space) tx.objectStore(TABLE).delete(range(space));
        else tx.objectStore(TABLE).clear();
        await done;
        for (const key of this.committed.keys()) {
            if (!space || this.parts(key).scope === space) this.committed.delete(key);
        }
        if (space) this.scopes.delete(space);
        this.announce(null);
    }

    /** Include unopened spaces in the shared image reference scan, without hydrating their settings. */
    async *values() {
        if (!this.ready) return;
        await this.flush();
        const db = await this.open();
        let after: IDBValidKey | undefined;
        for (;;) {
            const tx = db.transaction(TABLE);
            const done = transactionDone(tx);
            const req = tx.objectStore(TABLE).getAll(after ? IDBKeyRange.lowerBound(after, true) : undefined, 32);
            await done;
            const rows = req.result as Row[];
            for (const row of rows) if (row.value) yield row.value;
            if (rows.length < 32) return;
            const last = rows[rows.length - 1];
            after = [last.scope, last.key];
        }
    }
}

const native = typeof localStorage !== 'undefined' ? localStorage : undefined;
const documents = native && new LocalDocuments(native);
export const documentStorage = documents?.storage();
export const localDocumentsReady = () => documents?.active ?? false;
export const nativeLocalStorage = native;
export const physicalKeys = () => documents?.keys() ?? [];
export const initializeLocalDocuments = async (options: Options, rescue = false) => { await documents?.initialize(options, rescue); };
export const flushLocalDocuments = async () => { await documents?.flush(); };
export const prepareLocalDocumentsForSpaces = async (ids: string[]) => { await documents?.prepare(ids); };
export const prepareSpaceSelections = async (ids: string[]) => { await documents?.prepareSelections(ids); };
export const hasLocalDocument = (space: string, key: string) => documents?.has(space, key) ?? false;
export const deleteSpaceDocuments = async (space: string) => { await documents?.reset(space); };
export const resetLocalDocuments = async () => { await documents?.reset(); };
export async function* allLocalDocumentValues() { if (documents) yield* documents.values(); }
