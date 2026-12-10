import { describe, expect, it } from 'vitest';
import { plainChatText } from './chatPlainText';

describe('plainChatText', () => {
    it('语音块写成「[语音] 台词」，不露标签和停顿标记', () => {
        expect(plainChatText("<语音 emotion='calm'>小喇叭，<#0.3#>宿管还没睡呢。</语音>")).toBe('[语音] 小喇叭，宿管还没睡呢。');
    });
    it('双语标记换成换行', () => {
        expect(plainChatText('手袋、椅子の横に置いた\n%%BILINGUAL%%\n手套，放椅子旁边了')).toBe('手袋、椅子の横に置いた\n手套，放椅子旁边了');
    });
    it('普通文字原样返回', () => {
        expect(plainChatText('今晚去天台吗')).toBe('今晚去天台吗');
        expect(plainChatText(undefined)).toBe('');
    });
});
