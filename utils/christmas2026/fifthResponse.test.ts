import { describe, expect, it } from 'vitest';
import { completeFields, nightFields } from './fifthResponse';

describe('第五分钟 · 服务商返回的排版偏差',()=>{
    it('只改分隔符，保留原文里的全角标点、换行、引号和反斜线',()=>{
        const body = '我写的是“｛春天，秋天｝”。\n再说 "晚安" 好不好？\\';
        const text = '答复如下\n\x60\x60\x60json\n｛“letter”：' + JSON.stringify(body).replace('\\n','\n') +
            "，'present'：'it's winter'，reaction：\"我说 \"真的\" 好吗？\"，｝\n\x60\x60\x60\n写完了。";
        expect(nightFields(text,'letter')).toEqual({letter:body,present:"it's winter",reaction:'我说 "真的" 好吗？'});
        expect(nightFields('{"letter":"你说 "明天"，我就一直等到 "明天"","extra":nul}','letter')?.letter)
            .toBe('你说 "明天"，我就一直等到 "明天"');
    });
    it.each([
        '对方用 "好"，B 就开始计时', '你说"好"， 我就来了', '他说"来"，……',
        '叫"小鹿"，😂', '看见"入口"：右转', '先说"哼"，"哎"，"啥"！', '问"好"\n\n"喂"！',
    ])('店里一句漏转义的台词不影响同批的邀请、选材和另一家店 %s',pitch=>{
        const raw='{"plan":{"letter":["m1"]},"opening":"来","shop":{"pitch":"'+pitch+'","price":5},"portrait":{"title":"鹿"}}';
        expect(nightFields(raw,'opening')).toEqual({
            plan:{letter:['m1']},opening:'来',shop:{pitch,price:'5'},portrait:{title:'鹿'},
        });
    });
    it('正常转义的标点、键名和数组原样保留',()=>{
        const data={opening:'"入口"，B。',shop:{pitch:'"title": "什么"，\n"price": 4。'},plan:{letter:['m1','m2']}};
        expect(nightFields(JSON.stringify(data),'opening')).toEqual(data);
        expect(nightFields('｛“opening”：“看见“入口”，B 就停了”， “greeting”：“走呀”｝','opening'))
            .toEqual({opening:'看见“入口”，B 就停了',greeting:'走呀'});
    });
    it('同名字段保留相同值，冲突或重复项截断时仅舍弃该项',()=>{
        const raw='{"opening":"来","shop":{"title":"票","title":"票","playAlong":"甲","play_along":"乙","play-along":"甲","price":5},"portrait":{"title":"鹿"}}';
        expect(nightFields(raw,'opening')).toEqual({opening:'来',shop:{title:'票',price:'5'},portrait:{title:'鹿'}});
        expect(nightFields('{"opening":"来","shop":{"title":"票"},"shop":{"title":"纸"},"portrait":{"title":"鹿"}}','opening'))
            .toEqual({opening:'来',portrait:{title:'鹿'}});
        expect(nightFields('{"plan":{"letter":["m1"],"letter":["m2"],"shop":"摘星"},"opening":"来"}','opening'))
            .toEqual({plan:{shop:'摘星'},opening:'来'});
        expect(nightFields('{"opening":"来","greeting":"你好","greeting":"半','opening')).toEqual({opening:'来'});
    });
    it('追加字段没有闭合，保留写完的段落或每家店的独立成稿',()=>{
        expect(nightFields('{"data":{"letter":["第一段。","第二段。","署名"]，"cafe":{"whisper":"半','letter'))
            .toEqual({letter:'第一段。\n\n第二段。\n\n署名'});
        expect(nightFields('{"result":{"shops":{"shop":{"price":12,"peer_price":0},"portrait":null,},"opening":"收到" "greeting":"你好"}}','opening'))
            .toMatchObject({shop:{price:'12',peerPrice:'0'},opening:'收到',greeting:'你好'});
        expect(nightFields('{"response":{"plan":{"letter":["m1","m2",]}}}','casting')).toEqual({letter:['m1','m2']});
    });
    it('逐行的黑幕台词可以重新分行，其他场景不处理这些字段',()=>{
        const data={gift_reply:'收到啦。',choices:'嗯\n不要\n不告诉你',narration:'第一句。\r\n第二句。'};
        expect(nightFields(JSON.stringify(data),'window')).toEqual({giftReply:'收到啦。',choices:['嗯','不要','不告诉你'],narration:['第一句。','第二句。']});
        expect(nightFields(JSON.stringify(data),'letter')?.choices).toBe(data.choices);
    });
    it('窗边接口支持把对象数组 choices 拆分为选项与回应，并拆分按行交付的 replies', () => {
        const fromObjects = nightFields(JSON.stringify({
            choices: [
                { text: '有点恐惧', reply: '先停在这一秒。' },
                { text: '有点悲伤', reply: '雪还在慢慢下。' },
                { text: '反而幸福', reply: '把这暖意留住。' },
                { text: '意义匪浅', reply: '它确有重量。' },
                { text: '……', reply: '那便安静一会儿。' },
                { text: '我在过圣诞呢！！！', reply: '好，不打扰你过节。' },
            ],
        }), 'window');
        expect(fromObjects).toEqual({
            choices: ['有点恐惧', '有点悲伤', '反而幸福', '意义匪浅', '……', '我在过圣诞呢！！！'],
            replies: ['先停在这一秒。', '雪还在慢慢下。', '把这暖意留住。', '它确有重量。', '那便安静一会儿。', '好，不打扰你过节。'],
        });
        const fromLines = nightFields(JSON.stringify({
            choices: '恐惧\n悲伤\n幸福',
            replies: '回一\n回二\n回三',
        }), 'window');
        expect(fromLines).toEqual({
            choices: ['恐惧', '悲伤', '幸福'],
            replies: ['回一', '回二', '回三'],
        });
    });

    it.each([
        '{"letter":"没有结尾', '{"letter":"没写完,"present":"纸"}', '{"letter":["段一","半段',
        '{"letter":"甲","letter":"乙"}','{"letter":"甲","__proto__":{}}','{"Letter":"甲","letter":"乙"}',
        '{"letter":"甲","letter":"甲"}','{"letter":"没写完，"present"：“纸”}','{"letter":"他说"明天"',
        '{"letter":"没写完, "\\u0070resent": "纸"}',
        '{"letter":"甲","letter":"乙','{"letter":"甲","cafe":{"__proto__":{}}}',
        '{"letter":"甲"}{"letter":"乙"}','[{"letter":"甲"}]','{"body":"{\\"letter\\":\\"甲\\"}"}',
        '{"plan":{"letter":["m1"]}}','{"letter":["m1"]}',
    ])('不能拼出一封信 %s',text=>{
        expect(typeof nightFields(text,'letter')?.letter).not.toBe('string');
    });
    it('不能接受未闭合的正文或段落数组，即使返回里含其他完整字段',()=>{
        const body = '写到一半，"这些话"不应该丢失。\\ \n不用拼出一封信。';
        for (const value of [body,[body,'落款']]) {
            const text = '{"present":"糖","letter":'+JSON.stringify(value);
            for(let pos=0;pos<text.length;pos++) {
                expect(nightFields(text.slice(0,pos),'letter')?.letter).toBeUndefined();
            }
            expect(nightFields(text,'letter')?.letter).toBe(Array.isArray(value)?value.join('\n\n'):body);
        }
    });
});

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
