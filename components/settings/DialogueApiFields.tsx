import { ApiInput, ApiSecretInput } from './ApiInput';
import React, { useEffect, useRef, useState } from 'react';
import SettingsSelect from './SettingsSelect';
import ModelPicker from './ModelPicker';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import Switch from '../os/Switch';
import { FIELD_CLASS, FIELD_HELP_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import './dialogueApiFields.css';
import type { DialogueApiConfig } from '../../types';
import { llmApiType } from '../../utils/llmEndpoint';
import { REASONING_EFFORTS, REASONING_EFFORT_LABELS, normalizeReasoningEffort } from '../../utils/reasoningEffort';

const REASONING_OPTIONS = [
  { value: 'auto', label: '自动', description: '不额外指定' },
  ...REASONING_EFFORTS.map(value => ({ value, label: REASONING_EFFORT_LABELS[value] })),
];

export default function DialogueApiFields({
  value,
  onChange,
  fetchModels,
  isLoadingModels,
  models = [],
  onSelectModel,
  onUrlBlur,
  onFieldBlur,
  invalidFields = [],
  hideOutputLimit = false,
}: {
  value: DialogueApiConfig;
  onChange: (patch: Partial<DialogueApiConfig>) => void;
  fetchModels: () => Promise<boolean | undefined>;
  isLoadingModels: boolean;
  models?: string[];
  onSelectModel: (model: string) => void;
  onUrlBlur?: () => void;
  onFieldBlur?: () => void;
  /** 没填好的必填项，输入框标红 */
  invalidFields?: readonly ('name' | 'url' | 'model')[];
  /** 输出上限不在这里填（识图是固定的，协同工作有自己的设置），不显示输入框 */
  hideOutputLimit?: boolean;
}) {
  const {
    baseUrl: localUrl,
    apiKey: localKey,
    model: localModel,
    stream: localStream = false,
    temperature: localTemperature = 0.85,
  } = value;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelDraft, setModelDraft] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const modelButton = useRef<HTMLButtonElement>(null);
  const pickerVersion = useRef(0);
  const openPicker = () => {
    pickerVersion.current++;
    setModelDraft(localModel);
    setPickerOpen(true);
  };
  const closePicker = () => setPickerOpen(false);
  useLocalBackHandler(() => { closePicker(); return true; }, 110, pickerOpen);
  useEffect(() => {
    if (!pickerOpen) return;
    const element = dialog.current!;
    // React 18 的 autoFocus 不会写成 DOM 属性，showModal() 就会把焦点交给第一个输入框，
    // 手机上一点开就弹输入法、弹窗被挤到只剩一行。焦点先落在弹窗本身，要手输模型名时再点输入框。
    element.setAttribute('autofocus', '');
    element.showModal();
    element.focus({ preventScroll: true });
    return () => {
      element.close();
      modelButton.current?.focus({ preventScroll: true });
    };
  }, [pickerOpen]);
  const [showApiAdvanced, setShowApiAdvanced] = useState(false);
  const setLocalUrl = (baseUrl: string) => onChange({ baseUrl });
  const setLocalKey = (apiKey: string) => onChange({ apiKey });
  const setLocalTemperature = (temperature: number) => onChange({ temperature });
  const currentApiType = llmApiType(value);
  const modelLabel = Array.from(localModel || '选择模型…');
  const midpoint = Math.ceil(modelLabel.length / 2);

  return (
    <div className="dialogue-api-fields text-slate-800">
      <div className="api-field-row"><span>接口类型</span>
        <SettingsSelect label="接口类型" value={currentApiType} onChange={next => {
          const nextType = next as 'openai' | 'anthropic';
          const patch: Partial<DialogueApiConfig> = { apiType: nextType };
          if (nextType === 'anthropic' && typeof value.temperature === 'number' && value.temperature > 1) patch.temperature = 1;
          onChange(patch);
        }} options={[{ value: 'openai', label: 'OpenAI 兼容', description: '适用于支持 OpenAI 格式的接口' }, { value: 'anthropic', label: 'Anthropic 原生 Messages', description: '适用于原生 Messages 接口' }]} />
      </div>
      {currentApiType === 'anthropic' && (
        <p className="text-xs text-slate-500 leading-relaxed">
          直连服务商，启用 5 分钟 Prompt Caching；首次写入缓存也会计费，能否命中取决于模型、长度与前缀是否相同。支持填写根地址、/v1 或完整 /v1/messages。主动消息 2.0 在 Worker 自动更新完成后可用，无需手动重连。
        </p>
      )}
      <div className="api-field-row" data-api-field="base-url">
        <label>URL</label>
        <ApiInput
          type="text"
          value={localUrl}
          onChange={(e) => setLocalUrl(e.target.value)}
          onBlur={() => {
            onUrlBlur?.();
            onFieldBlur?.();
          }}
          placeholder="https://..."
          aria-invalid={invalidFields.includes('url') || undefined}
          className={`${FIELD_CLASS} font-mono`}
        />
      </div>

      <div className="api-field-row">
        <label>Key</label>
        <ApiSecretInput
          value={localKey}
          onApply={next => setLocalKey(next)}
          placeholder="sk-...（本地免密模型可留空）"
          className={`${FIELD_CLASS} font-mono text-left`}
        />
      </div>

      <div className="api-field-row">
        <span>模型</span>
        <div className="min-w-0">
          <button ref={modelButton} type="button" aria-label="模型" aria-haspopup="dialog" aria-expanded={pickerOpen}
            title={localModel || '选择模型…'} onClick={openPicker} aria-invalid={invalidFields.includes('model') || undefined}
            className={`${FIELD_CLASS} flex justify-between items-center gap-2`}>
            <span className="flex min-w-0 flex-1 whitespace-nowrap font-mono text-left" dir="ltr">
              <span className="min-w-0 truncate">{modelLabel.slice(0, midpoint).join('')}</span>
              <span className="min-w-0 overflow-hidden" dir="rtl"><bdi dir="ltr">{modelLabel.slice(midpoint).join('')}</bdi></span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-slate-400 shrink-0"><path d="m5 7 5 5 5-5-1-1-4 4-4-4z" /></svg>
          </button>
          <button
            type="button"
            onClick={async () => {
              const version = pickerVersion.current;
              if (await fetchModels() && version === pickerVersion.current) openPicker();
            }}
            disabled={isLoadingModels}
            className="relative before:absolute before:-inset-x-2 before:-top-1.5 before:-bottom-3.5 before:content-[''] mt-1.5 mr-1 block ml-auto text-xs text-primary-text font-bold disabled:opacity-50"
          >
            {isLoadingModels ? '正在拉取…' : '刷新模型列表'}
          </button>
        </div>
        {pickerOpen && (
          <dialog ref={dialog} aria-label="选择模型" tabIndex={-1} autoFocus className="api-model-dialog"
            onCancel={event => { event.preventDefault(); closePicker(); }}
            onClick={event => { if (event.target === event.currentTarget) closePicker(); }}>
            <div className="api-model-sheet text-slate-800 px-6 py-6">
              <h3 className="text-lg font-bold text-center mb-4">选择模型</h3>
              <ModelPicker availableModels={models} localModel={modelDraft} setLocalModel={setModelDraft}
                confirmModelPicker={model => { onSelectModel(model.trim()); closePicker(); }} />
              <button type="button" onClick={closePicker} className="mt-4 w-full py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl">关闭</button>
            </div>
          </dialog>
        )}
      </div>

      <div className="border-t border-slate-100">
        <button
          type="button"
          onClick={() => setShowApiAdvanced((v) => !v)}
          className="flex w-full min-h-[44px] items-center gap-1.5 text-left text-[13px] font-semibold text-slate-600 transition-colors hover:text-slate-800"
        >
          <span>高级（不建议修改）</span>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
            className={`ml-auto w-4 h-4 text-slate-400 transition-transform ${showApiAdvanced ? 'rotate-180' : ''}`}
          >
            <path
              fillRule="evenodd"
              d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
        {showApiAdvanced && (
          <div className="space-y-3 pb-1">
            <p className="text-xs text-slate-500 leading-relaxed">
              通常保持默认即可；如接口有输出额度或流式要求，可按服务商说明调整。
            </p>
            {!hideOutputLimit && <label className="block">
              <span className={FIELD_LABEL_CLASS}>最大生成 Token（max_tokens）</span>
              <input
                type="number"
                min={1}
                step={1}
                value={value.maxTokens ?? ''}
                placeholder="留空使用当前功能的默认设置"
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    onChange({ maxTokens: undefined });
                    return;
                  }
                  const n = Number(raw);
                  if (Number.isSafeInteger(n) && n > 0) onChange({ maxTokens: n });
                }}
                onBlur={() => onFieldBlur?.()}
                className={FIELD_CLASS}
              />
              <span className={`block ${FIELD_HELP_CLASS}`}>
                限制一次请求的输出量。功能单独配置了 API 时，以该处填写的值为准；跟随主 API 时，日程、归档等长内容不低于自身的默认值。额度过小可能截断回复；历史输入超限仍需调整上下文或归档。
              </span>
            </label>}
            <div>
              <span className={FIELD_LABEL_CLASS}>推理强度（Reasoning Effort）</span>
              <SettingsSelect label="推理强度" value={value.reasoningEffort ?? 'auto'} options={REASONING_OPTIONS}
                onChange={next => onChange({ reasoningEffort: normalizeReasoningEffort(next) })} />
              <span className={`block ${FIELD_HELP_CLASS}`}>
                强度越高，回复越慢，用量也越多。实际档位以模型支持为准，部分模型和中转不支持调整；部分模型使用工具时不指定强度。
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="text-sm font-semibold text-slate-700">流式输出 (Stream)</span>
                <p className="text-xs text-slate-500 mt-0.5">仅在你的 API 强制要求时打开</p>
              </div>
              <Switch checked={localStream} onChange={() => onChange({ stream: !localStream })} aria-label="流式输出 (Stream)" />
            </div>
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-700">温度 (Temperature)</span>
                <span className="text-[13px] font-mono text-primary-text">{localTemperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0"
                max={currentApiType === 'anthropic' ? '1' : '2'}
                step="0.05"
                value={localTemperature}
                onChange={(e) => setLocalTemperature(parseFloat(e.target.value))}
                onBlur={() => onFieldBlur?.()}
                onMouseUp={() => onFieldBlur?.()}
                onTouchEnd={() => onFieldBlur?.()}
                className="w-full accent-primary mt-2"
              />
              <p className="text-xs text-slate-500 mt-0.5">默认 0.85；用于支持此配置的角色回复</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
