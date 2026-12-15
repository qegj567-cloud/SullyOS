import React from 'react';

/**
 * 每个常驻浮层单独使用一个边界。加载期间和失败后都保留前台页面，
 * 不触发 App 的整页刷新，也不把错误对象或通知内容写进状态和统计。
 */
export default class OptionalOverlayBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return null;
    return <React.Suspense fallback={null}>{this.props.children}</React.Suspense>;
  }
}
