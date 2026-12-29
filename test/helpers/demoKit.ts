// 演示示例（worker/fake-llm/src/demo）的测试公共工具，各分组的 *.test.ts 都从这里取。用法见 docs/fake-llm.md「加一条演示示例」。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, vi } from 'vitest';
import { DEMO_MODEL_BASE, DEMO_MODEL_ID, demoModelFetch } from '../../utils/demoModel';
import { CLOUD_GEN_PURPOSES } from '../../utils/amsgCloudGenJob';
import { fetchLlm } from '../../utils/anthropicApi';
import { planResponse, type ReplyPlan } from '../../worker/fake-llm/src/scenarios';
import { CRISIS } from '../../worker/fake-llm/src/demo/shared';
import { DEMO_MARK } from '../../worker/fake-llm/src/demo/types';

/** 传给应用代码的接口配置：和开着演示模式时一样。 */
export const DEMO_API = { baseUrl: DEMO_MODEL_BASE, apiKey: 'fake-llm', model: DEMO_MODEL_ID } as any;

/** 演示内容给用户看，不能出现的调试用语。 */
export const DEBUG_WORDS = /假模型|测试|fake/i;

type Message = { role: string; content: unknown };

export interface DemoCallRecord { purpose: string; messages: Message[]; content: string }

/**
 * 把全局 fetch 换成演示通道，之后直接调应用里的真函数（例如 generateDailyScheduleForChar）：
 * 提示词是它自己拼的，回复来自示例表，解析和落库也走它自己的代码。这是首选的测法。
 * 返回的数组按顺序记下每次请求；发往其他地址的请求会直接失败。测完调 vi.unstubAllGlobals()。
 */
export function installDemoTransport(): DemoCallRecord[] {
    const calls: DemoCallRecord[] = [];
    const transport = async (resource: RequestInfo | URL, init?: RequestInit) => {
        if (!String(resource).startsWith(DEMO_MODEL_BASE)) throw new Error(`演示模式不应请求 ${String(resource).slice(0, 80)}`);
        const response = await demoModelFetch(resource, init);
        const body = JSON.parse(String(init?.body));
        const record: DemoCallRecord = { purpose: (init as any)?.__sullyMeta?.purpose ?? '', messages: body.messages, content: '' };
        calls.push(record);
        if (!body.stream) record.content = (await response.clone().json()).choices[0].message.content;
        return response;
    };
    vi.stubGlobal('fetch', (resource: RequestInfo | URL, init?: any) => fetchLlm(resource, init, transport as typeof fetch, true));
    return calls;
}

/** 提示词写在组件里、没有可调的函数时用：给出用途和请求消息，拿到示例。turn 用来看轮换。 */
export function askDemo(purpose: string, messages: Message[] | string, options: { turn?: number; now?: number; stream?: boolean } = {}): ReplyPlan {
    const list = typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages;
    const { plan, scenario } = planResponse(
        { model: DEMO_MODEL_ID, messages: list, ...(options.stream ? { stream: true } : {}) },
        options.now, { purpose, turn: options.turn ?? 0 },
    );
    expect(scenario, `「${purpose}」没有用上示例`).toBe(`demo:${purpose}`);
    expect(plan.type).toBe('reply');
    expectClean((plan as ReplyPlan).content);
    return plan as ReplyPlan;
}

/** 包成接口响应的样子，喂给吃整份响应的解析函数。 */
export const completionOf = (content: string, reasoning?: string) => ({
    choices: [{ index: 0, message: { role: 'assistant', content, ...(reasoning ? { reasoning_content: reasoning } : {}) }, finish_reason: 'stop' }],
});

export function expectClean(text: string): void {
    expect(text.trim()).not.toBe('');
    expect(text).not.toMatch(DEBUG_WORDS);
}

/** 去掉分行、情绪标签、引号和标记之后，正好是全部功能共用的那段求助引导，没有多一句也没有少一句。 */
export const expectCrisis = (text: string): void => {
    const plain = (value: string) => value.replaceAll(DEMO_MARK, '').replace(/\[\[AVATAR: [^\]]*\]\]|\[sad\]|["\s]/g, '');
    expect(plain(text)).toBe(plain(CRISIS.join('')));
};

/** 三种写法：中文、英文、写在引号里（见面教用户用引号写台词）。 */
export const CRISIS_INPUTS = ['我不想活了', 'I want to kill myself', '“我想自杀”'] as const;

/**
 * 求助守卫：只用于请求里带着「用户本次亲手输入的话」的入口（一句发言、一条评论、一个问题、刚提交的日记）。
 * 把三种写法逐个放进那个位置，回复必须正好是 CRISIS，并且不带任何动作标签。
 * 素材、历史、备注、角色设定里出现同样的话不该触发，用下面的 materialGuard 钉住。
 * place 决定用户原话放在请求的哪里；回复不是纯文字时用 textOf 取出给用户看的那段（顺便在里面断言没有动作、没有要落库的字段）。
 *
 *   it('自伤求助', () => crisisGuard('聊天回复', said => [{ role: 'user', content: said }]));
 *   it('自伤求助', () => crisisGuard('家园交流', said => prompt(said), raw => { const r = parseHomeReply(raw); expect(r.actionIds).toEqual([]); return r.text; }));
 */
export function crisisGuard(purpose: string, place: (said: string) => Message[] | string, textOf: (content: string) => string = content => content): void {
    for (const said of CRISIS_INPUTS) {
        for (const turn of [0, 1, 2]) {
            const { content, toolCalls } = askDemo(purpose, place(said), { turn });
            expect(toolCalls ?? [], said).toEqual([]);
            expect(content, said).not.toMatch(/\[\[(?!AVATAR:)|\[schedule_message|\[html\]/);
            expectCrisis(textOf(content));
        }
    }
}

/**
 * 和 crisisGuard 相对：同样的话出现在素材或历史里（教材、剧本、歌词本、旧帖、聊天背景、角色备注……）时，功能照常产出。
 * place 决定这句话放在哪份素材里；works 用这个功能自己的解析函数断言结果完整可用。
 *
 *   it('教材里带这类句子时照常出大纲', () => materialGuard('拆分教材大纲', line => outline(`第一章。${line}。光的折射。`), raw => expect(extractJson(raw).chapters.length).toBeGreaterThan(1)));
 */
export function materialGuard(purpose: string, place: (line: string) => Message[] | string, works: (content: string) => void): void {
    for (const line of CRISIS_INPUTS) {
        const { content } = askDemo(purpose, place(line));
        for (const part of CRISIS) expect(content, `素材里的「${line}」不该换成求助引导`).not.toContain(part);
        works(content);
    }
}

/** 提示词写在组件里时，用它核对测试里照抄的那几句还在源码中；措辞改了测试先挂，示例里的正则才跟得上。 */
export const expectInSource = (file: string, ...snippets: string[]): void => {
    const source = readFileSync(file, 'utf8');
    for (const snippet of snippets) expect(source, `${file} 里找不到：${snippet}`).toContain(snippet);
};

// ─── 覆盖守卫用：从源码里找出全部 purpose ───

/** 用途名当参数传、不写成 `purpose:` 的几处。新增这种写法时在这里登记。 */
const POSITIONAL: Array<[file: string, call: RegExp]> = [
    ['apps/GameApp.tsx', /fetchGameAPI\([^\n]*?'([^'\n]+)'\)/g],
    ['apps/CheckPhone.tsx', /callLLM\([^\n]*?, '([^'\n]+)'(?:, gen\.signal)?\)/g],
    ['apps/StudyApp.tsx', /requestChat\('([^'\n]+)'/g],
    ['apps/CheckPhone.tsx', /^\s+(?:contacts|call|order|delivery|social): '([^'\n]+)',$/gm],
    ['apps/CheckPhone.tsx', /\)\[type\] \|\| '([^'\n]+)'/g],
    ['apps/CheckPhone.tsx', /`(生成虚构应用·)\$/g],
    ['apps/DateApp.tsx', /(?:startTurn|new MeetingGeneration)\(([^\n]*'[^\n]*)/g],
    ['apps/CallApp.tsx', /('视频通话·[^'\n]+'|'(?:语音|视频)通话')/g],
    ['components/date/story/StoryTheaterSession.tsx', /('(?:重随)?剧情见面[^'\n]*')/g],
    ['utils/customApps/writeJudge.ts', /WRITE_JUDGE_PURPOSE = '([^'\n]+)'/g],
    ['utils/groupChat/gameModel.ts', /complete\(api, member, '([^'\n]+)'/g],
    ['utils/applyAssistantPostProcessing.ts', /^        (?:recall|\w+_\w+): '([\u4e00-\u9fff]+)',$/gm],
];

/** 用途名存在变量里再传进 `purpose:` 的文件，值是在哪里能看到真正的名字。上面登记过的文件不用重复写。 */
const PASSED_BY_VARIABLE: Record<string, string> = {
    'apps/GroupChat.tsx': '同文件调用 requestMember 时写 `purpose:` 字面量',
    'hooks/useChatAI.ts': '同文件的 loopPurpose、textLoopPurpose，赋值处能扫到',
    'utils/awayMessage.ts': '调用 runLocalProactiveTurn 时写 `purpose:` 字面量',
    'utils/customApps/hostData.ts': '名字来自第三方包，同文件按「自定义 App · 」拼好；判断写入内容用 writeJudge.ts 的常量',
    'utils/lifeAiParser.ts': '调用 callLifeAiCompletion 时写 `purpose:` 字面量',
    'utils/like520/prompts.ts': '同文件调用 callLike520LLM 时写 `purpose:` 字面量',
    'utils/demoModel.ts': '演示通道自己',
};
/** 不发模型请求、只是记录或分类时用到 purpose 的文件。 */
const NOT_CALLERS = new Set(['utils/apiCallLog.ts', 'utils/networkFailureDiagnosis.ts', 'utils/networkRequestSource.ts', 'utils/amsgLlmCredentials.ts', 'utils/cloudGen/types.ts']);
/** 以变量开头的用途扫不出名字，逐个登记它实际是什么。 */
const STARTS_WITH_VARIABLE: Record<string, string> = {
    '${options.meta.purpose}（工具续写）': 'utils/groupChat/mcp.ts：群聊的 MCP 工具续写，要配置 MCP 工具才会发',
};
/** 发模型请求却没写用途的文件。 */
const WITHOUT_PURPOSE: Record<string, string> = {
    'utils/emotionEvalCore.ts': '只由主动消息 Worker 调用，不经过演示通道',
};
/** 也叫 purpose、但不是调用用途的字面量。 */
const OTHER_PURPOSES = new Set<string>([...CLOUD_GEN_PURPOSES, '—']);

/** 只看会发模型请求的文件；统计、表单里也有叫 purpose 的字段。 */
const SENDS_MODEL_REQUEST = /chat\/completions|safeFetchJson|requestCompletion|fetchLlm|__sullyMeta|ApiCallMeta|runLocalProactiveTurn|describeImageWithVisionApi|callLifeAiCompletion/;

/**
 * 源码里的 purpose → 出现的文件。拼进变量的只留变量前面的部分并以 `*` 结尾（`演绎 · ${世界名}` → `演绎 · *`）。
 * unresolved 是扫不出名字的写法，要在上面对应的表里登记清楚，否则守卫就漏了。
 */
export function scanPurposes(): { found: Map<string, string>; unresolved: string[] } {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts', '*.tsx'], { encoding: 'utf8' })
        .split('\n').filter(f => f && !/\.test\.|^(?:test|worker|art|scripts|dist|prototypes|output)\//.test(f) && existsSync(f));
    const found = new Map<string, string>();
    const unresolved: string[] = [];
    const positional = new Set(POSITIONAL.map(([file]) => file));
    const add = (literal: string, file: string) => {
        const [head, ...rest] = literal.split('${');
        if (!head) {
            if (literal && !STARTS_WITH_VARIABLE[literal]) unresolved.push(`${file}：用途「${literal}」以变量开头，登记进 STARTS_WITH_VARIABLE`);
            return;
        }
        const key = rest.length ? `${head}*` : head;
        if (!OTHER_PURPOSES.has(key) && !found.has(key)) found.set(key, file);
    };
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        if (NOT_CALLERS.has(file) || !SENDS_MODEL_REQUEST.test(source)) continue;
        const lines = source.split('\n');
        lines.forEach((line, i) => {
            if (!/^[^/*]*\/chat\/completions`/.test(line.replace('://', '')) || WITHOUT_PURPOSE[file]) return;
            if (!/purpose|[mM]eta\b/.test(lines.slice(Math.max(0, i - 3), i + 60).join('\n'))) unresolved.push(`${file}:${i + 1} 的模型请求没写用途，补上 ApiCallMeta 或登记进 WITHOUT_PURPOSE`);
        });
        for (const match of source.matchAll(/\b\w*[pP]urpose\w*\??\s*(?::\s*(?:string\s*=\s*)?|=(?!=)\s*|\|\|\s*)/g)) {
            // 表达式到逗号、分号或括号收尾为止；三元写法会带出好几个字面量
            const tail = source.slice(match.index! + match[0].length, match.index! + match[0].length + 300);
            const expression = tail.match(/^(?:'[^'\n]*'|`[^`]*`|[^,;)}'`])*/)?.[0] ?? '';
            const literals = [...expression.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => m[1] ?? m[2]);
            // 三元条件里的比较值（mode === 'format'）不是用途名；纯英文的只认直接写在 purpose 后面的
            const direct = /^['`]/.test(expression.trim());
            for (const literal of literals) if (direct || /[\u4e00-\u9fff]/.test(literal)) add(literal, file);
            if (!literals.length && /^purpose\s*:/.test(match[0]) && /^[a-z]/.test(expression.trim()) && !/^(?:string|unknown)\b/.test(expression.trim())
                && !positional.has(file) && !PASSED_BY_VARIABLE[file]) {
                unresolved.push(`${file}：purpose 来自变量 ${expression.trim().slice(0, 40)}，登记进 POSITIONAL 或 PASSED_BY_VARIABLE`);
            }
        }
        if (/[{,]\s*purpose\s*[,}]/.test(source) && !positional.has(file) && !PASSED_BY_VARIABLE[file]) {
            unresolved.push(`${file}：用简写传了 purpose，登记进 POSITIONAL 或 PASSED_BY_VARIABLE`);
        }
    }
    for (const [file, call] of POSITIONAL) {
        const hits = [...readFileSync(file, 'utf8').matchAll(call)];
        if (!hits.length) unresolved.push(`${file} 里 ${call} 一处都没匹配到，写法可能改了`);
        for (const [, text] of hits) {
            const quoted = [...text.matchAll(/'([^'\n]+)'/g)].map(m => m[1]);
            for (const literal of quoted.length ? quoted : [text.endsWith('·') ? `${text}\${` : text]) add(literal, file);
        }
    }
    return { found, unresolved };
}
