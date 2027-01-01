// 自定义 App 的快捷方式在群聊里走完整条链：提示词 → 只在上屏的话上落卡片 → 不漏标签 → 渲染 → 进上下文。设计见 docs/group-chat.md「应用快捷方式」。
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message } from '../../types';
import AppShortcutCard from '../../components/chat/AppShortcutCard';
import MessageItem from '../../components/chat/MessageItem';
import { renderGroupMessageBody } from '../../components/chat/GroupMessageBody';
import * as installed from '../customApps/installed';
import { CUSTOM_APP_STATUS_DATA_KEY, customAppShortcutLaunch, loadCustomAppChatPrompt } from '../customApps/shortcuts';
import type { InstalledCustomApp } from '../customApps/types';
import { DB } from '../db';
import { saveMcpServers } from '../mcpClient';
import { buildGroupShortcutPrompt, describeShortcutTags, stripShortcutsInPrivate } from './appShortcuts';
import { dispatchMemberActions, type DispatchContext } from './dispatch';
import { completeGroupChatWithMcp } from './mcp';
import {
    applyCallbackOps, assembleTimeline, buildCallbackView, buildOrchestratorRerollPrompt, buildOrchestratorSystemPrompt, buildOrchestratorTail,
    fallbackTimeline, lineMakesBubble, lineMakesText, mapCallbackOps, parseCallbackOps, parseMemberDraft, splitDraftLines, timelineToActions, withoutPrivate,
    type MemberDraft, type TimelineLine,
} from './orchestrate';
import { parseDirectorActions, readRoundRobinReply } from './parse';
import { buildGroupHistoryBlock } from './prompts';
import { buildGroupRerollPrompt, buildGroupVolatileTail } from './requestPipeline';
import { directorPreviewBubbles } from './streamPreview';

vi.mock('../../components/chat/AppShortcutCard', async importOriginal => {
    const actual = await importOriginal<typeof import('../../components/chat/AppShortcutCard')>();
    return { default: vi.fn(actual.default as (props: any) => any) };
});

const APP_ID = 'com.example.mood';
const GROUP = 'g-shortcut';
const tag = (mood: string) => `[[APP:${APP_ID}:log-mood|mood=${mood}]]`;
const contextText = (mood: string) => `[发起了应用「心情日记」的快捷方式「记录心情」，心情：${mood}]`;
const shortcut = (id: string, label: string, scenes: string[]) => ({ id, label, description: '提到心情时记一条', scenes, params: [{ name: 'mood', label: '心情' }] });
const app: InstalledCustomApp = {
    id: APP_ID, code: '', icon: '', source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false,
    manifest: {
        id: APP_ID, name: '心情日记', version: '1', author: '小明', description: '', api: 4, permissions: ['characters', 'status'], modelPurposes: [],
        shortcuts: [shortcut('log-mood', '记录心情', ['group.groupChat']), shortcut('private-only', '仅私聊', ['chat.private'])],
    } as unknown as InstalledCustomApp['manifest'],
    grants: { characters: ['a'], shortcutCharacters: ['a'], shortcutGroups: [GROUP] },
};
const members = [{ id: 'a', name: '阿一' }, { id: 'b', name: '小白' }] as CharacterProfile[];
const npcs = [{ id: 'npc_x', name: '阿杰' }];
const nameOf = (id: string) => [...members, ...npcs].find(item => item.id === id)!.name;

const ctx: DispatchContext = {
    groupId: GROUP, memberIds: ['a', 'b'], npcs, characters: members, emojis: [], categories: [],
    refresh: async () => {}, addToast: () => {}, userName: '小明', instant: true,
};
const saved = async () => (await DB.getGroupMessages(GROUP)).map(m => `${m.charId}:${m.type === 'text' ? m.content : `${m.type}(${m.metadata?.appShortcut?.args.mood ?? ''})`}`);

const draft = (charId: string, letter: string, content: string, psyche = ''): MemberDraft =>
    parseMemberDraft({ charId, name: nameOf(charId), letter }, { ...readRoundRobinReply({ content }, nameOf(charId), false), psyche });
/** 和 GroupChat 播放那一步同样的派发：逐条、整轮共用一个 seenShortcuts。 */
const play = async (timeline: TimelineLine[], drafts: MemberDraft[], signal?: AbortSignal) => {
    const seenShortcuts = new Set<string>();
    for (const action of timelineToActions(timeline, drafts)) {
        if (signal?.aborted) break;
        await dispatchMemberActions([action], { ...ctx, signal, seenShortcuts });
    }
};

beforeAll(async () => {
    await DB.saveCustomApp(app);
    await DB.putCustomAppData({ appId: APP_ID, key: CUSTOM_APP_STATUS_DATA_KEY, value: JSON.stringify({ all: '通用状态', characters: { a: '专属状态' } }), size: 1, updatedAt: 1 });
    await installed.loadInstalledCustomApps();
});
beforeEach(async () => { await DB.deleteMessages((await DB.getGroupMessages(GROUP)).map(m => m.id)); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('提示词', () => {
    it('群里只列支持群聊的快捷方式、只带通用状态；没打开的群什么都不带', async () => {
        const { shortcuts, status } = await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: GROUP });
        expect(shortcuts).toContain(tag('值'));
        expect(shortcuts).not.toContain('private-only');
        expect(status).toContain('通用状态');
        expect(status).not.toContain('专属状态');
        const off = await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: 'other' });
        expect([buildGroupShortcutPrompt(off.shortcuts, 'member'), off.status]).toEqual(['', '']);
        expect(buildGroupShortcutPrompt(shortcuts, 'director')).toContain('谁的 content');

        const tail = buildGroupVolatileTail('', ['#### 「阿一」此刻'], status);
        expect(tail).toContain('通用状态');
        expect(buildGroupVolatileTail('', ['x'])).toBe(buildGroupVolatileTail('', ['x'], ''));
        const orchestrator = { groupName: '群', userName: '小明', members: [], emojiContextStr: '无', npcs: [] };
        expect(buildOrchestratorSystemPrompt({ ...orchestrator, shortcutPrompt: buildGroupShortcutPrompt(shortcuts, 'orchestrator') })).toContain('你只能替群友发起');
        expect(buildOrchestratorTail({ groupGap: '', memberStates: [], drafts: [], appStatus: status })).toContain('通用状态');
    });

    // 并行草稿彼此看不到，不先等的话每个人都替用户发起一遍，参数差一个字就去不掉重
    it('写草稿的成员没被点名就先等，写法和群聊的等待标记一致；一次演全员和编排的说明里没有', async () => {
        const { shortcuts } = await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: GROUP });
        const member = buildGroupShortcutPrompt(shortcuts, 'member');
        expect(member).toContain('彼此看不到');
        expect(member).toContain('用户没有点名找你时，先不要写标签');
        expect(parseMemberDraft({ charId: 'a', name: '阿一', letter: 'A' }, { skipped: false, content: member.match(/\[\[WAIT[^\]]*\]\]/)![0] })).toMatchObject({ kind: 'wait' });
        for (const request of ['director', 'orchestrator'] as const) expect(buildGroupShortcutPrompt(shortcuts, request)).not.toMatch(/WAIT|彼此看不到/);
    });

    // 组件里的接线没有能直接跑的入口，按源码钉住，做法同 messageRender.test.ts
    it('GroupChat 两种回复方式都接上：清单进系统提示、状态进尾段，编排只在有群友时带，派发共用去重', () => {
        const source = readFileSync(path.resolve(__dirname, '../../apps/GroupChat.tsx'), 'utf8');
        const [director, roundRobin] = source.slice(source.indexOf('const triggerDirector =')).split('const triggerRoundRobin =');
        expect(director).toMatch(/const prompt = `[^\n]*buildGroupShortcutPrompt\(appPrompt\.shortcuts, 'director'\)/);
        expect(director).toContain('buildGroupVolatileTail(groupGap, memberSections, appPrompt.status)');
        expect(roundRobin).toMatch(/const systemPrompt = `[^\n]*buildGroupShortcutPrompt\(appPrompt\.shortcuts, 'member'\)/);
        expect(roundRobin).toContain('buildGroupVolatileTail(groupGap, [memberBlock.volatile], appPrompt.status)');
        expect(roundRobin).toContain("shortcutPrompt: npcs.length ? buildGroupShortcutPrompt(appPrompt.shortcuts, 'orchestrator') : ''");
        expect(roundRobin).toContain("appStatus: npcs.length ? appPrompt.status : ''");
        // 停止后直接返回，走不到派发；派发全在播放那一步
        expect(roundRobin.match(/dispatchMemberActions\(/g)).toHaveLength(1);
        expect(roundRobin.indexOf('if (abort.signal.aborted) return null;\n\n            // 4) 按序播放')).toBeGreaterThan(0);
        expect(roundRobin.indexOf('const seenShortcuts = new Set')).toBeLessThan(roundRobin.indexOf('for (const action of timelineToActions('));
    });
});

describe('导演模式落卡片', () => {
    it('卡片算那一条的发言者，排在这条的气泡前面；同一次发起只落一张；群友也能发起', async () => {
        const raw = JSON.stringify([
            { charId: 'a', content: `记下了\n${tag('开心')}\n晚点看` },
            { charId: 'b', content: tag('开心') },
            { charId: 'b', content: tag('困') },
            { charId: 'npc_x', content: `我也来\n${tag('饿')}` },
        ]);
        await dispatchMemberActions(parseDirectorActions(raw, members), ctx);
        expect(await saved()).toEqual(['a:app_shortcut_card(开心)', 'a:记下了', 'a:晚点看', 'b:app_shortcut_card(困)', 'npc_x:app_shortcut_card(饿)', 'npc_x:我也来']);
        const [first] = await DB.getGroupMessages(GROUP);
        expect(first).toMatchObject({ role: 'assistant', groupId: GROUP, content: contextText('开心'), metadata: { appShortcut: { appId: APP_ID, shortcutId: 'log-mood' } } });
    });

    it('核对不通过、写坏的、照抄历史写出的占位：都不落卡片，也不留空气泡', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        for (const content of [`[[APP:${APP_ID}:private-only|mood=x]]`, `[[APP:${APP_ID}|mood=x]]`, `[[APP:${APP_ID}:log-mood|mood=x`, contextText('开心')]) {
            await dispatchMemberActions([{ charId: 'a', content }], ctx);
        }
        await dispatchMemberActions([{ charId: 'a', content: tag('开心') }], { ...ctx, groupId: 'other' });
        expect(await saved()).toEqual([]);
        expect(await DB.getGroupMessages('other')).toEqual([]);
    });

    it('悄悄话里的标签不算在群里发起，悄悄话也不漏进群里', async () => {
        await DB.clearMessages('a');
        await dispatchMemberActions([{ charId: 'a', content: `[[PRIVATE: 看这个 ${tag('开心')} 别告诉他们]]大家好` }, { charId: 'a', content: `[[PRIVATE: 忘了收口 ${tag('困')}` }], ctx);
        expect(await saved()).toEqual(['a:大家好']);
        expect((await DB.getRecentMessagesByCharId('a', 10)).map(m => m.content)).toEqual(['看这个  别告诉他们', '忘了收口']);
        // 写在悄悄话外面的照常算
        expect(stripShortcutsInPrivate(`[[PRIVATE: 悄悄]]\n${tag('开心')}`)).toBe(`[[PRIVATE: 悄悄]]\n${tag('开心')}`);
    });
});

describe('悄悄话里写坏的标签：不落卡片，悄悄话不漏进群里', () => {
    const head = `[[APP:${APP_ID}:log-mood|mood=`;
    it.each([
        ['值里夹了 ]', `[[PRIVATE: 悄悄告诉你 ${head}a]b]] 我喜欢你]]大家好`],
        ['只收了一半', `[[PRIVATE: 悄悄告诉你 ${head}a]\n我喜欢你]]大家好`],
        ['没收口', `[[PRIVATE: 悄悄告诉你 ${head}a\n我喜欢你]]大家好`],
        ['没收口，后面又写了一个对的', `[[PRIVATE: 悄悄告诉你 ${head}a ${tag('困')} 我喜欢你]]大家好`],
        ['值里套了别的标签', `[[PRIVATE: 悄悄告诉你 ${head}[[SEND_EMOJI: 笑]]]] 我喜欢你]]大家好`],
        ['标识写坏', `[[PRIVATE: 悄悄告诉你 [[APP:坏的]] 我喜欢你]]大家好`],
        ['和悄悄话共用一个收口', `[[PRIVATE: 悄悄告诉你 ${head}a 我喜欢你]]大家好`],
        ['值里的单个 ] 之后只剩悄悄话的收口', `[[PRIVATE: 悄悄告诉你 ${head}a] 我喜欢你]]大家好`],
        ['值里套了标签，和悄悄话共用一个收口', `[[PRIVATE: 悄悄告诉你 ${head}[[笑]] 我喜欢你]]大家好`],
    ])('%s', async (_name, content) => {
        await DB.clearMessages('a');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await dispatchMemberActions([{ charId: 'a', content }], ctx);
        expect(await saved()).toEqual(['a:大家好']);
        const [whisper, ...rest] = (await DB.getRecentMessagesByCharId('a', 10)).map(m => m.content);
        expect(rest).toEqual([]);
        expect(whisper).toMatch(/^悄悄告诉你/);
        expect(whisper).not.toMatch(/APP:|\]\]/);
        // 轮询的草稿和流式预览走同一道
        expect(draft('a', 'A', content).lines.map(withoutPrivate)).toEqual(['大家好']);
        expect(directorPreviewBubbles(JSON.stringify([{ charId: 'a', content }]), ['a']).map(bubble => bubble.text)).toEqual(['大家好']);
    });

    it('悄悄话里先有别的标签时，后面的快捷方式标签同样不落卡片', async () => {
        await dispatchMemberActions([{ charId: 'a', content: `[[PRIVATE: 看 [[SEND_EMOJI: 笑]] 悄悄 ${tag('开心')} 完]]大家好` }], ctx);
        expect((await saved()).join()).not.toContain('app_shortcut_card');
    });

    it('大量没收口的开头不会拖慢', () => {
        const started = performance.now();
        for (const unit of ['[[PRIVATE: ', '[[PRIVATE: [[APP:', '[[APP:a]', '[[PRIVATE: [[a]] [[APP:b]] ']) stripShortcutsInPrivate(`[[PRIVATE: ${unit.repeat(5_000)}[[APP:`);
        expect(performance.now() - started).toBeLessThan(1_000);
    });
});

describe('轮询模式只在上屏的话上生效', () => {
    it('草稿、编排阶段不落；播放时落，算写这句话的人；整轮同一次发起只落一张', async () => {
        const save = vi.spyOn(DB, 'saveMessage');
        const drafts = [draft('a', 'A', `记下了\n${tag('开心')}`), draft('b', 'B', `我也要\n${tag('开心')}\n${tag('困')}`)];
        const { timeline } = assembleTimeline(drafts, { timeline: [{ ref: 'B1' }, { ref: 'A1' }, { npc: 'npc_x', content: `哈哈\n${tag('饿')}` }], callbacks: [] }, npcs);
        expect(save).not.toHaveBeenCalled();
        await play(timeline, drafts);
        expect(await saved()).toEqual(['b:我也要', 'a:记下了', 'npc_x:app_shortcut_card(饿)', 'npc_x:哈哈', 'a:app_shortcut_card(开心)', 'b:app_shortcut_card(困)']);
    });

    it('[[SKIP]] 和 [[WAIT]] 的草稿里的标签不生效', async () => {
        const drafts = [draft('a', 'A', `[[WAIT: 先看看]]\n${tag('开心')}`), draft('b', 'B', '[[SKIP]]')];
        await play(fallbackTimeline(drafts), drafts);
        expect(await saved()).toEqual([]);
    });

    it('点名的改、删、插、挪之后以最终时间线为准', async () => {
        const drafts = [draft('a', 'A', `第一句\n${tag('旧的')}\n${tag('删掉')}\n${tag('挪走')}`), draft('b', 'B', 'B的话')];
        const timeline = fallbackTimeline(drafts);
        const view = buildCallbackView(timeline, 'a', nameOf);
        const ops = parseCallbackOps(`[[EDIT 2]] ${tag('改过')}\n[[DELETE 3]]\n[[MOVE 4 0]]\n[[INSERT 5]] 补一句\n${tag('补的')}`, view.indexMap.length);
        await play(applyCallbackOps(timeline, 'a', mapCallbackOps(ops as any, view.indexMap, timeline.length)), drafts);
        expect(await saved()).toEqual(['a:app_shortcut_card(挪走)', 'a:第一句', 'a:app_shortcut_card(改过)', 'b:B的话', 'a:app_shortcut_card(补的)', 'a:补一句']);
    });

    it('只有写坏标签的那条不占编号、不给编排看，播放时照样记日志；整份都是就算没参与', async () => {
        const broken = tag('困').slice(0, -2);
        const mixed = draft('a', 'A', `第一句\n${broken}\n第二句`);
        expect(mixed.lines).toEqual(['第一句', '第二句']);
        expect(buildOrchestratorTail({ groupGap: '', memberStates: [], drafts: [mixed] })).toContain('A1: 第一句\n  A2: 第二句');
        expect(draft('b', 'B', broken)).toMatchObject({ kind: 'skip', lines: [] });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await play(fallbackTimeline([mixed]), [mixed]);
        expect(await saved()).toEqual(['a:第一句', 'a:第二句']);
        expect(JSON.stringify(warn.mock.calls)).toContain('1 个写坏的快捷方式标签');
    });

    it('播放中途停止：后面没发出的不落卡片', async () => {
        const drafts = [draft('a', 'A', `第一句\n${tag('开心')}`)];
        const abort = new AbortController();
        const save = DB.saveMessage.bind(DB);
        vi.spyOn(DB, 'saveMessage').mockImplementation(async message => { const id = await save(message); abort.abort(); return id; });
        await play(fallbackTimeline(drafts), drafts, abort.signal);
        expect(await saved()).toEqual(['a:第一句']);
        abort.abort();
        await dispatchMemberActions([{ charId: 'a', content: tag('困') }], { ...ctx, signal: abort.signal });
        expect(await saved()).toEqual(['a:第一句']);
    });

    it('没收口的标签自成一条、不粘住后面几行；只有标签的那条不挂心象和截断标记', () => {
        expect(splitDraftLines(`前\n${tag('困').slice(0, -2)}\n后\n再后`)).toEqual(['前', tag('困').slice(0, -2), '后', '再后']);
        expect([lineMakesBubble(tag('开心')), lineMakesText(tag('开心')), lineMakesBubble(`好\n${tag('开心')}`)]).toEqual([false, false, true]);
        const own = draft('a', 'A', `${tag('开心')}\n说一句`, '心里话');
        expect(timelineToActions(fallbackTimeline([own]), [own]).map(action => action.psyche)).toEqual([undefined, '心里话']);
    });
});

describe('标签不露出原样', () => {
    it('流式预览', () => {
        const raw = JSON.stringify([{ charId: 'a', content: `好呀\n${tag('开心')}\n${tag('没收口').slice(0, -2)}\n走吧\n[[PRIVATE: 看 ${tag('x')} 悄悄]]` }]);
        expect(directorPreviewBubbles(raw, ['a']).map(bubble => bubble.text)).toEqual(['好呀', '走吧']);
        expect(directorPreviewBubbles(raw.slice(0, raw.indexOf('没收口')), ['a'])).toEqual([]);
    });

    it('编排看到的草稿、别人的点名视图换成一句说明；本人那条留着标签，改写时不会丢', () => {
        const drafts = [draft('a', 'A', `好呀 ${tag('开心')}\n${tag('困')}\n[[PRIVATE: 看 ${tag('x')} 悄悄]]`)];
        const tail = buildOrchestratorTail({ groupGap: '', memberStates: [], drafts });
        const others = buildCallbackView(fallbackTimeline(drafts), 'b', nameOf).text;
        for (const text of [tail, others]) {
            expect(text).not.toMatch(/APP:|mood|悄悄/);
            expect(text.match(/发起应用快捷方式/g)).toHaveLength(2);
        }
        expect(buildCallbackView(fallbackTimeline(drafts), 'a', nameOf).text).toContain(tag('困'));
        expect(describeShortcutTags('没有标签')).toBe('没有标签');
    });

    it('群历史、重新生成的旧稿写成占位文字，和发言者对上', () => {
        const row = { id: 1, charId: 'npc_x', groupId: GROUP, role: 'assistant', type: 'app_shortcut_card', content: contextText('开心'), metadata: {}, timestamp: 1 } as Message;
        expect(buildGroupHistoryBlock([row], members, [], '小明', 3, { npcs, hideTimestamps: true }).messages).toEqual([{ role: 'assistant', content: `阿杰: ${contextText('开心')}` }]);
        const speaker = (m: Message) => nameOf(m.charId);
        for (const prompt of [buildOrchestratorRerollPrompt([row], speaker), buildGroupRerollPrompt([row], { mode: 'director', nameOf: speaker })]) {
            expect(prompt).toContain(`阿杰：${contextText('开心')}`);
            expect(prompt).not.toContain('app_shortcut_card');
        }
    });
});

describe('MCP 工具循环', () => {
    it('工具轮的中间文字里的标签不进最终回复，不落卡片', async () => {
        vi.spyOn(console, 'info').mockImplementation(() => {});
        saveMcpServers([{ id: 's', name: 's', url: 'https://mcp.example.com', enabled: true, charIds: [GROUP], updatedAt: 1, tools: [{ name: 'roll_dice', description: '', inputSchema: { type: 'object' } }] } as any]);
        const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
        let round = 0;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const body = JSON.parse(String(init?.body || '{}'));
            if (!String(input).includes('/chat/completions')) return json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '4' }] } });
            round += 1;
            return json({ choices: [{ message: round === 1
                ? { content: `先记一下\n${tag('中间')}`, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'roll_dice', arguments: '{}' } }] }
                : { content: `掷出了 4\n${tag('最终')}` } }] });
        });
        const data = await completeGroupChatWithMcp({ url: 'https://api.example.com/chat/completions', headers: {}, body: { model: 'm', messages: [] }, groupId: GROUP, userName: '小明', meta: { appId: 'groupchat', appName: '群聊', purpose: '群聊成员发言' } });
        expect(round).toBe(2);
        const drafts = [draft('a', 'A', data.choices[0].message.content)];
        await play(fallbackTimeline(drafts), drafts);
        expect(await saved()).toEqual(['a:掷出了 4', 'a:app_shortcut_card(最终)']);
    });
});

describe('渲染与打开', () => {
    const DATA = { appId: APP_ID, shortcutId: 'log-mood', args: { mood: '开心' }, appName: '心情日记', shortcutLabel: '记录心情' };
    const render = (charId: string, selectionMode = false) => renderToStaticMarkup(React.createElement(MessageItem, {
        msg: { id: 1, charId, groupId: GROUP, role: 'assistant', type: 'app_shortcut_card', content: contextText('开心'), metadata: { appShortcut: DATA }, timestamp: 1 } as Message,
        isFirstInGroup: true, isLastInGroup: true, activeTheme: { id: 't', name: 'T', user: {}, ai: {} } as any,
        charAvatar: `https://example.com/${charId}.png`, charName: nameOf(charId), senderName: nameOf(charId), userAvatar: '',
        onLongPress: vi.fn(), onReply: vi.fn(), selectionMode, isSelected: false, onToggleSelect: vi.fn(),
        renderCustomBody: (m: Message, extra: { selectionMode: boolean }) => renderGroupMessageBody(m, { ...extra, nameOf, onOpenPacket: vi.fn() }),
    }));

    it.each(['b', 'npc_x'])('经群聊插槽画出卡片，头像和名字是发起的 %s，场合是群聊', charId => {
        const markup = render(charId, true);
        for (const text of ['记录心情', '心情日记', '开心', `>${nameOf(charId)}<`, `${charId}.png`]) expect(markup).toContain(text);
        expect(markup.slice(markup.indexOf('<button'), markup.indexOf('</button>'))).toContain('disabled=""');
        expect(vi.mocked(AppShortcutCard).mock.lastCall![0]).toMatchObject({ scene: 'group.groupChat', initiatorId: charId, initiatorName: nameOf(charId), selectionMode: true });
    });

    it('character 只在发起者是挑给这个 App 的角色时给，没挑过的成员和群友是 null', () => {
        const { apps } = installed.getInstalledCustomAppsSnapshot();
        const launch = (id: string) => customAppShortcutLaunch(DATA, apps, 'group.groupChat', { id, name: nameOf(id) }, 1);
        expect(launch('a')).toMatchObject({ source: 'shortcut', scene: 'group.groupChat', args: { mood: '开心' }, character: 'a' });
        for (const id of ['b', 'npc_x']) expect(launch(id)).toMatchObject({ character: null, initiatorName: nameOf(id) });
    });
});
