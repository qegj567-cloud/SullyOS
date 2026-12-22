import React, { lazy, Suspense } from 'react';
import { useOS } from '../../context/OSContext';
import { trackElementPick } from '../../utils/beautyAnalytics';
import { endElementPick, loadElementPicker, returnFromElementPick, useElementPickSession } from '../../utils/elementPickSession';

// 只在 loadElementPicker 成功后才会渲染到这里，不会停在加载失败上
const ElementPicker = lazy(loadElementPicker);

/** 「选择元素」的常驻挂点：拾取期间跨 App 存在，结束时回到出发的 App。 */
export default function ElementPickerSlot() {
  const { characters, groups, setActiveCharacterId, openApp, addToast } = useOS();
  const session = useElementPickSession();
  if (session?.phase !== 'picking') return null;
  const { origin, editor } = session;
  const finish = (selector?: string) => {
    if (!selector) trackElementPick('cancel', editor);
    if ((origin.characterId && !characters.some(item => item.id === origin.characterId)) || (origin.groupId && !groups.some(item => item.id === origin.groupId))) {
      console.warn('[ElementPick] 出发的聊天已删除，编辑器无法恢复');
      addToast('原聊天已删除，无法返回编辑器', 'error');
      endElementPick();
      return;
    }
    returnFromElementPick(selector);
    if (origin.characterId) setActiveCharacterId(origin.characterId);
    openApp(origin.appId);
  };
  return <Suspense fallback={null}><ElementPicker editor={editor} onFinish={finish} /></Suspense>;
}
