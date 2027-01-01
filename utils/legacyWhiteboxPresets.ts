import { flushLocalDocuments } from './localDocuments';

interface Store {
    getAssetRaw(key: string): Promise<unknown>;
    saveAssetRaw(key: string, value: unknown): Promise<void>;
}
type Preset = { name: string; code: string; swatch?: string };
const LEGACY_KEY = 'sully_chrome_css_presets_v1';
export const WHITEBOX_PRESETS = 'chrome_css_presets';

function presets(value: unknown): Preset[] {
    if (!Array.isArray(value) || value.some(item => typeof item?.name !== 'string' || typeof item?.code !== 'string')) {
        throw Error('白框收藏格式无效，请先检查原始数据');
    }
    return value;
}

/** 旧装扮库删除后曾把整份收藏回写到浏览器。仅抵消两份数据中完全相同的记录。 */
function mergePresets(current: Preset[], legacy: Preset[]): Preset[] {
    const counts = new Map<string, number>();
    for (const item of current) {
        const key = JSON.stringify(item);
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    const merged = current.slice();
    for (const item of legacy) {
        const key = JSON.stringify(item);
        const count = counts.get(key);
        if (count) counts.set(key, count - 1);
        else merged.push(item);
    }
    return merged;
}

// 继续支持编辑器的同名替换。迁移后或导入包里可能有多个同名版本，不能顺手压成一份。
export function applyWhiteboxPresets(current: Preset[], incoming: Preset[]): Preset[] {
    const counts = (list: Preset[]) => {
        const names = new Map<string, number>();
        for (const { name } of list) names.set(name, (names.get(name) || 0) + 1);
        return names;
    };
    const from = counts(current), to = counts(incoming);
    const kept = current.filter(({ name }) => from.get(name) !== 1 || to.get(name) !== 1);
    return mergePresets(kept, incoming);
}

/** 编辑器、装扮库与备份共用。写入并回读成功后才移除旧副本。 */
export async function migrateLegacyWhiteboxPresets(store: Store): Promise<Preset[]> {
    const current = presets((await store.getAssetRaw(WHITEBOX_PRESETS)) ?? []);
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw === null) return current;
    const merged = mergePresets(current, presets(JSON.parse(raw)));
    if (merged.length > current.length) {
        await store.saveAssetRaw(WHITEBOX_PRESETS, merged);
        const persisted = await store.getAssetRaw(WHITEBOX_PRESETS);
        if (JSON.stringify(persisted) !== JSON.stringify(merged)) {
            throw Error('白框收藏写入后校验失败，旧收藏已保留');
        }
    }
    const latest = localStorage.getItem(LEGACY_KEY);
    if (latest !== null && latest !== raw) throw Error('旧白框收藏已变化，请重新打开');
    if (latest !== null) localStorage.removeItem(LEGACY_KEY);
    await flushLocalDocuments();
    return merged;
}

/** 收进一份白框。读取失败时抛出、什么都不写；同名的其他版本照常保留，名字和内容都相同的不重复收。 */
export async function addWhiteboxPreset(store: Store, preset: Preset): Promise<void> {
    const current = await migrateLegacyWhiteboxPresets(store);
    if (current.some(item => item.name === preset.name && item.code === preset.code)) return;
    await store.saveAssetRaw(WHITEBOX_PRESETS, [preset, ...current]);
}
