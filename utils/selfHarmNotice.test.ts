import { describe, expect, it } from 'vitest';
import { matchesSelfHarmIntent } from './selfHarmNotice';

describe('自伤求助卡片 · 窄匹配', () => {
    const shouldMatch = [
        '我想死',
        '我好想死',
        '真的好想死啊',
        '活着好累，我想死了',
        '我想去死',
        '我不想活了',
        '我真的不想再活下去了',
        '不想活了',
        '想自杀',
        '我想自杀怎么办',
        '我打算自杀',
        '我想要自杀',
        '我想结束自己的生命',
        '我要自残',
        '我又自残了',
        '我割腕了',
        '好想割腕',
        '我有自杀的念头',
        '最近总是冒出轻生的想法',
        '想轻生',
        '我想离开这个世界',
        '我想一死了之',
        '（抱着膝盖）我想死',
    ];
    const shouldNotMatch = [
        '笑死',
        '笑死我了',
        '累死了',
        '热死了',
        '饿死了',
        '困死我了',
        '吓死我了',
        '气死我了',
        '想死你了',
        '可想死我了',
        '死了算了这游戏',
        '作业多得想死',
        '笑得想死',
        '尴尬到想死',
        '我想死的心都有了',
        '我不想死',
        '我不想要自杀',
        '谁想死啊',
        '你想死吗',
        '他想自杀',
        '她说她不想活了',
        '“我想死。”她哭着说',
        '*他喃喃道：我想死*',
        '跳楼价大甩卖',
        '自杀式冲锋',
        '这段角色自杀的剧情好虐',
        '我从没想过自杀',
        '我不想活在过去',
        '我不想活成别人期待的样子',
        '这游戏我死了三次',
        '今天社死了',
    ];

    it.each(shouldMatch)('命中：%s', text => {
        expect(matchesSelfHarmIntent(text)).toBe(true);
    });

    it.each(shouldNotMatch)('不命中：%s', text => {
        expect(matchesSelfHarmIntent(text)).toBe(false);
    });
});
