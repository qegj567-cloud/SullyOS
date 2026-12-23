/**
 * 发送前同意在全局 fetch 出口的卡口（context/OSContext.tsx 的 patchedFetch）用到的判断。
 * 同意的记录和排队在 utils/providerConsent.ts。
 */
import { isAnthropicEndpoint } from './llmEndpoint';
import { throwIfAborted } from './abortSignal';
import { ensureProviderConsent, ProviderConsentDeclinedError, providerHostOf } from './providerConsent';

/**
 * 这条请求会不会把内容发给模型服务商：对话与识图、向量化、重排、决策模型。
 * 每个请求都会走到这里，所以只看方法和路径，不读请求体，也不读本机配置；
 * 路径写法和 utils/networkRequestSource.ts 的 llm / embedding / rerank / decision 一致，由测试核对；
 * 比它多认一种：路径落在查询串里的（那边归到别的类别，这里漏掉就等于没问就发）。
 * 这四类都用 POST；只看 POST 就把拉模型列表和主动消息 Worker 的 `GET /messages` 排除在外。
 */
export function sendsContentToProvider(url: string, method: string): boolean {
    if (method !== 'POST' || !providerHostOf(url)) return false;
    const { pathname, search } = new URL(url);
    // 接口地址自带查询串时（`?target=https://…/v1` 这类中转、Azure 的 `?api-version=`），
    // 应用拼上去的路径落在查询串末尾，所以连查询串一起看
    return [pathname, pathname + search].some(target => target.includes('/chat/completions')
        || /\/responses\/?$/.test(target)
        || /\/(?:embeddings|rerank|decisions)\/?$/i.test(target))
        || isAnthropicEndpoint(url);
}

/**
 * 等到用户同意才返回；没同意抛 ProviderConsentDeclinedError。
 * 调用方中途中止时按中止原因失败，确认卡留着：别的请求可能还在等同一家的答复。
 */
export async function waitForProviderConsent(url: string, signal?: AbortSignal | null): Promise<void> {
    throwIfAborted(signal ?? undefined);
    let onAbort: (() => void) | undefined;
    try {
        const agreed = await (signal ? Promise.race([
            ensureProviderConsent(url),
            new Promise<never>((_, reject) => {
                onAbort = () => { try { throwIfAborted(signal); } catch (reason) { reject(reason); } };
                signal.addEventListener('abort', onAbort, { once: true });
            }),
        ]) : ensureProviderConsent(url));
        if (!agreed) throw new ProviderConsentDeclinedError(providerHostOf(url)!);
    } finally {
        if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
}

/**
 * 一段报错文字说的是不是「用户没同意」。调用方常把原错误包一层、放进对象或只取 message 再记日志，
 * 认不到错误对象本身，所以按 ProviderConsentDeclinedError 的文字认，两边一致由测试核对。
 */
export const mentionsProviderConsentDeclined = (text: string): boolean => /未同意向 \S+ 发送内容/.test(text);

/**
 * 从报错文字里取出「未同意」那一句，给界面当提示用；不是这类报错时返回 null。
 * 聊天用它把「用户自己选了不同意」和真正的发送失败分开：前者只提示一句，不留系统消息、不弹报错。
 */
export const providerConsentDeclinedNotice = (text: string): string | null =>
    text.match(/未同意向 \S+ 发送内容(?:，可在设置中更改)?/)?.[0] ?? null;
