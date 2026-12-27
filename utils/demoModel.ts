/**
 * 演示模式：主对话 API 指向一个本机专用地址，请求由随包的假模型（worker/fake-llm）在本机作答，不联网。
 * 给还没有模型服务的人（含应用审核人员）看聊天流程用。入口与取舍见 docs/fake-llm.md「应用内演示模式」。
 */
import type { APIConfig } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { restoreFromFakeLlm, switchToFakeLlm } from './fakeLlmSwitch';

/**
 * `.invalid` 是保留顶级域，永远解析不到：这个地址被带到本机接不住的地方时
 * （随凭据上云、随备份导到旧版本）只会连接失败，不会把聊天内容发给任何人。
 */
export const DEMO_MODEL_BASE = 'https://demo.sullyos.invalid/v1';
export const DEMO_MODEL_ID = 'fake/demo';

export const isDemoModelUrl = (url: string): boolean => url.startsWith(`${DEMO_MODEL_BASE}/`);

export const isOnDemoModel = (api: Pick<APIConfig, 'baseUrl'>): boolean => api.baseUrl === DEMO_MODEL_BASE;

/** 每个用途已经请求过几次，示例按它轮换。只放内存，重开应用从头轮。 */
const turns = new Map<string, number>();
function nextDemoCall(purpose: string) {
    const turn = turns.get(purpose) ?? 0;
    turns.set(purpose, turn + 1);
    return { purpose, turn };
}

/** 全局 fetch 包装里按地址选用的传输通道：直接调用假模型的请求处理函数。用到时才加载。 */
export const demoModelFetch: typeof fetch = async (resource, init) => {
    const request = resource instanceof Request ? resource : new Request(String(resource), init);
    const { signal } = request;
    signal.throwIfAborted();
    // 调用点的用途挂在 init 上，由全局 fetch 包装原样带过来；示例回复按它选（worker/fake-llm/src/demo）
    const purpose = (init as (RequestInit & { __sullyMeta?: ApiCallMeta }) | undefined)?.__sullyMeta?.purpose ?? '';
    const demo = nextDemoCall(purpose);
    const { default: fakeLlm } = await import('../worker/fake-llm/src/index');
    // 正文是边吐边读的：响应交出去之后中止，也要停下来，否则点了停止还会继续出字。
    const stoppable = (response: Response) => new Response(response.body?.pipeThrough(new TransformStream(), { signal }) ?? null, response);
    // 和真的 fetch 一样，调用方一中止就以中止原因失败。假模型本身不看中止信号，
    // 不接这一下的话，被中止的请求会照样等到假模型作答，失败的回复还会被全局报错当成一次请求失败。
    return new Promise<Response>((resolve, reject) => {
        const onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        fakeLlm.fetch(request, { demo }).then(stoppable).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
};

type UpdateApiConfig = (updates: Partial<APIConfig>) => void;

/** 进出都走假模型切换的同一套备份与保存出口，原来填的连接字段在退出时原样回来。 */
export function enterDemoModel(current: APIConfig, updateApiConfig: UpdateApiConfig): void {
    switchToFakeLlm(current, DEMO_MODEL_BASE, DEMO_MODEL_ID, updateApiConfig);
}

export function exitDemoModel(updateApiConfig: UpdateApiConfig): void {
    // 备份只在开启演示的那台设备上；配置是随备份文件导过来的话没有可恢复的，清空回到未配置。
    if (!restoreFromFakeLlm(updateApiConfig)) updateApiConfig({ baseUrl: '', apiKey: '', model: '', apiType: undefined });
}
