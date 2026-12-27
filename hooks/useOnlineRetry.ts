import { useEffect, useRef } from 'react';

/** pending 期间（上次加载失败了）恢复联网时调一次 retry，免得断网时失败的内容要离开页面再进来才回来。 */
export function useOnlineRetry(pending: boolean, retry: () => void) {
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!pending) return;
    const run = () => latest.current();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, [pending]);
}
