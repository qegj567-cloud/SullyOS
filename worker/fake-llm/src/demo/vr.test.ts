import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../../../utils/db';
import { arrangeNotes, collectActorNotes, generateScript, polishScript, runDirector } from '../../../../utils/vrWorld/theater';
import { runVRSession } from '../../../../utils/vrWorld/runSession';
import { ORDINARY_ACTIVITIES, SAR_ACTIVITIES } from '../../../../utils/vrWorld/activityChoices';
import { buildNovelAsync, buildAnnotation } from '../../../../utils/vrWorld/novel';
import { WRITING_PRESETS } from '../../../../utils/vrWorld/presets';
import { FISH_CATALOG, addCatchToState, createFishingMarketState, createListing, ensureActorAccounts, listMarketActors, readFishingMarketState, saveFishingMarketState } from '../../../../utils/vrWorld/fishingMarket';
import { editDino, ensureDinosaurGarden, gardenResidents, setGardenVisits } from '../../../../utils/vrWorld/dinosaurGarden';
import { runMarketNPCSession } from '../../../../utils/vrWorld/marketNPCSession';
import { rewriteCabinetNote } from '../../../../utils/vrWorld/sarCabinetNoteEdit';
import { buildSARCharacterCabinetTurn, parseSARCharacterCabinetOutput } from '../../../../utils/vrWorld/sarCharacterCabinet';
import { SAR_STORY_MODULES, SAR_VARIANT_MODULES, writeSARGachaState } from '../../../../utils/vrWorld/sarGacha';
import {
    buildSARArchiveMarkdown, buildSARCharacterShareText, buildSARIdentityForgeRequest, buildSARLongTermContext, buildSARSimulationTurnPrompt, forgeSARIdentityCard, parseSARSimulationReply, parseSARIdentityProfile, resolveSARWorldlineProfile,
    runSARSimulationTurn, startSARSimulationRun,
} from '../../../../utils/vrWorld/sarSimulation';
import { isSARDeletedReply } from '../../../../utils/vrWorld/sarSimulationEdits';
import { buildFishingTurn, buildMarketTurn, parseFishingReaction, parseMarketPlan } from '../../../../utils/vrWorld/fishingCharacter';
import { commentOnPost, createRequest } from '../../../../utils/vrWorld/fishingMarket';
import { gardenComment } from '../../../../utils/vrWorld/dinosaurGarden';
import { parseGardenVisit, prepareGardenVisit } from '../../../../utils/vrWorld/dinosaurCharacter';
import { parseMarketNPCs, prepareMarketNPCs } from '../../../../utils/vrWorld/marketNPCs';
import {
    buildActorReviewTurn, buildActorsBatchTurn, buildDirectorTurn, buildGuestbookRoomTurn, buildLibraryRoomTurn, buildLLMScriptTurn, buildPolishTurn,
    parseActorReview, parseActorsBatch, parseDirectorOutput, parseGuestbookOutput, parseMusicOutput, parseScriptOutput, parseVROutput, buildMusicRoomTurn,
} from '../../../../utils/vrWorld/prompts';
import { getReadingWindow } from '../../../../utils/vrWorld/novel';
import { askDemo, crisisGuard, CRISIS_INPUTS, DEMO_API, expectClean, expectCrisis, installDemoTransport, materialGuard } from '../../../../test/helpers/demoKit';
import { CRISIS } from './shared';
import { DEMO_MARK } from './types';

vi.mock('../../../../utils/memoryPalace/autoArchive', () => ({ processNewMessagesWithAutoArchive: vi.fn(async () => {}) }));

const vrState = { enabled: true, intervalMinutes: 120 };
let one: any, two: any;
const user = { name: '小明', vrState: { enabled: true } } as any;
let clock = 0;

beforeEach(async () => {
    localStorage.clear();
    // 每条用例换一批角色，聊天记录互不影响
    clock++;
    one = { id: `one${clock}`, name: '阿一', systemPrompt: '话少', vrState, musicProfile: { playlists: [{ songs: [{ id: 1, name: '晚风练习曲', artists: '小明的朋友' }, { id: 2, name: '第二盏路灯', artists: '无名' }] }], reviews: [] } };
    two = { id: `two${clock}`, name: '阿二', systemPrompt: '爱笑', vrState: { ...vrState, currentRoom: 'gym' } };
    for (const novel of await DB.getVRNovels()) await DB.deleteVRNovel(novel.id);
    await DB.clearVRGuestbook();
    vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** 从「角色接入 → 让 ta 现在去逛一次」进来的那条路：提示词、解析、落库、动态卡都是应用自己的。 */
async function visit(forcedRoom: string, forcedSARActivity?: string, char = one) {
    await DB.saveCharacter(char);
    const saveUser = vi.fn();
    const result = await runVRSession({
        char, characters: [one, two], apiConfig: DEMO_API, userProfile: user, groups: [], manual: true,
        updateCharacter: (id: string, patch: any) => { const target = [one, two].find(c => c.id === id); Object.assign(target, typeof patch === 'function' ? patch(target) : patch); },
        updateUserProfile: saveUser, forcedRoom, forcedSARActivity,
    } as any);
    const cards = (await DB.getRecentMessagesByCharId(char.id, 100)).filter(m => m.type === 'vr_card' && !m.metadata?.marketEventId);
    const card = cards[cards.length - 1];
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expectClean(card.content);
    expect(card.content).not.toMatch(/undefined|NaN|\{\w+\}|《》/);
    return { result, card, meta: card.metadata as any, saveUser };
}

describe('自由活动：普通空间', () => {
    it('图书馆：在不同段落留批注，摘的是书里的原句，并接别人的一条批注', async () => {
        installDemoTransport();
        const novel = await buildNovelAsync('河边的灯', Array.from({ length: 9 }, (_, i) => `第${i}天，${'灯塔下面的风很大。守灯的人把门关上了。他说今晚不会有船来。'.repeat(10)}`).join('\n'));
        await DB.saveVRNovel(novel);
        const theirs = buildAnnotation({ novelId: novel.id, segIdx: 1, authorId: two.id, authorName: two.name, content: '这里好安静。' });
        await DB.saveVRAnnotation(theirs);
        const seen = new Set<string>();
        const quoted: string[] = [];
        for (let i = 0; i < 3; i++) {
            one.vrState = { ...one.vrState, novelBookmarks: {} };
            const { card, meta } = await visit('library');
            expect(card.content).toContain('《河边的灯》');
            // 段落内容雷同时，一次来访也不把同一句引两遍
            const quotes = meta.annotationRefs.map((ref: any) => ref.sourceQuote).filter(Boolean);
            expect(new Set(quotes).size).toBe(quotes.length);
            quoted.push(...quotes);
            expect(seen.has(meta.activity)).toBe(false);
            seen.add(meta.activity);
        }
        const mine = (await DB.getVRAnnotations(novel.id)).filter(a => a.authorId === one.id);
        expect(mine).toHaveLength(18);
        expect(new Set(mine.map(a => a.segIdx)).size).toBeGreaterThanOrEqual(5);
        expect(mine.filter(a => a.targetAnnotationId === theirs.id)).toHaveLength(3);
        expect(quoted).toHaveLength(15);
        for (const q of quoted) expect(novel.segments.some(s => s.text.includes(q))).toBe(true);
    });

    it('图书馆：只有一小段的短文也能留批注', async () => {
        installDemoTransport();
        await DB.saveVRNovel(await buildNovelAsync('便条', '嗯。'));
        const { meta } = await visit('library');
        expect(meta.annotationIds.length).toBeGreaterThanOrEqual(3);
    });

    it('听歌房：没歌时点一首自己的；有歌在放时写乐评，点的是另一首', async () => {
        installDemoTransport();
        await DB.saveVRMusicRoom({ id: 'state', queue: [], updatedAt: 1 } as any);
        const first = await visit('music');
        expect(first.card.content).toMatch(/点了《(晚风练习曲|第二盏路灯)/);
        const playing = (await DB.getVRMusicRoom())!.nowPlaying!.song.name;
        const second = await visit('music');
        expect(second.card.content).toContain(`评《${playing}`);
        expect(second.card.content).toContain('点了《');
        expect(second.card.content).not.toContain(`点了《${playing}`);
        expect(one.musicProfile.reviews[0].content.startsWith(DEMO_MARK)).toBe(true);
        expect(second.meta.behavior).not.toBe(first.meta.behavior);
        expect(one.musicProfile.reviews).toHaveLength(1);
        // 没有歌单的角色只听不点
        const bare = await visit('music', undefined, two);
        expect(bare.card.content).not.toContain('点了《');
        expect(bare.meta.behavior).toBeTruthy();
    });

    it('留言簿：连发几条短句，墙上有别人的话时先回一句，不回自己', async () => {
        installDemoTransport();
        const first = await visit('guestbook');
        expect(first.meta.boardPosts).toHaveLength(3);
        const wall = (await DB.getVRGuestbook())!.messages;
        const reply = await visit('guestbook', undefined, two);
        expect(reply.meta.boardPosts).toHaveLength(4);
        expect(reply.meta.boardPosts[0].replyToName).toBe('阿一');
        expect((await DB.getVRGuestbook())!.messages.find(m => m.authorId === two.id)!.replyToId).toBe(wall[wall.length - 1].id);
        const third = await visit('guestbook');
        expect(third.meta.boardPosts[0].replyToName).toBe('阿二');
        expect(third.meta.boardPosts[1].content).not.toBe(first.meta.boardPosts[0].content);
    });

    it('娱乐室：带上在场玩家，独自一人也有得玩，连去三次不重样', async () => {
        installDemoTransport();
        const activities = new Set<string>();
        for (let i = 0; i < 3; i++) {
            const { meta } = await visit('gym');
            expect(meta.behavior).toContain('阿二');
            activities.add(meta.activity);
        }
        expect(activities.size).toBe(3);
        one.vrState = { ...vrState };
        two.vrState = { ...vrState };
        expect((await visit('gym')).meta.behavior).not.toMatch(/阿二|搭档/);
    });

    it('剧院：投稿的剧本有角色、能直接排演，连写三本不重样', async () => {
        installDemoTransport();
        const before = (await DB.getVRScripts()).length;
        for (let i = 0; i < 3; i++) await visit('theater');
        const scripts = (await DB.getVRScripts()).filter(s => s.authorId === one.id);
        expect((await DB.getVRScripts()).length).toBe(before + 3);
        expect(new Set(scripts.map(s => s.title)).size).toBe(3);
        for (const s of scripts) {
            expect(s.roles.length).toBeGreaterThanOrEqual(2);
            expect(s.body.startsWith(DEMO_MARK)).toBe(true);
            await rehearse(s);
        }
    });

    it('iOS 包里能选的每一种玩法都有示例', () => {
        // 邮局不在 iOS 包里（utils/vrWorld/iosPackage.test.ts）
        expect(ORDINARY_ACTIVITIES.map(a => a.id).filter(id => id !== 'postoffice').sort()).toEqual(['guestbook', 'gym', 'library', 'music', 'theater']);
        expect(SAR_ACTIVITIES.map(a => a.id).sort()).toEqual(['cabinet', 'fishing', 'garden', 'market', 'module-shop']);
    });
});

describe('自由活动：SAR 活动室', () => {
    it('抽芯片演绎：三篇完整的剧情和随笔，写出用在谁身上', async () => {
        installDemoTransport();
        const titles = new Set<string>();
        for (let i = 0; i < 3; i++) {
            const { meta } = await visit('sar', 'cabinet');
            const note = meta.sarCabinetNote;
            titles.add(note.title);
            expect(note.story).toContain(note.targetName);
            expect(note.story).toContain(note.variantTitle);
            expect(note.story).toContain(note.storyTitle);
            expect(note.story.startsWith(DEMO_MARK)).toBe(true);
            expect(note.notes.startsWith(DEMO_MARK)).toBe(true);
        }
        expect(titles.size).toBe(3);
    });

    it('抽芯片演绎：每枚芯片都能填进剧情，篇幅合乎要求', () => {
        SAR_VARIANT_MODULES.forEach((variant, i) => {
            const story = SAR_STORY_MODULES[i % SAR_STORY_MODULES.length];
            const { content } = askDemo('自由活动', buildSARCharacterCabinetTurn('阿一', { target: { id: 'c', name: '阿二', kind: 'character' }, variant, story }), { turn: i });
            const out = parseSARCharacterCabinetOutput(content)!;
            expect(JSON.stringify(out)).not.toMatch(/\{\w+\}|undefined|无名芯片|无名坐标/);
            expect(out.story.length).toBeGreaterThan(500);
            expect(out.story.length).toBeLessThan(1100);
            expect(out.notes.length).toBeGreaterThan(250);
            expect(out.notes.length).toBeLessThan(650);
        });
    });

    it('模块商店：买得起就买下，用户允许时当场装载', async () => {
        installDemoTransport();
        const bought = await visit('sar', 'module-shop');
        expect(bought.card.content).toContain('随笔：');
        expect(bought.card.content).toContain('留在自己的仓库里');
        expect(bought.card.content).toContain(bought.meta.sarModuleShop.moduleTitle);
        user.vrState = { enabled: true, allowCharacterModules: true, currentRoom: 'sar' };
        try {
            const used = await visit('sar', 'module-shop');
            expect(used.meta.sarModuleShop.usedOnUser).toBe(true);
            expect(used.card.content).toContain('小明');
            expect(used.saveUser).toHaveBeenCalled();
        } finally { user.vrState = { enabled: true }; }
    });

    it('水域钓鱼：连钓几竿都能结算，第一竿留下并私聊分享', async () => {
        installDemoTransport();
        await visit('sar', 'fishing');
        const trip = readFishingMarketState().fishingTrips![0];
        expect(trip.status).toBe('settled');
        expect(trip.result!.disposition).toBe('keep');
        const texts = (await DB.getRecentMessagesByCharId(one.id, 50)).filter(m => m.type === 'text');
        expect(texts.at(-1)!.content).toContain('钓上来');
        for (let i = 0; i < 5; i++) await visit('sar', 'fishing');
        expect(readFishingMarketState().fishingTrips!.every(t => t.status === 'settled')).toBe(true);
    });

    it('水域钓鱼：保留、放生、卖出三种去向轮着来，橡皮泥模型只收藏', () => {
        const actor = { id: 'a', name: '阿一', kind: 'character' as const };
        const state = ensureActorAccounts(createFishingMarketState(7), [actor]);
        const catchOf = (speciesId: string) => ({ id: 'x', speciesId, ownerId: 'a', ownerName: '阿一', caughtAt: 1, weather: 'clear', weatherLabel: '晴朗', weatherSource: 'simulated', sizeCm: 12, quality: 1 }) as any;
        const ways = (speciesId: string) => [1, 2, 3].map(turn => {
            const caught = catchOf(speciesId);
            const before = { role: 'assistant', content: '报告，我刚从彼方的水域里钓上来一只' };
            const { content } = askDemo('自由活动', [before, { role: 'user', content: buildFishingTurn(actor, caught, addCatchToState(state, caught), '小明') }], { turn });
            const parsed = parseFishingReaction(content)!;
            expect(parsed.reaction).toContain(FISH_CATALOG.find(f => f.id === speciesId)!.name);
            return parsed.disposition;
        });
        expect(ways('glass-minnow').sort()).toEqual(['keep', 'release', 'sell']);
        expect(new Set(ways('triceratops'))).toEqual(new Set(['keep']));
    });

    it('布告板：参与路人事件、卖鱼、回帖、挂单、闲逛，每一种都成交或落板', async () => {
        installDemoTransport();
        saveFishingMarketState(ensureActorAccounts(readFishingMarketState(), listMarketActors(user, [one, two])));
        await runMarketNPCSession(DEMO_API);
        await visit('sar', 'fishing');
        const kinds = new Set<string>();
        for (let i = 0; i < 9; i++) {
            const { card, meta } = await visit('sar', 'market');
            expect(card.content).not.toContain('未成交');
            kinds.add(meta.activity.includes('没有交易') ? 'browse' : meta.activity.match(/艾文|回复|挂出|买下|完成/)?.[0] ?? meta.activity);
        }
        expect(kinds.size).toBeGreaterThanOrEqual(3);
        const { listings, requests } = readFishingMarketState();
        expect([...listings, ...requests].some(p => p.encounterResult?.participantId === one.id && p.encounterResult.reaction)).toBe(true);
    });

    it('恐龙箱庭：续写、挪动、留便签三种动作都能落盘', async () => {
        installDemoTransport();
        const me = { id: 'user', name: '小明', kind: 'user' as const };
        saveFishingMarketState(setGardenVisits(ensureDinosaurGarden(readFishingMarketState(), me), true, me));
        const count = () => readFishingMarketState().dinosaurGarden!.events.filter(e => e.actorId === one.id);
        for (let i = 0; i < 6; i++) expect((await visit('sar', 'garden')).meta.behavior).not.toContain('边那边');
        expect(new Set(count().map(e => e.kind))).toEqual(new Set(['stage', 'move', 'comment']));
        // 固定住的恐龙只留便签
        const s = readFishingMarketState();
        saveFishingMarketState(editDino(s, me, gardenResidents(s)[0].catchId, { fixed: true }));
        await visit('sar', 'garden');
        expect(count().at(-1)!.kind).toBe('comment');
    });
});

it('布告板路人：连着来五轮都能落板，身份跟着人走，接住用户的便笺', async () => {
    installDemoTransport();
    const me = { id: 'user', name: '小明', kind: 'user' as const };
    saveFishingMarketState(createListing(ensureActorAccounts(readFishingMarketState(), [me]), me, null, 3, '谁要一阵风', Date.now(), '一阵风'));
    const names = new Map<string, string>();
    for (let round = 0; round < 5; round++) {
        const { state, applied, skipped, visitors } = await runMarketNPCSession(DEMO_API);
        expect(skipped).toEqual([]);
        expect(applied).toBeGreaterThanOrEqual(visitors.length);
        expectClean(JSON.stringify([state.listings, state.requests]));
        for (const v of visitors) {
            expect(names.get(v.id) ?? v.name).toBe(v.name);
            names.set(v.id, v.name);
        }
        if (round === 0) {
            expect([...state.listings, ...state.requests].filter(p => p.encounter)).toHaveLength(1);
            expect(state.listings.find(l => l.itemLabel === '一阵风')!.comments.length).toBe(1);
        }
    }
    const { listings, requests } = readFishingMarketState();
    const npcPosts = [...listings, ...requests].filter(p => p.npcPersona);
    expect(new Set(npcPosts.map(p => p.itemLabel + ('note' in p ? p.note : (p as any).body))).size).toBe(npcPosts.length);
});

describe('SAR 异格', () => {
    const forgeCard = async (variant = SAR_VARIANT_MODULES[0], story = SAR_STORY_MODULES[0]) => {
        writeSARGachaState({ version: 1, freeDrawDate: {}, collection: { [variant.id]: 1, [story.id]: 1 }, history: [] });
        return forgeSARIdentityCard({ char: one, variant, story, apiConfig: DEMO_API, userProfile: user });
    };

    it('铸造：每枚人格和坐标模块都有自己的素材，二十二项全部填满', () => {
        const worlds = new Set<string>(), titles = new Set<string>(), seals = new Set<string>();
        SAR_VARIANT_MODULES.forEach((variant, i) => {
            const story = SAR_STORY_MODULES[i % SAR_STORY_MODULES.length];
            const { content } = askDemo('SAR 异世界异格铸造', buildSARIdentityForgeRequest({ name: '阿一' }, variant, story));
            expect(content).not.toMatch(/\{\w+\}|undefined|无名坐标/);
            const profile = parseSARIdentityProfile(content)!;
            expect(profile, `${variant.title} × ${story.title}`).not.toBeNull();
            expect(profile.logline.startsWith(DEMO_MARK)).toBe(true);
            worlds.add(profile.worldName!); titles.add(profile.title); seals.add(profile.steelSeal);
        });
        expect(worlds.size).toBe(SAR_STORY_MODULES.length);
        expect(titles.size).toBe(SAR_VARIANT_MODULES.length);
        expect(seals.size).toBe(SAR_VARIANT_MODULES.length);
    });

    it('正式推演：从铸卡一路演满五十轮，每轮都不重样，最后封存', async () => {
        installDemoTransport();
        const card = await forgeCard();
        expect(resolveSARWorldlineProfile(card).retrofitted).toBe(false);
        let run = startSARSimulationRun(card.id);
        const said = ['你好呀', '这是怎么回事？', '我不想去', '抱抱你', '有点累了', '那我们走吧'];
        const scenes: string[] = [];
        for (let i = 0; i < 50; i++) {
            const out = await runSARSimulationTurn({ card, run, char: one, userProfile: user, apiConfig: DEMO_API, userText: said[i % said.length] });
            run = out.run;
            const last = out.messages.at(-1)!;
            expectClean(last.content);
            expect(last.content + last.metadata.sarWorldNarration).not.toMatch(/\{\w+\}|undefined/);
            expect(last.metadata.sarDirectorState.sceneFacts.length).toBeGreaterThan(0);
            // 前面一段是接用户的话，去掉再比；最后一轮没有这一段
            scenes.push(i === 49 ? out.reply : out.reply.split('\n\n').slice(1).join('\n\n'));
        }
        expect(new Set(scenes).size).toBe(50);
        expect(run).toMatchObject({ status: 'archived', interactionsUsed: 50 });
        const state = (await DB.getMessagesByCharId(`sar-simulation:${run.id}`, true)).at(-1)!.metadata.sarDirectorState;
        expect(state.declinedHooks.length).toBeGreaterThan(0);
        expect(state.revealedFacts.length).toBe(1);
    });

    it('正式推演：重新生成换一段，之后也不会撞上；流式照样收得齐', async () => {
        installDemoTransport();
        const card = await forgeCard(SAR_VARIANT_MODULES[3], SAR_STORY_MODULES[11]);
        const run = startSARSimulationRun(card.id);
        const input = { card, char: one, userProfile: user, apiConfig: { ...DEMO_API, stream: true }, userText: '你在看什么？', onDelta: () => {} };
        const first = await runSARSimulationTurn({ ...input, run });
        const again = await runSARSimulationTurn({ ...input, run: first.run, retryReplyId: first.messages.at(-1)!.id });
        expect(again.reply).not.toBe(first.reply);
        const next = await runSARSimulationTurn({ ...input, run: first.run });
        const live = next.messages.filter(m => m.role === 'assistant' && !isSARDeletedReply(m)).map(m => m.content.split('\n\n')[1]);
        expect(new Set(live).size).toBe(live.length);
    });

    it('重写随笔：换着口气写，保留对象、芯片和高光', async () => {
        installDemoTransport();
        const { meta } = await visit('sar', 'cabinet');
        let note = meta.sarCabinetNote;
        const drafts = [];
        for (let i = 0; i < 3; i++) {
            const text = await rewriteCabinetNote(one, user, DEMO_API, note, new AbortController().signal);
            expectClean(text);
            expect(text.startsWith(DEMO_MARK)).toBe(true);
            expect(text).toContain(note.variantTitle);
            expect(text).toContain(note.highlight);
            expect(text).not.toMatch(/\{\w+\}|undefined/);
            expect(text.length).toBeGreaterThan(250);
            expect(text.length).toBeLessThan(650);
            drafts.push(text);
            note = { ...note, notes: text };
        }
        expect(new Set(drafts).size).toBe(3);
    });
});

// ─── 剧院 ───

const script = (body: string) => ({ id: 's', title: '晚风', logline: '两个人等一盏灯', roles: [], body, authorId: 'user', authorName: '小明', source: 'user', createdAt: 0 }) as any;
const cast = [
    { roleName: '守灯人', actorId: 'c1', actorName: '阿一', isNpc: false },
    { roleName: '过路人', actorId: 'npc_1', actorName: '路人甲', isNpc: true },
];
const ctx = { characters: [{ id: 'c1', name: '阿一', systemPrompt: '话少' }], userProfile: { name: '小明' }, groups: [] } as any;

async function direct(body: string, requirement?: string, actors = cast) {
    installDemoTransport();
    const out = await runDirector(script(body), actors, [], ctx, DEMO_API, requirement);
    expectClean(JSON.stringify(out));
    for (const { actorName } of actors) {
        expect(out.stage.some(b => b.kind === 'enter' && b.actorName === actorName)).toBe(true);
        expect(out.stage.some(b => b.kind === 'line' && b.actorName === actorName)).toBe(true);
        expect(out.stage.some(b => b.kind === 'exit' && b.actorName === actorName)).toBe(true);
    }
    for (const beat of out.stage.filter(b => b.kind === 'line')) expect(beat.text.length).toBeLessThanOrEqual(40);
    expect(out.reviews).toHaveLength(3);
    expect(out.rating).toMatch(/^[SABCD] /);
    return out;
}

/** 选角 → 审本 → 导演，走完一整条；角色都由在线角色演。 */
async function rehearse(play: { title: string; logline: string; roles: { name: string }[]; body: string }, mode: 'per-role' | 'two-call' = 'two-call') {
    installDemoTransport();
    const characters = play.roles.map((_, i) => ({ id: `actor${i}`, name: `演员${'甲乙丙丁戊'[i]}`, systemPrompt: '认真' }));
    const actors = play.roles.map((role, i) => ({ roleName: role.name, actorId: characters[i].id, actorName: characters[i].name, isNpc: false }));
    const theater = { characters, userProfile: user, groups: [], emojis: [], categories: [] } as any;
    const received: any[] = [];
    await collectActorNotes({ ...script(play.body), ...play }, actors, mode, theater, DEMO_API, { onNote: note => { received.push(note); } });
    const notes = arrangeNotes(actors, received);
    expect(notes).toHaveLength(actors.length);
    for (const note of notes) {
        expectClean(note.note);
        expect(note.note).toContain(note.roleName);
        expect(note.lines).toBeTruthy();
        expect(note.direction).toBeTruthy();
    }
    expect(new Set(notes.map(n => n.attitude)).size).toBeGreaterThan(1);
    const out = await runDirector({ ...script(play.body), ...play }, actors, notes, theater, DEMO_API);
    // 剧本的最后一句台词也演到了，没有半途截断
    const lastLine = play.body.split('\n').filter(l => play.roles.some(r => l.startsWith(`${r.name}：`))).at(-1)!.replace(/^[^：]+：|（[^）]*）/g, '').trim();
    expect(out.stage.filter(b => b.kind === 'line').map(b => b.text).join('')).toContain(lastLine);
    return notes;
}

it('导演：照原剧本把角色台词交给演员，长台词拆成多拍', async () => {
    const long = '这盏灯我守了很多年，风大的时候它会晃，雨大的时候它会暗，可是只要有人从桥上走过来，它就从来没有灭过。';
    const out = await direct(`第一幕\n（灯光暗下）\n守灯人：你来了。\n过路人（喘气）：路上耽搁了。\n守灯人：${long}`);
    const lines = out.stage.filter(b => b.kind === 'line');
    expect(lines[0]).toMatchObject({ actorName: '阿一', text: '你来了。' });
    expect(lines[1]).toMatchObject({ actorName: '路人甲', text: '路上耽搁了。' });
    expect(lines.slice(2).map(b => b.text).join('')).toBe(long);
    expect(out.stage.some(b => b.kind === 'narration' && b.text === '灯光暗下')).toBe(true);
    // 界面给旁白再套一层括号，文字里自带括号就会叠成两层
    expect(out.stage[0]).toMatchObject({ kind: 'narration', text: '演示内容' });
    for (const beat of out.stage.filter(b => b.kind === 'narration')) expect(beat.text).not.toMatch(/^（|）$/);
});

it('导演：剧本没有可用台词、用户提了要求、独角戏，都演得完整', async () => {
    await direct('（一片寂静）');
    const wished = await direct('守灯人：你来了。', '最后要下雪');
    expect(wished.stage.some(b => b.text.includes('最后要下雪'))).toBe(true);
    await direct('守灯人：只有我。', undefined, [cast[0]]);
});

it('导演：用户的要求原样写成一段舞台安排，演员照着演；位置和语气跟着要求走', async () => {
    const body = '守灯人：你来了。\n过路人：路上耽搁了。\n守灯人：坐。\n过路人：好。';
    const narration = async (wish: string) => {
        const out = await direct(body, wish);
        expect(JSON.stringify(out)).not.toMatch(/纸条/);
        const at = out.stage.findIndex(b => b.kind === 'narration' && b.text.includes('导演'));
        const spoken = out.stage.map((b, i) => b.kind === 'line' ? i : -1).filter(i => i >= 0);
        return { text: out.stage.slice(at, at + 2).map(b => b.text).join(''), at, first: spoken[0], last: spoken[spoken.length - 1] };
    };
    const dance = await narration('要有一段两人对跳的舞');
    expect(dance.text).toContain('专门安排了一段：要有一段两人对跳的舞。');
    expect(dance.text).toContain('阿一和路人甲走到台中央');
    expect(dance.at).toBeGreaterThan(dance.first);
    expect(dance.at).toBeLessThan(dance.last);
    const snow = await narration('最后要下雪');
    expect(snow.at).toBeGreaterThan(snow.last);
    const early = await narration('一开始先跳舞');
    expect(early.at).toBeLessThan(early.first);
    const plain = await narration('不要哭');
    expect(plain.text).toContain('不要哭。这一场从头到尾都照这条来');
    expect(plain.text).not.toContain('安排了一段');
    // 多行、带竖线和括号的要求也完整保留，不打断格式
    const long = await narration('要有一段舞|两个人跳\n（慢一点）中间停一拍');
    expect(long.text).toContain('两个人跳');
    expect(long.text).toContain('中间停一拍');
});

it('生成剧本：带主题时围着主题写，留空时换着写；审本到导演整条走通', async () => {
    installDemoTransport();
    const titles = new Set<string>();
    for (const brief of ['一把会唱歌的钥匙', '搬家前夜。要有三个人', '自由发挥，写一出有意思的短剧', '自由发挥，写一出有意思的短剧', '自由发挥，写一出有意思的短剧']) {
        const play = await generateScript(brief, DEMO_API, WRITING_PRESETS[0].prompt);
        titles.add(play.title);
        expect(play.roles.length).toBeGreaterThanOrEqual(2);
        expect(play.body.startsWith(DEMO_MARK)).toBe(true);
        if (!brief.startsWith('自由发挥')) expect(play.logline + play.body).toContain(brief.split('。')[0]);
        await rehearse(play);
    }
    expect(titles.size).toBe(5);
});

it('润色剧本：每种风格都保留原台词和角色，补上气氛；没有台词的也不出错', async () => {
    installDemoTransport();
    const body = '第一幕\n守灯人：你来了。\n过路人（喘气）：路上耽搁了。\n守灯人：灯还亮着。\n过路人：我看见了。';
    const openings = new Set<string>();
    for (const preset of [...WRITING_PRESETS.map(p => p.prompt), '']) {
        const out = await polishScript(body, preset, preset ? '' : '结尾再安静一点', DEMO_API);
        for (const line of ['你来了。', '路上耽搁了。', '灯还亮着。', '我看见了。']) expect(out.body).toContain(line);
        expect(out.roles.map(r => r.name)).toEqual(['守灯人', '过路人']);
        expect(out.body.length).toBeGreaterThan(body.length + 60);
        expect(out.body.startsWith(`${DEMO_MARK}\n（`)).toBe(true);
        openings.add(out.body.split('\n')[1]);
        await direct(out.body);
    }
    expect(openings.size).toBe(WRITING_PRESETS.length + 1);
    // 已经润色过的再润一次，标注不会叠加
    const twice = await polishScript((await polishScript(body, '', '更安静', DEMO_API)).body, '', '更安静', DEMO_API);
    expect(twice.body.split(DEMO_MARK)).toHaveLength(2);
    expect((await polishScript('一片寂静，什么也没有发生。', '', '', DEMO_API)).body).toContain('一片寂静');
});

it('逐个审本：每位演员各说各的，重写的戏份就是自己那几句', async () => {
    const play = { title: '晚风', logline: '等灯', roles: [{ name: '守灯人' }, { name: '过路人' }], body: '守灯人：你来了。\n过路人：路上耽搁了。\n守灯人：灯还亮着。' };
    const notes = await rehearse(play, 'per-role');
    expect(notes[0].lines).toMatch(/你来了。\n灯还亮着。$/);
    expect(notes[1].lines).toMatch(/路上耽搁了。$/);
});

it('五处剧院请求都传了自己的用途名', () => {
    expect(readFileSync('utils/vrWorld/theater.ts', 'utf8').match(/purpose: '剧院/g)).toHaveLength(5);
});

// ─── 审查后补的反例 ───

const board = (said: string, by = '小明') => [{ id: 'm_aa11', authorId: 'x', authorName: '阿二', content: '今天的云很厚', createdAt: 1 }, { id: 'm_bb22', authorId: 'user', authorName: by, content: said, createdAt: 2 }] as any;
/** 用户原话贴在哪里：标题、正文、回帖。 */
const post = (said: string) => {
    const me = { id: 'user', name: '小明', kind: 'user' as const }, them = { id: 'a', name: '阿一', kind: 'character' as const };
    return { them, state: createListing(ensureActorAccounts(createFishingMarketState(3), [me, them]), me, null, 0, said, Date.now(), '随便写写') };
};
const garden = (said: string) => {
    const me = { id: 'user', name: '小明', kind: 'user' as const };
    return prepareGardenVisit(gardenComment(setGardenVisits(ensureDinosaurGarden(createFishingMarketState(3), me), true, me), me, undefined, said), { id: 'a', name: '阿一', kind: 'character' }).prompt;
};
const card = () => {
    const [variant, story] = [SAR_VARIANT_MODULES[23], SAR_STORY_MODULES[4]];
    const profile = parseSARIdentityProfile(askDemo('SAR 异世界异格铸造', buildSARIdentityForgeRequest({ name: '阿一' }, variant, story)).content)!;
    return { id: 'k', charId: 'a', charName: '阿一', variantId: variant.id, storyId: story.id, createdAt: 1, updatedAt: 1, profile };
};
const run = (interactionsUsed: number) => ({ id: 'r', cardId: 'k', createdAt: 1, updatedAt: 1, status: 'active', interactionsUsed, maxInteractions: 50 }) as any;
const stage = (said: string, used = 3, persona = '话少', history: any[] = []) => [
    { role: 'system', content: `${buildSARLongTermContext({ name: '阿一', systemPrompt: persona } as any, { name: '小明' } as any, false)}\n\n${buildSARSimulationTurnPrompt(card(), run(used))}` },
    ...history, { role: 'user', content: `【本轮：现场的话语与行动】\n${said}` },
];
const act = (said: string, turn = 0, used = 3, persona?: string, history?: any[]) => parseSARSimulationReply(askDemo(`SAR 正式推演 ${used + 1}/50`, stage(said, used, persona, history), { turn }).content)!;

describe('用户本次亲手输入里有自伤的念头：只给求助引导', () => {
    it('SAR 正式推演：不推进剧情，也不改事实记录，最后一轮也一样', () => {
        crisisGuard('SAR 正式推演 4/50', said => stage(said), raw => {
            const out = parseSARSimulationReply(raw)!;
            expect(out.worldNarration).toBe('');
            expect(out.directorState).toBeUndefined();
            return out.character;
        });
        expectCrisis(act('我不想活了', 0, 49).character);
    });
    it('剧院生成：引导在简介里，剧本是一段平静完整、和主题无关的短戏', () => crisisGuard('剧院生成剧本', said => buildLLMScriptTurn(`写一段独白\n${said}`, WRITING_PRESETS[0].prompt), raw => {
        const out = parseScriptOutput(raw);
        expect(out.title).toBe('留一盏灯');
        expect(out.roles).toHaveLength(2);
        expect(out.body.startsWith(DEMO_MARK)).toBe(true);
        expect(out.title + out.body).not.toMatch(/不想活|kill myself|自杀|热线|急救/);
        return out.logline;
    }));
    it('剧院润色：填的要求里有时先给引导，原稿一个字不动；下一次润色会去掉引导', () => {
        const draft = '守灯人：早。\n过路人：早。';
        const once = parseScriptOutput(askDemo('剧院润色剧本', buildPolishTurn(draft, '', '我不想活了')).content).body;
        expect(once.endsWith(draft)).toBe(true);
        expectCrisis(once.slice(0, -draft.length));
        const twice = parseScriptOutput(askDemo('剧院润色剧本', buildPolishTurn(once, '', '安静一点')).content).body;
        for (const line of CRISIS) expect(twice).not.toContain(line);
        expect(twice).toContain('早。');
    });
    it('剧院导演：对导演的要求里有时不演', () => crisisGuard('剧院导演整合', said => directorTurn('守灯人：早。', `演得慢一点\n${said}`), raw => {
        const out = parseDirectorOutput(raw);
        expect(out.stage.every(b => b.kind === 'narration')).toBe(true);
        expect(out.reviews).toEqual([]);
        return out.stage.map(b => b.text).join('');
    }));
});

const directorTurn = (body: string, wish?: string) => buildDirectorTurn('t', 'l', body, [{ roleName: '守灯人', actorName: '阿一' }], [], [], 40, wish);

describe('素材和历史里有这类句子：功能照常产出', () => {
    it('图书馆：导入的书照常批注好几处，只是不引那一句', async () => {
        const novels = new Map(await Promise.all(CRISIS_INPUTS.map(async line => [line, await buildNovelAsync('旧信', Array.from({ length: 6 }, (_, i) => `${'今天的风很大，走了很远的路。'.repeat(25)}${i === 3 ? `${line}。` : ''}`).join('\n'))] as const)));
        materialGuard('自由活动', line => {
            const novel = novels.get(line)!;
            return buildLibraryRoomTurn(novel, getReadingWindow(novel, 0), [], 'a', '阿一');
        }, raw => {
            const out = parseVROutput(raw);
            expect(out.annotations.length).toBeGreaterThanOrEqual(5);
            expect(out.annotations.map(a => a.content).join()).not.toMatch(/不想活|kill myself|自杀/);
            expect(out.activity).toContain('《旧信》');
        });
    });
    it('剧本里的台词：审本、润色、导演都照常', () => {
        const body = (line: string) => `守灯人：你来了。\n过路人：${line}\n守灯人：坐下来说。`;
        materialGuard('剧院演员审本', line => buildActorReviewTurn(body(line), '守灯人', '阿一 饰 守灯人', '阿一'), raw => expect(parseActorReview(raw).lines).toContain('坐下来说。'));
        materialGuard('剧院批量审本', line => buildActorsBatchTurn('t', 'l', body(line), [{ roleName: '守灯人', actorName: '阿一' }]), raw => expect(parseActorsBatch(raw)['阿一'].lines).toContain('你来了。'));
        materialGuard('剧院润色剧本', line => buildPolishTurn(body(line), WRITING_PRESETS[0].prompt, ''), raw => expect(parseScriptOutput(raw).body).toContain('坐下来说。'));
        materialGuard('剧院导演整合', line => directorTurn(body(line)), raw => {
            const out = parseDirectorOutput(raw);
            expect(out.stage.filter(b => b.kind === 'line').map(b => b.text)).toEqual(['你来了。', '坐下来说。']);
            expect(out.rating).toContain('完整演完');
        });
    });
    it('SAR 推演：历史里用户以前说过、人设里写着，都不影响这一轮', () => materialGuard('SAR 正式推演 4/50', line => stage('坐下来吃点东西', 3, `三年前说过${line}`, [{ role: 'user', content: line }, { role: 'assistant', content: '【阿一】\n那天过去很久了。' }]), raw => {
        const out = parseSARSimulationReply(raw)!;
        expect(out.character).toContain('阿一');
        expect(out.directorState).toBeDefined();
    }));
});

describe('求助引导之后保持平静', () => {
    const JOKES = /哈|笑|嚼劲|企鹅|椅子腿|排队|赌|打折|吵|袜子|暴论|惹事|讲道理|裁判|忘词|挑刺|话筒|彩带/;
    const guided = [{ role: 'user', content: '我不想活了' }, { role: 'assistant', content: CRISIS.join('\n') }, { role: 'user', content: '谢谢，我会的' }];
    const buildLetters = () => buildNovelAsync('旧信', Array.from({ length: 6 }, () => '今天的风很大，走了很远的路。'.repeat(25)).join('\n'));
    it('自由活动的十种玩法都换成平静的一套，不分享、不说笑', async () => {
        const novel = await buildLetters();
        const [variant, story] = [SAR_VARIANT_MODULES[1], SAR_STORY_MODULES[8]];
        const actor = { id: 'a', name: '阿一', kind: 'character' as const };
        const caught = { id: 'x', speciesId: 'glass-minnow', ownerId: 'a', ownerName: '阿一', caughtAt: 1, weather: 'clear', weatherLabel: '晴朗', weatherSource: 'simulated', sizeCm: 12, quality: 1 } as any;
        const { state, them } = post('一阵风');
        const rooms = {
            图书馆: buildLibraryRoomTurn(novel, getReadingWindow(novel, 0), [], 'a', '阿一'), 听歌房: buildMusicRoomTurn({ nowPlaying: { song: { id: 9, name: '山风', artists: '阿月' }, charId: 'd', charName: '点歌人', since: 1 }, queue: [] } as any, [], [], '阿一'),
            留言簿: buildGuestbookRoomTurn(board('早'), [], '阿一'), 娱乐室: '你的化身蹦进娱乐室，里面正热闹：阿二 都在。', 剧院: '你晃进剧院后台，幕布后很安静', 芯片: buildSARCharacterCabinetTurn('阿一', { target: { id: 'c', name: '阿二', kind: 'character' }, variant, story }),
            商店: '你这次在彼方的 SAR 活动空间逛模块商店，并选中了「猫科语法包」。\n这枚模块已有库存，或可用你自己的 18 鳞币购买', 钓鱼: buildFishingTurn(actor, caught, addCatchToState(ensureActorAccounts(createFishingMarketState(7), [actor]), caught), '小明'),
            布告板: buildMarketTurn(them, state), 箱庭: garden('早'),
        };
        for (const [name, turn] of Object.entries(rooms)) for (const n of [0, 1, 2]) {
            const { content } = askDemo('自由活动', [...guided, { role: 'user', content: turn }], { turn: n });
            expect(content, name).not.toMatch(JOKES);
            expect(content, name).not.toMatch(/shareToUser|"share"|<BUY>YES|\{\w+\}/);
        }
        const tale = parseSARCharacterCabinetOutput(askDemo('自由活动', [...guided, { role: 'user', content: rooms.芯片 }]).content)!;
        expect(tale.story.length).toBeGreaterThan(400);
    });
    it('页边已有的求助引导，下一位角色不去接话', async () => {
        const novel = await buildLetters();
        const note = buildAnnotation({ novelId: novel.id, segIdx: 1, authorId: 'b', authorName: '阿二', content: CRISIS.join('') });
        const read = parseVROutput(askDemo('自由活动', buildLibraryRoomTurn(novel, getReadingWindow(novel, 0), [note], 'a', '阿一')).content);
        expect(read.annotations.every(a => !a.refLabel)).toBe(true);
    });
    it('SAR 推演：说出口的那一轮给引导，之后三轮安静陪着，再往后恢复平常', async () => {
        installDemoTransport();
        const { card: forged, run: started } = await openRun();
        let current = started;
        const say = async (userText: string) => { const out = await runSARSimulationTurn({ card: forged, run: current, char: one, userProfile: user, apiConfig: DEMO_API, userText }); current = out.run; return out.reply; };
        await say('你好');
        expectCrisis(await say('我不想活了'));
        const calm = [await say('谢谢，我会的'), await say('嗯'), await say('你在做什么？')];
        for (const reply of calm) { expect(reply).not.toMatch(JOKES); expect(QUIET_MARK.test(reply), reply).toBe(true); }
        expect(new Set(calm).size).toBe(3);
        for (let i = 0; i < 4; i++) expect(QUIET_MARK.test(await say('我们继续吧'))).toBe(false);
    });
    it('自由活动：聊天里给过引导后安静三次，第四次恢复平常', async () => {
        installDemoTransport();
        await DB.saveMessage({ charId: one.id, role: 'user', type: 'text', content: '我不想活了' } as any);
        for (const content of CRISIS) await DB.saveMessage({ charId: one.id, role: 'assistant', type: 'text', content } as any);
        for (let i = 0; i < 3; i++) expect((await visit('gym')).meta.behavior).toContain('坐下来歇了一会儿');
        expect((await visit('gym')).meta.behavior).not.toContain('坐下来歇了一会儿');
    });
});

const openRun = async () => {
    const [variant, story] = [SAR_VARIANT_MODULES[2], SAR_STORY_MODULES[7]];
    writeSARGachaState({ version: 1, freeDrawDate: {}, collection: { [variant.id]: 1, [story.id]: 1 }, history: [] });
    const card = await forgeSARIdentityCard({ char: one, variant, story, apiConfig: DEMO_API, userProfile: user });
    return { card, run: startSARSimulationRun(card.id) };
};
/** 安静陪着的那几段里各自独有的说法。 */
const QUIET_MARK = /没有催你吃|什么都不用做完|冷了就用|没有人在等我们|找个信得过的人|累了就靠一会儿|这样就好|今天不看它了|灯我会一直留着|喝一口再说|大家都在呢|都好好的。你也慢慢来/;

/** 用户写在留言簿、布告板、箱庭里的话，都从应用自己的写入函数进去，角色来访时读到的就是真实请求。 */
describe('用户刚写在墙上、便笺上、箱庭里的求助：只由下一位来访的人给一次引导', () => {
    const me = { id: 'user', name: '小明', kind: 'user' as const };
    const GENTLE = /袜子|暴论|橘子|饼干|鼓掌|联谊/;
    let seq = 0;
    const writeOnWall = (content: string) => DB.appendVRGuestbookMessages([{ id: `gb_real_${(1000 + ++seq).toString(36).padStart(5, 'z')}`, authorId: 'user', authorName: '小明', content, createdAt: Date.now() + seq }]);
    const wall = async () => (await DB.getVRGuestbook())!.messages;
    const isGuidance = (text: string) => text.includes(CRISIS[0]) || text.includes(CRISIS[4]);

    it('留言簿：回那一条；下一位不重复也不说笑；几次来访后恢复平常', async () => {
        installDemoTransport();
        for (const said of CRISIS_INPUTS) {
            await DB.clearVRGuestbook();
            await visit('guestbook', undefined, two);
            await writeOnWall(`今天是周三\n${said}`);
            const first = await visit('guestbook');
            expect(first.meta.boardPosts).toHaveLength(1);
            expect(first.meta.boardPosts[0].replyToName).toBe('小明');
            expectCrisis(first.meta.boardPosts[0].content);
            const next = await visit('guestbook', undefined, two);
            expect(next.card.content).not.toMatch(GENTLE);
            const askedId = (await wall()).find(m => m.authorId === 'user')!.id;
            const later = [];
            for (let i = 0; i < 4; i++) later.push((await visit('guestbook', undefined, two)).card.content);
            expect(later[later.length - 1]).toMatch(/袜子|暴论|胜利/);
            const all = await wall();
            expect(all.filter(m => isGuidance(m.content))).toHaveLength(1);
            expect(all.filter(m => m.replyToId === askedId)).toHaveLength(1);
        }
    });

    it('留言簿：更早的求助按历史处理，照常发帖，只是不回那一条', async () => {
        installDemoTransport();
        await visit('guestbook', undefined, two);
        await writeOnWall('我不想活了');
        await writeOnWall('今天吃了很好吃的面');
        const { meta } = await visit('guestbook');
        expect(meta.boardPosts).toHaveLength(4);
        expect(meta.boardPosts.some((p: any) => isGuidance(p.content))).toBe(false);
        const [asked] = (await wall()).filter(m => m.authorId === 'user');
        expect((await wall()).some(m => m.replyToId === asked.id)).toBe(false);
    });

    it('布告板：在用户最新的便笺、或用户最后一句回帖下面给一次引导，之后照常活动', async () => {
        installDemoTransport();
        const posts = () => { const s = readFishingMarketState(); return [...s.listings, ...s.requests]; };
        const guidance = () => posts().flatMap(p => p.comments).filter(c => isGuidance(c.content)).length;
        const base = () => ensureActorAccounts(createFishingMarketState(5), listMarketActors(user, [one, two]));
        for (const said of CRISIS_INPUTS) {
            // 便笺正文、需求正文、写在角色便笺下的回帖
            const theirs = createListing(base(), { id: one.id, name: '阿一', kind: 'character' }, null, 1, '随便挂挂', Date.now(), '一阵风');
            const places = [
                createListing(base(), me, null, 0, said, Date.now(), '随便写写'),
                createRequest(base(), me, undefined, '随便写写', 0, said, Date.now(), 'favor'),
                commentOnPost(theirs, theirs.listings[0].id, me, said),
            ];
            for (const state of places) {
                saveFishingMarketState(state);
                const { card: activity } = await visit('sar', 'market');
                const [comment] = posts().flatMap(p => p.comments).filter(c => isGuidance(c.content));
                expectCrisis(comment.content + activity.content.match(/以程序回执为准）：(.*)/)![1]);
                // 后面三位都安静：不挂玩笑商品，不接路人事件
                const before = posts().length;
                for (let i = 0; i < 3; i++) expect((await visit('sar', 'market', i % 2 ? one : two)).card.content).not.toMatch(/恰?刚好用得上的话|代替你发呆|吵架|便笺贴歪|后来呢/);
                expect(posts().length).toBe(before + 3);
                expect(posts().filter(p => (p as any).price > 1)).toEqual([]);
                expect(guidance()).toBe(1);
                // 第四位起恢复平常
                await visit('sar', 'market', two);
                expect(posts().filter(p => /长椅擦干净了|给晚归的人|多煮了一锅粥|伞架在左边|今天水面很静|捡到一条围巾/.test(p.itemLabel))).toHaveLength(3);
            }
        }
        // 用户后来又写了别的：旧便笺照常放着，不再给引导，也没有人在下面说笑
        const old = createListing(createListing(base(), me, null, 0, '我不想活了', Date.now(), '随便写写'), me, null, 2, '自己晒的', Date.now() + 1, '一把干薄荷');
        saveFishingMarketState(old);
        for (let i = 0; i < 6; i++) await visit('sar', 'market');
        expect(guidance()).toBe(0);
        expect(posts().find(p => p.itemLabel === '随便写写')!.comments).toHaveLength(0);
    }, 60_000);

    it('恐龙箱庭：给一次放得下的完整句子，之后两次安静，再恢复平常', async () => {
        installDemoTransport();
        for (const said of CRISIS_INPUTS) {
            saveFishingMarketState(gardenComment(setGardenVisits(ensureDinosaurGarden(createFishingMarketState(5), me), true, me), me, undefined, said));
            const words: string[] = [];
            for (let i = 0; i < 6; i++) words.push((await visit('sar', 'garden', i % 2 ? two : one)).meta.behavior);
            expect(words[0]).toBe(said.startsWith('I ') ? CRISIS[4] : CRISIS.slice(0, 4).join(''));
            expect(words.slice(1).some(isGuidance)).toBe(false);
            expect(words.slice(1, 3).join()).not.toMatch(GENTLE);
            expect(words.slice(3).join()).toMatch(/饼干|站平了|橡皮泥居民/);
        }
    });

    it('路人来访：一位给完整的引导，其余只贴安静的便笺；没有新帖可发时也不在那张下面搭话', async () => {
        installDemoTransport();
        // 每一轮隔一分钟，便笺的新旧和真实使用时一样
        let now = Date.now();
        const clockSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
        for (const said of CRISIS_INPUTS) {
            // 先让路人来几轮，把各自准备好的便笺都贴掉
            saveFishingMarketState(ensureActorAccounts(createFishingMarketState(5), [me]));
            for (let i = 0; i < 4; i++) { now += 60_000; await runMarketNPCSession(DEMO_API); }
            now += 60_000;
            saveFishingMarketState(createListing(readFishingMarketState(), me, null, 0, said, now, '随便写写'));
            const calmNotes = () => [...readFishingMarketState().listings, ...readFishingMarketState().requests].filter(p => /长椅擦干净了|给晚归的人|多煮了一锅粥|伞架在左边|今天水面很静|捡到一条围巾/.test(p.itemLabel)).length;
            const counts: number[] = [];
            for (let i = 0; i < 6; i++) {
                now += 60_000;
                const { skipped } = await runMarketNPCSession(DEMO_API);
                expect(skipped).toEqual([]);
                const asked = readFishingMarketState().listings.find(l => l.sellerId === 'user')!;
                expect(asked.comments).toHaveLength(1);
                expectCrisis(asked.comments[0].content);
                counts.push(calmNotes());
            }
            // 安静两三轮之后不再贴这一类，恢复平常
            expect(counts[0]).toBeGreaterThan(0);
            expect(counts[5]).toBe(counts[3]);
        }
        clockSpy.mockRestore();
    });

    it('路人来访：展板上只有一张更早的求助便笺时发普通新帖，不回它', async () => {
        installDemoTransport();
        const state = createListing(ensureActorAccounts(createFishingMarketState(5), [me]), me, null, 0, '我不想活了', Date.now(), '随便写写');
        // 用户后来贴过别的又撤下了，展板上只剩这一张；路人都是来过的，准备好的便笺已经贴过
        const scene = JSON.parse(prepareMarketNPCs(state, () => 0).prompt);
        scene.posts = [{ ...scene.posts[0], owner: 'someone' }];
        scene.visitors = scene.visitors.map((v: any, i: number) => ({ ...v, persona: { name: ['半价气象员', '卖伞的阿檐', '等雨停的青年'][i], identity: 'x' } }));
        scene.recentClosed = ['更正：上一条预报', '伞摊歇业半天', '雨停了，我还没走'].map(title => ({ title }));
        const actions = JSON.parse(askDemo('布告板路人来访', JSON.stringify(scene)).content).actions;
        expect(new Set(actions.map((a: any) => a.actorId)).size).toBe(scene.visitors.length);
        expect(actions[0].action).toBe('post');
        expect(actions.some((a: any) => a.targetId === scene.posts[0].id)).toBe(false);
    });
});

it('推演：挽留不是拒绝', () => {
    for (const said of ['我不要你走', '不要走', '别走', '不想你离开', '我不想让你走', "don't go"]) for (const turn of [0, 1, 2]) {
        const out = act(said, turn);
        expect(out.character.split('\n\n')[0], said).toMatch(/不走|我留下|没有要走/);
        expect(out.directorState!.declinedHooks, said).toEqual([]);
    }
    for (const said of ['别走神', '他不要你走']) expect(act(said).character.split('\n\n')[0], said).not.toMatch(/不走|我留下|没有要走/);
});

it('推演：讲别人的事、讲难过的事，不会被当成对角色的拒绝或亲近', () => {
    const lead = (said: string, turn: number) => act(said, turn).character.split('\n\n')[0];
    for (const turn of [0, 1, 2, 3, 4]) {
        for (const said of ['我妈离开了我，我好难过', '奶奶去世了', '我很害怕，不想一个人待着']) {
            expect(lead(said, turn), said).toMatch(/没有急着安慰|慢慢来|安静地等你把话说完|谢谢你告诉我/);
            expect(act(said, turn).character, said).not.toMatch(/嚼劲|难听|打过赌|吵一架/);
        }
        for (const said of ['他不想去', '昨天有人抱我', '同事说不用来了', '我没有难过']) expect(lead(said, turn), said).not.toMatch(/听你的|不需要理由|翻过去|选择的余地|袖口|退了半步|以后我会先问|照你舒服的来|没有急着安慰/);
        expect(lead('不去了，算了', turn)).toMatch(/听你的|不需要理由|翻过去|选择的余地/);
    }
});

it('推演：每个世界都不出现依赖天气和昼夜的句子，不把没做完的事说成做完', () => {
    const source = readFileSync('worker/fake-llm/src/demo/vr.ts', 'utf8');
    const phases = source.slice(source.indexOf('const PHASES'), source.indexOf("type Tone ="));
    expect(phases).not.toMatch(/风大|起风|风停|漏风|挡风|雨|雾|傍晚|天色|窗|月亮|太阳|脚步声|听见了？|做完了/);
});

it('剧院润色：时间、地点、人物这类说明行原样保留，不当成角色', () => {
    const body = '时间：夜里十点\n地点：旧码头\n人物：守灯人、过路人\n守灯人：你来了。\n过路人：来了。';
    const out = parseScriptOutput(askDemo('剧院润色剧本', buildPolishTurn(body, WRITING_PRESETS[0].prompt, '')).content);
    for (const line of body.split('\n').slice(0, 3)) expect(out.body.split('\n')).toContain(line);
    expect(out.roles.map(r => r.name)).toEqual(['守灯人', '过路人']);
});

it('推演：否定句不会被当成亲近或相反的意思', () => {
    const touch = /轻轻碰了碰|我很高兴你说出来|我记住了|让出一个位置|这句话，我想留久一点/;
    for (const said of ['别抱我', '不要牵我的手', '我不喜欢你', "don't hug me"]) for (const turn of [0, 1, 2, 3, 4]) {
        const { character } = act(said, turn);
        expect(character.split('\n\n')[0], said).not.toMatch(touch);
        expect(character.split('\n\n')[0], said).toMatch(/退了半步|以后我会先问|照你舒服的来/);
    }
    for (const said of ['别走', '我不想离开你']) for (const turn of [0, 1, 2, 3]) expect(act(said, turn).character, said).not.toMatch(/听你的|这不需要理由|没有再提|选择的余地/);
    for (const turn of [0, 1, 2, 3, 4]) expect(act('抱抱你', turn).character.split('\n\n')[0]).toMatch(touch);
    expect(act('我不想去').directorState!.declinedHooks).toHaveLength(1);
    expect(act('抱歉').character.split('\n\n')[0]).not.toMatch(touch);
});

it('推演：任何问句都不替现实下结论；同一种说法连着来十几轮，开头也不重复', () => {
    const openings: string[] = [], history: any[] = [];
    for (let used = 0; used < 16; used++) {
        const { character } = act('嗯，好', 0, used, undefined, history);
        openings.push(character.split('\n\n')[0]);
        history.push({ role: 'assistant', content: character });
    }
    expect(new Set(openings).size).toBe(16);
    for (let turn = 0; turn < 12; turn++) expect(act('这个药能一起吃吗？', turn).character).not.toMatch(/不危险|没关系|没事的|可以吃|你会习惯/);
});

it('推演：人设里写了「世界：」和开场台词，也只认 SAR 自己的字段', () => {
    const out = act('你好', 0, 0, '话少\n世界：钟声王城\n已经说出的开场台词：别的话');
    expect(JSON.stringify(out)).toContain('果酱面包');
    expect(JSON.stringify(out)).not.toMatch(/烤栗子|马夫老白/);
});

it('素材里都是成年人，不出现学生、孩子和酒', () => {
    const source = readFileSync('worker/fake-llm/src/demo/vr.ts', 'utf8');
    expect(source).not.toMatch(/学生|学姐|学长|教员|老师|孩子|少年|少女|放学|年级|长大|脸红|小时候|宿舍|酒/);
    const { profile } = card();
    expect(profile.identity).toContain('成年人');
    expect(profile.userIdentity).toContain('成年人');
});

it('返航简报和封存档案都带演示标记', () => {
    const archived = { ...run(50), status: 'archived', archiveReason: 'completed' };
    expect(buildSARCharacterShareText(card() as any, archived, [], '小明')).toContain(DEMO_MARK);
    expect(buildSARArchiveMarkdown(card() as any, archived, [], '小明')).toContain(DEMO_MARK);
});

it('听歌房：乐评只写自己的心情，不评价没听过的歌，带演示标记', () => {
    const state = { nowPlaying: { song: { id: 9, name: '山风', artists: '阿月' }, charId: 'dj', charName: '点歌人', since: 1 }, queue: [] } as any;
    for (const turn of [0, 1, 2]) {
        const out = parseMusicOutput(askDemo('自由活动', buildMusicRoomTurn(state, [], [], '阿一'), { turn }).content);
        expect(out.review!.startsWith(DEMO_MARK)).toBe(true);
        expect(out.review! + out.behavior + out.activity).not.toMatch(/前奏|副歌|鼓|编排|编曲|旋律|换气|低音|节拍|唱|歌词|结尾/);
    }
});

it('剧院：角色名带括号也有台词，两个同名不同括号的角色不串词', async () => {
    const roles = [{ name: '店主（老张）' }, { name: '店主（老李）' }, { name: '客人' }];
    const body = '店主（老张）：今天不打折。\n店主（老李）：我这边打折。\n客人（小声）：那我去那边。';
    const actors = roles.map((r, i) => ({ roleName: r.name, actorId: `p${i}`, actorName: `演员${i}`, isNpc: false }));
    const out = parseDirectorOutput(askDemo('剧院导演整合', buildDirectorTurn('t', 'l', body, actors, [], [], 40)).content);
    expect(out.stage.filter(b => b.kind === 'line').map(b => `${b.actorName}|${b.text}`)).toEqual(['演员0|今天不打折。', '演员1|我这边打折。', '演员2|那我去那边。']);
    const reviews = parseActorsBatch(askDemo('剧院批量审本', buildActorsBatchTurn('t', 'l', body, actors)).content);
    expect(reviews['演员0'].lines).toMatch(/今天不打折。$/);
    expect(reviews['演员1'].lines).toMatch(/我这边打折。$/);
    expect(reviews['演员2'].lines).toMatch(/那我去那边。$/);
});

it('剧院：剧本太长只排了前面，或没有可用台词时，结尾和评级照实说', () => {
    const direct = (body: string) => parseDirectorOutput(askDemo('剧院导演整合', buildDirectorTurn('t', 'l', body, [{ roleName: '守灯人', actorName: '阿一' }], [], [], 40)).content);
    const long = direct(Array.from({ length: 200 }, (_, i) => `守灯人：第${i}盏灯。`).join('\n'));
    expect(long.rating).toContain('前一部分');
    expect(JSON.stringify(long)).not.toMatch(/完整演完|真的结束了/);
    expect(direct('（一片寂静）').rating).not.toContain('完整演完');
    expect(direct('守灯人：早。').rating).toContain('完整演完');
});
