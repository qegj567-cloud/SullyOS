import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { embedQueriesOnce } from './embedding';
import * as maintenance from './maintenanceMode';
import type { EmbeddingConfig } from './types';

const config: EmbeddingConfig = {
    baseUrl: 'https://ai.siliconflow.cn/v1/', apiKey: 'test-key', model: 'BAAI/bge-m3', dimensions: 1024,
};
const request = vi.fn<typeof fetch>();
const response = (data: unknown) => new Response(JSON.stringify({ data }));
const first = { index: 0, embedding: [0, 1] };
const second = { index: 1, embedding: [1, 0] };
const queries = ['未寄出的信', '去海边'];

beforeEach(() => {
    request.mockReset();
    vi.stubGlobal('fetch', request);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('单次短查询向量化', () => {
    it('只发一批，复用端点修正，按 index 还原同维非零向量', async () => {
        request.mockResolvedValueOnce(response([second, first]));
        const { signal } = new AbortController();
        const result = await embedQueriesOnce(queries, config, signal);
        expect(result).toEqual([new Float32Array([0, 1]), new Float32Array([1, 0])]);
        expect(request).toHaveBeenCalledTimes(1);
        const [url, options] = request.mock.calls[0];
        expect(url).toBe('https://api.siliconflow.cn/v1/embeddings');
        expect(options).toMatchObject({ method: 'POST', __sullyHandlesFailure: true });
        expect(options?.signal).toBe(signal);
        expect(JSON.parse(String(options?.body))).toEqual({
            model: config.model, input: queries, encoding_format: 'float',
        });
    });

    it('支持自选维度的模型沿用现有参数，核对返回长度', async () => {
        const qwen = { ...config, model: 'Qwen/Qwen3-Embedding-8B', dimensions: 2 };
        request.mockResolvedValueOnce(response([first])).mockResolvedValueOnce(response([{ index: 0, embedding: [1] }]));
        const send = () => embedQueriesOnce(['月'.repeat(64)], qwen, new AbortController().signal);
        expect(await send()).toHaveLength(1);
        expect(JSON.parse(String(request.mock.calls[0][1]?.body)).dimensions).toBe(2);
        await expect(send()).rejects.toThrow('格式异常');
    });

    it('空、过长或超过三条的查询不排队也不发出', async () => {
        const queue = vi.spyOn(maintenance, 'waitForPalaceRequest');
        for (const input of [[], ['   '], ['x'.repeat(65)], ['a','b','c','d']]) {
            await expect(embedQueriesOnce(input, config, new AbortController().signal)).rejects.toThrow();
        }
        expect(queue).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
    });

    it.each([400, 429, 503])('HTTP %i 不拆单、不重试、不记录服务商返回的原文', async status => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        request.mockResolvedValueOnce(new Response(queries.join(','), { status }));
        await expect(embedQueriesOnce(queries, config, new AbortController().signal))
            .rejects.toThrow(new Error(`向量查询失败 (HTTP ${status})`));
        expect(request).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('网络错误与非 JSON 内容不回显查询，不另发请求', async () => {
        request.mockRejectedValueOnce(new Error(queries[0])).mockResolvedValueOnce(new Response(queries[0]));
        const send = () => embedQueriesOnce(queries, config, new AbortController().signal);
        await expect(send()).rejects.toThrow(new Error('向量查询未完成'));
        await expect(send()).rejects.toThrow(new Error('向量查询返回格式异常'));
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('已取消或排队期间取消均不发送，等待时收到同一信号', async () => {
        const ac = new AbortController();
        const queue = vi.spyOn(maintenance, 'waitForPalaceRequest').mockImplementationOnce(async () => ac.abort());
        const send = () => embedQueriesOnce(queries, config, ac.signal);
        await expect(send()).rejects.toMatchObject({ name: 'AbortError' });
        await expect(send()).rejects.toMatchObject({ name: 'AbortError' });
        expect(queue).toHaveBeenCalledTimes(1);
        expect(queue).toHaveBeenCalledWith(ac.signal);
        expect(request).not.toHaveBeenCalled();
    });

    it('排队结束后再核对发送权限，抓取开启时不发送',async()=>{
        let allowed=true;
        vi.spyOn(maintenance,'waitForPalaceRequest').mockImplementationOnce(async()=>{allowed=false;});
        await expect(embedQueriesOnce(queries,config,new AbortController().signal,()=>allowed)).rejects.toMatchObject({name:'AbortError'});
        expect(request).not.toHaveBeenCalled();
    });

    it('发送后取消时不使用迟到的有效结果', async () => {
        const ac = new AbortController();
        request.mockImplementationOnce(async () => {
            ac.abort();
            return response([first, second]);
        });
        await expect(embedQueriesOnce(queries, config, ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('缺项、越界、重复编号、零向量、非有限值和维度不一致都丢弃整批', async () => {
        for (const data of [
            null, [first], [first, null], [first, first], [first, { ...second, index: 2 }],
            ...[[], [0, 0], ['1', 2], [1e100, 2], [1, 2, 3]].map(embedding => [first, { index: 1, embedding }]),
        ]) {
            request.mockResolvedValueOnce(response(data));
            await expect(embedQueriesOnce(queries, config, new AbortController().signal)).rejects.toThrow('格式异常');
        }
    });
});
