import { isChatDraft } from './localDocumentKeys';
import { isChristmasPhotoRef } from './vrWorld/kanataChristmasMedia';

// 备份导出链路的纯函数小工具。这里刻意不碰 DOM / Capacitor / JSZip，
// 把两块容易出错的逻辑——「原地抽取素材」和「手机端 3 字节对齐分片」——
// 拆出来，好在 node 测试环境里单测钉住。

/**
 * 遍历对象树，把所有 `data:image/...` 字符串原地替换成 `resolveImage` 的返回值
 * （通常是 `assets/*` 路径；无法抽取时原样返回）。直接改传进来的 `root`，所以
 * 调用方必须传独立副本：IDB getRawStoreData 拿到的是结构化克隆副本（安全），
 * 而 theme / customIcons / appearancePresets 这类引用了运行态 React state 的，
 * 必须先深拷贝再传进来。
 *
 * 共享子图（同一对象被多处引用）只处理一次；遇到真正的循环引用直接抛错，
 * 让问题在这里就带着清楚的提示暴露，而不是拖到后面 JSON.stringify 时报一句
 * 看不懂的 "circular structure"。
 */
export type BackupObjectPath = Array<string | number>;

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
/** 文字备份在原位置留下的空位：字符串留空串，二进制留 null。 */
export const emptiedMedia = (value: string | Blob): '' | null => typeof value === 'string' ? '' : null;
/** 单用户备份把语音和歌曲放在 JSON 之外，原位置换成带这个键的对象。 */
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
 * 文字备份的置空，单用户和多用户共用：对象、数组和字符串里嵌的 JSON 都逐字段进去，其余内容不变。聊天草稿不动。
 * 圣诞合照的令牌留着：存档校验不接受空的照片字段，图片本身由媒体备份带。
 */
export function stripBackupImages(value: any, field = ''): any {
    if (isChatDraft(field)) return value;
    if (isBackupMedia(value)) return emptiedMedia(value);
    if (typeof value === 'string') {
        const parsed = /blobref:|data:/i.test(value) ? parseJsonText(value) : undefined;
        if (parsed === undefined) return value;
        const stripped = JSON.stringify(stripBackupImages(parsed, field));
        return stripped === JSON.stringify(parsed) ? value : stripped;
    }
    if (Array.isArray(value)) return value.map(item => stripBackupImages(item));
    if (!isRecord(value)) return value;
    const stripped = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stripBackupImages(item, key)]));
    if (field === 'kanataChristmas' && isChristmasPhotoRef(value.photo)) stripped.photo = value.photo;
    return stripped;
}

export function extractImagesInPlace(
    root: unknown,
    resolveImage: (dataUrl: string, path: BackupObjectPath) => string,
): void {
    if (root === null || typeof root !== 'object') return;

    // onPath：当前正在遍历的这条路径上的祖先节点（用来判循环）。
    // done：已经处理完的节点（共享子图第二次碰到就跳过）。
    const onPath = new WeakSet<object>();
    const done = new WeakSet<object>();
    const stack: Array<{ node: object; path: BackupObjectPath }> = [{ node: root as object, path: [] }];

    // 处理一个属性/元素：data:image 字符串原地换成路径，对象/数组入栈续遍历，
    // 碰到还在当前路径上的节点（回边）即循环引用，抛错。定义一次，不在循环里反复重建。
    const visit = (container: any, key: string | number, v: unknown, parentPath: BackupObjectPath) => {
        if (typeof v === 'string') {
            if (v.startsWith('data:image/')) container[key] = resolveImage(v, [...parentPath, key]);
        } else if (v !== null && typeof v === 'object') {
            if (onPath.has(v as object)) throw new Error('备份数据存在循环引用，无法导出');
            if (!done.has(v as object)) stack.push({ node: v as object, path: [...parentPath, key] });
        }
    };

    while (stack.length) {
        // peek 而不是 pop：第一次见到这个节点时入栈它的孩子并留着自己当「出栈标记」，
        // 等孩子都处理完再次轮到它时，把它移出 onPath、记为 done。
        const frame = stack[stack.length - 1];
        const { node, path } = frame;
        if (done.has(node)) { stack.pop(); continue; }
        if (onPath.has(node)) {
            stack.pop();
            onPath.delete(node);
            done.add(node);
            continue;
        }
        onPath.add(node);

        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) visit(node, i, node[i], path);
        } else {
            const obj = node as Record<string, unknown>;
            for (const key in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, key)) visit(obj, key, obj[key], path);
            }
        }
    }
}

export type BackupMalformedImageReason = 'empty-content' | 'invalid-characters-or-padding' | 'invalid-length';

export type BackupImageDataUrlParseResult =
    | { ok: true; extension: string; base64: string }
    | { ok: false; reason: 'unsupported-header' | BackupMalformedImageReason };

export type MalformedBackupImageDiagnostic = {
    location: string;
    reason: BackupMalformedImageReason;
    originalLength: number;
};

/**
 * 生成随备份携带的轻量坏图诊断。只记录定位信息，不复制坏 Base64 正文，避免把
 * 无法恢复的脏数据继续带到新设备，同时也不会让诊断文件本身显著增大备份体积。
 */
export function buildMalformedImageDiagnostics(options: {
    createdAt: string;
    mode: 'text_only' | 'media_only' | 'full';
    total: number;
    items: MalformedBackupImageDiagnostic[];
}) {
    const items = options.items.map(item => ({ ...item }));
    return {
        format: 'sully-backup-malformed-images',
        version: 1 as const,
        createdAt: options.createdAt,
        mode: options.mode,
        total: options.total,
        included: items.length,
        truncated: options.total > items.length,
        note: '这些字段仅在导出副本中置空，原设备上的本地数据未被修改。',
        items,
    };
}

/**
 * 把旧数据里的 data:image URL 拆成能安全交给 JSZip `{ base64: true }` 的正文。
 *
 * JSZip 的 base64 解码是惰性的：`zip.file()` 不会报错，直到最终 `generateAsync()`
 * 才抛 `Invalid base64 input, bad content length.`。因此不能靠包在 `file()` 外面的
 * try/catch 兜底，必须在素材进入 ZIP 队列前完成与 JSZip 契约一致的校验。
 */
export function parseImageDataUrlForBackup(value: string): BackupImageDataUrlParseResult {
    const match = value.match(/^data:image\/([a-zA-Z0-9]+);base64,([\s\S]*)$/i);
    if (!match) return { ok: false, reason: 'unsupported-header' };

    // FileReader 产出的 data URL 没有空白；兼容少量经过换行排版的老数据，交给
    // JSZip 前统一去掉空白，避免校验口径和它内部的清洗口径不一致。
    const base64 = match[2].replace(/\s/g, '');
    if (!base64) return { ok: false, reason: 'empty-content' };
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        return { ok: false, reason: 'invalid-characters-or-padding' };
    }
    if (base64.length % 4 !== 0) return { ok: false, reason: 'invalid-length' };

    return {
        ok: true,
        extension: match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase(),
        base64,
    };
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

/**
 * 手机端分片导出用的原始分片大小：3MiB，且能被 3 整除。
 *
 * 为什么必须是 3 的倍数：base64 每 3 字节编码成 4 个字符，正好填满不带 `=` 补位。
 * 只要每个非末尾分片的字节数是 3 的倍数，各分片各自 base64 后直接首尾相接，
 * 解码回来就是原始字节；否则中间会插进 `=` 补位，拼起来再解码就对不上了。
 */
export const EXPORT_CHUNK_SIZE = 3 * 1024 * 1024;

/** 把总字节长度切成一串连续的 [start, end) 区间，每段长 `chunkSize`（末段可短）。 */
export function sliceRanges(total: number, chunkSize: number): Array<[number, number]> {
    if (chunkSize <= 0) throw new Error('chunkSize must be positive');
    const ranges: Array<[number, number]> = [];
    for (let start = 0; start < total; start += chunkSize) {
        ranges.push([start, Math.min(start + chunkSize, total)]);
    }
    return ranges;
}
