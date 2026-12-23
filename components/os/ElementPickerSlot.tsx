import React, { Component, lazy, Suspense, type ReactNode } from 'react';
import { useOS } from '../../context/OSContext';
import { trackElementPickFailure } from '../../utils/beautyAnalytics';
import { endElementPick, loadElementPicker, openModals, returnFromElementPick, useElementPickSession } from '../../utils/elementPickSession';

// 只在 loadElementPicker 成功后才会渲染到这里，不会停在加载失败上
const ElementPicker = lazy(loadElementPicker);

/** 拾取器自己出错时按取消收尾。只把它藏掉的话会话一直停在选择中，草稿取不回来，「选择元素」按钮也不再出现。 */
class PickerBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error('[ElementPick] 拾取器出错，已回到编辑器', error);
    this.props.onError();
  }
  render() { return this.state.failed ? null : this.props.children; }
}

/**
 * 关掉仍开着的模态弹窗：编辑器是普通层，会被它们盖住并且 inert。
 * 和按 Esc 一样先发 cancel，让弹窗走自己的关闭逻辑；它不处理时才直接关，close 事件会通知到它。
 */
function closeModalDialogs() {
  for (const dialog of openModals().reverse()) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true })) && dialog.open) dialog.close();
  }
}

/** 「选择元素」的常驻挂点：拾取期间跨 App 存在，结束时回到出发的 App。 */
export default function ElementPickerSlot() {
  const { characters, groups, setActiveCharacterId, openApp, addToast } = useOS();
  const session = useElementPickSession();
  if (session?.phase !== 'picking') return null;
  const { origin, editor } = session;
  const finish = (selector?: string) => {
    if ((origin.characterId && !characters.some(item => item.id === origin.characterId)) || (origin.groupId && !groups.some(item => item.id === origin.groupId))) {
      console.warn('[ElementPick] 出发的聊天已删除，编辑器无法恢复');
      trackElementPickFailure('deleted');
      addToast('原聊天已删除，无法返回编辑器', 'error');
      endElementPick();
      return;
    }
    closeModalDialogs();
    returnFromElementPick(selector);
    if (origin.characterId) setActiveCharacterId(origin.characterId);
    openApp(origin.appId);
  };
  return <PickerBoundary onError={() => finish()}><Suspense fallback={null}><ElementPicker editor={editor} onFinish={finish} /></Suspense></PickerBoundary>;
}
