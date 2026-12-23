import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, UserProfile, VRLetter } from '../../types';
import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { describeGenerationError, GenerationTurn } from '../generationRuns';
import { PostOffice } from './postOffice';
import { visitError } from './visitRuns';
import { runVRSession, type VRSessionDeps } from './runSession';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: async () => ({ systemPrompt: '', cleanedApiMessages: [] }) }));

afterEach(() => { vi.restoreAllMocks(); vi.mocked(safeFetchJson).mockReset(); });

const updateCharacter: VRSessionDeps['updateCharacter'] = async (id, update) => {
    const current = (await DB.getCharacter(id))!;
    await DB.saveCharacter({ ...current, ...(typeof update === 'function' ? update(current) : update) });
};
const visit = async (char: CharacterProfile, content: string, whileWaiting: () => unknown, extra: Partial<VRSessionDeps>) => {
    vi.mocked(safeFetchJson).mockImplementation(async () => { await whileWaiting(); return { choices: [{ message: { content } }] }; });
    return runVRSession({
        char, characters: [char], groups: [], manual: true, updateCharacter, userProfile: { name: '小明' } as UserProfile,
        apiConfig: { baseUrl: 'https://model.invalid/v1', model: 'test' } as any, ...extra,
    });
};
const cards = async (charId: string) => (await DB.getMessagesByCharId(charId, true)).filter(m => m.type === 'vr_card');

describe('彼方活动写回', () => {
    it('活动期间换的小人形象、改的书签和歌单不会被开头的快照还原', async () => {
        const char = {
            id: 'keep-edits', name: '小明的角色', musicProfile: { playlists: [], reviews: [] },
            vrState: { enabled: true, intervalMinutes: 120, chibi: { img: '旧形象' }, novelBookmarks: { book: 9 } },
        } as unknown as CharacterProfile;
        await DB.saveCharacter(char);
        vi.spyOn(DB, 'getVRMusicRoom').mockResolvedValue({ id: 'state', queue: [], updatedAt: 1,
            nowPlaying: { song: { id: 0, name: '山风', artists: '阿月' } as any, charId: 'dj', charName: '点歌人', since: 1 } });
        const result = await visit(char, '<乐评>很轻快</乐评><动态>听了一首歌</动态>', () => updateCharacter(char.id, current => ({
            musicProfile: { ...current.musicProfile!, playlists: [{ id: 'new', songs: [] } as any] },
            vrState: { ...current.vrState!, chibi: { img: '新形象' }, novelBookmarks: { book: 2 } },
        })), { forcedRoom: 'music' });
        expect(result.ok).toBe(true);
        const saved = (await DB.getCharacter(char.id))!;
        expect(saved.vrState).toMatchObject({ chibi: { img: '新形象' }, novelBookmarks: { book: 2 }, currentRoom: 'music' });
        expect(saved.musicProfile!.playlists).toHaveLength(1);
        expect(saved.musicProfile!.reviews!.map(r => r.content)).toEqual(['很轻快']);
    });

    const inbox = (id: string): VRLetter => ({ id, box: 'inbox', pen: '陌生人', content: '你好', createdAt: 1, remoteLetterId: 'r-' + id, replyStatus: 'none' });
    const poster = (id: string) => ({ id, name: '角色', vrState: { enabled: true, intervalMinutes: 120 } } as CharacterProfile);

    it.each(['已有回信', '已删除'])('等待期间来信%s时，不写入角色的回信', async change => {
        const letter = inbox('letter-' + change), char = poster('poster-' + change);
        await DB.saveCharacter(char); await DB.saveVRLetter(letter);
        const result = await visit(char, '<回信>角色的回信</回信>', () => change === '已删除' ? DB.deleteVRLetter(letter.id)
            : DB.saveVRLetter({ ...letter, replyStatus: 'queued', reply: { charId: 'user', pen: '小明', content: '亲手写的', createdAt: 2 } }),
        { forcedRoom: 'postoffice', forcedLetterId: letter.id });
        expect(result.ok).toBe(false);
        expect((await DB.getVRLetters()).find(l => l.id === letter.id)?.reply?.content).toBe(change === '已删除' ? undefined : '亲手写的');
        expect(await cards(char.id)).toHaveLength(0);
        await DB.deleteVRLetter(letter.id);
    });

    it('读回信：没有写出感触时不封存；写出后保留等待期间新收到的回信', async () => {
        const release = vi.spyOn(PostOffice, 'release').mockResolvedValue(undefined as any);
        const char = poster('reader');
        const one = { pen: '甲', content: '第一封', createdAt: 1 }, two = { pen: '乙', content: '第二封', createdAt: 2 };
        const letter: VRLetter = { id: 'sent', box: 'outbox', pen: '角色', content: '漂流信', createdAt: 1, status: 'archived', charId: char.id, remoteId: 'remote', repliesReceived: [one] };
        await DB.saveCharacter(char); await DB.saveVRLetter(letter);
        const stored = async () => (await DB.getVRLetters()).find(l => l.id === letter.id)!;
        expect((await visit(char, '模型跑题了', () => {}, { forcedRoom: 'postoffice' })).ok).toBe(false);
        expect((await stored()).status).toBe('archived');
        expect(release).not.toHaveBeenCalled();

        expect((await visit(char, '<感触>很温暖</感触>', () => DB.saveVRLetter({ ...letter, repliesReceived: [one, two] }), { forcedRoom: 'postoffice' })).ok).toBe(true);
        expect(await stored()).toMatchObject({ status: 'sealed', reaction: { content: '很温暖' }, repliesReceived: [one, two] });
    });

    it.each([['postoffice', '今天就到处看看'], ['theater', '抱歉，暂时写不出来']] as const)('%s 没有按格式写出内容时按失败处理，不留活动卡', async (room, content) => {
        const char = poster('blank-' + room);
        await DB.saveCharacter(char);
        const before = (await DB.getVRScripts()).length + (await DB.getVRLetters()).length;
        expect(await visit(char, content, () => {}, { forcedRoom: room })).toMatchObject({ ok: false, reason: 'empty' });
        expect((await DB.getVRScripts()).length + (await DB.getVRLetters()).length).toBe(before);
        expect(await cards(char.id)).toHaveLength(0);
    });

    it.each([true, false])('等待期间用户已装上别的模块=%s 时，角色买的模块是否装给用户', async taken => {
        const char = poster('module-' + taken);
        const vrState = { enabled: true, currentRoom: 'sar', allowCharacterModules: true } as any;
        const userProfile = { name: '小明', vrState } as UserProfile;
        await DB.saveCharacter(char);
        const updateUserProfile = vi.fn();
        const result = await visit(char, '<ACTIVITY>逛了逛</ACTIVITY><NOTE>想试试</NOTE><BUY>YES</BUY><USE_ON_USER>YES</USE_ON_USER>',
            () => DB.saveUserProfile({ ...userProfile, vrState: { ...vrState, ...(taken ? { sarModule: { moduleId: 'mine' } } : {}) } } as UserProfile),
            { forcedRoom: 'sar', forcedSARActivity: 'module-shop', userProfile, updateUserProfile });
        expect(result.ok).toBe(true);
        expect(updateUserProfile).toHaveBeenCalledTimes(taken ? 0 : 1);
        expect((await cards(char.id))[0].metadata.sarModuleShop.usedOnUser).toBe(!taken);
    });

    it('等待期间角色已删除时整轮不写入', async () => {
        const char = poster('gone');
        await DB.saveCharacter(char);
        const before = (await DB.getVRLetters()).length;
        expect(await visit(char, '<写信>一封信</写信>', () => DB.deleteCharacter(char.id), { forcedRoom: 'postoffice' })).toMatchObject({ ok: false, reason: 'gone' });
        expect((await DB.getVRLetters()).length).toBe(before);
        expect(await cards(char.id)).toHaveLength(0);
    });

    it('手动活动：停止后请求中断、不写入；失败保留原因', async () => {
        const char = poster('stop');
        await DB.saveCharacter(char);
        const gen = new GenerationTurn();
        let signal: AbortSignal | undefined;
        vi.mocked(safeFetchJson).mockImplementation(async (_url, options: any) => {
            signal = options.signal;
            gen.abort();
            return { choices: [{ message: { content: '<动态>玩了一会儿</动态>' } }] };
        });
        const go = (turn: GenerationTurn) => runVRSession({
            char, characters: [char], groups: [], manual: true, updateCharacter, userProfile: { name: '小明' } as UserProfile,
            apiConfig: { baseUrl: 'https://model.invalid/v1', model: 'test' } as any, forcedRoom: 'gym', gen: turn,
        });
        expect(await go(gen)).toMatchObject({ ok: false, reason: 'stopped' });
        expect(signal?.aborted).toBe(true);
        expect(await cards(char.id)).toHaveLength(0);

        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const offline = new Error('断网');
        vi.mocked(safeFetchJson).mockRejectedValue(offline);
        const result = await go(new GenerationTurn());
        expect(visitError(result)).toBe(offline);
        expect(error).not.toHaveBeenCalled();
        expect(describeGenerationError(visitError({ reason: 'empty' }))?.title).toBe('模型没有返回可用的内容');
    });
});
