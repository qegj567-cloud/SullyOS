import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiPreset, DialogueApiConfig, UserProfile } from '../../types';
import { getThinkingChainSettings, type ThinkingPromptCharacter } from '../../utils/thinkingChainPrompt';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import ThinkingTranslationSettings from './ThinkingTranslationSettings';
import './thinkingSettings.css';

interface Props {
    isOpen: boolean; onClose: () => void;
    character: ThinkingPromptCharacter;
    sharedPrompt?: UserProfile['thinkingChainPrompt'];
    onChangeCharacter: (patch: Partial<ThinkingPromptCharacter>) => void;
    onChangeSharedPrompt: (patch: NonNullable<UserProfile['thinkingChainPrompt']>) => void;
    translationApi?: DialogueApiConfig; dialogueApi?: DialogueApiConfig; apiPresets?: ApiPreset[];
    onChangeTranslationApi?: (api: DialogueApiConfig | undefined) => void;
    onAddApiPreset?: (name: string, api: DialogueApiConfig) => void;
}
const HELP_SEEN_KEY = 'os_thinking_help_seen_v1';

const ThinkingChainSettingsModal: React.FC<Props> = ({ isOpen, onClose, character, sharedPrompt, onChangeCharacter, onChangeSharedPrompt,
    translationApi, dialogueApi, apiPresets, onChangeTranslationApi, onAddApiPreset }) => {
    const value = getThinkingChainSettings(character, { thinkingChainPrompt: sharedPrompt });
    const [draftPrompt, setDraftPrompt] = useState(value.customPrompt);
    const changeScope = (scope: 'character' | 'space') => {
        if (scope === value.scope) return;
        // A native picker can change before the text field blurs. Save the draft to its original scope.
        if (scope === 'space') {
            onChangeCharacter({ thinkingChainPromptScope: scope, thinkingChainPromptMode: value.mode, thinkingChainCustomPrompt: draftPrompt });
            return;
        }
        if (draftPrompt !== value.customPrompt) onChangeSharedPrompt({ customPrompt: draftPrompt });
        const hasPersonalCopy = character.thinkingChainPromptMode !== undefined || !!character.thinkingChainCustomPrompt?.trim();
        onChangeCharacter(hasPersonalCopy ? { thinkingChainPromptScope: scope } : {
            thinkingChainPromptScope: scope, thinkingChainPromptMode: value.mode, thinkingChainCustomPrompt: draftPrompt,
        });
    };
    const editPrompt = (patch: NonNullable<UserProfile['thinkingChainPrompt']>) => {
        if (value.scope === 'space') onChangeSharedPrompt(patch);
        else onChangeCharacter({
            thinkingChainPromptScope: 'character',
            thinkingChainPromptMode: patch.mode ?? value.mode,
            ...(patch.customPrompt !== undefined ? { thinkingChainCustomPrompt: patch.customPrompt } : {}),
        });
    };
    const [helpOpen, setHelpOpen] = useState(false);
    const done = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    useEffect(() => { if (isOpen) setDraftPrompt(value.customPrompt || ''); }, [isOpen, value.scope, value.customPrompt]);
    useLayoutEffect(() => {
        if (!isOpen) return;
        try {
            setHelpOpen(localStorage.getItem(HELP_SEEN_KEY) !== '1');
            localStorage.setItem(HELP_SEEN_KEY, '1');
        } catch { setHelpOpen(true); }
    }, [isOpen]);
    const commitPrompt = () => { if (draftPrompt !== value.customPrompt) editPrompt({ customPrompt: draftPrompt }); };
    const close = () => { commitPrompt(); onClose(); };
    useLocalBackHandler(() => { close(); return true; }, 50, isOpen);
    useLayoutEffect(() => {
        if (!isOpen) return;
        const previous = document.activeElement as HTMLElement | null;
        done.current?.focus({ preventScroll: true });
        return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
    }, [isOpen]);
    if (!isOpen) return null;
    return <div data-chat-dialog="psyche-settings" className="thinking-settings-overlay sully-chat-dialog-backdrop" onClick={close}>
        <div ref={panel} role="dialog" aria-modal="true" aria-label="心象设置" data-chat-dialog="psyche-settings" className="thinking-settings-panel sully-chat-dialog"
            onClick={event => event.stopPropagation()} onKeyDown={event => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
                if (event.key !== 'Tab') return;
                const controls = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, summary') || []).filter(el => el.getClientRects().length);
                if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
                if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
            }}>
            <header className="thinking-settings-header sully-chat-dialog-header"><h2 className="sully-chat-dialog-title">心象设置</h2><button ref={done} type="button" className="sully-chat-dialog-close" onClick={close}>完成</button></header>
            <div className="thinking-settings-content sully-chat-dialog-body">
                <section className="sully-chat-dialog-section">
                    <div className="thinking-setting-heading"><h3 className="sully-chat-dialog-section-title">显示心象</h3>
                        <button type="button" role="switch" aria-label="显示心象" aria-checked={value.enabled} className="before:absolute before:-inset-x-[3px] before:-inset-y-2.5 before:content-[''] thinking-switch sully-chat-dialog-switch" onClick={() => onChangeCharacter({ showThinkingChain: !value.enabled })}><span /></button>
                    </div>
                    <p className="thinking-setting-hint sully-chat-dialog-section-desc">关闭后不显示新回复的心象，旧记录保留。</p>
                </section>
                {onChangeTranslationApi && dialogueApi && <ThinkingTranslationSettings value={translationApi} dialogueApi={dialogueApi}
                    presets={apiPresets} onChange={onChangeTranslationApi} onAddPreset={onAddApiPreset} />}
                <section className="sully-chat-dialog-section">
                    <div className="thinking-setting-heading">
                        <h3 className="sully-chat-dialog-section-title"><label htmlFor="thinking-prompt-scope">提示词作用范围</label></h3>
                        <select className="sully-chat-dialog-input" id="thinking-prompt-scope" value={value.scope}
                            onChange={event => changeScope(event.target.value === 'character' ? 'character' : 'space')}>
                            <option value="space">所有角色（共用）</option>
                            <option value="character">仅当前角色</option>
                        </select>
                    </div>
                    <p className="thinking-setting-hint sully-chat-dialog-section-desc">{value.scope === 'character'
                        ? '仅编辑此角色的提示词。切回「所有角色」即可跟随共用设置。'
                        : '修改会用于当前用户空间中所有跟随共用设置的角色。'}</p>
                </section>
                <section className="sully-chat-dialog-section">
                    <div className="thinking-setting-heading">
                        <h3 className="sully-chat-dialog-section-title"><label htmlFor="thinking-prompt-mode">心象提示词</label></h3>
                        <select className="sully-chat-dialog-input" id="thinking-prompt-mode" value={value.mode === 'replace' ? 'replace' : 'append'}
                            onChange={event => editPrompt({ mode: event.target.value === 'replace' ? 'replace' : 'append' })}>
                            <option value="append">追加</option>
                            <option value="replace">替换默认提示词</option>
                        </select>
                    </div>
                    <p className="thinking-setting-hint sully-chat-dialog-section-desc">{value.mode === 'replace'
                        ? '只使用你填写的心象提示词。留空时不发送心象提示词。'
                        : '将下方内容追加到默认心象提示词之后。留空则沿用默认。'}</p>
                    <textarea className="sully-chat-dialog-input" aria-label="自定义心象提示词" value={draftPrompt} onChange={event => setDraftPrompt(event.target.value)} onBlur={commitPrompt}
                        placeholder="比如：请用中文概括思考，多写一些感官细节…" />
                </section>
                <details className="thinking-help sully-chat-dialog-section" open={helpOpen} onToggle={event => setHelpOpen(event.currentTarget.open)}>
                    <summary className="sully-chat-dialog-section-title">关于心象与常见问题</summary>
                    <p className="sully-chat-dialog-desc">「心象」展示模型或渠道返回的思考文字。有些模型只提供摘要，不代表完整的内部思考，也不保证每轮都有。</p>
                    <p className="sully-chat-dialog-desc">这些文字可能是分析、规划或自言自语，语气不一定像角色台词。被识别为心象的文字与聊天正文分开保存，不作为普通聊天记录传给下一轮。</p>
                    <p className="sully-chat-dialog-desc">关闭显示不等于关闭模型推理，也不保证减少思考用量。卡片风格在「个性装扮 → 心象」调整。</p>
                    <h4 className="sully-chat-dialog-label">已开启但未显示卡片？</h4>
                    <p className="sully-chat-dialog-desc">模型或渠道可能没有返回可显示的文字，摘要也可能比实际推理短。同一模型在其他平台有、此处没有时，可向渠道确认是否分别返回思考和正文。</p>
                    <h4 className="sully-chat-dialog-label">思考内容始终为英文？</h4>
                    <p className="sully-chat-dialog-desc">语言由模型和渠道决定，自定义提示词不保证有效。长按心象可选择「复制全文」或「翻译成中文」；翻译仅处理该条心象，保留原文，不修改聊天正文。</p>
                    <h4 className="sully-chat-dialog-label">思考出现在聊天气泡里？</h4>
                    <p className="sully-chat-dialog-desc">请先更新页面，再重新发起一次回复。如仍出现，请反馈完整模型名、是否流式，以及渠道是否将思考混入正文。无需清空历史；关闭心象无法可靠隐藏没有标记的正文。</p>
                </details>
            </div>
        </div>
    </div>;
};
export default ThinkingChainSettingsModal;
