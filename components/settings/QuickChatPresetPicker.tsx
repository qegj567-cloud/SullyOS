import React from 'react';
import { useOS } from '../../context/OSContext';
import { useCommitApiConfig } from '../../hooks/useCommitApiConfig';
import { inspectSlotPresetBinding, slotFromPreset } from '../../utils/apiSlots';
import { trackApiSlotCommit, trackQuickPreset } from '../../utils/apiSlotAnalytics';
import ApiPresetPicker from './ApiPresetPicker';

export default function QuickChatPresetPicker({ onDismiss }: { onDismiss: () => void }) {
  const { apiConfig, apiPresets, addToast } = useOS();
  const commit = useCommitApiConfig();
  const binding = inspectSlotPresetBinding(apiConfig, apiPresets);
  const current = binding.status === 'bound' ? binding.preset.id : undefined;
  return <ApiPresetPicker presets={apiPresets} activePresetId={current} onDismiss={() => { trackQuickPreset('取消'); onDismiss(); }}
    helpText="点选后用于全局对话，角色和 App 的独立配置仍然优先。">
    {preset => <button type="button" className="api-preset-option" aria-pressed={preset.id === current} onClick={() => {
      try {
        commit(slotFromPreset(preset));
      } catch {
        trackQuickPreset('保存失败');
        addToast('预设切换未成功，请重试', 'error');
        return;
      }
      trackApiSlotCommit({ slot: '主对话', mode: '绑定预设', result: '已生效' });
      trackQuickPreset('切换成功');
      addToast(`已切换到「${preset.name}」`, 'success');
      onDismiss();
    }}><span className="api-preset-name">{preset.name}</span>
      {preset.id === current && <span className="api-preset-selected">✓<span className="sr-only">使用中</span></span>}
    </button>}
  </ApiPresetPicker>;
}
