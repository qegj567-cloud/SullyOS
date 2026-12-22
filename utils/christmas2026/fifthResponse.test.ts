import { describe, expect, it } from 'vitest';
import { completeFields } from './fifthResponse';

describe('第五分钟 · 长度上限时保留写完的内容', () => {
    it('选材、邀请函和店铺混排时，每个截断点只保留已完成的字段', () => {
        const plan = { letter: ['m1', 'm2'], shop: [] };
        const opening = '约你去看「雪」';
        const shop = { title: '红色的 " ] } , \\', pitch: '换行\n继续' };
        const chunks: [string, Record<string, unknown>][] = [
            ['{"plan":{"letter":["m1","m2"]', { plan: { letter: plan.letter } }],
            [', "shop" : [ ]', { plan }],
            ['}, "opening":"约你去看\\u300c雪\\u300d"', { plan, opening }],
            [', "shops":{"shop":{"title":' + JSON.stringify(shop.title), { plan, opening, shops: { shop: { title: shop.title } } }],
            [', "pitch":' + JSON.stringify(shop.pitch), { plan, opening, shops: { shop } }],
            ['}, "cinema":{"title":"小夜曲"', { plan, opening, shops: { shop, cinema: { title: '小夜曲' } } }],
        ];
        let raw = '';
        let expected: Record<string, unknown> | null = null;
        for (const [chunk, next] of chunks) {
            for (const c of chunk) {
                expect(completeFields(raw), raw).toEqual(expected);
                raw += c;
            }
            expected = next;
        }
        expect(completeFields(raw)).toEqual(expected);
        expect(completeFields(raw + '}}}')).toEqual(expected);
    });

    it('保留完整列表，尚未收尾的列表即使写完最后一句也整组放弃', () => {
        const prefix = '{"giftReply":"喔","banter":["\\\"树\\\"","雪]","窗"]';
        for (const tail of [', "choices":[', ',"choices":["甲","乙",', ',"choices":["甲","乙","丙"']) {
            expect(completeFields(prefix + tail)).toEqual({ giftReply: '喔', banter: ['"树"', '雪]', '窗'] });
        }
        expect(completeFields('{"plan":{"letter":["m1"')).toBeNull();
        expect(completeFields('{"plan":{"letter":[],"skip":["m1",')).toEqual({ plan: { letter: [] } });
    });

    it('允许单层 JSON 围栏和未闭合的围栏，不从解释文字里猜对象', () => {
        expect(completeFields(' \n```JSON\r\n{"plan":{"cinema":["m5"]}}\n``` ')).toEqual({ plan: { cinema: ['m5'] } });
        expect(completeFields('```\n{"letter":"麋鹿```","cafe":{"whisper":"半截')).toEqual({ letter: '麋鹿```' });
        expect(completeFields('```json\n{"letter":"还没写完')).toBeNull();
        expect(completeFields('请看 {"letter":"麋鹿"}')).toBeNull();
    });

    it.each([
        '', '[]', '[{"title":"小夜曲"}]', '{"shop":{', '{"shop":{"title":',
        '{"shop":"a"} {}', '{"shop":"a"}补充', '{"shop":"a"]', '{"shop":"a",}',
        '{"shop":"a" "side":"b"}', '{"shop":"a","cinema":null}', '{"shop":true}', '{"shop":123}',
        '{"shop":"a","cinema":"\\q', '{"shop":"a","cinema":"\\u001z', '{"shop":"a\nb"}',
        '{"plan":{"shop":["a",]}}', '{"plan":{"letter":["a",1]}}', '{"plan":{"shop":[["a"]]}}',
        '{"shop":["a"}', '{"shop":"a","shop":"b"}', '{"shop":"a","\\u0073hop":"b"}',
        '{"shop":{"__proto__":"a"}}', '{"constructor":{"prototype":"a"}}', '{"\\u005f_proto__":"a"}',
        '{"a":{"b":{"c":{"d":{"e":"x"}}}}}',
    ])('拒绝损坏结构或非本活动格式 %s', raw => {
        expect(completeFields(raw)).toBeNull();
    });
});
