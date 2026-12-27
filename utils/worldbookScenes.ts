/**
 * 世界书「生效场景」登记表与判定。
 *
 * 条目的 scenes 字段写的是令牌：分类 id（如 'apps'）代表整个分类，包括以后新增的子场景；
 * 子场景 id（如 'apps.trpg'）只代表那一个场景。undefined / null 表示所有场景，[] 表示哪里都不生效。
 * 认不出的令牌直接忽略，不报错（新版本写的令牌被旧版本读到时也不至于出事）。
 *
 * 这份文件会打进主动消息的 Worker，只依赖类型，不要引入 DOM / IDB / 浏览器模块；编辑面板用的函数在 worldbookSceneEditing.ts。
 */
import type { WorldbookEntryConfig } from '../types';

export interface WorldbookSceneSub {
    id: string;
    label: string;
    /** 界面上不单列：同类的隐藏子场景合成一个「其他」开关，一起开关。 */
    hidden?: boolean;
    /** 由 App 自己挑选世界书，场景筛选对它不生效；界面只列出、不给开关。 */
    appManaged?: boolean;
}

export interface WorldbookSceneCategory {
    id: string;
    label: string;
    subs: readonly WorldbookSceneSub[];
}

export const WORLDBOOK_SCENE_CATEGORIES = [
    {
        id: 'chat', label: '线上私聊', subs: [
            { id: 'chat.private', label: '私聊' },
            { id: 'chat.collaboration', label: '协同工作' },
            { id: 'chat.qqBridge', label: 'QQ 桥', hidden: true },
        ],
    },
    {
        id: 'proactive', label: '角色主动联系', subs: [
            { id: 'proactive.scheduled', label: '定时主动消息' },
            { id: 'proactive.self', label: '角色自行安排的消息' },
            { id: 'proactive.away', label: '离开后消息' },
            { id: 'proactive.dateLeave', label: '见面离开提醒' },
        ],
    },
    {
        id: 'group', label: '多人', subs: [
            { id: 'group.groupChat', label: '群聊' },
            { id: 'group.charPrivate', label: '角色间私聊' },
        ],
    },
    {
        id: 'offline', label: '线下在场', subs: [
            { id: 'offline.date', label: '见面' },
            { id: 'offline.call', label: '通话' },
            { id: 'offline.outing', label: '同行' },
            { id: 'offline.home3d', label: '3D 小屋' },
            { id: 'offline.companion', label: '桌面陪伴' },
            { id: 'offline.desktopPet', label: '随行桌宠' },
            { id: 'offline.room', label: '小小窝' },
        ],
    },
    {
        id: 'apps', label: '其他 App 玩法', subs: [
            { id: 'apps.storyTheater', label: '见面·剧情', appManaged: true },
            { id: 'apps.trpg', label: '跑团' },
            { id: 'apps.spark', label: 'Spark' },
            { id: 'apps.friendFeed', label: '哔哔' },
            { id: 'apps.checkPhone', label: '查手机' },
            { id: 'apps.personaSim', label: '人格模拟' },
            { id: 'apps.dream', label: '梦境' },
            { id: 'apps.schedule', label: '日程' },
            { id: 'apps.scheduleTheater', label: '日程小剧场' },
            { id: 'apps.timeContract', label: '时光契约' },
            { id: 'apps.journal', label: '交换日记' },
            { id: 'apps.study', label: '自习室' },
            { id: 'apps.songwriting', label: '写歌' },
            { id: 'apps.guidebook', label: '攻略本' },
            { id: 'apps.novel', label: '笔友会' },
            { id: 'apps.lifeSim', label: '都市人生' },
            { id: 'apps.freeRoam', label: '自由活动' },
            { id: 'apps.vrFreeRoam', label: '彼方·自由活动' },
            { id: 'apps.vrTheater', label: '彼方·剧院' },
            { id: 'apps.vrChipNote', label: '彼方·芯片随笔' },
            { id: 'apps.worldHome', label: '家园' },
            { id: 'apps.memoryDive', label: '记忆潜行' },
            { id: 'apps.christmas', label: '特别时光·圣诞' },
            { id: 'apps.like520', label: '特别时光·520' },
            { id: 'apps.qixi', label: '特别时光·七夕' },
            { id: 'apps.valentine', label: '特别时光·情人节' },
            { id: 'apps.whiteDay', label: '特别时光·白色情人节' },
            { id: 'apps.customApps', label: '自定义 App' },
            { id: 'apps.yearReview', label: '特别时光·年度报告' },
            { id: 'apps.bank', label: '存钱罐', hidden: true },
            { id: 'apps.handbook', label: '手账', hidden: true },
        ],
    },
    {
        id: 'memory', label: '记忆与整理', subs: [
            { id: 'memory.summary', label: '记忆总结与归档' },
            { id: 'memory.impression', label: '用户印象' },
            { id: 'memory.style', label: '写作风格分析' },
            { id: 'memory.palace', label: '记忆宫殿整理' },
        ],
    },
] as const satisfies readonly WorldbookSceneCategory[];

type SceneCategoryTree = typeof WORLDBOOK_SCENE_CATEGORIES[number];
export type WorldbookSceneCategoryId = SceneCategoryTree['id'];
export type WorldbookSceneId = SceneCategoryTree['subs'][number]['id'];

/** scenes 字段的值：undefined / null = 所有场景，[] = 哪里都不生效。 */
export type WorldbookScenes = WorldbookEntryConfig['scenes'];

export const CATEGORIES: readonly WorldbookSceneCategory[] = WORLDBOOK_SCENE_CATEGORIES;
export const CATEGORY_BY_ID = new Map(CATEGORIES.map(category => [category.id, category]));
export const SUB_BY_ID = new Map(CATEGORIES.flatMap(category => category.subs.map(sub => [sub.id, { sub, category }] as const)));

/** 子场景所属的分类 id（认不出的返回 undefined）。 */
export const worldbookSceneCategoryOf = (sceneId: string): WorldbookSceneCategoryId | undefined =>
    SUB_BY_ID.get(sceneId)?.category.id as WorldbookSceneCategoryId | undefined;

/** 只看 scenes 令牌本身：这个子场景是否被打开（不考虑 appManaged 豁免）。 */
export const isWorldbookSceneEnabled = (scenes: WorldbookScenes, sceneId: WorldbookSceneId): boolean => {
    if (scenes == null) return true;
    return scenes.includes(sceneId) || scenes.includes(worldbookSceneCategoryOf(sceneId) ?? '');
};

/** 外来文件（角色卡、世界书导入）里的 scenes：不是数组按所有场景，元素只留非空字符串，免得判定时报错。 */
export const sanitizeWorldbookScenes = (value: unknown): string[] | undefined => (Array.isArray(value)
    ? value.filter((token): token is string => typeof token === 'string' && token.trim() !== '').map(token => token.trim())
    : undefined);

/** 生成时的判定：这条世界书在这个场景里能不能用。appManaged 场景由 App 自己挑书，一律放行。 */
export const isWorldbookSceneAllowed = (
    book: Pick<WorldbookEntryConfig, 'scenes'>,
    scene: WorldbookSceneId,
): boolean => SUB_BY_ID.get(scene)?.sub.appManaged === true || isWorldbookSceneEnabled(book.scenes, scene);

/** scene 不传时原样返回（不筛）；传了就在关键词 / 概率之前把不属于这个场景的条目去掉。 */
export const filterWorldbooksForScene = <T extends Pick<WorldbookEntryConfig, 'scenes'>>(
    books: T[],
    scene?: WorldbookSceneId,
): T[] => (scene ? books.filter(book => isWorldbookSceneAllowed(book, scene)) : books);
