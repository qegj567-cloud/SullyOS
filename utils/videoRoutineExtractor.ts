import type { APIConfig, WorkoutMove, WorkoutRoutine } from '../types';
import { migrateDataUrlToRef } from './blobRef';
import { throwIfAborted } from './abortSignal';
import { callLifeAiCompletion, extractLooseJson } from './lifeAiParser';
import { HOST } from './platformWording';

const makeRoutineId = () => `routine-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
const makeMoveId = (idx: number) => `move-${Date.now()}-${idx}-${Math.floor(Math.random() * 1e3)}`;

export const MAX_MOVE_THUMBS = 4;

/**
 * 统一读取单个动作的 0~4 张参考配图（向后兼容旧版单张 thumbRef）。
 */
export function getMoveThumbs(mv?: Pick<WorkoutMove, 'thumbRef' | 'thumbRefs'> | null): string[] {
    if (!mv) return [];
    if (Array.isArray(mv.thumbRefs) && mv.thumbRefs.length > 0) {
        return mv.thumbRefs.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, MAX_MOVE_THUMBS);
    }
    return mv.thumbRef ? [mv.thumbRef] : [];
}

export function formatSecondsClock(sec: number): string {
    const safe = Math.max(0, Math.round(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * 计算本地视频抽帧采样时间点（秒）。
 * 原视频只在内存里按这些时间点 seek 抽样，绝不整段写入 IndexedDB。
 */
export function computeSampleTimestamps(durationSec: number, maxSamples = 24): number[] {
    if (!Number.isFinite(durationSec) || durationSec <= 0) return [0];
    if (durationSec <= 6) return [Math.max(0, Math.min(durationSec - 0.1, durationSec / 2))];
    const usableStart = Math.min(2, durationSec * 0.05);
    const usableEnd = Math.max(usableStart + 1, durationSec - Math.min(2, durationSec * 0.04));
    const span = usableEnd - usableStart;
    // 理想步长 10~25s，总帧数上限 maxSamples（最多拼 2~3 张 3x4 图板）
    const count = Math.max(4, Math.min(maxSamples, Math.round(span / 12) + 1));
    const step = count > 1 ? span / (count - 1) : 0;
    const points: number[] = [];
    for (let i = 0; i < count; i++) {
        points.push(Math.round((usableStart + step * i) * 10) / 10);
    }
    return points;
}

export interface NormalizedRoutineDraft {
    routine: WorkoutRoutine;
    moveTimestamps: Array<number | undefined>;
}

export function normalizeRoutinePayload(
    raw: unknown,
    fallbackTitle: string,
    sourceNote?: string,
): NormalizedRoutineDraft {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
    const rawMoves = Array.isArray(obj.moves) ? obj.moves : (Array.isArray(raw) ? raw : []);
    const moves: WorkoutMove[] = [];
    const moveTimestamps: Array<number | undefined> = [];

    rawMoves.slice(0, 60).forEach((item: any, idx: number) => {
        if (!item || typeof item !== 'object') return;
        const name = String(item.name || item.title || '').trim().slice(0, 60);
        if (!name) return;
        const rawSec = Math.round(Number(item.durationSec ?? item.seconds ?? item.duration ?? 40));
        const durationSec = Number.isFinite(rawSec) ? Math.min(1800, Math.max(5, rawSec)) : 40;
        const isRest = Boolean(item.isRest) || /^(休息|组间休息|放松休息|rest)/i.test(name);
        const cue = typeof item.cue === 'string' && item.cue.trim() ? item.cue.trim().slice(0, 140) : undefined;
        const tag = typeof item.tag === 'string' && item.tag.trim()
            ? item.tag.trim().slice(0, 24)
            : (isRest ? '休息' : undefined);
        const atSec = Number(item.atSec);
        moves.push({
            id: makeMoveId(idx),
            name,
            durationSec,
            ...(isRest ? { isRest: true } : {}),
            ...(cue ? { cue } : {}),
            ...(tag ? { tag } : {}),
        });
        moveTimestamps.push(Number.isFinite(atSec) && atSec >= 0 ? atSec : undefined);
    });

    if (moves.length === 0) {
        throw new Error('未能从内容中整理出有效的跟练动作，请更换更清晰的视频或补充文字说明');
    }

    const totalDurationSec = moves.reduce((sum, m) => sum + m.durationSec, 0);
    const now = Date.now();
    return {
        routine: {
            id: makeRoutineId(),
            title: String(obj.title || fallbackTitle || '跟练动作单').trim().slice(0, 60),
            totalDurationSec,
            ...(sourceNote ? { sourceNote } : {}),
            moves,
            createdAt: now,
            updatedAt: now,
        },
        moveTimestamps,
    };
}

function seekVideoFrame(video: HTMLVideoElement, timeSec: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.05), timeSec));
        if (Math.abs(video.currentTime - clamped) < 0.04 && video.readyState >= 2) {
            resolve();
            return;
        }
        const timer = window.setTimeout(() => {
            cleanup();
            resolve();
        }, 2500);
        const onSeeked = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error(`视频抽帧解码失败，请确认${HOST}支持该视频格式（推荐 MP4）`)); };
        const cleanup = () => {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.currentTime = clamped;
    });
}

function loadOffscreenVideo(objectUrl: string): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error('读取本地视频超时，请尝试较短或常见 MP4 格式的视频'));
        }, 12_000);
        const onLoaded = () => {
            cleanup();
            if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) {
                reject(new Error('无法读取该视频的画面或时长，请换用标准 MP4 视频或改用文字整理'));
                return;
            }
            resolve(video);
        };
        const onError = () => {
            cleanup();
            reject(new Error(`${HOST}无法解码此视频文件（如 HEVC 编码），可改用标准 MP4 或直接粘贴动作文字`));
        };
        const cleanup = () => {
            window.clearTimeout(timer);
            video.removeEventListener('loadedmetadata', onLoaded);
            video.removeEventListener('error', onError);
        };
        video.addEventListener('loadedmetadata', onLoaded, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.src = objectUrl;
    });
}

async function capturePoseThumbRef(video: HTMLVideoElement, atSec: number): Promise<string | undefined> {
    await seekVideoFrame(video, atSec);
    const w = 160;
    const h = 90;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    // 居中裁切铺满 16:9 小缩略框
    const srcRatio = video.videoWidth / video.videoHeight;
    const dstRatio = w / h;
    let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
    if (srcRatio > dstRatio) {
        sw = video.videoHeight * dstRatio;
        sx = (video.videoWidth - sw) / 2;
    } else {
        sh = video.videoWidth / dstRatio;
        sy = (video.videoHeight - sh) / 2;
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/webp', 0.68);
    return migrateDataUrlToRef(dataUrl);
}

/**
 * 本地视频 → 离屏抽帧时间轴拼图 → AI 拆解成跟练动作单（原视频绝不落库）。
 */
export async function extractWorkoutRoutineFromVideo(opts: {
    file: File;
    titleHint?: string;
    saveThumbnails?: boolean;
    apiConfig: APIConfig;
    onStage?: (stage: string) => void;
    signal?: AbortSignal;
}): Promise<WorkoutRoutine> {
    const fallbackTitle = (opts.titleHint || opts.file.name.replace(/\.[^.]+$/, '') || '跟练动作单').trim();
    const objectUrl = URL.createObjectURL(opts.file);
    let video: HTMLVideoElement | null = null;
    try {
        opts.onStage?.('正在本地读取视频时长与画面…');
        video = await loadOffscreenVideo(objectUrl);
        const duration = video.duration;
        const timestamps = computeSampleTimestamps(duration, 24);

        opts.onStage?.(`正在本地抽样 ${timestamps.length} 个时间点拼图（原视频不上传、不存库）…`);
        const cols = 3;
        const tileW = 240;
        const tileH = 135;
        const perSheet = 12;
        const sheets: string[] = [];

        for (let offset = 0; offset < timestamps.length; offset += perSheet) {
            const batch = timestamps.slice(offset, offset + perSheet);
            const rows = Math.ceil(batch.length / cols);
            const canvas = document.createElement('canvas');
            canvas.width = cols * tileW;
            canvas.height = rows * tileH;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error(`${HOST}画布初始化失败`);
            ctx.fillStyle = '#1e1b18';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            for (let i = 0; i < batch.length; i++) {
                throwIfAborted(opts.signal);
                const t = batch[i];
                await seekVideoFrame(video, t);
                const c = i % cols;
                const r = Math.floor(i / cols);
                const dx = c * tileW;
                const dy = r * tileH;
                ctx.drawImage(video, dx, dy, tileW, tileH);
                // 左下角绘制清晰时间戳角标供 AI 对齐秒数
                const label = formatSecondsClock(t);
                ctx.fillStyle = 'rgba(20, 18, 16, 0.78)';
                ctx.fillRect(dx + 6, dy + tileH - 24, 52, 18);
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText(label, dx + 11, dy + tileH - 11);
            }
            sheets.push(canvas.toDataURL('image/jpeg', 0.76));
        }

        opts.onStage?.('正在由 AI 拆解每个动作、时长与发力要领…');
        const prompt = `这是一段总时长 ${Math.round(duration)} 秒（${formatSecondsClock(duration)}）的运动跟练视频关键帧时间轴拼图（每格左下角为 mm:ss 时间戳）。
${opts.titleHint ? `用户备注标题：${opts.titleHint}\n` : `视频文件名参考：${fallbackTitle}\n`}
请将视频拆解为一份「无需再打开原视频，只看动作名与一句话要领就能原地跟做」的跟练动作清单：
1. 识别画面中的字幕动作名或肢体动作，合并相邻同一动作的帧，估算每组动作持续秒数（通常 20~60 秒）及必要的组间休息（10~20 秒）。
2. 为每个动作写一句简短好懂的发力/呼吸提醒（cue），让你不看视频也能回忆起动作关键。
3. 给出该动作最具代表性的画面秒数 atSec（整数），用于截取参考小图。

请严格只输出一个 JSON 对象：
{
  "title": "跟练套路标题",
  "moves": [
    {
      "name": "动作名称（含左右侧说明，如：左侧蚌式开合）",
      "durationSec": 45,
      "isRest": false,
      "cue": "核心收紧，骨盆保持稳定不后仰",
      "tag": "臀腿激活",
      "atSec": 25
    }
  ]
}`;

        const raw = await callLifeAiCompletion({
            signal: opts.signal,
            apiConfig: opts.apiConfig,
            needsVision: true,
            purpose: '跟练视频拆解',
            prompt,
            imageUrls: sheets,
            timeoutMs: 90_000,
        });
        const parsed = extractLooseJson(raw);
        if (!parsed) throw new Error('AI 返回的动作单格式无法解析，请重试');
        const { routine, moveTimestamps } = normalizeRoutinePayload(
            parsed,
            fallbackTitle,
            `由 ${formatSecondsClock(duration)} 视频拆解 · 原视频未占本机存储`,
        );

        if (opts.saveThumbnails !== false) {
            opts.onStage?.('正在保存精简动作参考小图…');
            for (let i = 0; i < routine.moves.length; i++) {
                throwIfAborted(opts.signal);
                const move = routine.moves[i];
                if (move.isRest) continue;
                const atSec = moveTimestamps[i];
                if (atSec !== undefined) {
                    try {
                        move.thumbRef = await capturePoseThumbRef(video, atSec);
                    } catch {
                        // 单张缩略图失败不影响整份动作单保存
                    }
                }
            }
        }
        return routine;
    } finally {
        if (video) {
            video.removeAttribute('src');
            video.load();
        }
        URL.revokeObjectURL(objectUrl);
    }
}

/**
 * 无需视频文件的纯文本拆解：粘贴视频简介/时间轴/跟练笔记，一键整理为可倒计时跟练的动作单。
 */
export async function extractWorkoutRoutineFromText(opts: {
    rawText: string;
    titleHint?: string;
    apiConfig: APIConfig;
    signal?: AbortSignal;
}): Promise<WorkoutRoutine> {
    const text = opts.rawText.trim();
    if (!text) throw new Error('请先输入或粘贴跟练动作说明（例如「开合跳45秒、深蹲40秒、休息15秒…」）');
    const prompt = `请把下面这段运动/拉伸/跟练描述整理成结构化的「原地节拍跟练动作单」。
如果原文未写秒数，请按常规跟练节奏合理补上（动作默认 40~45 秒，组间可穿插 15 秒休息），并为每个动作补充一句简短发力或呼吸要领。
${opts.titleHint ? `标题提示：${opts.titleHint}\n` : ''}
原始描述：
${text}

请严格只输出一个 JSON 对象：
{
  "title": "套路名称",
  "moves": [
    { "name": "动作名", "durationSec": 45, "isRest": false, "cue": "一句话动作要领", "tag": "部位或阶段" }
  ]
}`;

    const raw = await callLifeAiCompletion({
        signal: opts.signal,
        apiConfig: opts.apiConfig,
        needsVision: false,
        purpose: '跟练文本整理',
        prompt,
    });
    const parsed = extractLooseJson(raw);
    if (!parsed) throw new Error('未能整理出动作单，请检查描述后重试');
    return normalizeRoutinePayload(parsed, opts.titleHint || '自定义跟练动作单', '由文字笔记整理').routine;
}
