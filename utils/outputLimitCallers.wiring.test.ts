// 输出上限相关的调用点接线守卫（源码级：这几处都挂在大组件里，同 chatOutputLimit.wiring.test.ts 的做法）。
// 见 docs/api-call-log.md「达到输出上限且没有正文」「达到输出上限、回复被截断」。
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
/** 某个 purpose 那次请求往前到 fetch / safeFetchJson 开头的那一段。 */
const requestFor = (src: string, purpose: string) => {
    const at = src.indexOf(purpose);
    expect(at, purpose).toBeGreaterThan(0);
    const start = Math.max(src.lastIndexOf('fetch(', at), src.lastIndexOf('safeFetchJson(', at));
    return src.slice(start, at + 200);
};

describe('群聊：主发言跟随对话 API 的「私聊最大生成 Token」', () => {
    const group = read('../apps/GroupChat.tsx');
    it('导演模式与轮流模式都经 buildGroupLlmParams 取对话设置里的上限，不再写死', () => {
        // 取值规则（含没设时的默认）由 utils/groupChat/requestPipeline.test.ts 钉住，这里只守接线
        expect(group).toContain("...buildGroupLlmParams(mainApi, 'director')");
        expect(group).toContain("...buildGroupLlmParams(ctx.dialogueApi, 'roundRobin'");
        expect(group).not.toMatch(/max_tokens:\s*\d/);
    });
    it('提示条只放短提示', () => {
        // 轮询模式的草稿与编排经 describeRoundError：截断说截断、没写出说没写出（utils/groupChat/orchestrate.test.ts 钉文案）
        expect(group).toContain('explicitNotices.push(`${who}：${describeRoundError(error)}`)');
        expect(group).toContain('`群聊编排失败：${describeRoundError(e)}`');
        expect(group).toContain('isOutputLimitError(e) ? outputLimitShortMessage(e.fixedLimit)');
    });
    it('轮询模式编排失败有兜底，只记 warn，不点亮「查看报错」', () => {
        const orchestration = group.slice(group.indexOf("stats.orchestration = '失败'"), group.indexOf('// 3) 点名'));
        expect(orchestration).toContain("console.warn('[GroupChat] 群聊编排失败:', e)");
        expect(orchestration).not.toContain('console.error');
    });
});

describe('单日记忆归档 / 批量总结：撞上限的那天不存，结束时说原因', () => {
    it('消息 App 的单日归档', () => {
        const chat = read('../apps/Chat.tsx');
        const loop = chat.slice(chat.indexOf("purpose: '单日记忆归档'"), chat.indexOf('归档中断'));
        // 判断在存之前：空的和半句的都不存
        expect(loop.indexOf('isOutputLimitReason(readFinishReason(data))')).toBeGreaterThan(0);
        expect(loop.indexOf('isOutputLimitReason(readFinishReason(data))')).toBeLessThan(loop.indexOf('newMemories.push'));
        expect(loop).toContain('hitOutputLimit = true');
        expect(loop.match(/outputLimitShortMessage\(true\)/g)?.length).toBe(2);
        // 一天失败不连累别的天：空正文仍放行，不抛
        expect(loop).toContain('allowEmptyAtOutputLimit: true');
    });
    it('神经链接的单日强制归档与批量总结', () => {
        const character = read('../apps/Character.tsx');
        const single = character.slice(character.indexOf("purpose: '单日记忆强制归档'"), character.indexOf('重总结失败'));
        expect(single).toContain('if (isTruncatedCompletionAtOutputLimit(data)) throw new Error(outputLimitIncompleteMessage(true));');
        expect(requestFor(character, "purpose: '单日记忆强制归档'")).toContain('__sullyFixedOutputLimit: true');
        const batch = character.slice(character.indexOf("purpose: '批量记忆总结'"), character.indexOf('批量总结失败: ${e.message}'));
        expect(batch).toContain('if (isOutputLimitError(e)) hitOutputLimit = true;');
        expect(batch).toMatch(/if \(data && isTruncatedCompletionAtOutputLimit\(data\)\) \{\s*hitOutputLimit = true;\s*data = null;/);
        expect(batch).toContain('outputLimitShortMessage(true)');
    });
});

describe('上限写死的功能声明给公共层，报短版文案', () => {
    it.each([
        ['../apps/DateApp.tsx', "purpose },"],
        ['../apps/Gallery.tsx', "purpose: '照片看图点评'"],
        ['../apps/JournalApp.tsx', "purpose: '日记归档总结'"],
    ])('%s', (path, marker) => {
        const src = read(path);
        const after = src.slice(src.indexOf(marker));
        // 只认这次请求取正文的那个解析调用（见面外面多包了一层防重复生成，相册在它前面还有一处读报错体的）
        const at = after.indexOf('safeResponseJson(response, undefined, {');
        expect(at).toBeGreaterThan(0);
        expect(at).toBeLessThan(3000);
        expect(after.slice(at, at + 100)).toContain('safeResponseJson(response, undefined, { fixedOutputLimit: true })');
    });
    it('通话的文本回复', () => {
        const call = read('../apps/CallApp.tsx');
        const send = call.slice(call.indexOf('const sendChatRequest'), call.indexOf('}, maxRetries, 0'));
        expect(send).toContain('__sullyFixedOutputLimit: true');
    });
    it('旧版圣诞活动的每一处请求', () => {
        const calls = readdirSync(fileURLToPath(new URL('./christmas2026/', import.meta.url))).filter(file => !file.includes('.test.'))
            .flatMap(file => read(`./christmas2026/${file}`).split('await safeFetchJson(').slice(1));
        // 记忆编织、祈愿回音、约会章节与结局、守夜对白。第五、第六分钟不走 safeFetchJson，也不显示公共层的上限说明
        expect(calls).toHaveLength(4);
        for (const call of calls) expect(call.slice(0, call.indexOf('body:'))).toContain('__sullyFixedOutputLimit: true');
    });
    it('使用帮助答疑：用户设了上限就跟随用户，只有默认值才算写死', () => {
        expect(read('./sullyHelpDesk.ts')).toContain('__sullyFixedOutputLimit: api.maxTokens == null');
    });
});

describe('提示条统一过一遍短提示', () => {
    it('OSContext 的 addToast 先用 shortenOutputLimitText 处理文字', () => {
        expect(read('../context/OSContext.tsx')).toContain('const message = shortenOutputLimitText(rawMessage);');
    });
});
