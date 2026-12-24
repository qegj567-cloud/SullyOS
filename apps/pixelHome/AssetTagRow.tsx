import React, { useLayoutEffect, useRef, useState } from 'react';

/** 标签之间 4px，另留 1px 给浏览器的宽度取整 */
const GAP = 5;
/** 「+99」的宽度 */
const MORE_WIDTH = 22;

/** 一行放得下几个标签；放不下时先留出「+N」的位置，至少显示一个（过长时截断）。 */
function countFitting(widths: number[], available: number): number {
  if (widths.reduce((sum, width) => sum + width + GAP, -GAP) <= available) return widths.length;
  let used = MORE_WIDTH, count = 0;
  while (used + GAP + widths[count] <= available) used += GAP + widths[count++];
  return Math.max(1, count);
}

/** 素材卡片上的只读标签，固定占一行：卡片只有一百来像素宽，换行会让标签比预览图还高。编辑在 AssetEditSheet 里。 */
const AssetTagRow: React.FC<{ tags: string[] }> = ({ tags }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(tags.length);

  useLayoutEffect(() => {
    const row = rowRef.current!;
    const chips = Array.from(row.querySelectorAll<HTMLElement>('[data-tag]'));
    // scrollWidth 是文字的完整宽度，不受截断影响
    const measure = () => setVisible(countFitting(chips.map(chip => chip.scrollWidth), row.clientWidth));
    measure();
    // 测试环境（jsdom）没有 ResizeObserver
    if (typeof ResizeObserver === 'undefined') return;
    // 标签也要盯：字体加载完后宽度会变，行宽不变
    const observer = new ResizeObserver(measure);
    for (const element of [row, ...chips]) observer.observe(element);
    return () => observer.disconnect();
  }, [tags]);

  return (
    <div ref={rowRef} className="flex gap-1 h-4 overflow-hidden text-[10px] leading-4">
      {tags.map((tag, index) => (
        // 放不下的留在页面里量宽度
        <span key={tag} data-tag className={`min-w-0 truncate px-1.5 rounded bg-slate-700 text-slate-300 ${index < visible ? '' : 'invisible absolute'}`}>{tag}</span>
      ))}
      {visible < tags.length && <span className="shrink-0 text-slate-400">+{tags.length - visible}</span>}
    </div>
  );
};

export default AssetTagRow;
