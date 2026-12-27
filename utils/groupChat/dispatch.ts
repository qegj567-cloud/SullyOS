// 群聊动作派发 —— 从 GroupChat.tsx triggerDirector 抽出的执行层（PRIVATE 侧信道、
// 表情包、气泡分段、打字延迟），导演模式与轮询模式共用。
import { DB } from '../db';
import { CharacterProfile, EmojiCategory, Message, Toast } from '../../types';
import { DirectorAction } from './parse';
import {
    GroupPacketMeta,
    PacketReceiptMeta,
    PacketCommand,
    ClaimResult,
    claimPacket,
    effectivePacketStatus,
    extractPacketCommands,
    makePacketMeta,
} from './redpacket';
import { normalizeAssistantEmojiFormatting } from '../assistantActionFormat';
import { extractHtmlBlocks } from '../htmlPrompt';
import { resolveEmojiForSend } from '../applyAssistantPostProcessing';
import { ChatParser } from '../chatParser';
import { bilingualBubbleContent, hasVisibleBubbleText, normalizeTranslationTags, normalizeVoiceTags } from '../sanitize';
import { parseCustomAppShortcutTags, saveCustomAppShortcutCards, stripCustomAppShortcutText } from '../customApps/shortcuts';
import { stripShortcutsInPrivate } from './appShortcuts';
import type { GroupRoundLanding } from './reroll';
import { replacedInGroupRound } from './roundRegistry';

interface EmojiItem { name: string; url: string; categoryId?: string }

export interface DispatchContext {
    groupId: string;
    /** 群成员 id 列表——charId 不在其中（也不是 npcs 里的群友）的动作直接丢弃 */
    memberIds: string[];
    /** 在场群友：可以发言、发表情、引用；悄悄话和红包标记剥掉不执行（群友没有私聊，也不碰红包）。 */
    npcs?: ReadonlyArray<{ id: string; name: string }>;
    characters: CharacterProfile[];
    emojis: EmojiItem[];
    categories: EmojiCategory[];
    /** 每条气泡落库后刷新 UI（GroupChat 的 refreshMessages） */
    refresh: () => Promise<unknown>;
    addToast: (message: string, type?: Toast['type']) => void;
    /** 中途取消：每次延迟/落库前检查，aborted 后提前返回 */
    signal?: AbortSignal;
    /** [[QUOTE: 原话片段]] 解析：按片段找被引用消息，找不到返回 undefined（标记静默剥除） */
    resolveQuote?: (snippet: string) => { id: number; content: string; name: string } | undefined;
    /** 用户显示名——红包目标解析（direct:用户名）与回执命名用 */
    userName: string;
    /** 群 HTML 模块模式开启时解析 [html] 块为 html_card 消息 */
    htmlMode?: boolean;
    /**
     * 这批动作来自的那次模型输出有正文、却因达到输出上限被截断：派发完在最后一条群聊正文气泡的
     * metadata 上记 `outputLimitTruncated: true`（口径同私聊，见 utils/outputLimit.ts）。中途取消的不标。
     */
    outputLimitTruncated?: boolean;
    /** 流式预览已经把这些发言显示过：跳过打字延迟一次落库，免得预览收走后再一条条慢慢弹（同私聊 instantRender）。 */
    instant?: boolean;
    /** 这一轮已经落过的应用快捷方式。轮询模式逐条派发，整轮传同一个，同一次发起只落一张卡片。 */
    seenShortcuts?: Set<string>;
    /** 这一轮落库的消息都记在这里，重新生成中途停止时按它撤掉半截。 */
    landing?: GroupRoundLanding;
}

const saveLanded = async (ctx: DispatchContext, message: Parameters<typeof DB.saveMessage>[0]): Promise<number> => {
    const id = await DB.saveMessage(message);
    ctx.landing?.[message.groupId ? 'groupIds' : 'privateIds'].push(id);
    return id;
};

/**
 * 逐条执行成员动作：解析 [[PRIVATE:]] 进私聊频道、[[SEND_EMOJI:]] 发表情、
 * 剩余文本按换行分气泡带打字延迟落库。逻辑逐字搬自 triggerDirector，
 * 仅把 `setMessages(await DB.getGroupMessages(...))` 换成 ctx.refresh()、加 signal 检查。
 */
export async function dispatchMemberActions(actions: DirectorAction[], ctx: DispatchContext): Promise<void> {
    const { groupId, memberIds, characters, emojis, categories, refresh, addToast, signal, resolveQuote } = ctx;
    let lastTextId: number | undefined;
    const seenShortcuts = ctx.seenShortcuts ?? new Set<string>();
    // 点停止时不等打字延迟走完：重新生成要靠这一轮收尾才把旧回复显示回来
    const wait = (ms: number) => ctx.instant ? Promise.resolve() : new Promise<void>(resolve => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    // 心象挂在该成员本轮第一条落进群里的文字、表情或卡片上（与私聊同一字段 metadata.thinkingChain）。
    // 成员的第一个动作可能只有悄悄话或红包，所以按成员记着，遇到第一条群气泡再挂。
    const pendingPsyche = new Map<string, string>();
    for (const action of actions) {
        if (action.psyche && !pendingPsyche.has(action.charId)) pendingPsyche.set(action.charId, action.psyche);
    }
    const takePsyche = (charId: string): { thinkingChain: string } | undefined => {
        const psyche = pendingPsyche.get(charId);
        if (!psyche) return undefined;
        pendingPsyche.delete(charId);
        return { thinkingChain: psyche };
    };

    for (const action of actions) {
        if (signal?.aborted) return;
        const npc = ctx.npcs?.find(item => item.id === action.charId);
        const targetId = npc?.id ?? memberIds.find(id => id === action.charId);
        if (!targetId) continue;
        const charName = npc?.name || characters.find(c => c.id === targetId)?.name || '成员';

        // 0. Check for Private Message Command (Regex updated for robustness)
        let publicContent = stripShortcutsInPrivate(action.content);
        const privateMatches: RegExpExecArray[] = [];
        // Handle multiple private messages in one block or mixed content
        const privateRegex = /\[\[PRIVATE\s*[:：]\s*([\s\S]*?)\]\]/g;
        let match;
        while ((match = privateRegex.exec(publicContent)) !== null) {
            privateMatches.push(match);
        }

        if (privateMatches.length > 0) {
            for (const m of privateMatches) {
                const privateContent = stripCustomAppShortcutText(m[1]).trim();
                if (privateContent && !npc) {
                    // Save to private chat (no groupId)
                    await saveLanded(ctx, {
                        charId: targetId,
                        role: 'assistant',
                        type: 'text',
                        content: privateContent
                    });
                    addToast(`${charName} 悄悄对你说: ${privateContent.substring(0, 15)}...`, 'info');
                }
                // Strip the private command from the public content
                publicContent = publicContent.replace(m[0], '');
            }
            publicContent = publicContent.trim();

            // If content is empty after stripping (pure private message), skip public rendering
            if (!publicContent) continue;
        }

        // 0.5 [[QUOTE: 原话片段]]：AI 想针对某条具体发言回复。两层容错精神——
        // 匹配不到目标就静默剥除标记，绝不因引用失败丢正文
        // Keep every citation in place until text is split, including standalone tags.
        let quoteReplyTo: ReturnType<NonNullable<DispatchContext['resolveQuote']>>;

        // 0.7 红包命令：[[GRAB_PACKET]] / [[RETURN_PACKET]] / [[SEND_PACKET: …]]。
        // 找不到适用包 / 目标名解析失败 → 静默剥标记保正文
        const packetExtract = extractPacketCommands(publicContent);
        publicContent = packetExtract.text;
        for (const cmd of npc ? [] : packetExtract.commands) {
            if (signal?.aborted) return;
            await executePacketCommand(cmd, targetId, charName, ctx);
        }

        // 0.8 自定义 App 快捷方式：走到这里的都是最终上屏的话。卡片和表情、HTML 卡片一样排在这条的文字气泡前面
        const shortcutTags = parseCustomAppShortcutTags(publicContent);
        await saveCustomAppShortcutCards(shortcutTags, { scene: 'group.groupChat', groupId }, async card => {
            if (signal?.aborted) return;
            await saveLanded(ctx, { ...card, charId: targetId, groupId, role: 'assistant' });
            await refresh();
            await wait(300);
        }, seenShortcuts);
        publicContent = stripCustomAppShortcutText(shortcutTags.text).trim();

        if (!publicContent) continue;

        publicContent = normalizeAssistantEmojiFormatting(publicContent);

        // 1. Check for Emoji Commands (handle multiple emojis)
        // Filter emojis by character visibility to prevent using hidden emoji packs
        const visibleCats = categories.filter(c => {
            if (c.personalOnly) return false;
            if (!c.allowedCharacterIds || c.allowedCharacterIds.length === 0) return true;
            return c.allowedCharacterIds.includes(targetId);
        });
        const charVisibleEmojis = (() => {
            const hiddenCatIds = new Set(categories.filter(c => !visibleCats.some(vc => vc.id === c.id)).map(c => c.id));
            if (hiddenCatIds.size === 0) return emojis;
            return emojis.filter(e => !hiddenCatIds.has(e.categoryId || 'default'));
        })();
        const emojiRegex = /\[\[SEND_EMOJI:\s*(.*?)\]\]/g;
        let emojiMatch;
        while ((emojiMatch = emojiRegex.exec(publicContent)) !== null) {
            if (signal?.aborted) return;
            const emojiName = emojiMatch[1].trim();
            // 和私聊同一套匹配：先精确名，再认「分类: 名」写法（只在可见分类里、候选唯一时接受）
            const foundEmoji = resolveEmojiForSend(emojiName, charVisibleEmojis, visibleCats);
            if (foundEmoji) {
                const psycheMeta = takePsyche(targetId);
                await saveLanded(ctx, {
                    charId: targetId,
                    groupId,
                    role: 'assistant',
                    type: 'emoji',
                    content: foundEmoji.url,
                    ...(psycheMeta ? { metadata: psycheMeta } : {}),
                });
                await refresh();
                await wait(800); // Delay after emoji
            }
        }

        // 1.5 HTML 卡片（群 HTML 模式开启时）：[html]...[/html] 块抽成 html_card 消息，
        // 剩余文本继续走分气泡（字段对齐私聊 applyAssistantPostProcessing 的落库格式）
        let contentForText = publicContent;
        if (ctx.htmlMode && /\[html\]/i.test(contentForText)) {
            const { blocks, cleanedContent } = extractHtmlBlocks(contentForText);
            contentForText = cleanedContent;
            for (const block of blocks) {
                if (signal?.aborted) return;
                await saveLanded(ctx, {
                    charId: targetId,
                    groupId,
                    role: 'assistant',
                    type: 'html_card',
                    content: `[HTML卡片] ${block.textPreview}`,
                    metadata: { htmlSource: block.html, htmlTextPreview: block.textPreview, ...takePsyche(targetId) },
                });
                await refresh();
                await wait(300);
            }
        }

        // 2. Text Splitting (Standard Chat Logic)
        // Remove the emoji tag if it was processed, or just clean up
        const textContent = contentForText.replace(/\[\[SEND_EMOJI:.*?\]\]/g, '').trim();

        if (textContent) {
            // 只认显式换行；行内空格属于正文，不能把混合语言的一句话拆成多条气泡。
            const quotePattern = /\[{1,2}\s*(?:QUOTE|引用)\s*[:：]\s*([^\]]*?)\]{1,2}/gi;
            const chunks: { content: string; snippet?: string }[] = [];
            let offset = 0;
            const addText = (text: string) => {
                for (const content of splitGroupTextChunks(text)) chunks.push({ content });
            };
            for (const match of textContent.matchAll(quotePattern)) {
                addText(textContent.slice(offset, match.index));
                chunks.push({ content: '', snippet: match[1].trim() });
                offset = match.index! + match[0].length;
            }
            addText(textContent.slice(offset));

            for (const rawChunk of chunks) {
                if (rawChunk.snippet !== undefined) {
                    quoteReplyTo = resolveQuote?.(rawChunk.snippet);
                    continue;
                }
                const chunk = rawChunk.content;
                if (!chunk) continue;
                if (signal?.aborted) return;
                // Typing delay
                await wait(Math.max(500, chunk.length * 50 + Math.random() * 200));
                if (signal?.aborted) return;

                const psycheMeta = takePsyche(targetId);
                lastTextId = await saveLanded(ctx, {
                    charId: targetId,
                    groupId,
                    role: 'assistant',
                    type: 'text',
                    content: chunk,
                    // 引用只挂第一条文字气泡
                    ...(quoteReplyTo ? { replyTo: quoteReplyTo } : {}),
                    ...(psycheMeta ? { metadata: psycheMeta } : {}),
                });
                quoteReplyTo = undefined;
                await refresh();
            }
        }
    }

    if (ctx.outputLimitTruncated && lastTextId !== undefined && !signal?.aborted) {
        // 标记写不进去只是少一行小字，发言已经存好了，不能让整轮报失败
        await DB.updateMessageMetadata(lastTextId, previous => ({ ...(previous || {}), outputLimitTruncated: true }))
            .catch(error => console.warn('[GroupChat] 「被截断」标记写入失败', { messageId: lastTextId, error }));
        await refresh();
    }
}

const TRANSLATION_BLOCK = /<翻译>\s*<原文>([\s\S]*?)<\/原文>\s*<译文>([\s\S]*?)<\/译文>\s*<\/翻译>/g;
const VOICE_MARKUP = /<[语語]音[^>]*>/;

/**
 * 一段成员发言按显式换行拆成气泡，译文和语音条照私聊（applyAssistantPostProcessing）的形态落：
 * - 写歪的 <翻译> / <语音> 标签先自愈（normalizeTranslationTags / normalizeVoiceTags），配不成对的剥掉标签留正文；
 * - 每个 <翻译><原文>A</原文><译文>B</译文></翻译> 是一条 `A\n%%BILINGUAL%%\nB`，两侧各自 sanitize；
 * - <语音>…</语音>(<字幕>…</字幕>) 整块是一个气泡（chunkText 的原子块保护），并照私聊 sanitize；
 * - 其余行原样一行一个气泡，不 sanitize（粗体等交给 MessageItem 显示时处理）；画出来没有字的行不要。
 */
export function splitGroupTextChunks(text: string): string[] {
    const normalized = normalizeTranslationTags(normalizeVoiceTags(text));
    const chunks: string[] = [];
    const addPlain = (segment: string) => {
        for (const chunk of ChatParser.chunkText(segment)) {
            const content = VOICE_MARKUP.test(chunk) ? ChatParser.sanitize(chunk) : chunk;
            if (hasVisibleBubbleText(content)) chunks.push(content);
        }
    };
    let last = 0;
    for (const match of normalized.matchAll(TRANSLATION_BLOCK)) {
        addPlain(normalized.slice(last, match.index));
        const original = ChatParser.sanitize(match[1].trim());
        const translated = ChatParser.sanitize(match[2].trim());
        const pair = bilingualBubbleContent(original, translated);
        if (pair) chunks.push(pair);
        last = match.index! + match[0].length;
    }
    addPlain(normalized.slice(last));
    return chunks;
}

/** 红包目标名 → claimantId：精确成员名 → 模糊 → 用户；失败 undefined（调用方丢命令保正文） */
function resolvePacketTarget(name: string, ctx: DispatchContext): string | undefined {
    const n = name.trim();
    if (!n) return undefined;
    if (n === ctx.userName || n === '用户') return 'user';
    const members = ctx.characters.filter(c => ctx.memberIds.includes(c.id));
    const exact = members.find(c => c.name === n);
    if (exact) return exact.id;
    const fuzzy = members.find(c => c.name.includes(n) || n.includes(c.name));
    if (fuzzy) return fuzzy.id;
    if (ctx.userName && (ctx.userName.includes(n) || n.includes(ctx.userName))) return 'user';
    return undefined;
}

/**
 * 执行角色的红包命令。
 * - send：发新红包（direct 目标解析失败则丢弃命令）
 * - grab/return：从新到旧找适用包（发给自己的 direct 优先，其次可抢的 lucky），
 *   通过 updateMessageMetadata 事务内重跑 claimPacket 防并发双写，
 *   成功后落回执消息。任何失败都静默返回（正文已在调用方保住）。
 */
async function executePacketCommand(
    cmd: PacketCommand,
    actorId: string,
    actorName: string,
    ctx: DispatchContext,
): Promise<void> {
    const { groupId, characters, userName, refresh } = ctx;
    const nameOf = (id: string) => (id === 'user' ? userName : characters.find(c => c.id === id)?.name || '成员');

    if (cmd.kind === 'send') {
        if (!cmd.send) return;
        let packetTargetId: string | undefined;
        if (cmd.send.packetType === 'direct') {
            packetTargetId = resolvePacketTarget(cmd.send.targetName || '', ctx);
            if (!packetTargetId) return; // 名字解析不出来，不落半成品红包
        }
        const meta = makePacketMeta({
            packetType: cmd.send.packetType,
            totalAmount: cmd.send.totalAmount,
            shares: cmd.send.shares,
            targetId: packetTargetId,
            note: cmd.send.note,
            now: Date.now(),
        });
        await saveLanded(ctx, { charId: actorId, groupId, role: 'assistant', type: 'transfer', content: '[红包]', metadata: meta });
        await refresh();
        return;
    }

    // grab / return
    const msgs = await DB.getGroupMessages(groupId);
    const now = Date.now();
    const replaced = replacedInGroupRound(groupId);
    const packets = msgs.filter(m => !replaced.has(m.id) && m.type === 'transfer' && (m.metadata as GroupPacketMeta | undefined)?.packet);
    const newestFirst = [...packets].reverse();
    // 发给自己的 direct 优先；其次（仅 grab）还没抢过的 lucky
    const directTargeted = newestFirst.find(m => {
        const meta = m.metadata as GroupPacketMeta;
        return meta.packetType === 'direct' && meta.targetId === actorId && effectivePacketStatus(meta, now) === 'pending';
    });
    const luckyOpen = cmd.kind === 'grab'
        ? newestFirst.find(m => {
            const meta = m.metadata as GroupPacketMeta;
            return meta.packetType === 'lucky'
                && effectivePacketStatus(meta, now) === 'pending'
                && !meta.claims.some(c => c.claimantId === actorId);
        })
        : undefined;
    const targetMsg: Message | undefined = directTargeted || luckyOpen;
    if (!targetMsg) return;

    const action = cmd.kind === 'return' ? 'return' : 'claim';
    // `as ClaimResult` 保住联合类型：赋值发生在回调里，TS 流分析追不到，
    // 不 cast 会把 outcome 窄化成 {ok:false} 分支导致下方 .action 报 never
    let outcome = { ok: false, reason: 'not_pending' } as ClaimResult;
    await DB.updateMessageMetadata(targetMsg.id, (prev) => {
        // updater 内重跑状态机：以库内最新 claims 判重，防止与用户点「抢」并发双写
        outcome = claimPacket(prev as GroupPacketMeta, actorId, now, action);
        return outcome.ok ? outcome.meta : prev;
    }).catch(() => { /* 消息被删等——静默 */ });
    if (!outcome.ok) return;

    const senderName = targetMsg.role === 'user' ? userName : nameOf(targetMsg.charId);
    const receipt: PacketReceiptMeta = {
        packetReceipt: outcome.action,
        ref: targetMsg.id,
        amount: outcome.action === 'claimed' ? outcome.amount : undefined,
        claimantName: actorName,
        senderName,
    };
    await saveLanded(ctx, {
        charId: actorId,
        groupId,
        role: 'assistant',
        type: 'transfer',
        content: outcome.action === 'claimed' ? '[领取红包]' : '[退回红包]',
        metadata: receipt,
    });
    await refresh();
}
