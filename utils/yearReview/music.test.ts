// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { YearReviewMusic, YearReviewMusicButton, YEAR_REVIEW_MUTED_KEY } from '../../components/yearReview/YearReviewMusic';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';

const players: MockAudio[] = [];
class MockAudio extends EventTarget {
    src = '';
    volume = 1;
    currentTime = 0;
    paused = true;
    loop = false;
    error: MediaError | null = null;
    load = vi.fn();
    removeAttribute(key: string) { if (key === 'src') this.src = ''; }
    constructor() { super(); players.push(this); }
    pause() { this.paused = true; }
    async play() {
        this.paused = false;
        this.dispatchEvent(new Event('playing'));
    }
}

let host: HTMLDivElement;
let root: Root;
let hidden = false;
function render(page: string) {
    act(() => root.render(createElement(YearReviewMusic, {
        children: createElement(YearReviewMusicButton, { key: page }),
    })));
}
const click = () => act(() => host.querySelector('button')!.click());
function visibility(value: boolean) {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
}
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('Audio', MockAudio);
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    hidden = false;
    players.length = 0;
    localStorage.clear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
});

it.each([[0, '01'], [0.99, '02']] as const)('按随机值 %s 只加载 %s，翻页、切后台和静音不会重抽', (value, prefix) => {
    vi.spyOn(Math, 'random').mockReturnValue(value);
    render('选择角色');
    const audio = players[0];
    const url = 'https://raw.githubusercontent.com/qegj567-cloud/SullyOS-assets/main/' +
        encodeURI('bgm/新年总结/' + prefix + '_0_A Letter by the Winter Hearth.mp3');
    expect(audio.src).toBe(url);
    expect(audio.loop).toBe(true);
    expect(audio.volume).toBe(0);
    vi.advanceTimersByTime(1200);
    expect(audio.volume).toBeCloseTo(0.32);
    audio.currentTime = 27;
    vi.mocked(Math.random).mockReturnValue(value < 0.5 ? 0.99 : 0);
    render('合影');
    render('历史报告');
    expect(players).toHaveLength(1);
    expect(audio.src).toBe(url);
    visibility(true);
    expect(audio.paused).toBe(true);
    visibility(false);
    expect(audio.paused).toBe(false);
    click();
    expect(audio.paused).toBe(true);
    expect(audio.volume).toBe(0);
    visibility(true);
    visibility(false);
    expect(audio.paused).toBe(true);
    click();
    expect(audio.currentTime).toBe(27);
    expect(audio.paused).toBe(false);
    act(() => root.render(null));
    expect(audio.paused).toBe(true);
    expect(audio.src).toBe('');
    audio.dispatchEvent(new Event('error'));
    visibility(false);
    vi.advanceTimersByTime(2000);
    expect(audio.src).toBe('');
    expect(audio.volume).toBe(0);
    expect(players).toHaveLength(1);
    render('再次进入');
    expect(players).toHaveLength(2);
    expect(players[1].src).not.toBe(url);
});

it('静音只在当前用户的本机保留，静音或后台进入时不请求音频', () => {
    expect(isSharedSpaceKey(YEAR_REVIEW_MUTED_KEY)).toBe(false);
    expect(privateLocalExcluded(YEAR_REVIEW_MUTED_KEY)).toBe(true);
    visibility(true);
    render('选人');
    expect(players).toHaveLength(0);
    visibility(false);
    click();
    act(() => root.render(null));
    render('重开');
    expect(host.querySelector('button')?.getAttribute('aria-label')).toBe('开启年度报告配乐');
    expect(players).toHaveLength(1);
    click();
    expect(players).toHaveLength(2);
    expect(players[1].paused).toBe(false);
});

it('浏览器拦截后只在下次手势重试一次，退出后解除监听', async () => {
    const blocked = new DOMException('gesture needed', 'NotAllowedError');
    const play = vi.spyOn(MockAudio.prototype, 'play').mockRejectedValueOnce(blocked);
    render('选人');
    await Promise.resolve();
    document.dispatchEvent(new MouseEvent('click'));
    document.dispatchEvent(new KeyboardEvent('keydown'));
    expect(play).toHaveBeenCalledTimes(2);
    expect(players[0].paused).toBe(false);
    visibility(true);
    play.mockRejectedValueOnce(blocked);
    visibility(false);
    await Promise.resolve();
    act(() => root.render(null));
    document.dispatchEvent(new MouseEvent('click'));
    expect(play).toHaveBeenCalledTimes(3);
});

it('镜像切换只重试同一首，静音时不再自动播放', () => {
    render('报告');
    const audio = players[0];
    const file = audio.src.split('/').pop();
    audio.pause();
    audio.dispatchEvent(new Event('error'));
    expect(audio.src).toContain('cdn.jsdelivr.net');
    expect(audio.src.endsWith('/' + file)).toBe(true);
    expect(audio.paused).toBe(false);
    click();
    audio.dispatchEvent(new Event('error'));
    expect(audio.paused).toBe(true);
});
