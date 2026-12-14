import { describe, expect, it } from 'vitest';
import { firstReactions, moreReactions, thirdReactions, reactions, stickerGroups } from './stickers';
import { segmentedProject } from './runtime';
import type { CharacterProfile } from '../../types';

describe('表情工坊', () => {
  it('每个动作按用途出现一次，分类沿用原渲染对象', () => {
    expect(stickerGroups.map(g => g.label)).toEqual(['心情','聊天','贴贴','打气','日常','吃喝','娱乐']);
    const displayed = stickerGroups.flatMap(g => g.scenes);
    expect(displayed).toHaveLength(reactions.length);
    expect(new Set(displayed)).toEqual(new Set(reactions));
    for (const scene of displayed) expect(reactions.indexOf(scene)).toBeGreaterThanOrEqual(0);
  });
  it('保持动作与渲染索引对应', () => {
    expect(firstReactions).toHaveLength(10);
    expect(moreReactions.map((s) => s.name)).toEqual([
      '探头围观',
      '气到拍桌',
      '偷偷开溜',
      '捂脸偷看',
      '头上起包',
      '举牌·对',
      '举牌·错',
      '灵魂出窍',
      '晕头转向',
      '我投降',
      '拜托拜托',
      '抱着玩偶',
      '飞吻',
      '星星眼',
      '撒花庆祝',
      '收到长官',
      '给你鼓掌',
      '疯狂打字',
      '送你小花',
      '为你打call',
      '玩手机',
      '打游戏',
    ]);
    expect(thirdReactions.map((s) => s.name)).toEqual([
      '看电视',
      'K歌',
      '听歌',
      '吃麦麦',
      'V我50',
      '加油！',
      '崩溃',
      '谢谢',
      '求饶',
      '喝酒',
      '我草',
      '抱抱！',
      '偷听',
      '焦虑',
      '读书',
      '饿了',
      '递奶茶',
      '拍照留念',
      '下班啦',
      '没电了',
      '喝咖啡',
      '喋喋不休',
      '思考',
      '加载中',
    ]);
    expect(reactions).toHaveLength(56);
    expect(reactions.filter(s => s.name.includes('投降')).map(s => s.name)).toEqual(['我投降']);
    expect(reactions.every(s => s.pose.startsWith('reaction-'))).toBe(true);
    expect(new Set(reactions.map((s) => s.pose)).size).toBe(56);
    expect(new Set(reactions.map((s) => s.name)).size).toBe(56);
    for (const scene of reactions) {
      expect(scene.start).toBeGreaterThanOrEqual(0);
      expect(scene.start).toBeLessThan(scene.frames);
    }
  });
  it.each(['01', '02', 'original', '03'])('只识别分片素体 %s', (body) => {
    const char = {
      chibiStudio: { vectorPet: { project: { figure: { body } } } },
    } as unknown as CharacterProfile;
    expect(Boolean(segmentedProject(char))).toBe(['01', '02'].includes(body));
  });
});
