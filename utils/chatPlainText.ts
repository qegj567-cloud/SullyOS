import { cleanVoiceMarkupForDisplay, parseVoiceOutput } from './minimaxTts';

/**
 * 存库的聊天正文 → 给人看的纯文本。转发卡、收藏页这类不经过气泡渲染的地方用：
 * 气泡自己会解析语音块和双语标记，这些地方直接显示正文，标记会原样露出来。
 * 语音块写成「[语音] 台词」，双语标记换成换行（原文一行、译文一行）。
 */
export function plainChatText(raw: string | null | undefined): string {
    if (!raw) return '';
    const voice = parseVoiceOutput(raw);
    const text = voice.hasVoiceTag
        ? [voice.display, `[语音] ${cleanVoiceMarkupForDisplay(voice.speech)}`].filter(Boolean).join('\n')
        : raw;
    return text.replace(/\s*%%BILINGUAL%%\s*/gi, '\n');
}
