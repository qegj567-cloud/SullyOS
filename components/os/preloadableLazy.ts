import React, { createElement, lazy, useState } from 'react';
import { markModuleLoadError } from '../../utils/chunkLoadRecovery';

export type PreloadableLazy = React.FC<any> & {
  preload: () => Promise<unknown>;
};

/**
 * React.lazy with an explicit, retryable preload hook.
 *
 * Keep the module promise outside React's private lazy payload. A speculative
 * preload that fails can then be retried when the user actually opens the App,
 * instead of leaving React.lazy permanently rejected or pending.
 *
 * 已经加载好的模块直接同步渲染，不经过 React.lazy：它第一次渲染总要先挂起一轮。
 * 接听来电靠这一点在同一次点按里挂载电话页（components/call/IncomingCallHost.tsx）。
 */
export const createPreloadableLazy = (
  factory: () => Promise<{ default: React.ComponentType<any> }>,
): PreloadableLazy => {
  let request: Promise<{ default: React.ComponentType<any> }> | null = null;
  let loaded: React.ComponentType<any> | null = null;

  const load = () => {
    if (!request) {
      const nextRequest = factory();
      request = nextRequest;
      void nextRequest.then(module => { loaded = module.default; }, error => {
        markModuleLoadError(error);
        if (request === nextRequest) request = null;
      });
    }
    return request;
  };

  const LazyComponent = lazy(load);
  const Component: PreloadableLazy = Object.assign((props: any) => {
    // 挂载时定下用哪个，中途不换：换了会整棵重新挂载
    const [Resolved] = useState<React.ComponentType<any>>(() => loaded ?? LazyComponent);
    return createElement(Resolved, props);
  }, { preload: load });
  return Component;
};
