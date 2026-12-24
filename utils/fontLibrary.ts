/**
 * 已导入字体的共用字体库。字体文件存在 IndexedDB 的 assets 表（`font_library_<SHA256>`），
 * 外观系统字体、外观预设和聊天字幕都只记字体编号，同一个文件只存一份。
 * 设计取舍见 docs/font-library.md。
 */
import { trackEvent } from './analytics';
export interface SavedFont { id: string; name: string; /** 字体文件原始字节数；旧索引没有这一项时在对账时补上。 */ bytes?: number }
interface FontFile { id: string; name: string; mime: string; base64: string }
const PREFIX = 'font_library_';
export const FONT_LIBRARY_INDEX_ID = 'font_library_index_v1';
export type SavedFontId = `font_library_${string}`;
// 收窄成模板字面量类型：否定分支里普通字符串（网络地址、data URL）的类型保持 string，不会被收窄成 never。
export const isSavedFontId = (value: unknown): value is SavedFontId => typeof value === 'string' && /^font_library_[a-f0-9]{64}$/.test(value);
/** 放进 CSS 的 url('…') 里的地址。外观预设来自别人的文件，引号、括号、反斜杠和换行不转义就能带进整条规则，写坏了应用打不开、重启后仍在。 */
export const cssQuotedUrl = (url: string): string => String(url).replace(/['"()\\\n\r\f\0]/g, char => '%' + char.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase());
/** 字体库自己的 assets 行（字体文件和名称索引）。备份按媒体处理，存储用量单列一行。 */
export const isFontLibraryAsset = (id: unknown): boolean => typeof id === 'string' && id.startsWith(PREFIX);

/** Installed only while an appearance font is selected. Bubble themes can declare
 * important fonts on the paragraph itself, so inheritance from the chat root is insufficient. */
export function appearanceFontCss(source?: string): string {
    if (!source) return '';
    return `
        @font-face {
            font-family: 'CustomUserFont';
            src: url('${cssQuotedUrl(source)}');
            font-display: swap;
        }
        :root {
            --app-font: 'CustomUserFont', 'Quicksand', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
        }
        @layer sully-reading-font {
            .sully-chat-prose, .sully-chat-prose :where(div, strong, em) {
                font-family: var(--app-font) !important;
            }
        }`;
}

// 新增、删除、对账都改写同一份索引，串成一条队列，避免两次写入互相覆盖。
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(task);
    writeQueue = run.catch(() => {});
    return run;
}

const base64Bytes = (base64: string) => Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
const asBytes = (font: FontFile) => Uint8Array.from(atob(font.base64), c => c.charCodeAt(0));

async function readIndex(): Promise<SavedFont[]> {
    const { DB } = await import('./db');
    const raw = await DB.getAsset(FONT_LIBRARY_INDEX_ID);
    let list: unknown = [];
    try { list = raw ? JSON.parse(raw) : []; } catch { list = []; }
    return Array.isArray(list)
        ? list.filter(row => isSavedFontId(row?.id) && typeof row.name === 'string').map(({ id, name, bytes }) =>
            typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? { id, name, bytes } : { id, name })
        : [];
}

/**
 * 以实际存在的字体文件为准修正索引：文件没了的条目去掉，有文件却不在索引里的补上，缺大小的补上大小。
 * 媒体包恢复会把备份里的索引原样盖到本机，盖完的索引可能漏掉本机后来导入的字体，所以每次读列表都对一遍账。
 * 只读键名判断文件在不在；需要补名字或大小时才读那一个文件。
 */
async function reconcile(): Promise<SavedFont[]> {
    const { DB } = await import('./db');
    const [index, keys] = await Promise.all([readIndex(), DB.listAssetKeys(PREFIX)]);
    const files = new Set<string>(keys.filter(isSavedFontId));
    let changed = false;
    // 静默修正也要留痕：索引被盖、文件读不出来都意味着有字体在用户看不到的地方出了岔子。
    const fixes = new Set<'补回漏记' | '去掉失效' | '跳过读不出'>();
    const rows: SavedFont[] = [];
    const seen = new Set<string>();
    for (const row of index) {
        if (!files.has(row.id) || seen.has(row.id)) { changed = true; fixes.add('去掉失效'); continue; }
        seen.add(row.id);
        if (row.bytes === undefined) {
            const font = await readSavedFont(row.id);
            if (font) { rows.push({ ...row, bytes: base64Bytes(font.base64) }); changed = true; continue; }
        }
        rows.push(row);
    }
    for (const id of files) {
        if (seen.has(id)) continue;
        const font = await readSavedFont(id);
        // 读不出来的文件不进列表，也不在这里删：删除只发生在用户亲手确认之后。
        if (!font) { fixes.add('跳过读不出'); continue; }
        rows.push({ id, name: font.name, bytes: base64Bytes(font.base64) });
        changed = true; fixes.add('补回漏记');
    }
    if (changed) await DB.saveAsset(FONT_LIBRARY_INDEX_ID, JSON.stringify(rows));
    for (const fix of fixes) trackEvent('修正字体库索引', { 情况: fix });
    return rows;
}

export function listSavedFonts(): Promise<SavedFont[]> {
    return enqueue(reconcile);
}

export async function readSavedFont(id: string): Promise<FontFile | null> {
    if (!isSavedFontId(id)) return null;
    const { DB } = await import('./db');
    const raw = await DB.getAsset(id);
    if (!raw) return null;
    let font: any;
    try { font = JSON.parse(raw); } catch { return null; }
    if (font?.id !== id || typeof font.name !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(font.mime)
        || typeof font.base64 !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(font.base64)) return null;
    return font;
}

export async function rememberFontDataUrl(dataUrl: string, name: string): Promise<SavedFont> {
    const match = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
    if (!match) throw new Error('字体文件格式无法读取，请重新导入');
    if (match[2].length > 40 * 1024 * 1024) throw new Error('请使用小于 30 MB 的字体文件');
    const font: FontFile = { id: '', name: name.trim().slice(0, 100) || '导入字体', mime: match[1], base64: match[2] };
    const bytes = asBytes(font);
    // Validate before saving: a renamed image/invalid font must not replace the working selection.
    if (typeof FontFace !== 'undefined') await new FontFace('SullyFontImportCheck', bytes).load().catch(() => { throw new Error('该文件无法作为字体加载，请更换字体文件'); });
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
    font.id = PREFIX + hash;
    return enqueue(async () => {
        const { DB } = await import('./db');
        const list = await reconcile();
        const existing = list.find(row => row.id === font.id);
        if (existing) return existing;
        const row: SavedFont = { id: font.id, name: font.name, bytes: bytes.byteLength };
        await DB.saveAssetBatch([{ id: font.id, data: JSON.stringify(font) }, { id: FONT_LIBRARY_INDEX_ID, data: JSON.stringify([...list, row]) }]);
        return row;
    });
}

export async function importFontFile(file: File): Promise<SavedFont> {
    if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('仅支持 TTF、OTF、WOFF 和 WOFF2 字体');
    if (file.size > 30 * 1024 * 1024) throw new Error('请使用小于 30 MB 的字体文件');
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('字体读取失败，请重试')); reader.readAsDataURL(file);
    });
    // Some OS file pickers provide an empty MIME type.
    return rememberFontDataUrl(dataUrl.replace(/^data:;base64,/, 'data:application/octet-stream;base64,'), file.name.replace(/\.[^.]+$/, ''));
}

/** 删除字体文件并从索引里去掉，两者在同一个事务里完成。引用它的设置由调用方先处理（见 collectFontUsage）。 */
export function deleteSavedFont(id: string): Promise<void> {
    if (!isSavedFontId(id)) return Promise.reject(new Error('字体编号无效'));
    return enqueue(async () => {
        const { DB } = await import('./db');
        const list = await reconcile();
        await DB.commitAssetChanges([{ id: FONT_LIBRARY_INDEX_ID, data: JSON.stringify(list.filter(row => row.id !== id)) }], [id]);
    });
}

/**
 * 外观字体的存储值：data URL 存进字体库换成编号，其余（编号、网络地址、空值）原样返回。
 * 字体校验不通过时抛错，调用方决定是否退回旧的 data URL 存法。
 */
export async function toSavedFontRef(value: string | undefined, name: string, source?: '启动' | '主题' | '应用预设' | '预设入库'): Promise<string | undefined> {
    if (!value?.startsWith('data:')) return value;
    // 旧存法的外观字体迁进字体库；失败时调用方退回旧存法，这条分支要留痕（来源只报固定值）。
    try {
        const id = (await rememberFontDataUrl(value, name)).id;
        if (source) trackEvent('迁移外观字体', { 来源: source, 结果: '已迁入' });
        return id;
    } catch (error) {
        if (source) trackEvent('迁移外观字体', { 来源: source, 结果: '保留旧存法' });
        throw error;
    }
}

/** 单文件分享（外观预设导出）要自包含：把编号换回内嵌的 data URL。文件已不在时返回 null。 */
export async function savedFontDataUrl(id: string): Promise<string | null> {
    const font = await readSavedFont(id);
    return font ? `data:${font.mime};base64,${font.base64}` : null;
}

/** 给 @font-face 用的地址。比把几十 MB 的 data URL 塞进样式表省内存；调用方负责 revokeObjectURL。 */
export async function savedFontObjectUrl(id: string): Promise<string | null> {
    const font = await readSavedFont(id);
    return font ? URL.createObjectURL(new Blob([asBytes(font)], { type: font.mime })) : null;
}

export interface FontUsage { appearance: boolean; presetNames: string[]; subtitleCharIds: string[] }
/** 一个字体在当前用户空间里被哪些地方引用。删除确认据此提示，删除后据此把引用退回默认。 */
export function collectFontUsage(id: string, sources: {
    themeFont?: string;
    presets: ReadonlyArray<{ name: string; theme?: { customFont?: string } }>;
    subtitles: Readonly<Record<string, { font?: string; fontId?: string }>>;
}): FontUsage {
    return {
        appearance: sources.themeFont === id,
        presetNames: sources.presets.filter(preset => preset.theme?.customFont === id).map(preset => preset.name),
        subtitleCharIds: Object.entries(sources.subtitles).filter(([, settings]) => settings.font === 'custom' && settings.fontId === id).map(([charId]) => charId),
    };
}

type Loaded = { refs: number; ready: Promise<string>; face?: FontFace };
const loaded = new Map<string, Loaded>();
export function acquireSavedFont(id: string): { ready: Promise<string>; release: () => void } {
    let entry = loaded.get(id);
    if (!entry) {
        const created: Loaded = { refs: 0, ready: Promise.resolve('') };
        entry = created; loaded.set(id, entry);
        created.ready = (async () => {
            const font = await readSavedFont(id);
            if (!font) throw new Error('字体文件未找到，请重新导入');
            const family = 'SullyFont_' + id.slice(PREFIX.length);
            const face = await new FontFace(family, asBytes(font)).load();
            if (created.refs > 0) { document.fonts.add(face); created.face = face; }
            return family;
        })();
    }
    entry.refs++;
    let released = false;
    return { ready: entry.ready, release: () => {
        if (released) return; released = true;
        if (--entry!.refs === 0) { if (entry!.face) document.fonts.delete(entry!.face); if (loaded.get(id) === entry) loaded.delete(id); }
    } };
}
