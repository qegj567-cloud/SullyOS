import { isChatDraft } from './localDocumentKeys';
import { isChristmasPhotoRef } from './vrWorld/kanataChristmasMedia';

// 备份导出链路的纯函数小工具。这里刻意不碰 DOM / Capacitor / JSZip，
// 把两块容易出错的逻辑——「原地抽取素材」和「手机端 3 字节对齐分片」——
// 拆出来，好在 node 测试环境里单测钉住。

/**
 * 文字备份会置空、由媒体备份按位置补回的字符串：内嵌的二进制媒体（图片、音频、视频、字体），和指向图片池的 blobref: 令牌。
 * 置空（stripBackupImages）和媒体补丁（backupImagePatch.ts）都用这一个判断。
 * data: 后面必须是媒体类型加 ; 或 ,。text/* 之类是正文，正文里碰巧以 data: 开头的一句话也不算。
 * application 只认不带类型的二进制和老式的字体类型。
 */
export const isBackupImage = (value: string): boolean =>
    /^(?:blobref:|data:(?:(?:image|audio|video|font|model)\/[\w.+-]+|application\/(?:octet-stream|(?:x-)?font-[\w.+-]+|vnd\.ms-fontobject))[;,])/i.test(value);

/** 文字备份不带的内容：上面的图片字符串，和直接存在记录里的二进制。 */
export const isBackupMedia = (value: unknown): value is string | Blob => typeof value === 'string' ? isBackupImage(value) : value instanceof Blob;
/** 用户导入的 VRM / Live2D 模型：文件在图片池里，记录里只有编号 assetId。应用自带的模型不算。 */
export const isModelMedia = (value: any): boolean => (value?.format === 'live2d' || value?.format === 'vrm') && !!value.assetId && !value.builtIn;
/** 文字备份在原位置留下的空位：字符串留空串，二进制留 null。 */
export const emptiedMedia = (value: string | Blob): '' | null => typeof value === 'string' ? '' : null;
/** 旧的单用户备份把语音和歌曲放在 JSON 之外，原位置换成带这个键的对象。 */
export const VOICE_BACKUP_MARKER = '__sullyChatVoiceBlobV1';
/**
 * current 是不是一个空位，能不能把备份里的 saved 填进去。图片字符串只认空串。二进制认文字备份留下的 null，
 * 和旧版本恢复时留下的空对象、文件标记；令牌、网址、data: 和 ArrayBuffer 都是有效内容。
 */
export const isEmptiedMedia = (current: unknown, saved: string | Blob): boolean => typeof saved === 'string' ? current === ''
    : current === null || isRecord(current) && (Object.keys(current).length === 0 || VOICE_BACKUP_MARKER in current);

/** 普通对象。Blob、Date、ArrayBuffer 的键也是空的，不能当成空对象或拆开重建。 */
const isRecord = (value: unknown): value is Record<string, unknown> => Object.prototype.toString.call(value) === '[object Object]';
/** 字符串里嵌的 JSON 对象或数组；不是 JSON 时返回 undefined。 */
export const parseJsonText = (text: string): unknown => {
    if (!/^\s*[\[{]/.test(text)) return undefined;
    try { return JSON.parse(text); } catch { return undefined; } // 只是以括号开头的普通文字
};
/**
 * 把字符串里嵌的 JSON 改成 after，只替换变了的值，其余一字不动。用户写的 JSON 可能有缩进、长数字、1.0 和重复的键，整段重新序列化会改掉它们。
 * before 是 JSON.parse(text) 的结果，after 由它改出来；没有变化时返回 text 本身。
 */
export function spliceJsonText(text: string, before: unknown, after: unknown): string {
    let at = 0, copied = 0, out = '';
    const blank = () => { while (at < text.length && ' \n\r\t'.includes(text[at])) at++; };
    const string = () => {
        const start = at;
        do {
            at = text.indexOf('"', at + 1);
            let slashes = 0;
            while (text[at - 1 - slashes] === '\\') slashes++;
            if (slashes % 2 === 0) break;
        } while (true);
        return text.slice(start, ++at);
    };
    const sameShape = (a: any, b: any) => !!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)
        && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.hasOwn(b, key));
    // compare 为假时只是走过去：外层要么没变，要么整段换掉。
    const value = (a: any, b: any, compare: boolean) => {
        blank();
        const start = at, open = text[at], nested = open === '{' || open === '[', inner = compare && nested && sameShape(a, b);
        if (nested) {
            const close = open === '{' ? '}' : ']';
            at++; blank();
            for (let index = 0; text[at] !== close; index++) {
                let key: string | number = index;
                if (open === '{') { key = JSON.parse(string()) as string; blank(); at++; }
                value(a?.[key], b?.[key], inner);
                blank();
                if (text[at] === ',') { at++; blank(); }
            }
            at++;
        } else if (open === '"') string();
        else while (at < text.length && !',]} \n\r\t'.includes(text[at])) at++;
        if (!compare || inner || Object.is(a, b)) return;
        out += text.slice(copied, start) + JSON.stringify(b);
        copied = at;
    };
    value(before, after, true);
    return copied ? out + text.slice(copied) : text;
}

/**
 * 文字备份的置空：对象、数组和字符串里嵌的 JSON 都逐字段进去，其余内容不变。聊天草稿不动。
 * 圣诞合照的令牌留着：存档校验不接受空的照片字段，图片本身由媒体备份带。
 * 桌面的预设贴纸留着：那是应用自带的矢量图，几百字节，只恢复文字备份时桌面也应当完整。
 */
export function stripBackupImages(value: any, field = ''): any {
    if (isChatDraft(field)) return value;
    if (isBackupMedia(value)) return emptiedMedia(value);
    if (typeof value === 'string') {
        const parsed = /blobref:|data:/i.test(value) ? parseJsonText(value) : undefined;
        return parsed === undefined ? value : spliceJsonText(value, parsed, stripBackupImages(parsed, field));
    }
    if (Array.isArray(value)) return value.map(item => field === 'desktopDecorations' && item?.type === 'preset' ? item : stripBackupImages(item));
    if (!isRecord(value)) return value;
    const stripped = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stripBackupImages(item, key)]));
    if (field === 'kanataChristmas' && isChristmasPhotoRef(value.photo)) stripped.photo = value.photo;
    return stripped;
}

/**
 * 这个值能不能原样写进多用户格式的 JSON：没有图片、日期、二进制，也没有要另外登记的素材编号（assetId）。
 * 绝大多数记录都是这样，一次同步扫描就能跳过置空和逐字段打包。字符串里嵌的 JSON 按整段文字判断，不必解析。
 */
export function isPlainBackupValue(value: unknown, field = ''): boolean {
    if (typeof value === 'string') return field !== 'assetId' && !/blobref:|data:|assetId/i.test(value);
    if (!value || typeof value !== 'object') return true;
    if (Array.isArray(value)) return value.every(item => isPlainBackupValue(item));
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const key in value) if (!isPlainBackupValue((value as Record<string, unknown>)[key], key)) return false;
    return true;
}

/**
 * 给会被原地改的导出数据做一份独立深拷贝。专门用在那些直接引用了运行态
 * React state 的值（theme / customIcons / appearancePresets）上，避免原地抽取
 * 素材时把正在用的系统主题等改坏。
 */
export function deepCloneForExport<T>(value: T): T {
    try {
        if (typeof structuredClone === 'function') return structuredClone(value);
    } catch {
        // 个别老 WebView 没有 structuredClone 或克隆失败，落到 JSON 兜底。
    }
    return JSON.parse(JSON.stringify(value));
}
