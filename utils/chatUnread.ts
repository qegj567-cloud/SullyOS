import { CHAT_GEN_EVENTS, getChatViewSnapshot } from './chatGenEvents';

// Small, synchronous and scoped by userSpaces. No message content or device clock.
export const CHAT_UNREAD_KEY = 'os_chat_unread_v1';
type Counts = Record<string, number>;
const subscribers = new Set<() => void>();
const readers = new Map<symbol, string>();
let snapshot: Counts | undefined;
let memoryOnly = false;

function read(): Counts {
    if (memoryOnly) return snapshot ?? {};
    try {
        const raw = localStorage.getItem(CHAT_UNREAD_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(Object.entries(parsed).filter(([id, n]) =>
            id && typeof n === 'number' && Number.isSafeInteger(n) && n > 0)) as Counts;
    } catch (error) {
        console.warn('[未读] 读取角色计数失败', error);
        return snapshot ?? {};
    }
}

export function getChatUnread(): Counts {
    return snapshot ??= read();
}

function publish(next: Counts) {
    snapshot = next;
    subscribers.forEach(update => update());
}

function save(next: Counts) {
    try {
        if (Object.keys(next).length) localStorage.setItem(CHAT_UNREAD_KEY, JSON.stringify(next));
        else localStorage.removeItem(CHAT_UNREAD_KEY);
        memoryOnly = false;
    } catch (error) {
        memoryOnly = true;
        console.warn('[未读] 保存角色计数失败，本页保留', error);
    }
    publish(next);
}

export function addChatUnread(id: string, count = 1) {
    if (!id || !Number.isSafeInteger(count) || count <= 0) return;
    const previous = read();
    const before = Object.hasOwn(previous, id) ? previous[id] : 0;
    save({ ...previous, [id]: Math.min(Number.MAX_SAFE_INTEGER, before + count) });
}

export function clearChatUnread(id: string) {
    if (!Object.hasOwn(getChatUnread(), id)) return;
    const next = read();
    delete next[id];
    save(next);
}

export function subscribeChatUnread(update: () => void) {
    subscribers.add(update);
    return () => { subscribers.delete(update); };
}

// Navigation can already point to Chat while a lazy chunk is loading, or
// while a decoration preview has replaced the actual conversation.
export function registerChatReader(id: string) {
    const key = Symbol();
    readers.set(key, id);
    return () => { readers.delete(key); };
}

export function isReadingChat(id: string) {
    const view = getChatViewSnapshot();
    return document.visibilityState === 'visible' && view.chatOpen && view.charId === id &&
        [...readers.values()].includes(id);
}

// Install before any native/web inbox flush, even if DatabaseGuard hasn't mounted
// OSProvider yet. Progress, retries and duplicate inbox rows are not deliveries.
export function installChatUnread() {
    const received = (event: Event) => {
        const id = (event as CustomEvent).detail?.charId;
        if (typeof id === 'string' && id && !isReadingChat(id)) addChatUnread(id);
    };
    const sync = (event: StorageEvent) => {
        if (event.key !== CHAT_UNREAD_KEY && event.key !== null) return;
        memoryOnly = false;
        publish(read());
    };
    window.addEventListener('active-msg-received', received);
    window.addEventListener(CHAT_GEN_EVENTS.replyArrived, received);
    window.addEventListener('storage', sync);
    return () => {
        window.removeEventListener('active-msg-received', received);
        window.removeEventListener(CHAT_GEN_EVENTS.replyArrived, received);
        window.removeEventListener('storage', sync);
    };
}
