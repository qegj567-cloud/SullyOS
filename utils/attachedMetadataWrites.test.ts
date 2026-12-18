// 回复、通话、见面流程里附带的元数据写入（SAR 外显与事件、重 roll 的表演记录、剧情镜像对照表）：
// 写不进去只记警告，不能打断这一轮回复。这几处在大组件里，用源码守卫钉住；
// 私聊与群聊「被截断」标记的行为测试分别在 applyAssistantPostProcessing.outputLimitTruncated.test.ts
// 和 groupChat/dispatch.outputLimit.test.ts。规则见 docs/dev-debug.md「哪些失败进查看报错」。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

/** 从这次写入到下一个 await 之间（即这条语句本身）必须接住失败并只记警告。 */
function expectCaughtAsWarn(source: string, marker: string) {
    const at = source.indexOf(marker);
    expect(at, `找不到 ${marker}`).toBeGreaterThanOrEqual(0);
    const next = source.indexOf('await ', at + marker.length);
    expect(source.slice(at, next), marker).toContain('.catch(error => console.warn(');
}

it('私聊回复里 SAR 外显与事件写回失败只记警告', () => {
    const src = read('../hooks/useChatAI.ts');
    expectCaughtAsWarn(src, 'await replyStep(async () => DB.updateMessageMetadata(messageId,');
    expectCaughtAsWarn(src, 'await replyStep(async () => DB.updateMessageMetadata(latestUserMessage.id,');
});

it('见面发送和重 roll 的 SAR 外显与事件写回失败只记警告', () => {
    const src = read('../apps/DateApp.tsx');
    expectCaughtAsWarn(src, 'await DB.updateMessageMetadata(userMessageId,');
    expectCaughtAsWarn(src, 'await DB.updateMessageMetadata(lastUserMsg.id,');
});

it('通话重 roll 的表演记录写入失败只记警告', () => {
    expectCaughtAsWarn(read('../apps/CallApp.tsx'), 'await DB.updateMessageMetadata(bubble.dbId,');
});

it('剧情镜像对照表写入失败只记警告', () => {
    expectCaughtAsWarn(read('../components/date/story/StoryTheaterSession.tsx'), 'await DB.updateMessageMetadata(centralId,');
});
