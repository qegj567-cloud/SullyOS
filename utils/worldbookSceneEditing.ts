/**
 * 世界书「启用场景」编辑面板用的函数：把令牌换成开关行，输入旧令牌、输出规整后的新令牌，以及折叠行上的摘要。
 * 令牌的含义和生成时的判定在 worldbookScenes.ts。
 */
import { isAppInPackage } from '../constants';
import { AppID } from '../types';
import {
    CATEGORIES,
    CATEGORY_BY_ID,
    SUB_BY_ID,
    isWorldbookSceneEnabled,
    type WorldbookSceneCategory,
    type WorldbookSceneCategoryId,
    type WorldbookSceneId,
    type WorldbookScenes,
    type WorldbookSceneSub,
} from './worldbookScenes';

export const WORLDBOOK_SCENE_APP_MANAGED_HINT = '请在对应应用内勾选调整';
/** 一个开关都没开时的摘要：见面·剧情这类由应用自己选书的场景，手动勾选了仍会用到，所以不说「哪里都不生效」。 */
export const WORLDBOOK_SCENE_NONE_TEXT = '仅应用内勾选时生效';

/** 收拢判定要求打开的子场景：appManaged 不受开关控制，不算在内；hidden 要算。 */
const requiredSubs = (category: WorldbookSceneCategory) => category.subs.filter(sub => !sub.appManaged);

/** 编辑面板里一类下的一行。 */
export interface WorldbookSceneRow {
    key: string;
    label: string;
    /** 摘要里的名字：「其他」单拎出来看不懂，带上分类名。 */
    summaryLabel: string;
    /** 这一行开关管的子场景；全开才算这一行开着。 */
    sceneIds: WorldbookSceneId[];
    /** 只列出、不给开关（见 WorldbookSceneSub.appManaged）。 */
    appManaged: boolean;
}

/** 场景属于哪个 App。只登记部分构建才带的 App：不带时场景跟隐藏的一起收进「其他」，不单列名字，从备份带来的令牌照常保留。 */
const SCENE_APPS: Partial<Record<WorldbookSceneId, AppID>> = {
    'apps.freeRoam': AppID.XhsFreeRoam,
    'apps.customApps': AppID.CustomApp,
};

const isHiddenSub = (sub: WorldbookSceneSub): boolean => {
    const app = SCENE_APPS[sub.id as WorldbookSceneId];
    return sub.hidden === true || (!!app && !isAppInPackage(app));
};

/**
 * 一类下的行：可见子场景各一行，隐藏子场景合成末尾一行「其他」。
 * 分类状态、摘要和编辑面板都按这份行表算，保证界面显示和实际生效对得上。
 */
export const getWorldbookSceneRows = (categoryId: WorldbookSceneCategoryId): WorldbookSceneRow[] => {
    const category = CATEGORY_BY_ID.get(categoryId)!;
    const rows: WorldbookSceneRow[] = category.subs.filter(sub => !isHiddenSub(sub)).map(sub => ({
        key: sub.id, label: sub.label, summaryLabel: sub.label, sceneIds: [sub.id as WorldbookSceneId], appManaged: sub.appManaged === true,
    }));
    const hidden = category.subs.filter(isHiddenSub);
    if (hidden.length) rows.push({
        key: `${category.id}.other`, label: '其他', summaryLabel: `${category.label}·其他`,
        sceneIds: hidden.map(sub => sub.id as WorldbookSceneId), appManaged: false,
    });
    return rows;
};

export const isWorldbookSceneRowOn = (scenes: WorldbookScenes, row: WorldbookSceneRow): boolean =>
    row.sceneIds.every(id => isWorldbookSceneEnabled(scenes, id));

const switchRows = (categoryId: string) => getWorldbookSceneRows(categoryId as WorldbookSceneCategoryId).filter(row => !row.appManaged);

/**
 * 把令牌集合整理成规范形式：一个分类要求的子场景（含隐藏的）全开就收成分类令牌；
 * 所有分类都开就收成 undefined（= 所有场景）。认不出的令牌原样留着，避免旧版本改一下开关就把新版本写的令牌丢掉。
 */
export const normalizeWorldbookScenes = (tokens: Iterable<string>): string[] | undefined => {
    const set = new Set(tokens);
    const result: string[] = [];
    let allCategoriesOn = true;
    for (const category of CATEGORIES) {
        const required = requiredSubs(category);
        if (set.has(category.id) || required.every(sub => set.has(sub.id))) {
            result.push(category.id);
            continue;
        }
        allCategoriesOn = false;
        result.push(...category.subs.filter(sub => !sub.appManaged && set.has(sub.id)).map(sub => sub.id));
    }
    const unknown = [...set].filter(token => !CATEGORY_BY_ID.has(token) && !SUB_BY_ID.has(token));
    return allCategoriesOn ? undefined : [...result, ...unknown];
};

/** 把令牌展开成「当前登记过的子场景」集合（分类令牌展开成它现有的子场景），认不出的令牌保留。 */
const expandScenes = (scenes: WorldbookScenes): Set<string> => {
    if (scenes == null) return new Set(CATEGORIES.flatMap(category => category.subs.map(sub => sub.id)));
    const expanded = new Set<string>();
    for (const token of scenes) {
        const category = CATEGORY_BY_ID.get(token);
        if (category) category.subs.forEach(sub => expanded.add(sub.id));
        else expanded.add(token);
    }
    return expanded;
};

/** 打开 / 关闭子场景（一行「其他」一次管几个）。 */
export const setWorldbookScene = (
    scenes: WorldbookScenes,
    sceneIds: WorldbookSceneId | readonly WorldbookSceneId[],
    on: boolean,
): string[] | undefined => {
    const expanded = expandScenes(scenes);
    for (const id of ([] as WorldbookSceneId[]).concat(sceneIds)) {
        if (on) expanded.add(id); else expanded.delete(id);
    }
    return normalizeWorldbookScenes(expanded);
};

/** 整个分类全开（写分类令牌，覆盖以后新增的子场景）/ 全关。 */
export const setWorldbookSceneCategory = (
    scenes: WorldbookScenes,
    categoryId: WorldbookSceneCategoryId,
    on: boolean,
): string[] | undefined => {
    const category = CATEGORY_BY_ID.get(categoryId)!;
    const expanded = expandScenes(scenes);
    category.subs.forEach(sub => expanded.delete(sub.id));
    if (on) expanded.add(categoryId);
    return normalizeWorldbookScenes(expanded);
};

/** 顶层「全选开」写 undefined（= 所有场景，含以后新增的），「全选关」写 []。 */
export const setAllWorldbookScenes = (on: boolean): string[] | undefined => (on ? undefined : []);

/** 分类在界面上的状态，按有开关的行算（「其他」也算一行）。 */
export const getWorldbookSceneCategoryState = (
    scenes: WorldbookScenes,
    categoryId: WorldbookSceneCategoryId,
): 'all' | 'some' | 'none' => {
    const rows = switchRows(categoryId);
    const onCount = rows.filter(row => isWorldbookSceneRowOn(scenes, row)).length;
    return onCount === rows.length ? 'all' : onCount === 0 ? 'none' : 'some';
};

/**
 * 界面摘要（编辑页折叠行、条目列表角标用）：all = 所有场景；none = 一个开关都没开，
 * 只剩 appManaged 场景（如见面·剧情）在应用里手动勾选时还会用到；
 * 其余 some。分类整类开着且不多时列分类名，零散开了一两个时列场景名，再多只报个数。
 */
export const summarizeWorldbookScenes = (scenes: WorldbookScenes): { kind: 'all' | 'some' | 'none'; text: string } => {
    if (scenes == null) return { kind: 'all', text: '全部场景' };
    const onRows = CATEGORIES.flatMap(category => switchRows(category.id).filter(row => isWorldbookSceneRowOn(scenes, row)));
    if (onRows.length === 0) return { kind: 'none', text: WORLDBOOK_SCENE_NONE_TEXT };
    const states = CATEGORIES.map(category => ({
        category,
        state: getWorldbookSceneCategoryState(scenes, category.id as WorldbookSceneCategoryId),
    }));
    const fullLabels = states.filter(item => item.state === 'all').map(item => item.category.label);
    if (!states.some(item => item.state === 'some') && fullLabels.length <= 2) return { kind: 'some', text: fullLabels.join('、') };
    if (onRows.length <= 2) return { kind: 'some', text: onRows.map(row => row.summaryLabel).join('、') };
    return { kind: 'some', text: `已选 ${onRows.length} 个场景` };
};
