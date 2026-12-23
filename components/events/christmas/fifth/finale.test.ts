// @vitest-environment jsdom
import { act, createElement as h, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Finale, type Phase } from './Finale';
import { WindowSound } from './sound';
import { Company } from './CompanyScene';

vi.mock('../window/studio', () => ({ paintPane: vi.fn(), frostBase: vi.fn() }));
vi.mock('./sky', () => ({ Sky: () => null, Coffee: () => null }));
vi.mock('./windowPrint', () => ({ WindowPrint: () => null }));

const host = document.createElement('div');
const narration = ['街灯亮了。', '有人在笑。', '隔着玻璃。'];
const advance = vi.fn();
const mount = (phase:Phase, props: Partial<ComponentProps<typeof Finale>> = {}) => act(() => root.render(h(Finale, {
    phase, name:'小雪', narration, wake:'看窗外。', wish:'圣诞快乐。', muted:false, drawing:[],
    onPhase:advance, onDraw:vi.fn(), onExit:vi.fn(), onMute:vi.fn(), onFinish:vi.fn(),
    ...props,
})));
let root: ReturnType<typeof createRoot>;
const pass = (ms:number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (id:string) => act(() => host.querySelector<HTMLButtonElement>('[data-act="'+id+'"]')!.click());

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    advance.mockReset();
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('等待末段时可以画画，不能倒数或重试，失败时仅打开重试确认，成功后仍需手动倒数', () => {
    const onRetryMidnight = vi.fn(), onDraw = vi.fn();
    const pending = { narration: [], wake: '', wish: '', onRetryMidnight, onDraw };
    mount('draw', { ...pending, waitingForMidnight: true });
    expect(host.querySelector<HTMLButtonElement>('[data-act=count]')?.disabled).toBe(true);
    expect(host.querySelector('[data-act=retry-midnight]')).toBeNull();
    click('count');
    pass(6000);
    expect(onDraw).not.toHaveBeenCalled();
    expect(onRetryMidnight).not.toHaveBeenCalled();
    mount('draw', { ...pending, drawing: [] });
    expect(host.querySelector('[data-act=count]')).toBeNull();
    click('retry-midnight');
    expect(onRetryMidnight).toHaveBeenCalledOnce();
    mount('draw', { drawing: [] });
    pass(120000);
    expect(advance).not.toHaveBeenCalled();
    click('count');
    expect(advance.mock.calls).toEqual([['count']]);
});

it('等待选图时不自动画图章，闲话保留原文，随角色自己的画更新', () => {
    const onDraw = vi.fn();
    mount('draw', { waitingForMidnight: true, onDraw });
    pass(5000);
    expect(onDraw).not.toHaveBeenCalled();
    expect(host.querySelector('.fv5-quote')).toBeNull();
    const props = { onDraw, sketches: ['鲸鱼','小狗'] as ('鲸鱼'|'小狗')[], banter: ['  ', '雾又来了。', '', '「窗子凉吗？」'] };
    mount('draw', props);
    const quote = () => host.querySelector('.fv5-quote p')?.textContent;
    expect(quote()).toBe('「雾又来了。」');
    pass(1800);
    const drawing = onDraw.mock.calls[0][0];
    expect(drawing[0].style.motif).toBe('鲸鱼');
    mount('draw', { ...props, drawing });
    pass(4000);
    const second = onDraw.mock.calls[1][0];
    expect(second[1].style.motif).toBe('小狗');
    mount('draw', { ...props, drawing: second });
    expect(quote()).toBe('「窗子凉吗？」');
    pass(60000);
    expect(onDraw).toHaveBeenCalledTimes(2);
});

it.each([0,1,2,3,4,5])('黑幕逐页等点击，选择 %i 仅保留玩家原话，轻触后再叩窗', i => {
    const knock = vi.spyOn(WindowSound.prototype, 'knock');
    const question = i === 5 ? '灯'.repeat(65) + '？' : '第' + (i + 1) + '扇窗，\n你想留哪盏灯？';
    const choices = Array.from({ length: Math.max(3, i + 1) }, (_, j) => '灯'.repeat(15) + j);
    mount('black', { question, choices });
    for (const text of narration) {
        pass(120000);
        expect(host.textContent).toContain(text);
        expect(host.querySelector('.fv5-choices')).toBeNull();
        click('narrate');
    }
    pass(120000);
    const buttons = host.querySelectorAll<HTMLButtonElement>('.fv5-choices button');
    expect(Array.from(buttons, b => b.textContent)).toEqual(choices);
    expect(host.querySelector('#fv5-ask')?.textContent).toBe(question);
    expect(new Set(Array.from(buttons, b => b.style.animationDelay)).size).toBe(choices.length);
    const selected = buttons[i].textContent;
    click('answer-'+i);
    expect(host.querySelector('.fv5-page span')?.textContent).toBe(selected);
    const reply = host.textContent;
    pass(120000);
    expect(host.textContent).toBe(reply);
    expect(host.querySelector('.fv5-choices')).toBeNull();
    expect(advance).not.toHaveBeenCalled();
    expect(knock).not.toHaveBeenCalled();
    click('knock');
    pass(510);
    pass(510);
    expect(knock).toHaveBeenCalledTimes(2);
    expect(advance.mock.calls).toEqual([['return']]);
});

it('黑幕提供配对回应时，选中选项后显示对应银幕回应再叩窗', () => {
    const knock = vi.spyOn(WindowSound.prototype, 'knock');
    const choices = ['恐惧', '悲伤', '幸福', '意义匪浅', '……', '我在过圣诞呢！！！'];
    const replies = ['先停在这一秒里。', '窗外的雪还在下。', '那就把这份暖意留住。', '它确有自己的重量。', '……\n那先安静一会儿。', '好，好，把这一秒还给圣诞。'];
    mount('black', { question: '这份孤独让你感到……', choices, replies });
    for (const _ of narration) click('narrate');
    click('answer-5');
    expect(host.querySelector('.fv5-page span')?.textContent).toBe(replies[5]);
    click('knock');
    pass(510);
    pass(510);
    expect(knock).toHaveBeenCalledTimes(2);
    expect(advance.mock.calls).toEqual([['return']]);
});

it.each([{}, { question:'灯呢？', choices:[] }, { choices:['甲','乙','丙'] }])('旧档缺少完整提问，末句轻触直接叩窗 %j', props => {
    const knock = vi.spyOn(WindowSound.prototype, 'knock');
    mount('black', props);
    for (const line of narration.slice(0, -1)) {
        expect(host.querySelector('.fv5-page span')?.textContent).toBe(line);
        click('narrate');
    }
    pass(120000);
    expect(host.querySelector('.fv5-question')).toBeNull();
    expect(host.querySelector('[data-act=knock] span')?.textContent).toBe(narration.at(-1));
    expect(knock).not.toHaveBeenCalled();
    expect(advance).not.toHaveBeenCalled();
    click('knock');
    pass(510);
    pass(510);
    expect(knock).toHaveBeenCalledTimes(2);
    expect(advance.mock.calls).toEqual([['return']]);
});

it('复明后只留台词，旧档有抬头表情也不出现立绘或姓名，数到四时淡出', () => {
    const pair={name:'小雪',avatar:'',sprites:{happy:'joy.png'},faces:{wake:'happy'},demo:false};
    act(()=>root.render(h(Company.Provider,{value:pair},h(Finale,{
        phase:'return', name:'小雪',narration,wake:'看窗外。',wish:'圣诞快乐。',muted:true,drawing:[],
        onPhase:advance,onDraw:vi.fn(),onExit:vi.fn(),onMute:vi.fn(),onFinish:vi.fn(),
    }))));
    expect(host.querySelector('.fv5-wake[role=status]')?.textContent).toBe('看窗外。');
    expect(host.querySelector('.fm-actor,.fm-aside,.fv5-call,img')).toBeNull();
    expect(host.textContent).not.toContain('小雪');
    pass(3650);
    expect(host.querySelector('.fv5-wake')).toBeNull();
    expect(host.querySelector('.fv5-count')?.textContent).toBe('4');
});

it('和声跨过多个数字，五时整屏渐暗，复明后留出台词阅读时间再接四', () => {
    const chime = vi.spyOn(WindowSound.prototype, 'countdown');
    mount('count');
    for (let n=10; n>5; n--) {
        expect(host.querySelector('.fv5-count')?.getAttribute('data-number')).toBe(String(n));
        expect(host.querySelector('.fv5-count')?.textContent).toBe(String(n));
        expect(host.querySelector('.fv5-curtain')).toBeNull();
        pass(1120);
    }
    expect(host.querySelector('.fv5-count')?.textContent).toBe('5');
    expect(host.querySelector<HTMLElement>('.fv5-curtain')?.style.animationDuration).toBe('2200ms');
    pass(2199);
    expect(advance).not.toHaveBeenCalled();
    pass(1);
    expect(advance.mock.calls).toEqual([['black']]);
    mount('black');
    pass(120000);
    expect(chime.mock.calls.flat()).toEqual([10,7]);
    mount('return');
    expect(host.querySelector<HTMLElement>('.fv5-curtain')?.style.animationDuration).toBe('1150ms');
    pass(1150);
    expect(host.textContent).toContain('看窗外。');
    pass(2499);
    expect(host.querySelector('.fv5-count')).toBeNull();
    pass(1);
    expect(host.querySelector('.fv5-curtain')).toBeNull();
    for (let n=4; n>=1; n--) {
        expect(host.querySelector('.fv5-count')?.textContent).toBe(String(n));
        pass(1120);
    }
    expect(chime.mock.calls.flat()).toEqual([10,7,4,2]);
    expect(advance.mock.calls).toEqual([['black'],['fireworks']]);
});

it('静音时不奏和声，切后台时暂停渐暗，返回后只等剩余时间', () => {
    const chime = vi.spyOn(WindowSound.prototype, 'countdown');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    mount('count', { muted: true });
    for (let i=0; i<5; i++) pass(1120);
    pass(800);
    const visible = (value: boolean) => act(() => {
        hidden.mockReturnValue(!value);
        document.dispatchEvent(new Event('visibilitychange'));
    });
    visible(false);
    expect(host.querySelector('.fv5-scene')?.getAttribute('data-paused')).toBe('true');
    pass(120000);
    expect(advance).not.toHaveBeenCalled();
    visible(true);
    pass(1399);
    expect(advance).not.toHaveBeenCalled();
    pass(1);
    expect(advance.mock.calls).toEqual([['black']]);
    expect(chime).not.toHaveBeenCalled();
});
