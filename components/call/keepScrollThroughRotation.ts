import { isLandscapeViewport } from '../../utils/iosStandalone';

/**
 * 转屏时布局会分几步换完，中间某一步列表可能放得下全部内容，浏览器随即把滚动位置归零。
 * 这里记住离底部的距离，横竖切换后的一小段时间里照它放回去。弹出键盘、拖动窗口大小不处理。
 */
export function keepScrollThroughRotation(node: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}; // 没有它就退回浏览器默认行为
  let width = node.clientWidth, height = node.clientHeight, rotatingUntil = 0, landscape = isLandscapeViewport();
  let gap = node.scrollHeight - node.clientHeight - node.scrollTop;
  const remember = () => {
    // 尺寸对不上说明这次滚动是布局变化挤出来的，不是用户滚的
    if (node.clientWidth !== width || node.clientHeight !== height || Date.now() < rotatingUntil) return;
    gap = node.scrollHeight - node.clientHeight - node.scrollTop;
  };
  const observer = new ResizeObserver(() => {
    if (isLandscapeViewport() !== landscape) {
      landscape = !landscape;
      rotatingUntil = Date.now() + 700;
    }
    width = node.clientWidth;
    height = node.clientHeight;
    if (Date.now() < rotatingUntil) node.scrollTop = node.scrollHeight - node.clientHeight - gap;
  });
  observer.observe(node);
  node.addEventListener('scroll', remember, { passive: true });
  return () => { observer.disconnect(); node.removeEventListener('scroll', remember); };
}
