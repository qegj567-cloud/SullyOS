// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GenerationStatus, { type GenerationStatusProps } from '../components/os/GenerationStatus';
import { announceLlmRetry } from './llmRetryNotice';
import { generationText, useGeneration, useGenerationsSettled, type Generation } from '../hooks/useGeneration';
import { describeGenerationError, dismissGeneration, getGenerationState, runGeneration, stopGeneration, type GenerationOutcome, type GenerationTurn } from './generationRuns';
import { createOutputLimitError } from './outputLimit';
import { ProviderConsentDeclinedError } from './providerConsent';
import { isShownInPlace, SHOWN_IN_PLACE } from './requestFailure';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const KEY = 'test:char-1:notes';
let logged: ReturnType<typeof vi.spyOn>;
const never = () => new Promise<never>(() => {});
const deferred = <T,>() => { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.advanceTimersByTime(1000);
    stopGeneration(KEY);
    dismissGeneration(KEY);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('一轮生成', () => {
    it('连点只发一次；成功后回到空闲并返回结果', async () => {
        const request = deferred<string>();
        const task = vi.fn(() => request.promise);
        const first = runGeneration(KEY, '正在生成', task);
        expect(await runGeneration(KEY, '正在生成', task)).toBeUndefined();
        expect(task).toHaveBeenCalledTimes(1);
        expect(getGenerationState(KEY)).toMatchObject({ status: 'running', label: '正在生成' });
        request.resolve('内容');
        expect(await first).toBe('内容');
        expect(getGenerationState(KEY).status).toBe('idle');
    });

    it('停止后请求中断、立即返回，迟到的结果写不进库，也不提示、不记日志', async () => {
        const request = deferred<string>();
        const write = vi.fn();
        let signal!: AbortSignal;
        let taskEnded!: Promise<unknown>;
        const run = runGeneration(KEY, '正在生成', gen => taskEnded = (async () => {
            signal = gen.signal;
            const text = await request.promise; // 不肯断的中转：停止后照样把结果送回来
            gen.commit();
            write(text);
        })());
        vi.advanceTimersByTime(600);
        expect(stopGeneration(KEY)).toBe(true);
        expect(signal.aborted).toBe(true);
        expect(await run).toBeUndefined();
        expect(getGenerationState(KEY).status).toBe('idle');
        request.resolve('迟到的内容');
        await expect(taskEnded).rejects.toMatchObject({ name: 'AbortError' });
        expect(write).not.toHaveBeenCalled();
        expect(logged).not.toHaveBeenCalled();
    });

    it('停止后马上重来，旧的一轮收尾不影响新的一轮', async () => {
        const old = deferred<string>();
        void runGeneration(KEY, '旧', () => old.promise);
        vi.advanceTimersByTime(600);
        stopGeneration(KEY);
        void runGeneration(KEY, '新', never);
        old.reject(new Error('旧的失败'));
        await act(async () => {});
        expect(getGenerationState(KEY)).toMatchObject({ status: 'running', label: '新' });
    });

    it('刚发起的一瞬间不认停止，开始写库之后也不能停', async () => {
        const write = deferred<void>();
        const run = runGeneration(KEY, '正在生成', async gen => { gen.commit(); await write.promise; return 1; });
        vi.advanceTimersByTime(499);
        expect(stopGeneration(KEY)).toBe(false);
        vi.advanceTimersByTime(1);
        expect(stopGeneration(KEY)).toBe(false);
        write.resolve();
        expect(await run).toBe(1);
    });

    it('分步更新文案：commit 后仍可更新，停止后和旧的一轮改不到新的一轮', async () => {
        const write = deferred<void>();
        let old!: GenerationTurn;
        const first = runGeneration(KEY, '正在总结', async gen => { old = gen; gen.progress('正在总结第 1 / 2 天'); gen.commit(); await write.promise; });
        expect(getGenerationState(KEY)).toMatchObject({ label: '正在总结第 1 / 2 天', canStop: false });
        old.progress('正在总结第 2 / 2 天');
        expect(getGenerationState(KEY)).toMatchObject({ label: '正在总结第 2 / 2 天', canStop: false });
        write.resolve();
        await first;
        old.progress('迟到');
        expect(getGenerationState(KEY).status).toBe('idle');

        let stopped!: GenerationTurn;
        void runGeneration(KEY, '第二轮', gen => { stopped = gen; return never(); });
        vi.advanceTimersByTime(600);
        stopGeneration(KEY);
        stopped.progress('迟到');
        expect(getGenerationState(KEY).status).toBe('idle');
        void runGeneration(KEY, '第三轮', never);
        old.progress('迟到');
        stopped.progress('迟到');
        expect(getGenerationState(KEY)).toMatchObject({ label: '第三轮', canStop: true });
    });

    it('失败留下原因，原始错误按「原处已提示」进日志；下次发起时清掉', async () => {
        const error = new SyntaxError('Unexpected token < in JSON');
        expect(await runGeneration(KEY, '正在生成', async () => { throw error; })).toBeUndefined();
        expect(getGenerationState(KEY)).toMatchObject({ status: 'failed', failure: { title: '生成失败' } });
        expect(logged.mock.calls).toEqual([[SHOWN_IN_PLACE, expect.stringContaining(KEY), error]]);
        void runGeneration(KEY, '再来', never);
        expect(getGenerationState(KEY).status).toBe('running');
    });

    it('拦截器已记过日志的请求失败不再记第二条', async () => {
        const advice = { title: 'API 请求失败', action: '请检查该 API 的 Key。' };
        await runGeneration(KEY, '正在生成', async () => { throw Object.assign(new Error('API Error 401: x'), { advice }); });
        expect(getGenerationState(KEY)).toMatchObject({ failure: advice });
        expect(logged).not.toHaveBeenCalled();
    });

    it('不是用户点的中断也算失败；未同意向服务商发送内容不算', async () => {
        await runGeneration(KEY, '正在生成', async () => { throw new DOMException('aborted', 'AbortError'); });
        expect(getGenerationState(KEY)).toMatchObject({ failure: { title: '生成已中断' } });
        await runGeneration(KEY, '正在生成', async () => { throw new ProviderConsentDeclinedError('api.test'); });
        expect(getGenerationState(KEY).status).toBe('idle');
    });

    it('这一轮的 signal 自动带「原处已提示」标记', async () => {
        await runGeneration(KEY, '正在生成', async gen => { expect(isShownInPlace({ signal: gen.signal })).toBe(true); });
        expect(getGenerationState(KEY).status).toBe('idle');
        expect(isShownInPlace({ signal: new AbortController().signal })).toBe(false);
        expect(isShownInPlace({ __sullyShownInPlace: true } as RequestInit)).toBe(true);
    });
});

describe('失败说明', () => {
    it.each([
        ['自己写好的中文原样显示', new Error('模型返回的内容格式有误。请重新生成。'), '模型返回的内容格式有误', '请重新生成。'],
        ['开头带一个英文词的说明也原样显示', new Error('AI 返回的动作单格式无法解析，请重试'), 'AI 返回的动作单格式无法解析，请重试', ''],
        ['开头是英文词、不分句的', new Error('AI 未返回正文，请重试'), 'AI 未返回正文，请重试', ''],
        ['数字开头的说明也原样显示', new Error('2 天未生成摘要。请重试。'), '2 天未生成摘要', '请重试。'],
        ['数字紧跟汉字的', new Error('12位成员未回应'), '12位成员未回应', ''],
        ['状态码开头的英文报错不露出', new Error('429 Too Many Requests'), 'API 请求失败', '过于频繁'],
        ['状态码开头的中文报错不露出', new Error('502 错误的网关'), '生成失败', '本次运行错误记录'],
        ['带中文的原始报错不露出', new Error('API Error 400: 参数错误'), 'API 请求失败', '不支持部分参数'],
        ['带中文的向量接口报错不露出', new Error('Embedding API error 401: 令牌无效'), 'API 请求失败', 'Key'],
        ['多个英文词开头的解析报错不露出', new Error('Unexpected token 你 in JSON'), '生成失败', '本次运行错误记录'],
        ['包装过的错误优先显示里层的原因', new Error('生成失败', { cause: { advice: { title: '里层原因', action: '里层建议' } } }), '里层原因', '里层建议'],
        ['只剩状态码', new Error('API Error 404: model gone'), 'API 请求失败', '地址和模型名称'],
        ['错误上带状态码', Object.assign(new Error('x'), { httpStatus: 403 }), 'API 请求失败', '无权使用'],
        ['Safari 断网', new TypeError('Load failed'), 'API 请求失败', '检查网络'],
        ['超时', new Error('timeout 30000ms'), 'API 响应超时', '稍后重试'],
        ['返回网页', new Error('API返回了HTML而非JSON (HTTP 200): <title>'), 'API 未返回可用的回复', '请重试'],
    ])('%s', (_name, error, title, action) => {
        const failure = describeGenerationError(error);
        expect(failure?.title).toBe(title);
        expect(failure?.action).toContain(action);
    });

    it('输出上限用短说明，上限写死的不让用户去调设置', () => {
        expect(describeGenerationError(createOutputLimitError())).toEqual({ title: '模型未生成回复：输出上限（max_tokens）太小', action: expect.stringContaining('私聊最大生成 Token') });
        expect(describeGenerationError(createOutputLimitError({ fixed: true }))?.action).not.toContain('私聊最大生成 Token');
    });

    it('原始英文报错不直接给用户看；停止和未同意不提示', () => {
        const failure = describeGenerationError(new TypeError("Cannot read properties of undefined (reading 'x')"));
        expect(`${failure?.title}${failure?.action}`).not.toMatch(/Cannot|undefined/);
        expect(describeGenerationError(new DOMException('x', 'AbortError'))).toBeNull();
        expect(describeGenerationError(new ProviderConsentDeclinedError('api.test'))).toBeNull();
        expect(describeGenerationError(undefined)?.title).toBe('生成失败');
    });
});

describe('界面', () => {
    let root: Root;
    let host: HTMLElement;
    let generation: Generation;
    const mount = (props: Partial<GenerationStatusProps> = {}, onSettled?: (outcome: GenerationOutcome) => void) => {
        function Page() {
            generation = useGeneration(KEY, { onSettled });
            return createElement(GenerationStatus, { generation, ...props });
        }
        host = document.body.appendChild(document.createElement('div'));
        root = createRoot(host);
        act(() => root.render(createElement(Page)));
    };
    const unmount = () => { act(() => root.unmount()); host.remove(); };
    const button = (name: string) => [...host.querySelectorAll('button')].find(b => b.textContent === name || b.getAttribute('aria-label') === name)!;
    const start = (task: (gen: GenerationTurn) => Promise<unknown>) => act(async () => { void generation.run('正在生成便签', task); });
    afterEach(unmount);

    it('离开再回来仍显示生成中、仍能停；新页面收到结束通知', async () => {
        mount();
        await start(never);
        unmount();
        const settled = vi.fn();
        mount({}, settled);
        expect(host.querySelector('[role="status"]')?.textContent).toBe('正在生成便签');
        vi.advanceTimersByTime(600);
        act(() => button('停止').click());
        expect(host.textContent).toBe('');
        expect(settled.mock.calls).toEqual([['stopped']]);
    });

    it('按前缀订阅：同类里任何一项结束都通知，不同类的不通知；读库出错只记日志', async () => {
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const settled = vi.fn(async (_key: string, _outcome: GenerationOutcome) => { throw new Error('读库失败'); });
        const List = () => { useGenerationsSettled('test:char-1:', settled); return null; };
        host = document.body.appendChild(document.createElement('div'));
        root = createRoot(host);
        act(() => root.render(createElement(List)));
        await runGeneration('test:char-1:other', '正在生成', async () => 1);
        await runGeneration('test:char-2:other', '正在生成', async () => 1);
        await runGeneration(KEY, '正在生成', async () => { throw new Error('模型返回的内容格式有误。'); });
        dismissGeneration(KEY);
        expect(settled.mock.calls).toEqual([['test:char-1:other', 'done'], [KEY, 'failed']]);
        expect(warned).toHaveBeenCalledWith(expect.stringContaining(KEY), expect.objectContaining({ message: '读库失败' }));
    });

    it.each(['block', 'inline'] as const)('等自动重试时进度仍在前面且不截断，等完只剩进度（%s）', async layout => {
        mount({ layout });
        let turn!: GenerationTurn;
        await start(gen => { turn = gen; gen.progress('正在总结 2026-12-19（2 / 6）'); return never(); });
        const lines = () => [...host.querySelectorAll('[role="status"] span')];
        let done!: () => void;
        act(() => { done = announceLlmRetry(turn.signal, 1); });
        expect(lines().map(line => line.textContent)).toEqual(['正在总结 2026-12-19（2 / 6）', '服务繁忙，正在重试（1/2）']);
        expect(lines().some(line => line.classList.contains('truncate'))).toBe(false);
        expect(generationText(generation)).toBe('正在总结 2026-12-19（2 / 6） · 服务繁忙，正在重试（1/2）');
        act(() => done());
        expect(lines().map(line => line.textContent)).toEqual(['正在总结 2026-12-19（2 / 6）']);
    });

    it('静态渲染（聊天美化预览）也能用，读到当前状态', () => {
        const Page = () => createElement(GenerationStatus, { generation: useGeneration(KEY) });
        expect(renderToStaticMarkup(createElement(Page))).toBe('');
        void runGeneration(KEY, '正在生成便签', never);
        expect(renderToStaticMarkup(createElement(Page))).toContain('正在生成便签');
    });

    it('离开期间更新的进度，回来看得到', async () => {
        mount();
        let gen!: GenerationTurn;
        await start(turn => { gen = turn; return never(); });
        unmount();
        gen.progress('正在总结第 3 / 7 天');
        mount();
        expect(host.querySelector('[role="status"]')?.textContent).toBe('正在总结第 3 / 7 天');
        act(() => gen.progress('正在总结第 4 / 7 天'));
        expect(host.querySelector('[role="status"]')?.textContent).toBe('正在总结第 4 / 7 天');
    });

    it('页面不在时失败，回来仍看得到原因，能重试也能关掉', async () => {
        mount();
        const request = deferred<void>();
        await start(() => request.promise);
        unmount();
        await act(async () => { request.reject(new Error('模型返回的内容格式有误。请重新生成。')); });
        const onRetry = vi.fn();
        mount({ onRetry, text: { lead: '记忆像卡在薄雾里了。', retry: '再试一次' } });
        expect(host.querySelector('[role="alert"]')?.textContent).toBe('记忆像卡在薄雾里了。模型返回的内容格式有误请重新生成。');
        act(() => button('再试一次').click());
        expect(onRetry).toHaveBeenCalledTimes(1);
        act(() => button('关闭提示').click());
        expect(host.textContent).toBe('');
    });

    it('开始写库后收起停止键但仍占位；没传 canStop 的按能停处理', async () => {
        mount();
        const write = deferred<void>();
        await start(async gen => { gen.commit(); await write.promise; });
        expect(getGenerationState(KEY)).toMatchObject({ status: 'running', canStop: false });
        expect(button('停止').disabled).toBe(true);
        expect(button('停止').className).toContain('invisible');
        await act(async () => write.resolve());
        act(() => root.render(createElement(GenerationStatus, { generation: { running: true, label: '等待回复', failure: null, stop: () => {}, dismiss: () => {} } })));
        expect(button('停止').disabled).toBe(false);
        expect(button('停止').className).not.toContain('invisible');
    });

    it('成功后由当前挂着的页面刷新', async () => {
        const settled = vi.fn();
        mount({}, settled);
        await start(async () => 1);
        expect(settled.mock.calls).toEqual([['done']]);
    });
});
