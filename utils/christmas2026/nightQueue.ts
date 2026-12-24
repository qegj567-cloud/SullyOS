import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { splitInlineThinking } from '../assistantThinking';
import { resolveDialogueApi } from '../characterApi';
import { ContextBuilder } from '../context';
import { MIN_FIXED_OUTPUT_TOKENS } from '../outputLimit';
import { extractJson, safeFetchJson } from '../safeApi';
import { actTwo, actThree, describePath, type Side } from './journey';
import { CHRISTMAS_BANNED_WORDS } from './prompts';

export type Readings = Record<string, string>;
export const jobs = ['第二章对白', '第三章对白', '窗边回忆', '霜上回信'] as const;
export type Billing = {
    stage: 'local' | 'ready' | 'running' | 'stopped';
    count: number;
    current: string;
    fallback: boolean;
};
export const offlineStatus: Billing = { stage: 'local', count: 0, current: '', fallback: false };

/** 单局串行。跨章节时只登记下一项，用户中止会释放等待方并丢弃晚到的响应。 */
export class NightQueue {
    private readonly aborter = new AbortController();
    private readonly issued = new Map<number, Promise<unknown>>();
    private tail = Promise.resolve();
    private info: Billing = { ...offlineStatus, stage: 'ready' };
    private resolveStop!: () => void;
    private readonly interrupted = new Promise<void>(resolve => { this.resolveStop = resolve; });
    constructor(private readonly publish: (info: Billing) => void) {}
    get stopped() { return this.aborter.signal.aborted; }
    stop(quiet = false) {
        if (this.stopped) return;
        this.aborter.abort();
        this.resolveStop();
        this.info = { ...this.info, stage: 'stopped', current: '' };
        if (!quiet) this.publish(this.info);
    }
    run<T>(slot: 0|1|2|3, task: (signal: AbortSignal) => Promise<T>, usable: (data: T) => boolean): Promise<T | undefined> {
        if (this.stopped) return Promise.resolve(undefined);
        const old = this.issued.get(slot);
        if (old) return old as Promise<T | undefined>;
        const job = this.tail.then(async () => {
            if (this.stopped) return;
            this.info = { ...this.info, stage: 'running', current: jobs[slot], count: this.info.count+1 };
            this.publish(this.info);
            let result: T | undefined;
            try {
                const value = await task(this.aborter.signal);
                if (usable(value)) result = value;
                else if (!this.stopped) console.warn(`[Christmas2026] 守夜${jobs[slot]}没有可用内容，改用本地内容`);
            } catch (error) {
                // 中止与服务失败均可继续使用本地内容；中止是用户停下的，不记
                if (!this.stopped) console.warn(`[Christmas2026] 守夜${jobs[slot]}生成失败，改用本地内容`, error);
            }
            if (this.stopped) return;
            this.info = { ...this.info, stage: 'ready', current: '', fallback: this.info.fallback || !result };
            this.publish(this.info);
            return result;
        });
        const answer = Promise.race([job, this.interrupted.then(() => undefined)]);
        this.issued.set(slot, answer);
        this.tail = answer.then(() => undefined);
        return answer;
    }
}

/** 只允许角色润色对白；数值、后续分支、结局和花费上限均由本机控制。 */
export async function prepareNextLines(
    char: CharacterProfile, user: UserProfile, globalApi: APIConfig, chapter: 1|2, path: Side[], signal: AbortSignal,
): Promise<Readings> {
    const cards = chapter === 1 ? actTwo : actThree;
    const api = resolveDialogueApi(globalApi, char);
    const guide = cards.map(({id, scene, choices}) =>
        id + ' | ' + scene + ' | ' + choices.map(c => c[0]).join(' / ')).join('\n');
    const prompt = `平安夜，你和${user.name}在窗边合演一场童话。游戏里你们是见习邮差，要替一封只画了窗户的信找到收件人。
${path.length ? '已经走过的片段：'+describePath(path) : '还在选路，别预设之前的选择。'}
下面是第${chapter+1}章中可能会遇到的不同场景，并非全部连续发生。每个场景各写一句你本人口吻的现场反应，像你就在旁边，带一点私心或小玩笑，给对方留选择的余地。不要改题、抢答、杜撰旧事、预告结局或说教。每句不超过24个中文字。只输出 JSON 对象，键为原 id，值为一句纯文字，不带名字或动作。\n${guide}`;
    const messages = await ContextBuilder.buildCharacterRequest(
        { scene: 'apps.christmas', char: { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' }, user },
        [{ role: 'user', content: prompt }],
    );
    if (signal.aborted) throw signal.reason;
    const result = await safeFetchJson(api.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST', signal, __sullyFixedOutputLimit: true,
        headers: { 'Content-Type':'application/json', Authorization: 'Bearer ' + api.apiKey },
        body: JSON.stringify({ model: api.model, messages, temperature: 0.82, max_tokens: MIN_FIXED_OUTPUT_TOKENS, stream: true }),
    }, 0, 55_000, {
        appId: 'special-moments', appName: '特别时光', charId: char.id, charName: char.name,
        purpose: '圣诞邮路·' + jobs[chapter-1],
    }, {});
    const raw = result?.choices?.[0]?.message?.content;
    const data = typeof raw === 'string' ? extractJson(splitInlineThinking(raw).content) : null;
    const lines: Readings = {};
    for (const { id } of cards) {
        const line = typeof data?.[id] === 'string' ? data[id].trim().replace(/\s+/g, ' ') : '';
        if (line && line.length <= 42 && !/[<>{}]/.test(line) && !CHRISTMAS_BANNED_WORDS.some(w => line.includes(w))) lines[id] = line;
    }
    return lines;
}
