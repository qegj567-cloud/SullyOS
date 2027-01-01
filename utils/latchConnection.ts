/**
 * 本机与 Latch 的连接：一把密钥和缓存的预设名，各用户空间共用（一台手机一个连接）。见 docs/app-lock.md「锁手机」。
 * 密钥登记在 backupSecrets.ts，随主动消息 2.0 的工具配置上传（activeMsgClient 的 buildToolConfigEntry）。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { fetchLatchPresets, type LatchAccess, type LatchPreset } from './latch';

export const LATCH_CONNECTION_KEY = 'sullyos_latch_v1';
/** detail 为 true 时密钥能不能用变了，云端的工具配置要跟着换；为 false 时只有预设变了。 */
export const LATCH_CHANGED_EVENT = 'sullyos:latch-changed';

/** 本机联调用的地址，正式构建不设。 */
const DEV_BASE: string | undefined = import.meta.env.VITE_LATCH_API_BASE || undefined;

export interface LatchConnection {
    key: string;
    presets: string[];
    /** Latch 已不认这把密钥（在 Latch 里换过）。 */
    invalid?: boolean;
}

const readRaw = (): string | null => {
    try { return localStorage.getItem(LATCH_CONNECTION_KEY); } catch { return null; /* 存储被禁用，按未连接处理 */ }
};

const parse = (raw: string | null): LatchConnection | null => {
    try {
        const value = JSON.parse(raw || 'null');
        return typeof value?.key === 'string' && value.key && Array.isArray(value.presets) ? value : null;
    } catch { return null; /* 内容损坏，按未连接处理，重新连接时覆盖 */ }
};

export const readLatchConnection = (): LatchConnection | null => parse(readRaw());

/** 请求途中得知密钥失效就记到连接上，调用方不用各自处理。等待期间断开过、换过密钥的不写回。 */
const accessOf = (key: string): LatchAccess => ({
    key,
    ...(DEV_BASE ? { base: DEV_BASE } : {}),
    onInvalidKey: () => {
        const connection = readLatchConnection();
        if (connection?.key === key) write({ ...connection, invalid: true });
    },
});

/** 能用的连接；没连接或密钥已失效是 null。 */
export const activeLatch = (): LatchAccess | null => {
    const connection = readLatchConnection();
    return connection && !connection.invalid ? accessOf(connection.key) : null;
};

const write = (next: LatchConnection | null): void => {
    const before = readLatchConnection();
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    if (next) localStorage.setItem(LATCH_CONNECTION_KEY, JSON.stringify(next));
    else localStorage.removeItem(LATCH_CONNECTION_KEY);
    const usable = (connection: LatchConnection | null) => connection && !connection.invalid ? connection.key : null;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(LATCH_CHANGED_EVENT, { detail: usable(before) !== usable(next) }));
};

const store = (key: string, presets: LatchPreset[]) => write({ key, presets: presets.map(preset => preset.name) });

/** 粘贴的是密钥，或 Latch 给的带密钥的 MCP 网址。认不出是 null。 */
export const parseLatchKey = (input: string): string | null => {
    const text = input.trim();
    const key = /^https?:\/\//i.test(text) ? text.match(/\/mcp\/([^/?#\s]+)/)?.[1] : text;
    return key && /^[\w-]+$/.test(key) ? key : null;
};

/** 用这把密钥读一次预设，读到了才保存。失败时抛 LatchError。 */
export const connectLatch = async (key: string): Promise<LatchPreset[]> => {
    const presets = await fetchLatchPresets(accessOf(key));
    store(key, presets);
    return presets;
};

export const disconnectLatch = (): void => write(null);

/** Latch 的某次回应带来了新的预设。等待期间断开过、换过密钥的不写回。 */
export const noteLatchPresets = (access: LatchAccess, presets: LatchPreset[]): void => {
    if (readLatchConnection()?.key === access.key) store(access.key, presets);
};

/** 打开设置页时更新预设。读不到时保留原来的，返回 null。 */
export const refreshLatchPresets = async (): Promise<LatchPreset[] | null> => {
    const connection = readLatchConnection();
    if (!connection) return null;
    const access = accessOf(connection.key);
    try {
        const presets = await fetchLatchPresets(access);
        noteLatchPresets(access, presets);
        return presets;
    } catch (error) {
        console.warn('[latch] 更新白名单预设失败', error);
        return null;
    }
};

const subscribe = (onChange: () => void) => {
    window.addEventListener(LATCH_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(LATCH_CHANGED_EVENT, onChange);
};
export const useLatchConnection = (): LatchConnection | null => {
    const raw = useSyncExternalStore(subscribe, readRaw, () => null);
    return useMemo(() => parse(raw), [raw]);
};
