import type {
    MountedWorldbook,
    Worldbook,
    WorldbookDepthRole,
    WorldbookPosition,
    WorldbookSelectiveLogic,
} from '../types';
import type { AmsgProactiveKind } from './amsgFireSkipResult';
import { isWorldbookSceneAllowed, sanitizeWorldbookScenes, type WorldbookSceneId } from './worldbookScenes';

export type WorldbookLike = Worldbook | MountedWorldbook;

export function worldbookSwitchesDiffer(entry: MountedWorldbook, book?: WorldbookLike): boolean {
    return !!book && (!!book.bookDisabled !== !!entry.bookDisabled || !!book.disable !== !!entry.disable);
}

export interface WorldbookScanMessage {
    role?: string;
    content: unknown;
}

export interface ResolvedWorldbookEntry {
    book: WorldbookLike;
    content: string;
    position: WorldbookPosition;
    order: number;
}

export interface WorldbookSystemSections {
    beforeCharacter: ResolvedWorldbookEntry[];
    afterCharacter: ResolvedWorldbookEntry[];
    authorsNoteTop: ResolvedWorldbookEntry[];
    authorsNoteBottom: ResolvedWorldbookEntry[];
    atDepth: ResolvedWorldbookEntry[];
    beforeExamples: ResolvedWorldbookEntry[];
    afterExamples: ResolvedWorldbookEntry[];
}

export const WORLDBOOK_POSITION_LABELS: Record<WorldbookPosition, string> = {
    0: '角色设定前',
    1: '角色设定后',
    2: '作者注释顶部',
    3: '作者注释底部',
    4: '聊天记录指定深度',
    5: '示例消息前',
    6: '示例消息后',
};

export const WORLDBOOK_POSITION_DESCRIPTIONS: Record<WorldbookPosition, string> = {
    0: '适合放全局规则、基础背景；会出现在角色身份与性格设定之前。',
    1: '适合一般世界观、人物与地点设定；这是旧版世界书一直使用的默认位置。',
    2: '适合放写作方向、语气或节奏要求；位于作者注释内容顶部。',
    3: '适合放作者注释后的补充与强调；比顶部内容更靠后。',
    4: '适合临时状态、近期事件或强提醒；按深度和角色插入聊天记录。',
    5: '适合放阅读示例对话前需要先知道的说明。',
    6: '适合放示例对话结束后的补充说明。',
};

export const WORLDBOOK_ROLE_LABELS: Record<WorldbookDepthRole, string> = {
    0: 'System',
    1: 'User',
    2: 'Assistant',
};

export const WORLDBOOK_DEFAULT_CATEGORY = '未分类设定 (General)';
export const WORLDBOOK_UNGROUPED_KEY = '__ungrouped__';

export interface WorldbookPackage<T extends WorldbookLike = Worldbook> {
    category: string;
    group?: string;
    bookDisabled: boolean;
    books: T[];
    enabledEntryCount: number;
}

export interface WorldbookGroupSection<T extends WorldbookLike = Worldbook> {
    key: string;
    name: string;
    isUngrouped: boolean;
    packages: WorldbookPackage<T>[];
    enabledPackageCount: number;
    anyEnabled: boolean;
    allEnabled: boolean;
}

export const normalizeWorldbookGroup = (value: unknown): string | undefined => (
    typeof value === 'string' && value.trim() ? value.trim() : undefined
);

export const buildWorldbookCatalog = <T extends WorldbookLike>(worldbooks: T[] = []): {
    packages: WorldbookPackage<T>[];
    groups: WorldbookGroupSection<T>[];
    groupNames: string[];
    hasNamedGroups: boolean;
} => {
    const byCategory = new Map<string, T[]>();
    for (const wb of worldbooks) {
        const cat = wb.category || WORLDBOOK_DEFAULT_CATEGORY;
        const list = byCategory.get(cat);
        if (list) list.push(wb);
        else byCategory.set(cat, [wb]);
    }

    const packages: WorldbookPackage<T>[] = [...byCategory.entries()].map(([category, books]) => {
        const group = books.map(book => normalizeWorldbookGroup(book.group)).find(Boolean);
        const bookDisabled = books.length > 0 && books.every(book => book.bookDisabled === true);
        const enabledEntryCount = books.filter(book => !book.disable).length;
        return { category, group, bookDisabled, books, enabledEntryCount };
    });

    const namedMap = new Map<string, WorldbookPackage<T>[]>();
    const ungrouped: WorldbookPackage<T>[] = [];
    for (const pkg of packages) {
        if (pkg.group) {
            const list = namedMap.get(pkg.group);
            if (list) list.push(pkg);
            else namedMap.set(pkg.group, [pkg]);
        } else {
            ungrouped.push(pkg);
        }
    }

    const toSection = (key: string, name: string, isUngrouped: boolean, list: WorldbookPackage<T>[]): WorldbookGroupSection<T> => {
        const enabledPackageCount = list.filter(pkg => !pkg.bookDisabled).length;
        return {
            key,
            name,
            isUngrouped,
            packages: list,
            enabledPackageCount,
            anyEnabled: enabledPackageCount > 0,
            allEnabled: list.length > 0 && enabledPackageCount === list.length,
        };
    };

    const groupNames = [...namedMap.keys()];
    const hasNamedGroups = groupNames.length > 0;
    const groups: WorldbookGroupSection<T>[] = [];
    for (const [name, list] of namedMap.entries()) {
        groups.push(toSection(`group:${name}`, name, false, list));
    }
    if (ungrouped.length > 0) {
        groups.push(toSection(WORLDBOOK_UNGROUPED_KEY, '未分组', true, ungrouped));
    }

    return { packages, groups, groupNames, hasNamedGroups };
};

/** 往已有世界书里新增或导入词条时，沿用那本书当前的外层分组与整书停用状态。 */
export const resolveWorldbookCategoryMeta = (
    worldbooks: WorldbookLike[],
    category: string,
): { group?: string; bookDisabled?: boolean } => {
    const target = category.trim() || WORLDBOOK_DEFAULT_CATEGORY;
    const matches = worldbooks.filter(book => (book.category || WORLDBOOK_DEFAULT_CATEGORY) === target);
    if (matches.length === 0) return {};
    const group = matches.map(book => normalizeWorldbookGroup(book.group)).find(Boolean);
    const bookDisabled = matches.every(book => book.bookDisabled === true);
    return {
        ...(group ? { group } : {}),
        ...(bookDisabled ? { bookDisabled: true } : {}),
    };
};

/** 计算新建、编辑或解散外层分组时需要写回的条目 ID 批次；解散只清空 group，不删除条目。 */
export const computeWorldbookGroupMembershipChanges = <T extends WorldbookLike & { id: string }>(
    packages: WorldbookPackage<T>[],
    nextGroupName: string,
    selectedCategories: Iterable<string>,
    previousGroupName?: string,
): Array<{ ids: string[]; group: string | undefined }> => {
    const nextGroup = normalizeWorldbookGroup(nextGroupName);
    const prevGroup = normalizeWorldbookGroup(previousGroupName);
    if (!nextGroup) {
        if (!prevGroup) return [];
        const ids = packages
            .filter(pkg => pkg.group === prevGroup)
            .flatMap(pkg => pkg.books.map(book => book.id));
        return ids.length > 0 ? [{ ids, group: undefined }] : [];
    }

    const selected = new Set(selectedCategories);
    const assignIds = packages
        .filter(pkg => selected.has(pkg.category))
        .flatMap(pkg => pkg.books.filter(book => normalizeWorldbookGroup(book.group) !== nextGroup).map(book => book.id));
    const clearIds = prevGroup
        ? packages
            .filter(pkg => pkg.group === prevGroup && !selected.has(pkg.category))
            .flatMap(pkg => pkg.books.map(book => book.id))
        : [];

    const out: Array<{ ids: string[]; group: string | undefined }> = [];
    if (assignIds.length > 0) out.push({ ids: assignIds, group: nextGroup });
    if (clearIds.length > 0) out.push({ ids: clearIds, group: undefined });
    return out;
};

const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

const asStringArray = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value.map(item => String(item).trim()).filter(Boolean);
};

export const splitWorldbookKeywords = (value: string): string[] => (
    value.split(/[,，\n]/).map(item => item.trim()).filter(Boolean)
);

export const toMountedWorldbook = (book: Worldbook): MountedWorldbook => ({
    id: book.id,
    title: book.title,
    content: book.content,
    category: book.category,
    key: book.key ? [...book.key] : undefined,
    keysecondary: book.keysecondary ? [...book.keysecondary] : undefined,
    constant: book.constant,
    selective: book.selective,
    selectiveLogic: book.selectiveLogic,
    order: book.order,
    position: book.position,
    disable: book.disable,
    group: normalizeWorldbookGroup(book.group),
    bookDisabled: book.bookDisabled === true ? true : book.bookDisabled === false ? false : undefined,
    probability: book.probability,
    useProbability: book.useProbability,
    depth: book.depth,
    role: book.role,
    scanDepth: book.scanDepth,
    caseSensitive: book.caseSensitive,
    matchWholeWords: book.matchWholeWords,
    sourceUid: book.sourceUid,
    scenes: book.scenes ? [...book.scenes] : book.scenes,
});

/**
 * Install a complete worldbook group into one character cache. Existing entries
 * with the same ids are replaced, so retrying an install cannot create duplicates.
 */
export const upsertMountedWorldbooks = (
    current: MountedWorldbook[] = [],
    books: Worldbook[] = [],
): MountedWorldbook[] => {
    const incomingIds = new Set(books.map(book => book.id));
    return [
        ...current.filter(book => !incomingIds.has(book.id)),
        ...books.map(toMountedWorldbook),
    ];
};

/**
 * 库和角色挂载在一个事务里改完之后（DB.mutateWorldbooks、DB.addWorldbookMounted），把改过的角色的挂载并进内存里的角色列表。
 * 只换 mountedWorldbooks，别的字段用内存里那份：内存里的角色之后被整份存回库时带着新挂载，不会把它盖掉，内存里比库新的别的改动也不丢。
 */
export const mergeMountedWorldbooks = <T extends { id: string; mountedWorldbooks?: MountedWorldbook[] }>(
    characters: T[],
    changed: readonly { id: string; mountedWorldbooks?: MountedWorldbook[] }[],
): T[] => {
    const mounted = new Map(changed.map(char => [char.id, char.mountedWorldbooks]));
    return characters.map(char => mounted.has(char.id) ? { ...char, mountedWorldbooks: mounted.get(char.id) } : char);
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const keywordMatches = (
    text: string,
    keyword: string,
    caseSensitive: boolean,
    wholeWords: boolean,
): boolean => {
    if (!keyword) return false;
    if (!wholeWords) {
        return caseSensitive
            ? text.includes(keyword)
            : text.toLocaleLowerCase().includes(keyword.toLocaleLowerCase());
    }
    const flags = caseSensitive ? 'u' : 'iu';
    const escaped = escapeRegExp(keyword);
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, flags).test(text);
};

const messageText = (message: WorldbookScanMessage): string => {
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) {
        return message.content
            .map(part => (typeof part === 'string' ? part : (part as any)?.text || ''))
            .filter(Boolean)
            .join('\n');
    }
    return '';
};

const scanTextForBook = (book: WorldbookLike, messages: WorldbookScanMessage[]): string => {
    const depth = Math.max(0, Math.floor(book.scanDepth ?? 4));
    if (depth === 0) return '';
    return messages.slice(-depth).map(messageText).filter(Boolean).join('\n');
};

const secondaryConditionPasses = (
    book: WorldbookLike,
    text: string,
    caseSensitive: boolean,
    wholeWords: boolean,
): boolean => {
    if (!book.selective) return true;
    const secondary = book.keysecondary || [];
    if (secondary.length === 0) return true;
    const matches = secondary.map(key => keywordMatches(text, key, caseSensitive, wholeWords));
    const logic: WorldbookSelectiveLogic = book.selectiveLogic ?? 0;
    if (logic === 1) return !matches.every(Boolean);
    if (logic === 2) return !matches.some(Boolean);
    if (logic === 3) return matches.every(Boolean);
    return matches.some(Boolean);
};

export const isWorldbookEntryActive = (
    book: WorldbookLike,
    messages: WorldbookScanMessage[] = [],
): boolean => {
    // 整本书停用（bookDisabled）与词条自身停用（disable）分开存：重开整本书时保留作者原本停用的分割线或互斥分支。
    if (book.disable || book.bookDisabled) return false;

    const primary = book.key || [];
    const isConstant = book.constant ?? primary.length === 0;
    const text = scanTextForBook(book, messages);
    const caseSensitive = book.caseSensitive === true;
    const wholeWords = book.matchWholeWords === true;

    if (!isConstant) {
        if (primary.length === 0) return false;
        if (!primary.some(key => keywordMatches(text, key, caseSensitive, wholeWords))) return false;
        if (!secondaryConditionPasses(book, text, caseSensitive, wholeWords)) return false;
    }

    // 打包给云端的条目这一次不抽，到点由 worker 用同一个 rollWorldbookProbability 抽。
    if (book.useProbability && !deferredRollBooks.has(book)
        && !rollWorldbookProbability(clamp(book.probability, 0, 100, 100))) return false;

    return true;
};

/**
 * 按概率触发的世界书条目抽一次签（概率按 0–100）。本地每轮构建上下文时抽，云端定时类
 * 每次到点由 worker 抽（renderWorldbookRolls），两边用这同一个函数。
 * 这份文件只依赖类型，会被打进 worker bundle。
 */
export const rollWorldbookProbability = (probability: number, random: () => number = Math.random): boolean => {
    if (probability <= 0) return false;
    if (probability >= 100) return true;
    return random() * 100 < probability;
};

// ─── 云端定时类：打包时推迟抽签 ───
// fire_pack 的模板在最后一次聊天时打好、到点才渲染。概率条目要是在打包时抽一次签，到下次
// 重新打包前每次到点都是同一个结果；本地却是每轮都重抽。所以打包时概率条目一律按「抽中」
// 渲染，外面包上占位标记，概率随 fire_pack 带上（worldbookRolls），worker 到点逐条现抽，
// 没抽中的连同标记一起去掉。整段 / 同一分类都只剩没抽中的条目时，标题行跟着消失，
// 与本地那一轮没有这些条目时的渲染逐字一致。
// 只在部分主动消息类型里生效的条目（世界书 scenes）走同一套标记：打包时按「生效」渲染，
// 到点不是它的类型就整块去掉，标题合并规则同上。

/**
 * 被推迟到点再判的条目副本（按对象身份认，不往条目上加字段）→ 它生效的主动消息类型；
 * undefined 表示四类都生效、只是概率要到点抽。
 */
const deferredRollBooks = new WeakMap<object, AmsgProactiveKind[] | undefined>();

const ROLL_CLOSE = '{{/AMSG_WB_IF}}';
// 含推迟条目的段里，段标题和分类标题各打一个记号：中间的条目没抽中时，前后两个同名分类
// 标题会挨在一起，渲染时按本地「分类变了才写标题」的规则合并掉。
const ROLL_SECTION = '{{AMSG_WB_SEC}}';
const ROLL_CATEGORY = '{{AMSG_WB_CAT}}';
const ROLL_HEADER_RE = /\{\{AMSG_WB_SEC\}\}|\{\{AMSG_WB_CAT\}\}(#### \[[^\n]*\]\n)/g;
const rollOpen = (ids: string[]) => `{{AMSG_WB_IF:${ids.map(encodeURIComponent).join(',')}}}`;
const ROLL_BLOCK_RE = /\{\{AMSG_WB_IF:([^}]*)\}\}((?:(?!\{\{AMSG_WB_IF:)[\s\S])*?)\{\{\/AMSG_WB_IF\}\}/;

/** fire_pack 里随包带上的一条到点再判的条目。 */
export interface WorldbookRoll {
    id: string;
    /** 0–100；只因生效场景推迟的条目是 100。 */
    probability: number;
    /**
     * 这条只在哪几类主动消息里生效；不带 = 四类都生效。
     * 认不得这个字段的旧 Worker 会当成四类都生效（宁可多带不漏），所以不另设版本门槛，
     * 能出标记（WORLDBOOK_ROLLS_MIN_BUNDLE）就能带它。
     */
    proactiveKinds?: AmsgProactiveKind[];
}

// ─── 主动消息四类 ↔ 世界书生效场景 ───
// fire_pack 一个角色只有一份，四类主动消息共用；哪一类到点 worker 才知道（proactiveKindOf）。

/** 主动消息类型对应的世界书场景（唯一出处，worker 也用）。 */
export const AMSG_PROACTIVE_KIND_SCENES = {
    scheduled: 'proactive.scheduled',
    self: 'proactive.self',
    away: 'proactive.away',
    dateLeave: 'proactive.dateLeave',
} as const satisfies Record<AmsgProactiveKind, WorldbookSceneId>;

const PROACTIVE_KINDS = Object.keys(AMSG_PROACTIVE_KIND_SCENES) as AmsgProactiveKind[];

/** 这条世界书在哪几类主动消息里生效。 */
export const worldbookProactiveKinds = (book: Pick<WorldbookLike, 'scenes'>): AmsgProactiveKind[] =>
    PROACTIVE_KINDS.filter(kind => isWorldbookSceneAllowed(book, AMSG_PROACTIVE_KIND_SCENES[kind]));

/** 打包用：kind 给定只留这一类生效的条目，否则去掉四类都不生效的条目。 */
export const filterWorldbooksForProactive = <T extends WorldbookLike>(books: T[] = [], kind?: AmsgProactiveKind): T[] =>
    books.filter(book => (kind
        ? isWorldbookSceneAllowed(book, AMSG_PROACTIVE_KIND_SCENES[kind])
        : worldbookProactiveKinds(book).length > 0));

/**
 * 打包用：返回一份条目副本，下面两种条目这一次不判、渲染时包上标记，到点由 worker 判：
 * 概率在 0–100 之间（不含两端）的，和只在部分主动消息类型里生效的。
 */
export const deferWorldbookRolls = <T extends WorldbookLike>(books: T[] = []): T[] => books.map(book => {
    const kinds = worldbookProactiveKinds(book);
    const sceneLimited = kinds.length < PROACTIVE_KINDS.length;
    const probability = clamp(book.probability, 0, 100, 100);
    // 概率 0 的条目本地抽签照常排除，不必为了场景推迟、把正文白带上云。
    const neverRolls = book.useProbability && probability <= 0;
    if (neverRolls || (!sceneLimited && !(book.useProbability && probability < 100))) return book;
    const copy = { ...book };
    deferredRollBooks.set(copy, sceneLimited ? kinds : undefined);
    return copy;
});

/** deferWorldbookRolls 推迟过的条目，原样放进 fire_pack。 */
export const collectDeferredWorldbookRolls = (books: WorldbookLike[] = []): WorldbookRoll[] => books
    .filter(book => deferredRollBooks.has(book))
    .map(book => {
        const kinds = deferredRollBooks.get(book);
        return {
            id: String(book.id),
            probability: book.useProbability ? clamp(book.probability, 0, 100, 100) : 100,
            ...(kinds ? { proactiveKinds: kinds } : {}),
        };
    });

/** 这段文本里有没有这条推迟条目的标记（打包时只把真渲染进去的那几条带上云）。 */
export const hasWorldbookRollMarker = (text: string, id: string): boolean => {
    const encoded = encodeURIComponent(id);
    return [...text.matchAll(/\{\{AMSG_WB_IF:([^}]*)\}\}/g)].some(m => m[1].split(',').includes(encoded));
};

/** 去掉全部推迟标记、推迟的条目一律保留（救援导回本地时用：内容宁留勿丢）。 */
export const keepAllWorldbookRolls = (text: string): string => renderWorldbookRolls(
    text,
    [...text.matchAll(/\{\{AMSG_WB_IF:([^}]*)\}\}/g)]
        .flatMap(m => m[1].split(',').map(decodeURIComponent))
        .map(id => ({ id, probability: 100 })),
);

/**
 * 到点渲染：kind 是这次到点的主动消息类型，不在条目 proactiveKinds 里的直接去掉（不耗随机数）；
 * 其余每条现抽一次，抽中的去掉标记保留原文，没抽中的整块去掉。kind 不传时不按类型筛。
 */
export const renderWorldbookRolls = (
    template: string,
    rolls: WorldbookRoll[],
    random: () => number = Math.random,
    kind?: AmsgProactiveKind,
): string => {
    const hit = new Map(rolls.map(roll => [
        roll.id,
        (!kind || !Array.isArray(roll.proactiveKinds) || roll.proactiveKinds.includes(kind))
            && rollWorldbookProbability(roll.probability, random),
    ]));
    let out = template;
    // 由内向外：标题那一层包着里面的条目块。
    for (let m = ROLL_BLOCK_RE.exec(out); m; m = ROLL_BLOCK_RE.exec(out)) {
        const keep = m[1].split(',').some(id => hit.get(decodeURIComponent(id)) === true);
        out = out.slice(0, m.index) + (keep ? m[2] : '') + out.slice(m.index + m[0].length);
    }
    let lastCategory: string | null = null;
    return out.replace(ROLL_HEADER_RE, (_whole, categoryLine?: string) => {
        if (categoryLine === undefined) { lastCategory = null; return ''; }
        if (categoryLine === lastCategory) return '';
        lastCategory = categoryLine;
        return categoryLine;
    });
};

export const expandWorldbookMacros = (content: string, charName: string, userName: string): string => {
    let expanded = content;
    if (charName) expanded = expanded.replace(/{{\s*char\s*}}/gi, charName);
    if (userName) expanded = expanded.replace(/{{\s*user\s*}}/gi, userName);
    return expanded;
};

export const resolveWorldbookEntries = (
    books: WorldbookLike[] = [],
    messages: WorldbookScanMessage[] = [],
    charName = '',
    userName = '',
): ResolvedWorldbookEntry[] => books
    .filter(book => isWorldbookEntryActive(book, messages))
    .map(book => ({
        book,
        content: expandWorldbookMacros(book.content || '', charName, userName),
        position: book.position ?? 1,
        order: Number.isFinite(book.order) ? Number(book.order) : 100,
    }))
    .filter(entry => entry.content.trim())
    .sort((a, b) => a.order - b.order);

/**
 * 只取「聊天记录指定深度」的条目，交给 injectWorldbookDepthEntries 插进对话。
 * 兼容旧调用方；新 App 使用 ContextBuilder 的完整消息入口，不自行解析或插入世界书。
 */
export const resolveWorldbookDepthEntries = (
    books: WorldbookLike[] = [],
    messages: WorldbookScanMessage[] = [],
    charName = '',
    userName = '',
): ResolvedWorldbookEntry[] => resolveWorldbookEntries(books, messages, charName, userName)
    .filter(entry => entry.position === 4);

export const splitWorldbookSections = (entries: ResolvedWorldbookEntry[]): WorldbookSystemSections => ({
    beforeCharacter: entries.filter(entry => entry.position === 0),
    afterCharacter: entries.filter(entry => entry.position === 1),
    authorsNoteTop: entries.filter(entry => entry.position === 2),
    authorsNoteBottom: entries.filter(entry => entry.position === 3),
    atDepth: entries.filter(entry => entry.position === 4),
    beforeExamples: entries.filter(entry => entry.position === 5),
    afterExamples: entries.filter(entry => entry.position === 6),
});

export const formatWorldbookSection = (
    entries: ResolvedWorldbookEntry[],
    heading: string,
): string => {
    if (entries.length === 0) return '';
    // 推迟抽签的条目（见 deferWorldbookRolls）各自包上标记；标题行只依赖推迟条目时也包上，
    // 条件是「其中任一条抽中」。没有推迟条目时输出与原来逐字一致。
    const rollId = (entry: ResolvedWorldbookEntry) => (deferredRollBooks.has(entry.book) ? String(entry.book.id) : null);
    const guard = (ids: Array<string | null>, text: string) =>
        (ids.length === 0 || ids.some(id => id === null) ? text : `${rollOpen(ids as string[])}${text}${ROLL_CLOSE}`);
    // 每个分类标题管到下一个分类标题之前的那几条带标题的条目。
    const categoryRuns: Array<Array<string | null>> = [];
    let lastLegacyCategory = '';
    for (const entry of entries) {
        if (entry.book.sourceUid !== undefined) continue;
        const category = entry.book.category || '通用设定 (General)';
        if (category !== lastLegacyCategory) {
            categoryRuns.push([]);
            lastLegacyCategory = category;
        }
        categoryRuns[categoryRuns.length - 1].push(rollId(entry));
    }
    const hasDeferred = entries.some(entry => rollId(entry) !== null);
    let output = `${hasDeferred ? ROLL_SECTION : ''}### ${heading}\n`;
    lastLegacyCategory = '';
    let run = -1;
    for (const entry of entries) {
        let block = '';
        // SillyTavern comments are editor-only and are not part of the prompt.
        if (entry.book.sourceUid === undefined) {
            const category = entry.book.category || '通用设定 (General)';
            if (category !== lastLegacyCategory) {
                run += 1;
                output += guard(categoryRuns[run], `${hasDeferred ? ROLL_CATEGORY : ''}#### [${category}]\n`);
                lastLegacyCategory = category;
            }
            block += `**Title: ${entry.book.title}**\n`;
        }
        output += guard([rollId(entry)], `${block}${entry.content.trim()}\n---\n`);
    }
    return guard(entries.map(rollId), `${output}\n`);
};

export const injectWorldbookDepthEntries = <T extends WorldbookScanMessage>(
    messages: T[],
    entries: ResolvedWorldbookEntry[],
): Array<T | { role: 'system' | 'user' | 'assistant'; content: string }> => {
    if (entries.length === 0) return [...messages];
    const buckets = new Map<number, ResolvedWorldbookEntry[]>();
    for (const entry of entries) {
        const depth = Math.max(0, Math.floor(entry.book.depth ?? 4));
        const index = Math.max(0, messages.length - depth);
        const bucket = buckets.get(index) || [];
        bucket.push(entry);
        buckets.set(index, bucket);
    }

    const result: Array<T | { role: 'system' | 'user' | 'assistant'; content: string }> = [];
    for (let index = 0; index <= messages.length; index += 1) {
        const bucket = buckets.get(index) || [];
        for (const entry of bucket) {
            const roleValue = entry.book.role ?? 0;
            const role = roleValue === 1 ? 'user' : roleValue === 2 ? 'assistant' : 'system';
            result.push({ role, content: entry.content.trim() });
        }
        if (index < messages.length) result.push(messages[index]);
    }
    return result;
};

export const SULLY_WORLDBOOK_FORMAT = 'sullyos-worldbook';

export function readWorldbookEntries(parsed: Record<string, any>) {
    const marked = parsed?.format === SULLY_WORLDBOOK_FORMAT;
    if (marked && parsed.version !== 1) throw new Error('暂不支持此糯米机世界书版本，请更新后重试');
    const native = marked && 'worldbook' in parsed;
    return { native, entries: native ? parsed.worldbook?.entries : parsed?.entries };
}

export const serializeSullyWorldbook = (books: WorldbookLike[]): string => {
    const entries: Record<string, Record<string, unknown>> = {};

    books.forEach((book, index) => {
        const primary = book.key || [];
        const secondary = book.keysecondary || [];
        const position = book.position ?? 1;
        entries[String(index)] = {
            uid: book.sourceUid,
            key: [...primary],
            keysecondary: [...secondary],
            comment: book.title,
            content: book.content,
            constant: book.constant ?? primary.length === 0,
            selective: book.selective ?? secondary.length > 0,
            selectiveLogic: book.selectiveLogic ?? 0,
            order: book.order ?? 100,
            position,
            disable: book.disable === true,
            probability: book.probability ?? 100,
            useProbability: book.useProbability === true,
            depth: book.depth ?? 4,
            role: position === 4 ? (book.role ?? 0) : null,
            scanDepth: book.scanDepth ?? null,
            caseSensitive: book.caseSensitive ?? null,
            matchWholeWords: book.matchWholeWords ?? null,
            // 糯米机自己的字段；限定了场景才写，酒馆读到会忽略。
            ...(book.scenes ? { scenes: [...book.scenes] } : {}),
            displayIndex: index,
        };
    });

    return JSON.stringify({ format: SULLY_WORLDBOOK_FORMAT, version: 1, worldbook: { entries } }, null, 2);
};

export const parseStandardWorldbook = (
    rawText: string,
    category: string,
    now = Date.now(),
): Worldbook[] => {
    const parsed = JSON.parse(rawText);
    const { native, entries } = readWorldbookEntries(parsed);
    if (!entries || typeof entries !== 'object') {
        throw new Error('找不到世界书条目，请选择糯米机或酒馆导出的世界书文件');
    }
    const rawEntries = Object.values(entries);

    const books = rawEntries.flatMap((value: any, index: number): Worldbook[] => {
        if (!value || typeof value !== 'object' || typeof value.content !== 'string') return [];
        const uid = Number.isFinite(Number(value.uid)) ? Number(value.uid) : index;
        const position = clamp(value.position, 0, 6, 1) as WorldbookPosition;
        const rawRole = value.role == null ? null : clamp(value.role, 0, 2, 0) as WorldbookDepthRole;
        return [{
            id: `wb-${now}-${index}-${Math.random().toString(36).slice(2, 8)}`,
            title: String(value.comment || value.name || `条目 ${uid + 1}`),
            content: value.content,
            category,
            createdAt: now,
            updatedAt: now,
            key: asStringArray(value.key),
            keysecondary: asStringArray(value.keysecondary),
            constant: value.constant === true,
            selective: value.selective === true,
            selectiveLogic: clamp(value.selectiveLogic, 0, 3, 0) as WorldbookSelectiveLogic,
            order: Number.isFinite(Number(value.order)) ? Number(value.order) : 100,
            position,
            disable: value.disable === true,
            probability: clamp(value.probability, 0, 100, 100),
            useProbability: value.useProbability === true,
            depth: Math.max(0, Math.floor(clamp(value.depth, 0, 999, 4))),
            role: rawRole,
            scanDepth: value.scanDepth == null ? null : Math.max(0, Math.floor(clamp(value.scanDepth, 0, 999, 4))),
            caseSensitive: value.caseSensitive == null ? null : value.caseSensitive === true,
            matchWholeWords: value.matchWholeWords == null ? null : value.matchWholeWords === true,
            // Imported editor comments and native entry titles have different prompt semantics.
            sourceUid: native && !Number.isFinite(value.uid) ? undefined : uid,
            // 只认糯米机导出的场景限定；酒馆文件和缺字段的一律按「所有场景」。
            scenes: native ? sanitizeWorldbookScenes(value.scenes) : undefined,
        }];
    });

    if (books.length === 0) throw new Error('世界书里没有可导入的有效条目');
    return books;
};
