import React, { useState } from 'react';
import { useOS } from '../../context/OSContext';
import type { DecisionApiConfig, DecisionUse } from '../../types';
import Switch from '../os/Switch';
import { ApiInput, ApiSecretInput } from './ApiInput';
import { normalizeApiBaseUrl, normalizeApiModel } from '../../utils/apiConfigNormalize';
import { DECISION_FORMATS, DecisionApiError, isDecisionUseEnabled, testDecisionApi } from '../../utils/decisionApi';
import { trackDecisionUseToggle } from '../../utils/decisionAnalytics';
import { classifyApiTestError, trackApiConnectionTest, trackApiSlotCommit } from '../../utils/apiSlotAnalytics';

// 决策接口和对话接口形态不同，对话预设套过来也打不通，所以用专用小表单，不接 ApiSlotEditor 的预设联动。
const FORMAT_LABELS: Record<DecisionApiConfig['format'], string> = { gemini: 'Gemini', openrouter: 'OpenRouter' };
const EMPTY: DecisionApiConfig = { format: 'gemini', apiKey: '', baseUrl: '', model: '' };
// 说明只写发出去的是什么：这是用户决定开不开时要知道的。
const USE_ROWS: { use: DecisionUse; label: string; sends: string }[] = [
    { use: 'study', label: '自习室填空题', sends: '发送题目与作答' },
    { use: 'smartContext', label: '聊天智能语境', sends: '发送最近几轮对话' },
    { use: 'memoryLinks', label: '记忆关联', sends: '发送记忆片段' },
];
const labelClass = 'text-[10px] font-bold text-slate-400 tracking-widest mb-1.5 block pl-1';
const fieldClass = 'w-full bg-white/50 border border-slate-200/60 rounded-xl px-4 py-2.5 text-sm font-mono focus:bg-white transition-all';

export default function DecisionModelSettings() {
    const { apiConfig, updateApiConfig } = useOS();
    const saved = apiConfig.decisionApi ?? EMPTY;
    const defaults = DECISION_FORMATS[saved.format];
    const [baseUrl, setBaseUrl] = useState(saved.baseUrl);
    const [model, setModel] = useState(saved.model);
    const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
    const [testing, setTesting] = useState(false);

    const save = (patch: Partial<DecisionApiConfig>) => {
        setStatus(null);
        updateApiConfig({ decisionApi: { ...saved, ...patch } });
        if (patch.apiKey) trackApiSlotCommit({ slot: '决策模型', mode: '单独填写', result: '已生效' });
    };

    const commitBaseUrl = () => {
        const value = normalizeApiBaseUrl(baseUrl);
        if (value && !/^https?:\/\/[^/]/i.test(value)) {
            setStatus({ ok: false, text: '地址需以 http:// 或 https:// 开头' });
            return;
        }
        setBaseUrl(value);
        if (value !== saved.baseUrl) save({ baseUrl: value });
    };

    const commitModel = () => {
        const value = normalizeApiModel(model);
        setModel(value);
        if (value !== saved.model) save({ model: value });
    };

    const runTest = async () => {
        setTesting(true);
        setStatus(null);
        try {
            const text = await testDecisionApi({ ...saved, baseUrl: normalizeApiBaseUrl(baseUrl), model: normalizeApiModel(model) });
            setStatus({ ok: true, text });
            trackApiConnectionTest({ slot: '决策模型', ok: true });
        } catch (error) {
            const known = error instanceof DecisionApiError ? error : undefined;
            setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
            trackApiConnectionTest({
                slot: '决策模型', ok: false,
                failureCategory: classifyApiTestError(known?.status, known?.timedOut, known?.status === 200),
            });
        } finally {
            setTesting(false);
        }
    };

    return (
        <div className="space-y-3">
            <div className="rounded-xl border border-slate-200/60 bg-white/50 divide-y divide-slate-100">
                {USE_ROWS.map(({ use, label, sends }) => (
                    <div key={use} className="flex items-center gap-3 px-4 py-2.5">
                        <div className="min-w-0 flex-1">
                            <div className={`text-sm font-semibold ${saved.apiKey.trim() ? 'text-slate-700' : 'text-slate-400'}`}>{label}</div>
                            <p className="text-[10px] text-slate-400 mt-0.5">{sends}</p>
                        </div>
                        <Switch size="sm" aria-label={label} disabled={!saved.apiKey.trim()}
                            checked={isDecisionUseEnabled(saved, use)}
                            onChange={next => {
                                save({ uses: { ...saved.uses, [use]: next } });
                                trackDecisionUseToggle(use, next);
                            }} />
                    </div>
                ))}
            </div>
            <div>
                <span className={labelClass}>格式</span>
                <div className="flex bg-white/50 border border-slate-200/60 rounded-xl p-1 gap-1">
                    {(Object.keys(FORMAT_LABELS) as DecisionApiConfig['format'][]).map(format => (
                        <button key={format} type="button"
                            onClick={() => {
                                if (format === saved.format) return;
                                // 地址和模型跟格式走：换格式后回到新格式的默认值，Key 保留。
                                setBaseUrl('');
                                setModel('');
                                save({ format, baseUrl: '', model: '' });
                            }}
                            className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${format === saved.format ? 'bg-primary text-white shadow-sm' : 'text-slate-600 active:bg-white/60'}`}>
                            {FORMAT_LABELS[format]}
                        </button>
                    ))}
                </div>
            </div>
            <label className="block">
                <span className={labelClass}>API Key</span>
                <ApiSecretInput aria-label="决策模型 API Key" value={saved.apiKey} onApply={next => save({ apiKey: next.trim() })}
                    placeholder="填写密钥" className={fieldClass + ' text-left'} />
            </label>
            <label className="block">
                <span className={labelClass}>地址</span>
                <ApiInput aria-label="决策模型地址" type="url" value={baseUrl} onChange={event => setBaseUrl(event.target.value)}
                    onBlur={commitBaseUrl} placeholder={defaults.defaultBaseUrl} className={fieldClass} />
            </label>
            <label className="block">
                <span className={labelClass}>模型</span>
                <ApiInput aria-label="决策模型名称" value={model} onChange={event => setModel(event.target.value)}
                    onBlur={commitModel} placeholder={defaults.defaultModel} className={fieldClass} />
            </label>
            {saved.format === 'gemini' && (
                <p className="text-[11px] text-slate-400 leading-relaxed pl-1">免费额度下的请求内容会被服务商用于改进产品，付费层不会。</p>
            )}
            <button type="button" onClick={runTest} disabled={testing || !saved.apiKey.trim()}
                className="w-full py-2.5 bg-primary text-white rounded-xl text-sm font-bold active:scale-95 transition-all disabled:opacity-50">
                {testing ? '测试中…' : '测试连接'}
            </button>
            {status && (
                <div role="status" aria-live="polite" className={`p-3 rounded-xl text-xs font-medium break-words [overflow-wrap:anywhere] ${status.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'}`}>
                    {status.text}
                </div>
            )}
        </div>
    );
}
