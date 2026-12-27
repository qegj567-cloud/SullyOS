import type { APIConfig } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { extractContent, safeFetchJson } from './safeApi';

/** 语音条的翻译：转语音前把台词译成所选语种，或给外语台词配中文对照。只发一次，失败原样抛出，重发由用户决定。 */
export async function translateVoiceText(
    api: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'>,
    systemPrompt: string,
    text: string,
    owner: Pick<ApiCallMeta, 'charId' | 'charName'>,
    signal?: AbortSignal,
): Promise<string> {
    return extractContent(await safeFetchJson(`${api.baseUrl}/chat/completions`, {
        // 空正文由调用方判断
        __sullyAllowEmptyOutput: true,
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
        body: JSON.stringify({
            model: api.model,
            messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: text }],
            temperature: 0.3,
        }),
    }, 0, 0, { appId: 'chat', appName: '消息', ...owner, purpose: '语音字幕翻译' }));
}
