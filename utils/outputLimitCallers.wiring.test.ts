// 输出上限相关的调用点接线守卫（源码级：这几处都挂在大组件里，同 chatOutputLimit.wiring.test.ts 的做法）。
// 见 docs/api-call-log.md「达到输出上限且没有正文」「达到输出上限、回复被截断」。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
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
    it('导演模式与轮流模式都读 dialogueMaxTokens，不再写死', () => {
        expect(group).toContain('max_tokens: dialogueMaxTokens(apiConfig)');
        expect(group).toContain('max_tokens: dialogueMaxTokens(dialogueApi)');
        expect(group).not.toMatch(/max_tokens:\s*(?:2000|8000)\b/);
    });
    it('提示条只放短提示', () => {
        expect(group).toContain('outputLimitNotice = outputLimitShortMessage(e.fixedLimit)');
        expect(group).toContain('isOutputLimitError(e) ? outputLimitShortMessage(e.fixedLimit)');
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
        const at = after.indexOf('const data = await safeResponseJson(');
        expect(at).toBeGreaterThan(0);
        expect(after.slice(at, at + 100)).toContain('safeResponseJson(response, undefined, { fixedOutputLimit: true })');
    });
    it('通话的文本回复', () => {
        const call = read('../apps/CallApp.tsx');
        const send = call.slice(call.indexOf('const sendChatRequest'), call.indexOf('}, maxRetries, 0'));
        expect(send).toContain('__sullyFixedOutputLimit: true');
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
