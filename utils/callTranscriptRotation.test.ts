import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepScrollThroughRotation } from '../components/call/keepScrollThroughRotation';

/** 够用的滚动容器：scrollTop 像浏览器一样按内容和可见高度截断。 */
class FakeScroller extends EventTarget {
  top = 0;
  constructor(public clientWidth: number, public clientHeight: number, public scrollHeight: number) { super(); }
  get scrollTop() { return Math.max(0, Math.min(this.top, this.scrollHeight - this.clientHeight)); }
  set scrollTop(value: number) { this.top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); }
}

function mount() {
  let resized = () => {};
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resized = callback; } observe() {} disconnect() {} });
  const viewport = { innerWidth: 667, innerHeight: 375, screen: { width: 375, height: 667 } };
  vi.stubGlobal('window', viewport);
  const node = new FakeScroller(600, 100, 400);
  keepScrollThroughRotation(node as unknown as HTMLElement);
  const scroll = (top: number) => { node.scrollTop = top; node.dispatchEvent(new Event('scroll')); };
  const resize = (width: number, height: number, content: number, view = [375, 667]) => {
    [viewport.innerWidth, viewport.innerHeight] = view;
    Object.assign(node, { clientWidth: width, clientHeight: height, scrollHeight: content });
    node.top = node.scrollTop;
    resized();
    node.dispatchEvent(new Event('scroll'));
  };
  return { node, scroll, resize };
}

describe('通话字幕转屏后的滚动位置', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('中途内容一度全部放得下，转完仍停在最新一句', () => {
    const { node, scroll, resize } = mount();
    scroll(300);
    resize(350, 600, 500);
    expect(node.scrollTop).toBe(0);
    resize(350, 140, 500);
    expect(node.scrollTop).toBe(360);
  });

  it('翻到前面时按离底部的距离放回去', () => {
    const { node, scroll, resize } = mount();
    scroll(100);
    resize(350, 600, 500);
    resize(350, 140, 500);
    expect(node.scrollTop).toBe(160);
  });

  it.each([
    ['弹出键盘', 600, 40, 400, [667, 200]],
    ['拖动窗口宽度', 500, 100, 450, [560, 375]],
  ])('%s不算转屏，不动滚动位置', (_name, width, height, content, view) => {
    const { node, scroll, resize } = mount();
    scroll(100);
    resize(width, height, content, view);
    expect(node.scrollTop).toBe(100);
  });
});
