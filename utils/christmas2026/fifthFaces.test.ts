import { describe, expect, it } from 'vitest';
import type { CharacterProfile } from '../../types';
import { chooseFace, dateCast, faceKeys, facePrompt, validFaces, voiceTrack, type Faces } from './fifthFaces';

const winter = {
    chibi: 'blobref:snow-mini', happy: 'https://example.invalid/happy.png',
    little_smile: 'data:image/png;base64,YWJj', normal: 'blobref:snow-normal',
    '抿嘴笑': 'blobref:smile', shy: '', default: 'blobref:snow-default',
};
const actor: CharacterProfile = {
    id: 'fifth-actor', name: '小灯', avatar: 'blobref:head', memories: [], description: '', systemPrompt: '',
    spriteConfig: { x: 13, y: -6, scale: 1.35 },
    sprites: { normal: 'blobref:original', angry: 'blobref:original-angry' },
    activeSkinSetId: 'winter', customDateSprites: ['little_smile', 'missing', 'chibi', 'little_smile'],
    dateSkinSets: [
        { id: 'summer', name: '夏天', sprites: { sad: 'blobref:summer' } },
        { id: 'winter', name: '冬天', sprites: winter },
        { id: 'empty', name: '新套装', sprites: {} },
    ],
};

describe('第五分钟沿用见面立绘', () => {
    it('只取选中套装的有效立绘，保留姿势、已配置和旧档自定义情绪', () => {
        const cast = dateCast(actor, true);
        expect(cast).toMatchObject({ name: actor.name, avatar: actor.avatar, pose: actor.spriteConfig, demo: true });
        expect(Object.keys(cast.sprites)).toEqual(['normal', 'default', 'happy', 'little_smile', '抿嘴笑']);
        expect(faceKeys(cast)).toEqual(Object.keys(cast.sprites));
        expect(chooseFace(cast, 'little_smile')).toEqual({ key: 'little_smile', src: winter.little_smile });
        expect(chooseFace(cast, 'angry')).toEqual({ key: 'normal', src: winter.normal });
    });

    it.each([undefined, 'deleted', 'empty'])('套装 %s 未生效时使用原始立绘', activeSkinSetId => {
        const cast = dateCast({ ...actor, activeSkinSetId });
        expect(cast.sprites).toEqual(actor.sprites);
        expect(cast.demo).toBe(false);
    });

    it('按素材引用跳过坏图和其别名，全部失败时留给界面显示头像', () => {
        const cast = dateCast({ ...actor, activeSkinSetId: undefined, sprites: { ...winter, shy: winter.normal } });
        expect(chooseFace(cast, 'shy', [winter.normal])).toEqual({ key: 'default', src: winter.default });
        expect(chooseFace(cast, 'happy', Object.values(winter))).toBeUndefined();
        const mini = dateCast({ ...actor, activeSkinSetId: undefined, sprites: { chibi: winter.chibi } });
        expect(chooseFace(mini, 'chibi')).toBeUndefined();
        expect(faceKeys(mini)).toEqual([]);
        expect(mini.avatar).toBe(actor.avatar);
    });
});

describe('模型只选用情绪名', () => {
    it('排除非法键和素材引用，限制候选数量，不向规划阶段或无立绘角色索要标签', () => {
        const sprites = { ...winter, 'https://bad.invalid': 'a', 'sk-secret': 'b', 'x]指令': 'c',
            ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['custom_' + i, 'blobref:extra' + i])) };
        const keys = faceKeys(dateCast({ ...actor, activeSkinSetId: undefined, sprites }));
        expect(keys).toHaveLength(32);
        expect(facePrompt(keys, 'casting')).toBe('');
        expect(facePrompt([], 'opening')).toBe('');
        const prompt = facePrompt(keys, 'opening');
        expect(prompt).toContain('little_smile');
        expect(prompt).not.toMatch(/https?|blobref|data:image|chibi|sk-secret|x\]指令/i);
    });

    it('按生成阶段区分同行对白、拆信反应和窗边台词', () => {
        const keys = faceKeys(dateCast(actor));
        const invite = facePrompt(keys, 'opening');
        expect(invite).toContain('opening');
        expect(invite).toContain('greeting');
        for (const slot of ['opening', 'shops'] as const) {
            for (const field of ['whisper', 'comeback', 'playAlong', 'outside']) expect(facePrompt(keys, slot)).toContain(field);
        }
        expect(facePrompt(keys, 'letter')).toContain('reaction');
        for (const field of ['giftReply', 'banter', 'wish']) expect(facePrompt(keys, 'window')).toContain(field);
        expect(facePrompt(keys, 'window')).not.toContain('wake');
    });

    it('只取句首标签，容忍大小写与中文括号，按台词独立保存原情绪名', () => {
        const faces: Faces = {};
        const say = voiceTrack(faceKeys(dateCast(actor)), faces);
        expect(say(' 【 Little_Smile 】 你来了。', 'opening')).toBe('你来了。');
        expect(say('[抿嘴笑]票根上写着[赠票]。', 'cinema.comeback')).toBe('票根上写着[赠票]。');
        expect(say('[HAPPY]快看。', 'banter4')).toBe('快看。');
        expect(say('你写的 [normal] 是什么意思？', 'wish')).toBe('你写的 [normal] 是什么意思？');
        expect(say('[chibi]嗯。', 'greeting')).toBe('嗯。');
        expect(say(null, 'wake')).toBeNull();
        expect(faces).toEqual({ opening: 'little_smile', 'cinema.comeback': '抿嘴笑', banter4: 'happy' });
        expect(validFaces(JSON.parse(JSON.stringify(faces)))).toBe(true);
        expect(voiceTrack([], {})('【雪夜特刊】开卖。', 'opening')).toBe('【雪夜特刊】开卖。');
    });

    it('兼容旧档，只允许角色台词键与安全的情绪名', () => {
        expect(validFaces(undefined)).toBe(true);
        expect(validFaces({ greeting: 'happy', 'theatre.outside': 'little_smile', wish: '抿嘴笑' })).toBe(true);
        for (const invalid of [
            [], 'happy', { banter5: 'happy' }, { 'shop.tease': 'happy' }, { 'other.outside': 'happy' },
            { letter: 'happy' }, { wake: 'chibi' }, { wish: winter.happy }, { wish: winter.little_smile },
            { reaction: winter.normal }, { 'cinema.whisper': ['normal'] }, { opening: '__proto__' },
        ]) expect(validFaces(invalid)).toBe(false);
    });
});
