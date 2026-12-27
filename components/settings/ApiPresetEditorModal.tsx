import { ApiInput } from './ApiInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { APIConfig, ApiPreset, DialogueApiConfig } from '../../types';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { fetchLlm } from '../../utils/anthropicApi';
import { normalizeApiBaseUrl, normalizeApiModel } from '../../utils/apiConfigNormalize';
import {
  classifyApiTestError,
  trackApiConnectionTest,
  trackApiPresetAction,
  type ApiSlotAnalyticsName,
} from '../../utils/apiSlotAnalytics';
import {
  readCachedModelsForEndpoint,
  validateApiSlotDraft,
  writeCachedModelsForEndpoint,
} from '../../utils/apiSlots';
import { collectPresetUsageSummary, type PresetUsageSummary } from '../../utils/apiSlotSync';
import { dialogueMaxTokens, pickDialogueApi } from '../../utils/characterApi';
import { llmApiType, normalizeLlmBaseUrl } from '../../utils/llmEndpoint';
import { extractModelIds } from '../../utils/modelList';
import { extractContent, safeResponseJson } from '../../utils/safeApi';
import { isOutputLimitError, outputLimitTestMessage } from '../../utils/outputLimit';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import { FIELD_CLASS } from '../os/fieldStyles';
import DialogueApiFields from './DialogueApiFields';
import ApiSaveFeedback from './ApiSaveFeedback';
import ApiPresetPicker from './ApiPresetPicker';

export interface ApiPresetEditorModalProps {
  isOpen: boolean;
  inline?: boolean;
  customTestRunner?: (api: DialogueApiConfig) => Promise<string>;
  testSlotName?: ApiSlotAnalyticsName;
  testMeta?: { appId?: string; appName?: string; charId?: string; charName?: string };
  mode: 'create' | 'edit';
  preset?: ApiPreset | null;
  initialConfig?: DialogueApiConfig | null;
  initialName?: string;
  initialGroup?: string;
  source?: '设置页' | '业务面板';
  onClose: () => void;
  /** 新建或复制产生新预设时回调，供当前槽位立即绑定到该新预设。 */
  onCreatedPreset?: (preset: ApiPreset) => void;
}

type PresetField = 'name' | 'url' | 'model';
type MissingFields = { fields: PresetField[]; message: string };

const PRESET_FIELD_NAMES: Record<PresetField, string> = { name: '预设名称', url: 'API 地址', model: '模型名称' };

/** 没填好的必填项一次全列出来：输入框标红，底部用红字说明（密钥可留空，不算必填）。 */
function findMissingFields(name: string, draft: DialogueApiConfig): PresetField[] {
  const fields: PresetField[] = [];
  if (!name.trim()) fields.push('name');
  const check = validateApiSlotDraft(draft);
  if (check.kind !== 'valid') {
    if (!normalizeApiBaseUrl(draft.baseUrl) || (check.kind === 'incomplete' && check.reason === 'invalid_url')) fields.push('url');
    if (!normalizeApiModel(draft.model)) fields.push('model');
  }
  return fields;
}

function describeMissingFields(fields: PresetField[], draft: DialogueApiConfig): MissingFields | null {
  if (!fields.length) return null;
  const badUrl = fields.includes('url') && Boolean(normalizeApiBaseUrl(draft.baseUrl));
  const missing = fields.filter(field => !(field === 'url' && badUrl)).map(field => PRESET_FIELD_NAMES[field]);
  const message = [missing.length ? `请填写${missing.join('、')}` : '', badUrl ? 'API 地址需以 http:// 或 https:// 开头' : '']
    .filter(Boolean).join('；');
  return { fields, message };
}

function EditorFrame({ inline, children, ...props }: React.ComponentProps<typeof Modal> & { inline: boolean }) {
  return inline ? <div data-testid="inline-preset-fields">{children}</div> : <Modal {...props}>{children}</Modal>;
}

export default function ApiPresetEditorModal({
  isOpen,
  inline = false,
  customTestRunner,
  testSlotName = '主对话',
  testMeta,
  mode,
  preset,
  initialConfig,
  initialName = '',
  initialGroup = '',
  source = '业务面板',
  onClose,
  onCreatedPreset,
}: ApiPresetEditorModalProps) {
  const os = useOS();
  const apiConfig = os?.apiConfig ?? { baseUrl: '', apiKey: '', model: '' };
  const apiPresets = os?.apiPresets ?? [];
  const characters = os?.characters ?? [];
  const memoryPalaceConfig = os?.memoryPalaceConfig;
  const addApiPreset = os?.addApiPreset;
  const updateApiPreset = os?.updateApiPreset;
  const removeApiPreset = os?.removeApiPreset;
  const addToast = os?.addToast ?? (() => {});
  const { requestConfirm, confirmDialog } = useConfirmDialog();

  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [draft, setDraft] = useState<DialogueApiConfig>({ baseUrl: '', apiKey: '', model: '' });
  const [models, setModels] = useState<string[]>([]);
  const [saveRevision, setSaveRevision] = useState(0);
  const [seedPresetId, setSeedPresetId] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState('');
  const [testTone, setTestTone] = useState<'success' | 'error' | null>(null);
  const [hint, setHint] = useState('');
  const [missing, setMissing] = useState<MissingFields | null>(null);
  const [usage, setUsage] = useState<PresetUsageSummary | null>(null);
  const [copying, setCopying] = useState(false);

  const requestVersionRef = useRef(0);
  const lastCommittedJsonRef = useRef('');
  const dirtyRef = useRef(false);
  // 自动保存每离开一个输入框就落盘一次；「修改同步」按一次编辑计一次，不按落盘次数计。
  const editTrackedRef = useRef(false);
  const latestStateRef = useRef({ name, group, draft, mode, preset, copying });
  latestStateRef.current = { name, group, draft, mode, preset, copying };

  const existingGroups = useMemo(
    () => [...new Set(apiPresets.map((p) => p.group?.trim()).filter((g): g is string => Boolean(g)))],
    [apiPresets],
  );

  useEffect(() => {
    setSaveRevision(0);
    if (!isOpen) {
      setCopying(false);
      return;
    }
    requestVersionRef.current += 1;
    dirtyRef.current = false;
    editTrackedRef.current = false;
    setSeedPresetId(null);
    setCopying(false);
    setStatus(''); setTestTone(null);
    setHint(''); setMissing(null);
    if (mode === 'edit' && preset) {
      const picked = pickDialogueApi(preset.config);
      delete picked.presetId;
      delete picked.presetFp;
      setName(preset.name);
      setGroup(preset.group || '');
      setDraft(picked);
      setModels(readCachedModelsForEndpoint(picked));
      lastCommittedJsonRef.current = JSON.stringify({
        name: preset.name.trim(),
        group: (preset.group || '').trim(),
        config: picked,
      });
      if (!inline) void collectPresetUsageSummary(preset.id, {
        apiConfig,
        memoryLightLlm: memoryPalaceConfig?.lightLLM,
        characters,
      }).then(setUsage).catch(() => setUsage(null));
    } else {
      const seed = initialConfig ? pickDialogueApi(initialConfig) : pickDialogueApi(apiConfig);
      delete seed.presetId;
      delete seed.presetFp;
      setName(initialName);
      setGroup(initialGroup);
      setDraft(seed);
      setModels(readCachedModelsForEndpoint(seed));
      lastCommittedJsonRef.current = '';
      setUsage(null);
    }
  }, [isOpen, mode, preset?.id]);

  useEffect(() => {
    if (!inline || !isOpen || !preset || dirtyRef.current) return;
    const next = pickDialogueApi(preset.config);
    delete next.presetId; delete next.presetFp;
    const json = JSON.stringify({ name: preset.name.trim(), group: (preset.group || '').trim(), config: next });
    if (json === lastCommittedJsonRef.current) return;
    setDraft(next); setName(preset.name); setGroup(preset.group || '');
    setModels(readCachedModelsForEndpoint(next));
    lastCommittedJsonRef.current = json;
  }, [inline, isOpen, preset]);

  const flushEditCommit = (
    override?: { name?: string; group?: string; draft?: DialogueApiConfig },
    silentIncomplete = false,
  ): 'saved' | 'unchanged' | 'incomplete' => {
    if (mode !== 'edit' || latestStateRef.current.copying || !preset) return 'unchanged';
    if (!dirtyRef.current && !override) return 'unchanged';
    const nextName = (override?.name ?? latestStateRef.current.name).trim();
    const nextGroup = (override?.group ?? latestStateRef.current.group).trim();
    const nextDraft = override?.draft ?? latestStateRef.current.draft;
    const check = validateApiSlotDraft(nextDraft);
    if (!nextName || check.kind !== 'valid') {
      if (!silentIncomplete) setMissing(describeMissingFields(findMissingFields(nextName, nextDraft), nextDraft));
      return 'incomplete';
    }
    const nextJson = JSON.stringify({ name: nextName, group: nextGroup, config: check.normalized });
    if (nextJson === lastCommittedJsonRef.current) {
      setHint('');
      dirtyRef.current = false;
      return 'unchanged';
    }
    lastCommittedJsonRef.current = nextJson;
    dirtyRef.current = false;
    setHint(''); setMissing(null);
    updateApiPreset(preset.id, nextName, check.normalized as APIConfig, nextGroup);
    setSaveRevision(value => value + 1);
    if (!editTrackedRef.current) {
      editTrackedRef.current = true;
      trackApiPresetAction({ source, action: '修改同步' });
    }
    return 'saved';
  };

  /** 用户改了标红的项后，只保留仍没填好的那几项，不新标别的 */
  const refreshMissing = (nextName: string, nextDraft: DialogueApiConfig) => setMissing(prev => {
    if (!prev) return prev;
    const still = findMissingFields(nextName, nextDraft).filter(field => prev.fields.includes(field));
    return describeMissingFields(still, nextDraft);
  });

  const markEditDirty = (nextState?: { name?: string; group?: string; draft?: DialogueApiConfig }) => {
    if (mode !== 'edit' || latestStateRef.current.copying || !preset) return;
    latestStateRef.current = { ...latestStateRef.current, ...nextState };
    dirtyRef.current = true;
  };

  const handleClose = () => {
    if (mode === 'edit' && !latestStateRef.current.copying && dirtyRef.current) {
      const outcome = flushEditCommit(undefined, true);
      if (outcome === 'incomplete') {
        addToast('预设有必填项未填写，未完成的修改未生效', 'info');
      }
    }
    requestVersionRef.current += 1;
    onClose();
  };

  useEffect(() => () => {
    if (!inline) return;
    requestVersionRef.current += 1;
    if (dirtyRef.current) flushEditCommit(undefined, true);
  }, [inline, preset?.id]);

  useLocalBackHandler(() => {
    handleClose();
    return true;
  }, 88, isOpen && !inline);

  const updateDraft = (patch: Partial<DialogueApiConfig>, immediate = false) => {
    requestVersionRef.current += 1;
    setLoadingModels(false); setTesting(false); setStatus(''); setTestTone(null);
    const merged: DialogueApiConfig = { ...latestStateRef.current.draft, ...patch };
    if (patch.apiType !== undefined && merged.baseUrl.trim()) {
      merged.baseUrl = normalizeLlmBaseUrl(normalizeApiBaseUrl(merged.baseUrl), patch.apiType);
      setModels(readCachedModelsForEndpoint(merged));
    }
    latestStateRef.current = { ...latestStateRef.current, draft: merged };
    setDraft(merged);
    refreshMissing(latestStateRef.current.name, merged);
    if (mode === 'edit' && !latestStateRef.current.copying) {
      if (immediate) flushEditCommit({ draft: merged });
      else markEditDirty({ draft: merged });
    }
  };

  const handleUrlBlur = () => {
    const prev = latestStateRef.current.draft;
    const next = { ...prev, baseUrl: normalizeLlmBaseUrl(normalizeApiBaseUrl(prev.baseUrl), llmApiType(prev)) };
    latestStateRef.current = { ...latestStateRef.current, draft: next };
    if (next.baseUrl !== prev.baseUrl) setDraft(next);
    setModels(readCachedModelsForEndpoint(next));
  };

  const fetchModels = async () => {
    const apiType = llmApiType(draft);
    const normalizedUrl = normalizeLlmBaseUrl(normalizeApiBaseUrl(draft.baseUrl), apiType);
    if (!normalizedUrl) {
      setStatus('请先填写 API URL');
      return;
    }
    const version = ++requestVersionRef.current;
    setLoadingModels(true);
    setStatus(''); setTestTone(null);
    try {
      const res = await fetchLlm(`${normalizedUrl}/models`, {
        __sullySettingsModelBase: normalizedUrl,
        headers: { Authorization: `Bearer ${draft.apiKey.trim() || 'sk-none'}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = extractModelIds(await safeResponseJson(res));
      if (version !== requestVersionRef.current) return;
      const saved = writeCachedModelsForEndpoint({ baseUrl: normalizedUrl, apiType }, list);
      setModels(saved);
      setStatus(saved.length ? `获取到 ${saved.length} 个模型` : '模型列表为空，可手动输入');
      return saved.length > 0;
    } catch (err) {
      if (version === requestVersionRef.current) {
        setStatus(`获取失败：${err instanceof Error ? err.message : '请检查地址或密钥'}`);
      }
    } finally {
      if (version === requestVersionRef.current) setLoadingModels(false);
    }
  };

  const testConnection = async () => {
    const check = validateApiSlotDraft(draft);
    if (check.kind !== 'valid') {
      setStatus(check.kind === 'blank' ? '请先填写 API 地址和模型' : check.message);
      return;
    }
    const api = check.normalized;
    const version = ++requestVersionRef.current;
    setTesting(true);
    setStatus(''); setTestTone(null);
    let httpStatus: number | undefined;
    try {
      if (customTestRunner) {
        const message = await customTestRunner(api);
        if (version !== requestVersionRef.current) return;
        setStatus(message || '连接成功'); setTestTone('success');
        trackApiConnectionTest({ slot: testSlotName, ok: true });
        return;
      }
      const res = await fetchLlm(`${api.baseUrl}/chat/completions`, {
        __sullySettingsModelBase: api.baseUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${api.apiKey || 'sk-none'}`,
        },
        body: JSON.stringify({
          model: api.model,
          messages: [{ role: 'user', content: 'Hi' }],
          // 用这套配置自己的上限：写死很小的值时，带思考的模型会把额度全花在思考上、必然空回
          max_tokens: dialogueMaxTokens(api),
          stream: api.stream ?? false,
        }),
        __sullyMeta: { appId: 'settings', appName: '设置', ...testMeta, purpose: '测试预设连接', slotStream: api.stream },
      } as RequestInit);
      httpStatus = res.status;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const content = extractContent(await safeResponseJson(res));
      if (version !== requestVersionRef.current) return;
      const ok = Boolean(content);
      setStatus(ok ? '连接成功' : '接口已响应，但回复内容为空'); setTestTone(ok ? 'success' : 'error');
      trackApiConnectionTest({
        slot: testSlotName,
        ok,
        failureCategory: ok ? undefined : classifyApiTestError(httpStatus, false, true),
      });
    } catch (err) {
      if (version !== requestVersionRef.current) return;
      const limitHit = isOutputLimitError(err);
      // 自定义测试器（如识图）的上限不归这页的设置管，照它自己的报错显示
      setStatus(limitHit && !customTestRunner ? outputLimitTestMessage() : `连接失败：${err instanceof Error ? err.message : '请检查配置'}`); setTestTone('error');
      trackApiConnectionTest({
        slot: testSlotName,
        ok: false,
        failureCategory: limitHit ? '输出上限' : classifyApiTestError(httpStatus),
      });
    } finally {
      if (version === requestVersionRef.current) setTesting(false);
    }
  };

  const createUniqueCopyName = (baseName: string): string => {
    const existing = new Set(apiPresets.map((p) => p.name.trim()));
    const first = `${baseName.trim() || '预设'} 副本`;
    if (!existing.has(first)) return first;
    let idx = 2;
    while (existing.has(`${baseName.trim() || '预设'} 副本 ${idx}`)) idx += 1;
    return `${baseName.trim() || '预设'} 副本 ${idx}`;
  };

  const startCopyMode = () => {
    if (dirtyRef.current) {
      flushEditCommit(undefined, true);
      dirtyRef.current = false;
    }
    setCopying(true);
    setName((prev) => createUniqueCopyName(prev));
    setHint('正在复制为新预设，调整参数后点「保存副本」生成');
  };

  const handleCreateOrDuplicate = (asDuplicate = false) => {
    const targetName = name.trim();
    const check = validateApiSlotDraft(draft);
    if (!targetName || check.kind !== 'valid') {
      setMissing(describeMissingFields(findMissingFields(targetName, draft), draft));
      return;
    }
    const trimmedGroup = group.trim() || undefined;
    const created = addApiPreset?.(targetName, check.normalized as APIConfig, trimmedGroup);
    trackApiPresetAction({ source, action: asDuplicate ? '复制副本' : '新建' });
    if (!asDuplicate && created && onCreatedPreset) {
      onCreatedPreset(created);
    }
    addToast(asDuplicate ? `已另存副本「${targetName}」` : `已保存预设「${targetName}」`, 'success');
    onClose();
  };

  const handleDelete = async () => {
    if (!preset) return;
    const count = usage?.totalCount ?? 0;
    const scopeLine = count > 0
      ? `当前有 ${count} 处正在使用「${preset.name}」（${[
        ...usage!.currentSpaceLabels,
        ...(usage!.otherSpacesCount > 0 ? [`其他用户空间 ${usage!.otherSpacesCount} 处`] : []),
      ].join('、')}）。删除后，这些位置会保留删除前的连接配置并继续运行。`
      : `确定要删除预设「${preset.name}」吗？`;
    const confirmed = await requestConfirm({
      title: '删除预设',
      message: scopeLine,
      confirmText: '确认删除',
      variant: 'danger',
    });
    if (!confirmed) return;
    dirtyRef.current = false;
    removeApiPreset?.(preset.id);
    trackApiPresetAction({ source, action: '删除' });
    addToast(`已删除预设「${preset.name}」`, 'info');
    onClose();
  };

  const groupFieldId = React.useId();
  const updateGroup = (next: string) => {
    setGroup(next);
    markEditDirty({ group: next });
  };

  const footerActions = !inline && (mode === 'create' || copying);
  const missingNotice = missing && (
    <p role="alert" className="px-1 text-xs font-semibold text-red-600" data-testid="preset-editor-missing">
      {missing.message}
    </p>
  );

  return (
    <>
      <EditorFrame inline={inline}
        isOpen={isOpen}
        title={copying ? '复制 API 预设' : mode === 'edit' ? '编辑 API 预设' : '新建 API 预设'}
        onClose={handleClose}
        footer={
          footerActions ? (
            // 缺项说明放在按钮正上方：表单长了要滚动，放在表单末尾会看不到
            <div className="w-full space-y-2.5">
              {missingNotice}
              <button
                type="button"
                onClick={() => handleCreateOrDuplicate(copying)}
                className={MODAL_PRIMARY_BUTTON_CLASS}
              >
                {copying ? '保存副本' : '创建并选用'}
              </button>
            </div>
          ) : undefined
        }
      >
        <ApiSaveFeedback revision={saveRevision} />
        <div className="space-y-4 text-slate-800" data-api-preset-editor>
          {!inline && mode === 'edit' && !copying && preset && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">修改会同时更新所有使用此预设的位置</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={startCopyMode}
                    className="relative before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] text-xs font-bold text-primary-text hover:underline"
                  >
                    复制预设
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="relative before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] text-xs font-bold text-red-600 hover:underline"
                  >
                    删除预设
                  </button>
                </div>
              </div>
              {usage && usage.totalCount > 0 ? (
                <p className="text-xs leading-relaxed text-amber-800 break-words">
                  正在使用（共 {usage.totalCount} 处）：
                  {[
                    ...usage.currentSpaceLabels,
                    ...(usage.otherSpacesCount > 0 ? [`其他用户空间 ${usage.otherSpacesCount} 处`] : []),
                  ].join('、')}
                </p>
              ) : (
                <p className="text-xs leading-relaxed text-amber-700">当前暂无位置绑定此预设；修改会自动保存。</p>
              )}
            </div>
          )}

          {mode === 'create' && apiPresets.length > 0 && <div className="api-preset-library">
            <ApiPresetPicker presets={apiPresets} activePresetId={seedPresetId} label="沿用已有预设" emptyLabel="选择已有预设"
              helpText="选中后填入当前表单，修改不会影响原预设。">
              {(sourcePreset, close) => <button type="button" className="api-preset-option" onClick={() => {
                const next = pickDialogueApi(sourcePreset.config);
                delete next.presetId; delete next.presetFp;
                requestVersionRef.current += 1;
                setLoadingModels(false); setTesting(false); setStatus(''); setTestTone(null);
                setDraft(next); setModels(readCachedModelsForEndpoint(next)); setMissing(null);
                setName(current => current.trim() || createUniqueCopyName(sourcePreset.name));
                setGroup(sourcePreset.group || ''); setSeedPresetId(sourcePreset.id);
                setHint('已填入所选预设的配置，确认名称后创建即可。');
                close();
              }}><span className="api-preset-name">{sourcePreset.name}</span></button>}
            </ApiPresetPicker>
          </div>}

          {!inline && <>
          {/* 名称、分组和下面的接口类型 / URL / Key 用同一种「左侧标签」排法 */}
          <div className="dialogue-api-fields">
            <label className="api-field-row">
              <span>名称</span>
              <ApiInput
                aria-label="预设名称"
                type="text"
                value={name}
                onChange={(e) => {
                  const next = e.target.value;
                  setName(next);
                  refreshMissing(next, latestStateRef.current.draft);
                  markEditDirty({ name: next });
                }}
                onBlur={() => flushEditCommit()}
                placeholder="预设名称"
                aria-invalid={missing?.fields.includes('name') || undefined}
                className={FIELD_CLASS}
              />
            </label>
            <div className="api-field-row">
              <label htmlFor={groupFieldId}>分组</label>
              <div className="api-group-field" onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) flushEditCommit();
              }}>
                <ApiInput
                  id={groupFieldId}
                  aria-label="预设分组"
                  type="text"
                  value={group}
                  onChange={event => updateGroup(event.target.value)}
                  placeholder="选填，例如：主力对话"
                  className={`${FIELD_CLASS} min-w-0 flex-1`}
                />
                {existingGroups.length > 0 && (
                  <div className="api-group-picker">
                    <select
                      aria-label="选择已有分组"
                      value={existingGroups.includes(group) ? group : ''}
                      onChange={event => {
                        const next = event.currentTarget.value;
                        updateGroup(next);
                        flushEditCommit({ group: next });
                      }}
                    >
                      <option value="" disabled>选择已有分组</option>
                      {existingGroups.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                      <path d="m6 8 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                )}
              </div>
            </div>
          </div>

          </>}
          <DialogueApiFields
            value={draft}
            onChange={(patch) => {
              const immediate = patch.apiType !== undefined || patch.stream !== undefined || patch.apiKey !== undefined || 'reasoningEffort' in patch;
              updateDraft(patch, immediate);
            }}
            onUrlBlur={handleUrlBlur}
            onFieldBlur={() => flushEditCommit()}
            fetchModels={fetchModels}
            isLoadingModels={loadingModels}
            models={models}
            onSelectModel={model => updateDraft({ model }, true)}
            invalidFields={missing?.fields}
          />

          <button
            type="button"
            onClick={testConnection}
            disabled={testing || !draft.baseUrl.trim() || !draft.model.trim()}
            className="w-full min-h-[44px] rounded-2xl bg-white text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 transition-colors active:bg-slate-50 disabled:opacity-40"
          >
            {testing ? '测试中…' : '测试连接'}
          </button>

          {!footerActions && missingNotice}
          {hint && !missing && (
            <p className="text-xs leading-relaxed text-slate-500" data-testid="preset-editor-hint">
              {hint}
            </p>
          )}
          {status && (
            <p role="status" data-api-test-tone={testTone || undefined} className="api-connection-status">
              {status}
            </p>
          )}
        </div>
      </EditorFrame>



      {confirmDialog}
    </>
  );
}
