import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string => readFileSync(
    fileURLToPath(new URL(relative, import.meta.url)),
    'utf8',
).replace(/\r\n?/g, '\n');

const between = (source: string, start: string, end: string): string => {
    const from = source.indexOf(start);
    expect(from, start).toBeGreaterThanOrEqual(0);
    const to = source.indexOf(end, from + start.length);
    expect(to, end).toBeGreaterThan(from);
    return source.slice(from, to);
};

describe('私聊 / 群聊会话归属与连点', () => {
    const chat = read('../apps/Chat.tsx');
    const group = read('../apps/GroupChat.tsx');
    const hook = read('../hooks/useChatAI.ts');

    it('群聊发送在写库之前清空输入框，写库失败把字还回去', () => {
        const send = between(group, 'const handleSendMessage = async', 'const handleImageFile');
        const clear = send.indexOf("setInput(current => current === content ? '' : current)");
        const save = send.indexOf('await DB.saveMessage(newMessage)');
        expect(clear).toBeGreaterThanOrEqual(0);
        expect(save).toBeGreaterThan(clear);
        expect(send.slice(save)).toContain('setInput(current => current || content)');
    });

    it('群聊触发在第一个 await 之前按群同步占位，停止句柄按群存', () => {
        const trigger = between(group, 'const triggerGroupAI = async', '// --- Renderers ---');
        const acquire = trigger.indexOf('acquireChatReply(replyKey)');
        expect(acquire).toBeGreaterThanOrEqual(0);
        expect(trigger.indexOf('await ')).toBeGreaterThan(acquire);
        expect(trigger).toContain('groupRoundAborts.get(group.id)?.abort()');
        expect(group).toContain('const groupReplyKey = (groupId: string) => `group:${groupId}`');
        expect(group).not.toContain('abortRef');
        expect(group).not.toContain('const [isTyping, setIsTyping]');
    });

    it('群聊流式预览（含交接截止 id）和进度文字按群取，不会画到别的群', () => {
        expect(group).toContain('const streamPreview = (activeGroup && streamPreviews[activeGroup.id]) || null;');
        expect(group).toContain("const mcpStatus = (activeGroup && mcpStatuses[activeGroup.id]) || '';");
        expect(group).not.toContain('useState<GroupStreamPreview | null>');
    });

    it('私聊的正在输入和流式预览按角色取，没配 API 不用原生弹窗', () => {
        expect(hook).toContain('const isTyping = useSyncExternalStore(subscribeChatReplies, () => isChatReplyActive(char?.id), () => false);');
        expect(hook).toContain('streamingByChar[char.id]');
        expect(hook).not.toContain('localTyping');
        expect(hook).not.toMatch(/\balert\(/);
    });

    it('私聊工具进度文字（回忆 / 搜索 / 日记 / 小红书）按角色存，只清本轮角色那份', () => {
        for (const name of ['recall', 'search', 'diary', 'xhs']) {
            const Name = name[0].toUpperCase() + name.slice(1);
            expect(hook).toContain(`const ${name}Status = (char?.id && ${name}StatusByChar[char.id]) || '';`);
            expect(hook).toContain(`set${Name}StatusByChar(all => setSessionEntry(all, replyCharId, text || null))`);
            expect(hook).not.toContain(`const [${name}Status, set${Name}Status] = useState`);
        }
    });

    it('私聊消息列表只依赖「有没有预览」，不随预览气泡每次更新重算', () => {
        const memo = between(chat, 'const renderedMessages = useMemo(', 'const segmentByDay');
        expect(memo).toContain('[displayMessages, streamPreviewActive, streamingHandoverIds, selectionMode]');
        expect(memo).not.toMatch(/\[[^\]]*streamingBubbles[^\]]*\]/);
    });

    it('私聊发送写库失败时把输入和引用还回去并提示', () => {
        const send = between(chat, 'const sendText = async', 'const handleSendText = async');
        expect(send).toContain('savedUserMsgId = await DB.saveMessage(msgPayload');
        const recovery = between(send, '} catch (error) {', 'return false;');
        expect(recovery).toContain('setInput(current => current || text)');
        expect(recovery).toContain('setReplyTarget(current => current ?? replyTarget)');
        expect(recovery).toContain("addToast('发送失败，请重试', 'error')");
    });

    it('私聊发送输入框的字在第一个 await 之前同步占位，写库落定就放开', () => {
        // 输入框的字取自闭包，同一任务里连点两下发送都会读到同一段字；占位挡住第二下。
        const send = between(chat, 'const sendText = async', 'const handleSendText = async');
        const firstAwait = send.indexOf('await ');
        const check = send.indexOf('if (fromInput && sendInputLockRef.current) return;');
        const lock = send.indexOf('sendInputLockRef.current = true');
        expect(check).toBeGreaterThanOrEqual(0);
        expect(lock).toBeGreaterThan(check);
        expect(firstAwait).toBeGreaterThan(lock);
        // 放开放在写库的 finally 里：失败还回输入后能重发，也不拖到后面抓链接卡片的网络请求
        const save = send.indexOf('savedUserMsgId = await DB.saveMessage(msgPayload');
        const release = between(send, '} finally {', '}');
        expect(send.indexOf('} finally {')).toBeGreaterThan(save);
        expect(release).toContain('if (fromInput) sendInputLockRef.current = false;');
        expect(send.indexOf('sendInputLockRef.current = false')).toBeLessThan(send.indexOf("decideLinkCard('xhsCards')"));
    });

    it('私聊「开始归档」在第一个 await 之前同步占位', () => {
        const archive = between(chat, 'const handleFullArchive = async', 'const runFullArchive = async');
        const lock = archive.indexOf('fullArchiveLockRef.current = true');
        expect(lock).toBeGreaterThanOrEqual(0);
        expect(archive.indexOf('if (fullArchiveLockRef.current) return;')).toBeGreaterThanOrEqual(0);
        expect(archive.indexOf('await ')).toBeGreaterThan(lock);
    });
});
