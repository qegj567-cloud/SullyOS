import { describe, expect, it, vi } from 'vitest';
import type { Anniversary, BankTransaction, ScheduleSlot } from '../types';
import {
    PREVIEW_MESSAGE_TEXT,
    WIDGET_TEMPLATE_KEYS,
    buildWidgetTemplateValues,
    formatWidgetMessageTime,
    monthLedgerTotals,
    pickAnniversary,
    resolveWidgetCharacter,
    scheduleCurrentAndNext,
    widgetBadgeText,
} from './launcherWidgetData';

const anni = (id: string, date: string): Anniversary => ({ id, title: id, date, charId: 'c1' });
const tx = (amount: number, dateStr: string, type?: 'income' | 'expense'): BankTransaction =>
    ({ id: `${dateStr}-${amount}`, amount, dateStr, timestamp: 0, note: '', ...(type ? { type } : {}) } as BankTransaction);

describe('resolveWidgetCharacter', () => {
    const chars = [{ id: 'a', name: '小明' }, { id: 'b', name: '小红' }];
    it('设置里指定的角色优先，其次当前聊天角色，再次第一个', () => {
        expect(resolveWidgetCharacter(chars, 'b', 'a')?.id).toBe('b');
        expect(resolveWidgetCharacter(chars, 'gone', 'b')?.id).toBe('b');
        expect(resolveWidgetCharacter(chars, undefined, 'gone')?.id).toBe('a');
    });
    it('没有角色返回 null', () => {
        expect(resolveWidgetCharacter([], 'a', 'a')).toBeNull();
    });
});

describe('pickAnniversary', () => {
    const today = '2026-11-30';
    it('挑今天及以后最近的一条', () => {
        const pick = pickAnniversary([anni('远', '2027-02-01'), anni('近', '2026-12-05'), anni('过', '2026-11-29')], today);
        expect(pick?.anniversary.id).toBe('近');
        expect(pick?.state).toBe('future');
        expect(pick?.label).toBe('还有 5 天');
    });
    it('今天的那条算「就是今天」', () => {
        const pick = pickAnniversary([anni('明', '2026-12-01'), anni('今', today)], today);
        expect(pick).toMatchObject({ days: 0, state: 'today' });
        expect(pick?.label).toBe('就是今天');
    });
    it('没有未来的就挑最近过去的一条', () => {
        const pick = pickAnniversary([anni('久', '2025-01-01'), anni('上周', '2026-11-23')], today);
        expect(pick).toMatchObject({ days: -7, state: 'past' });
        expect(pick?.label).toBe('已过去 7 天');
    });
    it('日期写错的跳过，全没有返回 null', () => {
        expect(pickAnniversary([anni('坏', 'not-a-date')], today)).toBeNull();
        expect(pickAnniversary([], today)).toBeNull();
    });
    it('自动年度倒数与模板共用日期；固定累计记录被删除后不替换成其他记录', () => {
        const elapsed: Anniversary = { ...anni('相识', '2026-11-28'), kind: 'elapsed' };
        const annual: Anniversary = { ...anni('生日', '2000-12-01'), kind: 'annual' };
        const events = [elapsed, annual];
        const automatic = pickAnniversary(events, today);
        expect(automatic).toMatchObject({ anniversary: annual, days: 1, state: 'future' });
        expect(buildWidgetTemplateValues({ now: new Date(), anniversary: automatic })['anniversary.date']).toBe('2026-12-01');
        expect(pickAnniversary(events, today, elapsed.id)).toMatchObject({ anniversary: elapsed, days: 2, state: 'elapsed' });
        expect(pickAnniversary([annual], today, elapsed.id)).toBeNull();
    });
});

describe('monthLedgerTotals', () => {
    it('只算本月，没有 type 的旧流水算支出', () => {
        const totals = monthLedgerTotals([
            tx(10.1, '2026-11-02'), tx(20.2, '2026-11-15', 'expense'), tx(100, '2026-11-20', 'income'), tx(999, '2026-10-31'),
        ], '2026-11');
        expect(totals).toEqual({ expense: 30.3, income: 100, balance: 69.7 });
    });
    it('没有流水全是 0', () => {
        expect(monthLedgerTotals([], '2026-11')).toEqual({ expense: 0, income: 0, balance: 0 });
    });
});

describe('scheduleCurrentAndNext', () => {
    const slots = [{ startTime: '08:00', activity: '早' }, { startTime: '12:00', activity: '午' }] as ScheduleSlot[];
    it('第一项还没开始时没有当前项，下一项是第一项', () => {
        expect(scheduleCurrentAndNext(slots, -1)).toEqual({ current: null, next: slots[0] });
    });
    it('最后一项之后没有下一项', () => {
        expect(scheduleCurrentAndNext(slots, 1)).toEqual({ current: slots[1], next: null });
    });
});

describe('formatWidgetMessageTime', () => {
    const now = new Date(2026, 10, 30, 21, 0);
    it('今天显示 HH:mm，今年更早显示 M/D，往年带年份', () => {
        expect(formatWidgetMessageTime(new Date(2026, 10, 30, 8, 5).getTime(), now)).toBe('08:05');
        expect(formatWidgetMessageTime(new Date(2026, 2, 7, 8, 5).getTime(), now)).toBe('3/7');
        expect(formatWidgetMessageTime(new Date(2025, 11, 31).getTime(), now)).toBe('2025/12/31');
        expect(formatWidgetMessageTime(0, now)).toBe('');
    });
    it('角标超过 99 显示 99+', () => {
        expect(widgetBadgeText(3)).toBe('3');
        expect(widgetBadgeText(120)).toBe('99+');
    });
});

describe('buildWidgetTemplateValues', () => {
    const expectedKeys = [...WIDGET_TEMPLATE_KEYS].sort();
    const now = new Date(2026, 10, 30, 9, 7);

    it('键表与约定的一致', () => {
        expect(WIDGET_TEMPLATE_KEYS).toEqual([
            'time.hhmm', 'date.month', 'date.day', 'date.weekday', 'user.name', 'char.name', 'char.avatar',
            'chat.lastMessage', 'chat.lastTime', 'chat.unread',
            'schedule.time', 'schedule.activity', 'schedule.emoji', 'schedule.location', 'schedule.nextTime', 'schedule.nextActivity',
            'mood.label', 'mood.emoji', 'bank.currency', 'bank.expense', 'bank.income', 'bank.balance',
            'anniversary.title', 'anniversary.days', 'anniversary.date', 'anniversary.state',
        ]);
    });

    it('什么数据都没有时也正好产出这张表的键，值都是字符串', () => {
        const values = buildWidgetTemplateValues({ now });
        expect(Object.keys(values).sort()).toEqual(expectedKeys);
        expect(Object.values(values).every(v => typeof v === 'string')).toBe(true);
        expect(values['chat.unread']).toBe('');
        expect(values['time.hhmm']).toBe('09:07');
        expect(values['date.weekday']).toBe('周一');
    });

    it('数据齐全时键集合不变，值按约定格式化', () => {
        const values = buildWidgetTemplateValues({
            now,
            userName: '小明',
            charName: '小红',
            avatarUrl: 'https://example.com/a.png',
            unread: 0,
            lastMessage: { text: '晚安', timestamp: new Date(2026, 10, 30, 8, 0).getTime() },
            schedule: { current: { startTime: '09:00', activity: '散步', emoji: '🌿', location: '河边' }, next: { startTime: '12:00', activity: '午饭' } },
            mood: { label: '开心', emoji: '☀️' },
            ledger: { currency: '$', expense: 12.5, income: 0, balance: -12.5 },
            anniversary: { anniversary: anni('纪念', '2026-11-20'), date: '2026-11-20', days: -10, state: 'past', label: '已过去 10 天' },
        });
        expect(Object.keys(values).sort()).toEqual(expectedKeys);
        expect(values).toMatchObject({
            'char.avatar': '',
            'chat.unread': '0',
            'chat.lastTime': '08:00',
            'schedule.nextActivity': '午饭',
            'bank.expense': '12.5',
            'bank.balance': '-12.5',
            'anniversary.days': '10',
            'anniversary.state': 'past',
        });
        expect(buildWidgetTemplateValues({ now, avatarUrl: 'blob:abc' })['char.avatar']).toBe('blob:abc');
    });

    // 头像会被放进内联样式的 url(...)，HTML 转义管不住右括号，一个 ) 就能把后面的文字变成新的 CSS 声明
    it('头像地址带括号、引号、反斜杠、空白或尖括号时一律给空串', () => {
        const avatar = (avatarUrl: string) => buildWidgetTemplateValues({ now, avatarUrl })['char.avatar'];
        expect(avatar('data:image/png;base64,iVBORw0KGgo+/=')).toBe('data:image/png;base64,iVBORw0KGgo+/=');
        expect(avatar('blob:https://sully.example/0b1c-22')).toBe('blob:https://sully.example/0b1c-22');
        for (const bad of [
            'data:image/png;base64,AA);background:url(https://x/a',
            'data:image/png,(x',
            'data:image/svg+xml,"x"',
            "blob:x'y",
            'data:image/png;base64,A\\29',
            'data:image/png;base64,A A',
            'data:image/png;base64,A\nA',
            'data:image/svg+xml,<svg>',
        ]) expect(avatar(bad), bad).toBe('');
    });
});

// 美化分享预览走 renderToStaticMarkup、不跑 effect：五个组件每个尺寸都要同步排出示例内容，且图片只走 TokenImg
describe('桌面信息组件的静态预览', () => {
    it('每个尺寸都同步渲染出内容，不是空白或加载态', async () => {
        vi.doMock('../context/OSContext', () => ({
            isPaperWallpaper: () => false,
            useOS: () => ({
                theme: {}, characters: [{ id: 'c1', name: '小明', avatar: '', description: '' }], activeCharacterId: null,
                unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true, virtualTime: { hours: 9, minutes: 0, day: 'Mon' },
                userProfile: { name: '小明' }, openApp: () => {}, setActiveCharacterId: () => {},
            }),
        }));
        const { renderToStaticMarkup } = await import('react-dom/server');
        const { createElement } = await import('react');
        const widgets = {
            chatShortcut: [(await import('../components/launcher/widgets/ChatShortcutWidget')).default, ['1x1', '2x1'], '小明'],
            chatPreview: [(await import('../components/launcher/widgets/ChatPreviewWidget')).default, ['2x2', '4x2'], PREVIEW_MESSAGE_TEXT],
            charStatus: [(await import('../components/launcher/widgets/CharStatusWidget')).default, ['2x2', '4x1'], '在咖啡馆看书'],
            bankMonth: [(await import('../components/launcher/widgets/BankMonthWidget')).default, ['2x2', '2x1'], '¥1286.5'],
            anniversary: [(await import('../components/launcher/widgets/AnniversaryWidget')).default, ['2x2', '2x1'], '第一次见面'],
        } as const;
        for (const [kind, [Widget, sizes, expected]] of Object.entries(widgets)) {
            for (const text of sizes) {
                const [w, h] = text.split('x').map(Number);
                const html = renderToStaticMarkup(createElement(Widget, { id: `widget:${kind}`, size: { w, h }, config: {}, editing: false, staticPreview: true }));
                expect(html, `${kind} ${text}`).toContain(expected);
                expect(html).toContain(`data-widget-kind="${kind}"`);
                expect(html).toMatch(/^<button[^>]*class="sully-widget-card/);
            }
        }
        vi.doUnmock('../context/OSContext');
    });
});

describe('桌面信息组件的图片', () => {
    it('头像只走 TokenImg，源码里没有裸 <img>（头像可能是 blobref 令牌）', async () => {
        const { readFileSync, readdirSync } = await import('node:fs');
        const path = await import('node:path');
        const dir = path.resolve(__dirname, '../components/launcher');
        const files = ['WidgetCard.tsx', ...readdirSync(path.join(dir, 'widgets')).map(name => `widgets/${name}`)];
        const read = (file: string) => readFileSync(path.join(dir, file), 'utf8');
        // 照片组件的令牌先经 useLauncherImage 换成地址再交给 <img>，进出 App 时沿用已取到的图
        const photo = 'widgets/PhotoWidget.tsx';
        for (const file of files.filter(name => name !== photo)) expect(read(file), file).not.toMatch(/<img\b/);
        expect(read(photo)).toContain('const { src } = useLauncherImage(image);');
        expect(read(photo).match(/<img\b[^>]*/g)).toEqual([expect.stringContaining('<img src={src} ')]);
    });
});
