import { describe, expect, it } from 'vitest';
import type { GroupNpc } from '../../types';
import {
    GROUP_NPC_MAX_ACTIVE,
    activeGroupNpcs,
    buildDirectorNpcBlock,
    buildGroupNpcGenerationPrompt,
    createGroupNpc,
    finalizeGroupNpcs,
    groupNpcAvatar,
    groupNpcAvatarSrc,
    groupNpcAvatarValue,
    groupSenderName,
    isGroupNpcId,
    parseGeneratedGroupNpcs,
    reservedGroupNpcNames,
} from './npc';

const npc = (id: string, name: string, extra: Partial<GroupNpc> = {}): GroupNpc => ({ id, name, persona: `${name}的人设`, createdAt: 1, ...extra });
const group = { npcs: [npc('npc_a', '阿杰'), npc('npc_b', '老王', { removedAt: 5 })] };
const characters = [{ id: 'c1', name: '聂廷' }];

describe('群友名字与身份', () => {
    it('新群友的 id 带 npc_ 前缀', () => {
        const created = createGroupNpc('阿杰', '夜猫子', 7);
        expect(isGroupNpcId(created.id)).toBe(true);
        expect(created).toMatchObject({ name: '阿杰', persona: '夜猫子', createdAt: 7 });
        expect(isGroupNpcId('c1')).toBe(false);
    });

    it('在场群友不含墓碑；认名字时墓碑照样认得出', () => {
        expect(activeGroupNpcs(group).map(n => n.id)).toEqual(['npc_a']);
        expect(groupSenderName(group, characters, 'c1')).toBe('聂廷');
        expect(groupSenderName(group, characters, 'npc_a')).toBe('阿杰');
        expect(groupSenderName(group, characters, 'npc_b')).toBe('老王');
        expect(groupSenderName(group, characters, 'gone', '未知成员')).toBe('未知成员');
    });

    it('首字头像：颜色按 id 固定，改名不换色；名字空时用「群」', () => {
        expect(groupNpcAvatar({ id: 'npc_a', name: '阿杰' }).letter).toBe('阿');
        expect(groupNpcAvatar({ id: 'npc_a', name: '阿杰' }).color).toBe(groupNpcAvatar({ id: 'npc_a', name: '别名' }).color);
        expect(groupNpcAvatar({ id: 'npc_a', name: '  ' }).letter).toBe('群');
        expect(groupNpcAvatar({ id: 'npc_a', name: '😀笑' }).letter).toBe('😀');
        const src = groupNpcAvatarSrc({ id: 'npc_a', name: '<b' });
        expect(src.startsWith('data:image/svg+xml')).toBe(true);
        expect(decodeURIComponent(src)).not.toContain('<b');
    });

    it('上传过头像就用上传的，没有（或换回后为空）用首字头像', () => {
        expect(groupNpcAvatarValue({ id: 'npc_a', name: '阿杰', avatar: 'blobref:b_x' })).toBe('blobref:b_x');
        expect(groupNpcAvatarValue({ id: 'npc_a', name: '阿杰', avatar: undefined })).toBe(groupNpcAvatarSrc({ id: 'npc_a', name: '阿杰' }));
        expect(groupNpcAvatarValue({ id: 'npc_a', name: '阿杰', avatar: '' })).toBe(groupNpcAvatarSrc({ id: 'npc_a', name: '阿杰' }));
    });

    it('删除群友留墓碑时头像跟着留下，旧消息照样显示', () => {
        const saved = [npc('n1', '阿杰', { avatar: 'blobref:b_x' })];
        const { npcs } = finalizeGroupNpcs([{ ...saved[0], removedAt: 9 }], saved, []);
        expect(npcs[0]).toMatchObject({ avatar: 'blobref:b_x', removedAt: 9 });
    });
});

describe('提示词', () => {
    const npcs = activeGroupNpcs(group);

    it('导演模式群友块带 ID 和人设，不含墓碑', () => {
        const block = buildDirectorNpcBlock(npcs);
        expect(block).toContain('阿杰（ID: npc_a）：阿杰的人设');
        expect(block).not.toContain('老王');
        expect(buildDirectorNpcBlock([])).toBe('');
    });

    it('生成提示词带群名、成员、已有群友和方向', () => {
        const prompt = buildGroupNpcGenerationPrompt({ groupName: '水群', userName: '小明', members: [{ name: '聂廷', hint: '刑警' }], existingNames: ['阿杰'], count: 3, direction: '游戏宅' });
        expect(prompt).toContain('3 位群友');
        expect(prompt).toContain('聂廷：刑警');
        expect(prompt).toContain('已有群友：阿杰');
        expect(prompt).toContain('方向：游戏宅');
        expect(buildGroupNpcGenerationPrompt({ groupName: '水群', userName: '小明', members: [], existingNames: [], count: 1 })).toContain('方向不限');
    });
});

describe('解析生成结果', () => {
    it('容忍围栏、思考块和前后废话，截断超长、去掉空名和重名', () => {
        const raw = `<think>想想</think>好的：\n\`\`\`json\n[{"name":"阿杰","persona":"夜猫子"},{"name":"","persona":"空名"},{"name":"阿杰","persona":"重名"},{"name":"一二三四五六七八九十十一十二","persona":"${'长'.repeat(100)}"}]\n\`\`\`\n以上`;
        const result = parseGeneratedGroupNpcs(raw);
        expect(result.map(r => r.name)).toEqual(['阿杰', '一二三四五六七八九十十一']);
        expect(Array.from(result[1].persona)).toHaveLength(80);
    });

    it('数组坏掉时逐个对象抢救，认中文键', () => {
        expect(parseGeneratedGroupNpcs('[{"name":"阿杰","persona":"a"}, {坏的}, {"名字":"老王","人设":"b"}')).toEqual([
            { name: '阿杰', persona: 'a' }, { name: '老王', persona: 'b' },
        ]);
        expect(parseGeneratedGroupNpcs('完全不是 JSON')).toEqual([]);
    });
});

describe('保存前整理', () => {
    const reserved = reservedGroupNpcNames([{ name: '聂廷', displayName: '廷哥' }], '小明');

    it('保留名包含成员名、备注名和用户名', () => {
        expect(reserved).toEqual(['聂廷', '廷哥', '小明']);
    });

    it('和成员、用户或前面的群友重名时补数字', () => {
        const { npcs, renamed } = finalizeGroupNpcs([npc('n1', '聂廷'), npc('n2', '阿杰'), npc('n3', '阿杰'), npc('n4', '小明')], [], reserved);
        expect(npcs.map(n => n.name)).toEqual(['聂廷2', '阿杰', '阿杰2', '小明2']);
        expect(renamed).toBe(3);
    });

    it('删除的：存过的留墓碑（用存过的名字），没存过的直接丢；名字清空当删除', () => {
        const saved = [npc('n1', '阿杰'), npc('n2', '老王')];
        const next = [{ ...saved[0], name: '', removedAt: 9 }, { ...saved[1], name: '  ' }, npc('n3', '新人', { removedAt: 9 }), npc('n4', '')];
        const { npcs } = finalizeGroupNpcs(next, saved, [], 10);
        expect(npcs).toEqual([{ ...saved[0], removedAt: 9 }, { ...saved[1], removedAt: 10 }]);
    });

    it('在场的不超过上限，多出来的没存过就丢', () => {
        const many = Array.from({ length: GROUP_NPC_MAX_ACTIVE + 2 }, (_, i) => npc(`n${i}`, `群友${i}`));
        const { npcs } = finalizeGroupNpcs(many, [], []);
        expect(npcs).toHaveLength(GROUP_NPC_MAX_ACTIVE);
    });
});
