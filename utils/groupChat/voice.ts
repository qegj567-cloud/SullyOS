// 群聊语音条：哪几条要自动合成、合成用哪段文字、自动播放怎么排队。
// 设计见 docs/group-chat.md「语音条」。合成与存储走私聊同一条路径（ttsRouter、DB.saveMessageVoiceIfCurrent）。
import type { APIConfig, Message } from '../../types';
import { cleanTextForTts, parseVoiceOutput } from '../minimaxTts';
import { providerUsesRawVoiceMarkup, stripTtsMarkupForDisplay } from '../ttsRouter';

/** 正文里带语音标签（含没闭合的开标签，和 MessageItem 的 hasVoiceTag 同一判断）。 */
export const hasVoiceMarkup = (content: unknown): boolean => typeof content === 'string' && /<[语語]音[^>]*>/.test(content);

/** 正文里带双语：落库后的 %%BILINGUAL%%，或模型输出里的 <翻译> 标签。 */
export const hasBilingualMarkup = (content: unknown): boolean => typeof content === 'string' && /%%BILINGUAL%%|<翻译>|<原文>/i.test(content);

/**
 * 一条语音消息拿去合成的文字，照私聊 handleManualTts 带 <语音> 标签那一支：
 * 鱼声 / ElevenLabs 用保留 inline cue 的原文，MiniMax 用消过毒的台词；
 * 转文字的对照优先用 <字幕>，其次是标签外的文字。台词不足两个字不合成。
 */
export function resolveGroupVoiceText(content: string, apiConfig: APIConfig): {
    spokenText: string; displaySpoken: string; originalText: string; emotion?: string;
} | null {
    const parsed = parseVoiceOutput(content);
    if (!parsed.hasVoiceTag) return null;
    const spokenText = providerUsesRawVoiceMarkup(apiConfig) ? parsed.rawSpeech : parsed.speech;
    if (!spokenText || spokenText.length < 2) return null;
    return {
        spokenText,
        displaySpoken: stripTtsMarkupForDisplay(spokenText, apiConfig),
        originalText: parsed.subtitle || (parsed.display ? cleanTextForTts(parsed.display) : ''),
        emotion: parsed.emotion,
    };
}

/**
 * 一轮生成结束后要自动合成的语音消息：这一轮新落的（id 大于开始时的最后一条）、成员发的、带语音标签，
 * 发言成员允许自动合成（群开了「语音」、成员私聊开着语音和「收到就自动播放」、TTS 配齐），
 * 还没有语音也没失败过。按消息顺序返回，播放也按这个顺序。
 */
export function pickGroupAutoVoices(
    messages: readonly Message[],
    afterId: number,
    canAutoPlay: (charId: string) => boolean,
    skip: (id: number) => boolean,
): Message[] {
    return messages.filter(m => m.id > afterId
        && m.role === 'assistant'
        && m.type === 'text'
        && hasVoiceMarkup(m.content)
        && canAutoPlay(m.charId)
        && !skip(m.id));
}

/**
 * 自动播放的排队：合成可以一起开始，播放按 enqueue 的顺序一条播完再播下一条，不同时响。
 * play 在这条播完（或失败）时 resolve。cancel() 之后排着的都不播，正在播的那条的等待立刻放行
 * （调用方负责停掉声音或换成别的播放）——用户手点某条语音、切群、离开页面时用。
 */
export class GroupVoiceQueue {
    private tail: Promise<void> = Promise.resolve();
    private epoch = 0;
    private release: (() => void) | null = null;

    constructor(private readonly play: (id: number, url: string) => Promise<void>) {}

    enqueue(items: ReadonlyArray<{ id: number; ready: Promise<string | null> }>): void {
        const epoch = this.epoch;
        for (const item of items) {
            this.tail = this.tail.then(async () => {
                const url = await item.ready.catch(() => null);
                if (!url || epoch !== this.epoch) return;
                await new Promise<void>(resolve => {
                    this.release = resolve;
                    this.play(item.id, url).then(resolve, resolve);
                });
                this.release = null;
            });
        }
    }

    cancel(): void {
        this.epoch += 1;
        this.release?.();
        this.release = null;
    }
}
