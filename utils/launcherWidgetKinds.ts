/**
 * 默认桌面的组件种类表，只有纯数据和纯函数。
 *
 * - 组件条目 id 形如 `widget:<kind>`（每种组件的默认实例）或 `widget:<kind>#<后缀>`（从组件库加出来的实例）。
 *   kind 里可以有冒号，用户自带模板的 kind 是 `custom:<模板 id>`；解析时去掉 `widget:`，第一个 `#` 之前就是 kind。
 * - 布局模型（launcherLayout.ts）从这里查尺寸，这个文件不反过来依赖它。
 */
import type { OSTheme } from '../types';
import { readDisabledApps } from './disabledApps';
import type { IosOmittedFeature } from './iosPackage';

export type LauncherOrientation = 'portrait' | 'landscape';

/** 每个方向一页的列数和行数。 */
export const LAUNCHER_GRID: Record<LauncherOrientation, { cols: number; rows: number }> = {
    portrait: { cols: 4, rows: 6 },
    landscape: { cols: 8, rows: 4 },
};

export interface WidgetSize { w: number; h: number }

/** 每个实例可以单独设置的项：character = 指定角色，group = 指定群聊，image = 指定图片，sparkRefresh = Spark 热帖的刷新方式。 */
export type WidgetField = 'character' | 'group' | 'image' | 'sparkRefresh' | 'anniversary' | 'anniversaryStyle' | 'calendarScope';

/**
 * 组件在组件库里归到哪个 App 下：App 的 id（types.ts 的 AppID），或两个不对应 App 的分区。
 * system = 时钟、电量这类系统自带的；custom = 用户导入的自制模板。
 */
export type WidgetAppKey = string;
export const WIDGET_SYSTEM_APP = 'system';
export const WIDGET_CUSTOM_APP = 'custom';

export interface LauncherWidgetKind {
    kind: string;
    /** 组件库里显示的名字 */
    name: string;
    /** 组件库里归在哪个 App 下 */
    app: WidgetAppKey;
    /** 组件库详情页标题下的一句说明 */
    description: string;
    /** 可选尺寸，第一个是默认 */
    sizes: WidgetSize[];
    /** 横屏另有一套尺寸时填 */
    landscapeSizes?: WidgetSize[];
    /** 每个实例可以单独设置的项 */
    fields?: WidgetField[];
    /** false = 不出现在组件库里（默认 true） */
    inGallery?: boolean;
    /**
     * 靠哪个功能取数：这份构建不带它时，组件库里不列（launcherWidgetGallery.ts 的 isInWidgetGallery）。
     * 这里只登记、不判断：审核 Worker 校验 App 包时也用这张表，那边没有构建变量，判断写在这里会让整个 Worker 起不来。
     */
    feature?: IosOmittedFeature;
    /** false = 整理模式里不能移除（默认 true） */
    removable?: boolean;
}

/** 组件尺寸的上限：竖屏一页的列数和行数。 */
const MAX_WIDGET_W = LAUNCHER_GRID.portrait.cols;
const MAX_WIDGET_H = LAUNCHER_GRID.portrait.rows;

/** "2x2" → { w: 2, h: 2 }。只认正整数，宽不超过 4、高不超过 6，其余返回 null。 */
export function parseWidgetSize(text: unknown): WidgetSize | null {
    if (typeof text !== 'string') return null;
    const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(text);
    if (!match) return null;
    const w = Number(match[1]);
    const h = Number(match[2]);
    return w <= MAX_WIDGET_W && h <= MAX_WIDGET_H ? { w, h } : null;
}

export const formatWidgetSize = ({ w, h }: WidgetSize): string => `${w}x${h}`;

const sizes = (...list: string[]): WidgetSize[] => list.map(text => parseWidgetSize(text)!);

/**
 * 内置组件种类。前八种的默认实例就是那八个 `widget:` id；其余只以 `#` 实例的形式存在。
 * 原来的方图（`image`）已并入照片组件，旧数据由 utils/launcherSquareImageMigration.ts 迁成照片实例。
 * 同一个 App 下的组件按这里的先后排在组件库的详情页里。
 */
export const BUILTIN_WIDGET_KINDS: Readonly<Record<string, LauncherWidgetKind>> = Object.fromEntries(([
    { kind: 'clock', name: '时钟', app: 'system', description: '显示当前时间和日期。', sizes: sizes('4x2', '2x2') },
    { kind: 'character', name: '角色卡', app: 'chat', description: '角色的头像、最近一条消息和未读数。', sizes: sizes('4x1'), fields: ['character'] },
    { kind: 'schedule', name: '今日日程', app: 'character', description: '角色今天一整天的安排。', sizes: sizes('4x2'), fields: ['character'] },
    { kind: 'music', name: '正在播放', app: 'music', description: '正在播放的歌曲，可直接暂停和切歌。', sizes: sizes('2x2') },
    { kind: 'imageTL', name: '左上装饰图', app: 'system', description: '外观设置里的左上装饰图。', sizes: sizes('2x2'), inGallery: false, removable: false },
    { kind: 'imageTR', name: '右上装饰图', app: 'system', description: '外观设置里的右上装饰图。', sizes: sizes('2x2'), inGallery: false, removable: false },
    { kind: 'imageWide', name: '宽图', app: 'system', description: '外观设置里的宽图。', sizes: sizes('4x2'), inGallery: false, removable: false },
    { kind: 'calendar', name: '时光契约月历', app: 'schedule', description: '按范围浏览本月纪念日、约定和个人待办。', sizes: sizes('4x6'), landscapeSizes: sizes('4x4'), fields: ['calendarScope'] },
    { kind: 'chatShortcut', name: '聊天快捷入口', app: 'chat', description: '点击进入该角色的聊天。', sizes: sizes('1x1', '2x1'), fields: ['character'] },
    { kind: 'chatPreview', name: '最近消息', app: 'chat', description: '和角色的最近一条消息。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'charStatus', name: '角色此刻', app: 'character', description: '角色当前的活动与心情。', sizes: sizes('2x2', '4x1'), fields: ['character'] },
    { kind: 'bankMonth', name: '本月收支', app: 'bank', description: '本月的支出与收入。', sizes: sizes('2x2', '2x1') },
    { kind: 'anniversary', name: '纪念日', app: 'schedule', description: '查看最近或指定纪念日的倒数与累计天数。', sizes: sizes('2x2', '2x1'), fields: ['anniversary', 'image', 'anniversaryStyle'] },
    { kind: 'photo', name: '照片', app: 'gallery', description: '显示你选择的图片。', sizes: sizes('2x2', '1x1', '2x1', '4x2', '4x4'), fields: ['image'] },
    // —— 以下按 App 分区 ——
    { kind: 'charImpression', name: 'TA 眼中的你', app: 'character', description: '角色对你的印象：MBTI 和一句总结。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'palaceAnticipation', name: 'TA 在期待', app: 'memory_palace', description: '角色正在期待的事。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'memoryNote', name: '记忆便利贴', app: 'memory_palace', description: '置顶的记忆，无置顶时随机显示一条回忆。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'chatDays', name: '相识天数', app: 'chat', description: '你们相识的天数与聊天条数。', sizes: sizes('2x1', '2x2'), fields: ['character'] },
    { kind: 'unreadSummary', name: '未读消息', app: 'chat', description: '所有角色的未读消息一览。', sizes: sizes('2x2', '4x2') },
    { kind: 'lastCall', name: '最近通话', app: 'call', description: '上一次通话的时间和时长。', sizes: sizes('2x1', '2x2'), fields: ['character'] },
    { kind: 'groupLatest', name: '群聊最新', app: 'group_chat', description: '群聊的最新一条消息。', sizes: sizes('2x2', '2x1', '4x2'), fields: ['group'] },
    { kind: 'phoneSnoop', name: 'TA 的手机动态', app: 'check_phone', description: '角色手机中的最新几条记录。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'friendFeedLatest', name: '哔哔新动态', app: 'friend_feed', description: '好友圈的最新动态和给你的新回复。', sizes: sizes('2x2', '4x2', '4x4') },
    { kind: 'dateResume', name: '继续见面', app: 'date', description: '继续上次未结束的见面。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'userCard', name: '我的名片', app: 'user', description: '你的头像、名字和简介。', sizes: sizes('2x1', '2x2') },
    { kind: 'bankToday', name: '今日预算', app: 'bank', description: '今日支出与日预算余额。', sizes: sizes('2x1', '2x2') },
    { kind: 'bankGoals', name: '存钱目标', app: 'bank', description: '每个存钱目标的进度。', sizes: sizes('2x2', '4x2') },
    { kind: 'journalLatest', name: '交换日记', app: 'journal', description: '最新一篇日记，TA 回信后显示标记。', sizes: sizes('2x1', '2x2'), fields: ['character'] },
    { kind: 'studyProgress', name: '学习进度', app: 'study', description: '正在学习的课程与当前章节。', sizes: sizes('2x1', '2x2') },
    { kind: 'trpgProgress', name: '冒险进度', app: 'game', description: '最近一局跑团的状态和场景。', sizes: sizes('2x2', '4x2') },
    { kind: 'novelLatest', name: '正在写的书', app: 'novel', description: '最近所写书籍的进度。', sizes: sizes('2x2', '4x2') },
    { kind: 'songLatest', name: '我们的歌', app: 'songwriting', description: '最近一起写的歌。', sizes: sizes('2x2') },
    { kind: 'vrRecent', name: 'TA 刚才在彼方', app: 'vrworld', description: '角色上次登入彼方的活动与下次登入时间。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'vrMusicRoom', name: '听歌房', app: 'vrworld', description: '彼方听歌房正在播放的歌曲。', sizes: sizes('2x2') },
    { kind: 'vrGuestbook', name: '留言簿', app: 'vrworld', description: '彼方留言簿的最新留言。', sizes: sizes('2x2', '4x2') },
    { kind: 'taskList', name: '待办清单', app: 'schedule', description: '未完成的待办，按截止时间排序。', sizes: sizes('2x2', '4x2') },
    { kind: 'hotNews', name: '热点榜', app: 'hot_news', description: '最近一次获取的热点。', sizes: sizes('2x2', '4x2', '4x4') },
    { kind: 'askSully', name: '问 Sully', app: 'faq', description: '点击进入使用帮助的咨询台。', sizes: sizes('1x1', '2x1') },
    { kind: 'charGallery', name: 'TA 的相册', app: 'gallery', description: '角色相册中的照片，定时更换。', sizes: sizes('2x2', '4x2', '4x4'), fields: ['character'] },
    { kind: 'apiUsage', name: 'API 用量', app: 'settings', description: '今日的调用次数与失败次数。', sizes: sizes('2x2') },
    { kind: 'storage', name: '存储空间', app: 'settings', description: '在此设备上占用的存储空间。', sizes: sizes('2x1', '2x2') },
    { kind: 'guidebookProgress', name: '攻略进度', app: 'guidebook', description: '最近一局攻略的好感和回合。', sizes: sizes('2x2'), fields: ['character'] },
    // 角色的音乐人格只在网易云页面里生成，不带网易云的构建里新用户加了永远是空的，所以不进组件库；已经在桌面上的照常显示
    { kind: 'charListening', name: 'TA 在听', app: 'music', description: '角色此刻在听的歌。', sizes: sizes('2x1', '2x2'), fields: ['character'], feature: 'neteaseMusic' },
    { kind: 'roomTodo', name: 'TA 的今日待办', app: 'room', description: '角色今天的待办。', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'roomNote', name: 'TA 的小纸条', app: 'room', description: '角色在小小窝里留下的最新纸条。', sizes: sizes('2x1', '2x2'), fields: ['character'] },
    { kind: 'battery', name: '电量', app: 'system', description: '此设备的电量和充电状态。', sizes: sizes('2x1', '2x2') },
    { kind: 'weather', name: '天气', app: 'system', description: '实时感知里设置的城市的天气和预报。', sizes: sizes('2x2', '4x2', '4x4') },
    { kind: 'sparkHot', name: 'Spark 热帖', app: 'social', description: 'Spark 上最热的帖子，可在桌面上刷新。', sizes: sizes('2x2', '4x2'), fields: ['sparkRefresh'] },
    { kind: 'todaySpecial', name: '今天是什么日子', app: 'system', description: '今天和最近的节日。', sizes: sizes('2x1', '2x2') },
] as LauncherWidgetKind[]).map(def => [def.kind, def]));

/** 组件条目 id 里的 kind；不是 `widget:` 开头返回 null。 */
export function widgetKindOf(id: string): string | null {
    if (!id.startsWith('widget:')) return null;
    const rest = id.slice('widget:'.length);
    const hash = rest.indexOf('#');
    return hash < 0 ? rest : rest.slice(0, hash);
}

/** 按条目 id 查种类定义；不是组件、或种类不在表里时返回 undefined。只认表自己的键，`widget:constructor` 这类脏 id 查不到原型上的东西。 */
export function widgetKindDef(kinds: Readonly<Record<string, LauncherWidgetKind>>, id: string): LauncherWidgetKind | undefined {
    const kind = widgetKindOf(id);
    return kind !== null && Object.prototype.hasOwnProperty.call(kinds, kind) ? kinds[kind] : undefined;
}

/** 是不是某种组件的默认实例（id 里没有 `#`）。 */
export const isDefaultWidgetInstance = (id: string): boolean => !id.includes('#');

/** 模板 html 里用到这几类占位符时，实例要能指定角色。 */
const CHARACTER_PLACEHOLDER = /\{\{\s*(char|chat|schedule|mood)\./;

/** 自定义 App 自带的组件（kind = `capp:<App 标识>:<组件 id>`），由 utils/customApps/widgets.ts 的 customAppWidgetKinds 按已装的 App 算出来。 */
export type AppWidgetKindTable = Readonly<Record<string, LauncherWidgetKind>>;
const NO_APP_WIDGETS: AppWidgetKindTable = {};

/**
 * 内置表 + 用户自带模板（kind = `custom:<模板 id>`）+ 自定义 App 的组件。
 * 模板来自主题，可能是预设或美化分享带进来的任意数据：形状不对的条目、没有一个合法尺寸的条目、重复 id 都跳过，不抛错。
 * App 的组件不在主题里：已装列表是异步读出来的，没传进来时它们的实例按「种类不认识」处理，不画、保存布局时原样带回。
 */
export function launcherWidgetKinds(theme: Pick<OSTheme, 'launcherCustomWidgets'>, appWidgets: AppWidgetKindTable = NO_APP_WIDGETS): Record<string, LauncherWidgetKind> {
    // 停用应用的组件按「种类不认识」处理：不画、不进组件库，实例和坐标原样留着（docs/builtin-app-toggle.md）
    const disabled = readDisabledApps();
    const builtin = Object.entries(BUILTIN_WIDGET_KINDS).filter(([, def]) => !disabled.has(def.app));
    const out: Record<string, LauncherWidgetKind> = { ...Object.fromEntries(builtin), ...appWidgets };
    const list: unknown = theme.launcherCustomWidgets;
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const { id, name, sizes: sizeTexts, html, css } = raw as Record<string, unknown>;
        // 模板 id 里有 `#` 会让条目 id 的解析错位
        if (typeof id !== 'string' || !id || id.includes('#') || typeof name !== 'string'
            || typeof html !== 'string' || typeof css !== 'string' || !Array.isArray(sizeTexts)) continue;
        const kind = `custom:${id}`;
        if (out[kind]) continue;
        const parsed = sizeTexts.map(parseWidgetSize).filter((size): size is WidgetSize => !!size);
        if (!parsed.length) continue;
        out[kind] = {
            kind, name, app: WIDGET_CUSTOM_APP, description: '导入的自制模板。', sizes: parsed,
            ...(CHARACTER_PLACEHOLDER.test(html) ? { fields: ['character'] as WidgetField[] } : {}),
        };
    }
    return out;
}

/**
 * 某个方向下可选的尺寸，第一个是默认。横屏有 landscapeSizes 用它，否则用 sizes；再滤掉这个方向的网格放不下的。
 * 一个都放不下时（自带模板选了比横屏 4 行还高的尺寸）把第一个尺寸压到网格里，保证每种组件在两个方向都有位置。
 */
export function widgetSizesFor(def: LauncherWidgetKind, orientation: LauncherOrientation): WidgetSize[] {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const base = orientation === 'landscape' && def.landscapeSizes?.length ? def.landscapeSizes : def.sizes;
    const fit = base.filter(size => size.w <= cols && size.h <= rows);
    if (fit.length || !base.length) return fit;
    return [{ w: Math.min(base[0].w, cols), h: Math.min(base[0].h, rows) }];
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** 新实例的 id：`widget:<kind>#<5 位 [a-z0-9]>`，避开 existingIds。撞上了就多加一位，保证一定能结束。random 可注入方便测试。 */
export function newWidgetInstanceId(kind: string, existingIds: Iterable<string>, random: () => number = Math.random): string {
    const taken = new Set(existingIds);
    for (let length = 5; ; length++) {
        let suffix = '';
        for (let i = 0; i < length; i++) suffix += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length) % ID_ALPHABET.length];
        const id = `widget:${kind}#${suffix}`;
        if (!taken.has(id)) return id;
    }
}
