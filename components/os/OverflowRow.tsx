import React from 'react';

type Edges = { start: boolean; end: boolean };

/**
 * 横向可滑的一排（页签栏、筛选条）。放不下时，被截断的那头渐隐并露出箭头，点箭头往那头翻大半屏。
 * 这类行普遍隐藏了滚动条：没有提示时，挤出屏幕的项用户既看不到，也不知道这一排能滑。
 * 只渐隐不够：被挤出去的项可能正好整个落在边缘外，渐隐的只是空白，所以一定带箭头。
 */
const OverflowRow = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & {
  /** 外层定位壳的类名：原来这一排在 flex 布局里占位（flex-1、min-w-0 之类）时挪到这里 */
  wrapperClassName?: string;
  /** 箭头颜色，深色底上换浅色 */
  arrowClassName?: string;
}>(function OverflowRow({ className, style, wrapperClassName, arrowClassName = 'text-slate-400', children, ...rest }, forwardedRef) {
  const rowRef = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(forwardedRef, () => rowRef.current!, []);
  const [edges, setEdges] = React.useState<Edges>({ start: false, end: false });

  // 内容或外部布局变了才重新测量、绑定观察器。箭头和遮罩自身的更新
  // 不能再触发同步测量，否则宽度在溢出临界点来回变化会递归更新。
  React.useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const update = () => {
      const start = row.scrollLeft > 1;
      const end = row.scrollLeft < row.scrollWidth - row.clientWidth - 1;
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end });
    };
    update();
    row.addEventListener('scroll', update, { passive: true });
    // 测试环境（jsdom）没有 ResizeObserver
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (resize) { resize.observe(row); for (const child of Array.from(row.children)) resize.observe(child); }
    return () => { row.removeEventListener('scroll', update); resize?.disconnect(); };
  }, [children, className, style, wrapperClassName]);

  const fade = edges.start || edges.end
    // 箭头底下（24px）完全透明，再往里渐显，箭头不压在字上
    ? `linear-gradient(to right, ${edges.start ? 'transparent 24px, #000 48px' : '#000, #000'}, ${edges.end ? '#000 calc(100% - 48px), transparent calc(100% - 24px)' : '#000'})`
    : undefined;
  const page = (direction: 1 | -1) => {
    const row = rowRef.current;
    row?.scrollBy({ left: direction * row.clientWidth * 0.7, behavior: 'smooth' });
  };
  const arrow = (direction: 1 | -1) => <span
    aria-hidden="true"
    onClick={() => page(direction)}
    className={`absolute inset-y-0 ${direction > 0 ? 'right-0' : 'left-0'} flex w-6 cursor-pointer items-center justify-center ${arrowClassName}`}
  >
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-3.5 w-3.5">
      <path strokeLinecap="round" strokeLinejoin="round" d={direction > 0 ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'} />
    </svg>
  </span>;

  return <div className={`relative ${wrapperClassName ?? ''}`}>
    <div ref={rowRef} className={className} style={fade ? { ...style, WebkitMaskImage: fade, maskImage: fade } : style} {...rest}>{children}</div>
    {edges.start && arrow(-1)}
    {edges.end && arrow(1)}
  </div>;
});

export default OverflowRow;
