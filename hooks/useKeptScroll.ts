import { useLayoutEffect, useRef, type UIEvent } from 'react';

/** 打开详情时列表整页卸载，滚动位置随之丢失；记下来，列表重新挂上时还原。 */
export function useKeptScroll(mounted: boolean) {
  const list = useRef<HTMLDivElement>(null);
  const top = useRef(0);
  useLayoutEffect(() => {
    if (mounted && list.current) list.current.scrollTop = top.current;
  }, [mounted]);
  return {
    listProps: { ref: list, onScroll: (event: UIEvent<HTMLDivElement>) => { top.current = event.currentTarget.scrollTop; } },
    scrollToTop: () => {
      top.current = 0;
      if (list.current) list.current.scrollTop = 0;
    },
  };
}
