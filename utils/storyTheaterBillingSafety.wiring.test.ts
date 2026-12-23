import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string =>
    readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const storySource = read('../components/date/story/StoryTheaterSession.tsx');
const editorSource = read('../components/date/story/StoryTheaterEditor.tsx');
const osContextSource = read('../context/OSContext.tsx');
const diagnosisSource = read('./networkFailureDiagnosis.ts');

const sliceBetween = (source: string, startAnchor: string, endAnchor: string): string => {
    const start = source.indexOf(startAnchor);
    const end = source.indexOf(endAnchor, start + startAnchor.length);
    if (start < 0 || end <= start) throw new Error(`missing source anchors: ${startAnchor} -> ${endAnchor}`);
    return source.slice(start, end);
};

describe('story theater billing safety wiring', () => {
    it('uses a synchronous mutex instead of React state as the send guard', () => {
        const sendSource = sliceBetween(storySource, 'const send = useCallback', 'const archivedCount =');
        const guard = sendSource.indexOf('if (sendLock.current || !canStart) return;');
        const acquire = sendSource.indexOf('sendLock.current = true;');
        const release = sendSource.indexOf('sendLock.current = false;');

        expect(storySource).toContain('const sendLock = useRef(false);');
        expect(guard).toBeGreaterThanOrEqual(0);
        expect(acquire).toBeGreaterThan(guard);
        expect(release).toBeGreaterThan(acquire);
        expect(sendSource).not.toContain('if (sending ||');
    });

    // 什么时候会自动再发（忙时最多 3 次请求；断网、超时、504、出过内容后断开一次都不重发）由 llmAutoRetry.test.ts 钉住，
    // 这里守住剧情只走那一条路：不绕过 safeFetchJson，自己也不套循环。
    it('sends each story request once through safeFetchJson, without a loop of its own', () => {
        const callSource = sliceBetween(storySource, 'const callCompletion = useCallback', 'const saveCentralAndMirrors =');
        expect(callSource.match(/safeFetchJson\(/g)).toHaveLength(1);
        expect(callSource).not.toMatch(/\bfetch\(|\bfor \(|\bwhile \(|catch|__sullyAutoRetries/);
        const sendSource = sliceBetween(storySource, 'const send = useCallback', 'const archivedCount =');
        expect(sendSource.match(/await callCompletion\(/g)).toHaveLength(1);
    });

    it('does not silently issue a second physical chat completion request', () => {
        const interceptorSource = sliceBetween(osContextSource, 'const patchedFetch = async', 'window.fetch = patchedFetch;');

        // 真正发出请求的只有 fetchLlm 这一处；fetchLlm 内每条分支只调一次 transport，不自动重试
        expect(interceptorSource.match(/await (?:originalFetch|fetchLlm|modelTransport|androidModelHttp|demoModelFetch)\(/g) || []).toHaveLength(1);
        expect(interceptorSource).toContain('await fetchLlm(sendArgs[0], sendArgs[1], modelTransport, true)');
        expect(interceptorSource).not.toContain('回退原请求重发');
    });

    it('labels story requests and wires same-endpoint evidence into CORS diagnostics', () => {
        const interceptorSource = sliceBetween(osContextSource, 'const patchedFetch = async', 'window.fetch = patchedFetch;');

        expect(storySource).toContain("purpose = '剧情见面生成',");
        expect(storySource).toContain("0, 0, { appId: 'date', appName: '见面', ...theaterCharMeta, purpose }");
        expect(storySource).toContain('prepareStoryGenerationSettings(settings, entry.omitSamplingParams === true)');
        expect(editorSource).toContain("value={draft.omitSamplingParams === true}");
        expect(editorSource).toContain("update('omitSamplingParams', value)");
        expect(editorSource).toContain('默认关闭');
        expect(storySource).toContain('剧情请求被上游/网关断开');
        expect(interceptorSource).toContain('recentSuccessfulFetches.set(requestComparisonKey');
        // 失败日志把实际发出的请求体交给 buildFetchFailureSystemLog，由它生成请求摘要
        expect(interceptorSource).toContain('const body = (sendArgs[1] as any)?.body;');
        expect(interceptorSource).toMatch(/buildFetchFailureSystemLog\(\{[^}]*\bbody,[^}]*recentSuccessfulSameRequest: recentSuccessfulFetches\.get\(requestComparisonKey\)/);
        expect(diagnosisSource).toContain('requestSummary: summarizeFetchRequestBody(input.body)');
    });
});
