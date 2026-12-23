// Activity belongs to an in-flight request, independently of the screen that initiated it.
const active = new Map<symbol, { label: string; key?: string }>();
/** 界面内正在显示的条目：对应的胶囊先收起，离开界面后再出现。 */
const shownInPage = new Set<string>();
const listeners = new Set<() => void>();
let labels: readonly string[] = [];

function publish() {
    labels = Array.from(active.values()).filter(item => !item.key || !shownInPage.has(item.key)).map(item => item.label);
    for (const notify of listeners) notify();
}

export function startContractActivity(label: string, key?: string): () => void {
    const id = Symbol();
    active.set(id, { label, key });
    publish();
    return () => { if (active.delete(id)) publish(); };
}

export const scheduleActivityKey = (charId: string) => `schedule:${charId}`;
export const isContractActivityHidden = (key: string): boolean => shownInPage.has(key);

export function hideContractActivity(key: string): () => void {
    shownInPage.add(key);
    publish();
    return () => { shownInPage.delete(key); publish(); };
}

export function subscribeContractActivity(notify: () => void): () => void {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
}

export const getContractActivities = () => labels;
