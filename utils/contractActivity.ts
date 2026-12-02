// Activity belongs to an in-flight request, independently of the screen that initiated it.
const active = new Map<symbol, string>();
const listeners = new Set<() => void>();
let labels: readonly string[] = [];

function publish() {
    labels = Array.from(active.values());
    for (const notify of listeners) notify();
}

export function startContractActivity(label: string): () => void {
    const id = Symbol();
    active.set(id, label);
    publish();
    return () => { if (active.delete(id)) publish(); };
}

export function subscribeContractActivity(notify: () => void): () => void {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
}

export const getContractActivities = () => labels;
