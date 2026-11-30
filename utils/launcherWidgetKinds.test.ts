import { describe, expect, it } from 'vitest';
import {
    BUILTIN_WIDGET_KINDS,
    formatWidgetSize,
    isDefaultWidgetInstance,
    launcherWidgetKinds,
    newWidgetInstanceId,
    parseWidgetSize,
    widgetKindDef,
    widgetKindOf,
    widgetSizesFor,
} from './launcherWidgetKinds';

const sizeList = (sizes: { w: number; h: number }[]) => sizes.map(formatWidgetSize);

describe('尺寸字符串', () => {
    it('只认「宽x高」的正整数，宽不超过 4、高不超过 6', () => {
        expect(parseWidgetSize('2x2')).toEqual({ w: 2, h: 2 });
        expect(parseWidgetSize('4x6')).toEqual({ w: 4, h: 6 });
        for (const bad of ['5x1', '1x7', '0x1', '1x0', '01x1', '-1x2', '1.5x2', '2X2', ' 2x2', '2x2 ', 'x2', '2x', '', 22, null, undefined, {}]) {
            expect(parseWidgetSize(bad), String(bad)).toBeNull();
        }
        expect(formatWidgetSize({ w: 4, h: 1 })).toBe('4x1');
    });
});

describe('条目 id 解析', () => {
    it('去掉 widget: 前缀，第一个 # 之前是 kind；kind 里可以有冒号', () => {
        expect(widgetKindOf('widget:clock')).toBe('clock');
        expect(widgetKindOf('widget:chatShortcut#k3f9a')).toBe('chatShortcut');
        expect(widgetKindOf('widget:custom:abc123#k3f9a')).toBe('custom:abc123');
        expect(widgetKindOf('widget:custom:abc123')).toBe('custom:abc123');
        expect(widgetKindOf('widget:a#b#c')).toBe('a');
        expect(widgetKindOf('music')).toBeNull();
        expect(widgetKindOf('clock#x')).toBeNull();
    });

    it('不带 # 的是默认实例', () => {
        expect(isDefaultWidgetInstance('widget:clock')).toBe(true);
        expect(isDefaultWidgetInstance('widget:clock#a')).toBe(false);
    });

    it('widgetKindDef 只认表自己的键', () => {
        expect(widgetKindDef(BUILTIN_WIDGET_KINDS, 'widget:photo#x')?.name).toBe('照片');
        for (const id of ['widget:constructor', 'widget:__proto__', 'widget:toString#a', 'widget:nope', 'clock']) {
            expect(widgetKindDef(BUILTIN_WIDGET_KINDS, id), id).toBeUndefined();
        }
    });
});

describe('内置种类表', () => {
    it('按设计登记十五种，一个不多一个不少', () => {
        const rows = Object.values(BUILTIN_WIDGET_KINDS).map(def => [
            def.kind, def.name, def.group, sizeList(def.sizes).join(','), def.landscapeSizes ? sizeList(def.landscapeSizes).join(',') : '',
            (def.fields || []).join(','), def.inGallery === false ? '不进库' : '', def.removable === false ? '不可移除' : '',
        ].join('|'));
        expect(rows).toEqual([
            'clock|时钟|基础|4x2,2x2||||',
            'character|角色卡|角色|4x1||character||',
            'schedule|今日日程|角色|4x2||character||',
            'music|正在播放|基础|2x2||||',
            'image|方图|基础|2x2|||不进库|',
            'imageTL|左上装饰图|基础|2x2|||不进库|不可移除',
            'imageTR|右上装饰图|基础|2x2|||不进库|不可移除',
            'imageWide|宽图|基础|4x2|||不进库|不可移除',
            'calendar|时光契约月历|生活|4x6|4x4|||',
            'chatShortcut|聊天快捷入口|聊天|1x1,2x1||character||',
            'chatPreview|最近消息|聊天|2x2,4x2||character||',
            'charStatus|角色此刻|角色|2x2,4x1||character||',
            'bankMonth|本月收支|生活|2x2,2x1||||',
            'anniversary|纪念日|生活|2x2,2x1||||',
            'photo|照片|基础|2x2,1x1,2x1,4x2,4x4||image||',
        ]);
    });

    it('每个方向的可选尺寸：横屏有专门一套就用它，再滤掉网格放不下的', () => {
        const kinds = BUILTIN_WIDGET_KINDS;
        expect(sizeList(widgetSizesFor(kinds.calendar, 'portrait'))).toEqual(['4x6']);
        expect(sizeList(widgetSizesFor(kinds.calendar, 'landscape'))).toEqual(['4x4']);
        expect(sizeList(widgetSizesFor(kinds.photo, 'landscape'))).toEqual(['2x2', '1x1', '2x1', '4x2', '4x4']);
        const tall = { kind: 'custom:t', name: 't', group: '自制' as const, sizes: [{ w: 2, h: 6 }, { w: 1, h: 2 }] };
        expect(sizeList(widgetSizesFor(tall, 'landscape'))).toEqual(['1x2']);
        // 一个都放不下时压到网格里，保证有位置
        expect(sizeList(widgetSizesFor({ ...tall, sizes: [{ w: 3, h: 6 }] }, 'landscape'))).toEqual(['3x4']);
    });
});

describe('自带模板', () => {
    const good = { id: 'abc', name: '便签', sizes: ['2x2', '9x9', '1x1', 'nope'], html: '<b>{{char.name}}</b>', css: 'b{}' };

    it('登记成 custom:<id>，组 自制，丢掉不合法的尺寸；用到角色类占位符时可以指定角色', () => {
        const kinds = launcherWidgetKinds({ launcherCustomWidgets: [good, { ...good, id: 'plain', html: '<i>{{time}}</i>' }] });
        expect(kinds['custom:abc']).toEqual({
            kind: 'custom:abc', name: '便签', group: '自制', sizes: [{ w: 2, h: 2 }, { w: 1, h: 1 }], fields: ['character'],
        });
        expect(kinds['custom:plain'].fields).toBeUndefined();
        for (const html of ['{{chat.last}}', '{{schedule.now}}']) {
            expect(launcherWidgetKinds({ launcherCustomWidgets: [{ ...good, html }] })['custom:abc'].fields).toEqual(['character']);
        }
        // 内置表不受影响
        expect(kinds.clock).toBe(BUILTIN_WIDGET_KINDS.clock);
    });

    it('脏数据不抛错：不是数组、条目不是对象、字段类型不对、没有合法尺寸、id 带 #、id 重复', () => {
        const builtinCount = Object.keys(BUILTIN_WIDGET_KINDS).length;
        for (const list of [undefined, null, 'x', 42, {}, { 0: good }]) {
            expect(Object.keys(launcherWidgetKinds({ launcherCustomWidgets: list as never }))).toHaveLength(builtinCount);
        }
        const kinds = launcherWidgetKinds({ launcherCustomWidgets: [
            null, 3, 'str', [],
            { ...good, id: '' }, { ...good, id: 7 }, { ...good, id: 'a#b' },
            { ...good, id: 'n1', name: 5 }, { ...good, id: 'n2', html: null }, { ...good, id: 'n3', css: undefined },
            { ...good, id: 'n4', sizes: '2x2' }, { ...good, id: 'n5', sizes: ['9x9', 3, null] },
            { ...good, id: 'dup', name: '第一个' }, { ...good, id: 'dup', name: '第二个' },
        ] as never });
        expect(Object.keys(kinds).filter(kind => kind.startsWith('custom:'))).toEqual(['custom:dup']);
        expect(kinds['custom:dup'].name).toBe('第一个');
    });
});

describe('newWidgetInstanceId', () => {
    it('5 位 [a-z0-9] 后缀，避开已有 id', () => {
        expect(newWidgetInstanceId('clock', [])).toMatch(/^widget:clock#[a-z0-9]{5}$/);
        expect(newWidgetInstanceId('custom:abc', [])).toMatch(/^widget:custom:abc#[a-z0-9]{5}$/);
        const sequence = [0, 0, 0, 0, 0, 0.999, 0, 0, 0, 0];
        let i = 0;
        const random = () => sequence[i++ % sequence.length];
        // 第一次抽到 aaaaa 撞了，第二次多一位
        expect(newWidgetInstanceId('clock', ['widget:clock#aaaaa'], random)).toBe('widget:clock#9aaaaa');
    });

    it('随机源一直给同一个值也能结束', () => {
        const taken = ['widget:clock#aaaaa', 'widget:clock#aaaaaa'];
        expect(newWidgetInstanceId('clock', taken, () => 0)).toBe('widget:clock#aaaaaaa');
        // random 返回 1（越界）时不会取到 undefined
        expect(newWidgetInstanceId('clock', [], () => 1)).toMatch(/^widget:clock#[a-z0-9]{5}$/);
    });
});
