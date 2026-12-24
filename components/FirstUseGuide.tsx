import { MEMORY_GUIDE_SECTIONS } from '../utils/memoryGuide';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { AppID } from '../types';
import { isOnDemoModel } from '../utils/demoModel';
import { GUIDE_SULLY_ID, hasGuideApi, hasGuideSecondaryApi, setGuideStep, setVectorGuideSkipped, useFirstUseGuideStep, useGuideUseMainApi, useVectorGuideSkipped } from '../utils/firstUseGuide';

const titles = ['请先配置 API 和向量记忆', '配置向量记忆', '开启 Sully 的全自动记忆', '从神经链接进入聊天', '认识生成按钮', '从桌面回到聊天', '记忆会自动整理'];
const descriptions = [
    '请先点击「新建预设」，填写预设名称、服务商地址和 API Key，刷新模型列表后下拉选择聊天模型（也可手动输入），再点击「创建并选用」。已有预设可直接选择，生效后点击「下一步」。',
    '向量模型负责按含义检索记忆，与聊天模型不同。如不熟悉，可按下方硅基流动预设选择模型、填写 Key 并保存；熟悉 Embedding 的用户也可以填写其他兼容的向量模型。',
    '在 Sully 卡片上先开启「记忆宫殿」，再开启「全自动记忆」。之后达到整理条件时会自动归档和召回，无需每次手动操作。自动整理会使用 API，并按服务商规则计费。',
    '点击 Sully，再点击角色详情右上角的「发消息」，即可进入 Sully 的聊天界面。神经链接也是日后查看和修改角色记忆的入口。',
    '圈出的闪电按钮为「生成」，默认位于聊天页右上角。在底部输入并发送文字后，点击该按钮由 Sully 回复；也可在输入设置中改为由发送按钮代替生成。此处仅需了解位置，无需点击：生成会调用 API，可能产生费用。',
    '已回到桌面，请点击「聊天」App，再次进入对话。以后退出聊天后，可通过相同方式返回；聊天页左上角的返回按钮可回到桌面。',
    '以后可在此处与 Sully 聊天，点击「完成引导」回到桌面。配置向量记忆并开启全自动后，日常聊天无需再主动整理记忆。查看和更改记忆可前往「神经链接」→ Sully →「记忆」或「门牌」；向量节点在「记忆宫殿」查看。原始记忆档案是文字记录，记忆宫殿负责按含义检索，两者不需要重复手动维护。',
];

export default function FirstUseGuide({ blocked = false }: { blocked?: boolean }) {
    const storedStep = useFirstUseGuideStep();
    // 首启弹窗（免责、统计告知、导入恢复）开着时整段引导按未开始处理：不跳页、不圈目标、不出提示气泡，
    // 否则气泡挂在 document.body 上会压到弹窗正文；弹窗都关掉后再从记录的步骤开始。
    const step = blocked ? null : storedStep;
    const skippedVector = useVectorGuideSkipped();
    const useMainApi = useGuideUseMainApi();
    const { apiConfig, memoryPalaceConfig, characters, activeApp, activeCharacterId, openApp, setActiveCharacterId } = useOS();
    const secondaryReady = hasGuideSecondaryApi(memoryPalaceConfig.lightLLM, apiConfig, useMainApi);
    const demoOn = isOnDemoModel(apiConfig);
    // 演示模式的人还没有任何模型服务，填不出向量模型：这一步按「暂时跳过向量记忆」继续，步数从头就按跳过后的算
    const demoSkipsVector = demoOn && !(hasGuideApi(memoryPalaceConfig.embedding) && secondaryReady);
    const shortPath = skippedVector || demoSkipsVector;
    const [collapsed, setCollapsed] = useState(false);
    const [targetReady, setTargetReady] = useState(false);
    const [targetHint, setTargetHint] = useState<{ text: string; left: number; top: number; below: boolean; inline?: boolean } | null>(null);
    const pendingPage = useRef<AppID | null>(null);
    const sully = characters.find(c => c.id === GUIDE_SULLY_ID);
    const navigate = (target: number) => {
        setActiveCharacterId(GUIDE_SULLY_ID);
        const app = target === 0 ? AppID.Settings : target <= 2 ? AppID.MemoryPalace : target === 3 ? AppID.Character : target === 5 ? AppID.Launcher : AppID.Chat;
        pendingPage.current = app;
        openApp(app);
        window.dispatchEvent(new Event('sully:guide-navigate'));
    };
    // Resume after refresh; do not pull the user back while they interact with a page.
    useEffect(() => { if (step !== null) navigate(step); }, [step]);
    useEffect(() => {
        // Navigation must render before accepting a click back into Chat.
        if (pendingPage.current !== null) {
            if (activeApp !== pendingPage.current) return;
            pendingPage.current = null;
        }
        if (step === 3 && activeApp === AppID.Chat && activeCharacterId === GUIDE_SULLY_ID) setGuideStep(4);
        if (step === 5 && activeApp === AppID.Chat) setGuideStep(6);
    }, [step, activeApp, activeCharacterId]);
    useEffect(() => {
        setTargetHint(null);
        if (step === null) return;
        setTargetReady(false);
        let current: Element | null = null;
        let hint = '';
        let scrollFrame = 0;
        const placeHint = () => {
            if (!current) { setTargetHint(null); return; }
            // 弹窗里的表单行挨得很紧，浮动气泡放上放下都会压住相邻字段，改在引导面板里显示这句提示
            if (current.closest('[data-api-preset-editor]')) { setTargetHint({ text: hint, left: 0, top: 0, below: false, inline: true }); return; }
            const rect = current.getBoundingClientRect();
            const guideBottom = document.querySelector('[aria-label="首次使用引导"]')?.getBoundingClientRect().bottom || 0;
            if (!rect.width || !rect.height || rect.bottom <= guideBottom || rect.top >= window.innerHeight) {
                setTargetHint(null); return;
            }
            const below = rect.top - 42 < guideBottom;
            const top = below ? Math.min(rect.bottom + 10, window.innerHeight - 42) : rect.top - 42;
            setTargetHint({ text: hint, left: Math.max(104, Math.min(rect.left + rect.width / 2, window.innerWidth - 104)), top: Math.max(guideBottom + 4, top), below });
        };
        const revealTarget = () => {
            if (!current) return;
            if (step === 0) {
                // Settings is lazy-mounted. Its runtime styles must lay out the scroll pane first.
                cancelAnimationFrame(scrollFrame);
                scrollFrame = requestAnimationFrame(() => {
                    // 创建窗口里名称栏排在地址栏上面，居中会把它滚出去
                    current?.scrollIntoView({ block: current.closest('[data-api-preset-editor]') ? 'nearest' : 'center', inline: 'nearest' });
                    placeHint();
                });
            } else {
                current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        };
        const highlight = () => {
            let selector = '';
            if (step === 0 && !demoOn) {
                if (document.querySelector('[data-api-preset-editor]')) {
                    selector = '[data-api-preset-editor] [data-api-field="base-url"]'; hint = '在新预设中填写服务商地址';
                } else if (document.querySelector('[data-guide="api-create-preset"]')) {
                    selector = '[data-guide="api-create-preset"]'; hint = '点击新建预设，开始配置';
                } else if (document.querySelector('[data-guide="api"] .api-preset-trigger')) {
                    selector = '[data-guide="api"] .api-preset-trigger'; hint = '选择预设，立即使用';
                } else { selector = '[data-guide="api"] [data-api-field="base-url"]'; hint = '在此填写主 API 地址'; }
            }
            if (step === 1) {
                selector = secondaryReady ? '[data-guide="embedding"]' : '[data-guide="use-main-api"]';
                hint = secondaryReady ? '配置向量记忆，或选择跳过' : '可点击此处，暂时沿用主 API';
            }
            if (step === 2) { selector = '[data-guide="sully-memory"]'; hint = '开启两个记忆开关'; }
            if (step === 3) {
                selector = document.querySelector('[data-guide="sully-message"]') ? '[data-guide="sully-message"]' : '[data-guide="sully-card"]';
                hint = selector.includes('sully-message') ? '点击「发消息」进入聊天' : '点击 Sully，打开角色详情';
            }
            if (step === 4) { selector = '[data-guide="generate"]'; hint = '生成按钮 · 了解位置即可'; }
            if (step === 5) { selector = '[data-launcher-item="chat"]'; hint = '点击「聊天」回到对话'; }
            let next = selector ? document.querySelector(selector) : null;
            if (step === 2 && next) {
                const toggle = next.querySelector<HTMLInputElement>('input:not(:checked):not(:disabled)');
                if (toggle) {
                    next = toggle.closest('label');
                    hint = sully?.memoryPalaceEnabled ? '点击开启「全自动记忆」' : '请先点击开启「记忆宫殿」';
                }
            }
            if (next === current) { placeHint(); return; }
            current?.classList.remove('first-use-highlight');
            current = next;
            setTargetReady(!!next);
            current?.classList.add('first-use-highlight');
            revealTarget();
            placeHint();
        };
        const observer = new MutationObserver(highlight);
        const pageRoot = document.getElementById('root') || document.body;
        observer.observe(pageRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-guide', 'checked', 'disabled'] });
        const resize = new ResizeObserver(placeHint);
        resize.observe(pageRoot);
        window.addEventListener('sully:guide-navigate', revealTarget);
        window.addEventListener('resize', placeHint);
        document.addEventListener('scroll', placeHint, true);
        highlight();
        return () => {
            observer.disconnect(); resize.disconnect(); current?.classList.remove('first-use-highlight');
            cancelAnimationFrame(scrollFrame);
            window.removeEventListener('sully:guide-navigate', revealTarget);
            window.removeEventListener('resize', placeHint);
            document.removeEventListener('scroll', placeHint, true);
        };
    }, [step, activeApp, secondaryReady, sully?.memoryPalaceEnabled, sully?.autoArchiveEnabled, collapsed, demoOn]);
    if (step === null) return null;
    const ready = step === 0 ? hasGuideApi(apiConfig) : step === 1 ? demoSkipsVector || (hasGuideApi(memoryPalaceConfig.embedding) && secondaryReady) : step === 2 ? !!(sully?.memoryPalaceEnabled && sully.autoArchiveEnabled) : step === 4 ? activeApp === AppID.Chat && targetReady : step !== 3 && step !== 5;
    return <aside aria-label="首次使用引导" className="first-use-guide relative z-[70] shrink-0 bg-white border-b border-slate-200 pl-[max(1rem,var(--safe-left,0px))] pr-[max(1rem,var(--safe-right,0px))] py-3 text-slate-700" style={{ maxHeight: '40%', overflowY: 'auto', paddingTop: 'max(12px, var(--safe-top, 0px))' }}>
        <style>{`
            /* 框画在目标自己的边界里面：目标常紧贴着正文（如行内按钮），往外扩会压住旁边的字；呼吸只变颜色深浅，不改位置 */
            .first-use-highlight { outline-style: solid !important; outline-width: 2px !important; outline-color: hsl(var(--primary-hue), var(--primary-sat), var(--primary-lightness)); outline-offset: -2px !important; border-radius: 12px; animation: first-use-beacon 1.8s ease-in-out infinite !important; }
            @keyframes first-use-beacon { 50% { outline-color: hsla(var(--primary-hue), var(--primary-sat), var(--primary-lightness), 0.35); } }
            /* 引导在文档流里，占多高表单就少多高。iPhone 打字时只留顶部安全区那一条（下面的页面不一定自己让位），横屏开着弹窗时只留标题一行 */
            body.ios-standalone.ios-keyboard-open .first-use-guide { padding-bottom: 0; }
            body.ios-standalone.ios-keyboard-open .first-use-guide > *,
            html[data-sully-short][data-sully-modal-open] .first-use-guide-body { display: none; }
            @media (prefers-reduced-motion: reduce) { .first-use-highlight { animation: none !important; } }
        `}</style>
        {/* 这一步已经完成时收起气泡，不让它留在原处 */}
        {targetHint && !targetHint.inline && !ready && createPortal(<div aria-hidden="true" style={{ position: 'fixed', zIndex: 10000, pointerEvents: 'none', left: targetHint.left, top: targetHint.top, transform: 'translateX(-50%)', maxWidth: 208, padding: '7px 12px', borderRadius: 12, background: 'hsl(var(--primary-hue), var(--primary-sat), var(--primary-lightness))', color: 'white', fontSize: 12, fontWeight: 700, textAlign: 'center', boxShadow: '0 4px 16px #0f172a33' }}>
            {targetHint.below ? '↑ ' : '↓ '}{targetHint.text}
        </div>, document.body)}
        <div className="flex items-center justify-between gap-3 short:pr-24">
            <strong className="text-sm">{shortPath && step > 2 ? step : step + 1}/{shortPath ? 6 : 7} · {step === 6 && skippedVector ? '以后可在此聊天，记忆可稍后配置' : step === 0 && demoOn ? '演示模式已开启' : titles[step]}</strong>
            <button className="first-use-guide-body relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs shrink-0 text-primary-text" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>{collapsed ? '展开引导' : '收起'}</button>
        </div>
        <div className="flex justify-end mt-2 short:!mt-0 short:absolute short:top-2 short:right-[max(1rem,var(--safe-right,0px))]">
            <button type="button" onClick={() => { setGuideStep('done'); openApp(AppID.Launcher); }} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">跳过引导</button>
        </div>
        {!collapsed && <div className="first-use-guide-body">
            {targetHint?.inline && !ready && <p className="text-xs font-bold text-primary-text mt-2">→ {targetHint.text}</p>}
            <p className="text-xs leading-relaxed mt-2">{step === 6 && skippedVector ? '你已跳过向量记忆，本次引导未开启全自动记忆。以后可在此处与 Sully 聊天，点击「完成引导」回到桌面；之后可前往「记忆宫殿」配置 Embedding API，再开启 Sully 的记忆宫殿和全自动记忆。查看和更改角色记忆可前往「神经链接」。' : step === 0 && demoOn ? '演示模式使用固定的示例内容，无需配置 API，可直接点击「下一步」。接入自己的模型服务前，请先退出演示。' : descriptions[step]}</p>
            {step === 1 && demoSkipsVector && <p className="text-xs leading-relaxed mt-2 font-semibold">演示模式无需配置向量记忆，可直接点击「下一步」。</p>}
            {step === 1 && <>
                <p className="text-xs leading-relaxed mt-2 text-amber-800">全自动记忆需要副 API 整理文字、Embedding API 检索记忆，两者缺一不可。副 API 可选择「暂时仅使用主 API」；向量记忆可暂时跳过。硅基流动需要先在<a className="underline" href="https://cloud.siliconflow.cn" target="_blank" rel="noreferrer">网页版完成实名认证</a>才能使用。</p>
            </>}
            {step === 6 && <div className="mt-3 space-y-3">{MEMORY_GUIDE_SECTIONS.map(([title, text]) => <section key={title}><strong className="text-xs">{title}</strong><p className="mt-1 text-xs leading-relaxed">{text}</p></section>)}</div>}
            {step === 6 && <p className="text-xs leading-relaxed mt-2">聊天「＋」→ 设置里的「一键存入记忆宫殿」等是进阶手动工具。全自动用户通常无需操作，请仅在明确了解用途和影响时使用。</p>}
            <div className="flex items-center gap-3 mt-3 text-xs short:sticky short:-bottom-3 short:mt-1 short:py-1.5 short:bg-white">
                {step > 0 && <button className="relative before:absolute before:-inset-x-1.5 before:-inset-y-2.5 before:content-['']" onClick={() => setGuideStep(step === 3 && skippedVector ? 1 : step - 1)}>上一步</button>}
                <button onClick={() => navigate(step)} className="relative before:absolute before:-inset-x-1.5 before:-inset-y-2.5 before:content-[''] text-primary-text">回到本步页面</button>
                <button disabled={!ready} onClick={() => { if (step === 1 && demoSkipsVector) { setVectorGuideSkipped(true); setGuideStep(3); return; } if (step === 1) setVectorGuideSkipped(false); if (step === 6) { setGuideStep('done'); openApp(AppID.Launcher); } else setGuideStep(step + 1); }} className="ml-auto rounded-xl px-4 py-2 bg-primary-fill text-on-primary disabled:opacity-40">{step === 6 ? '完成引导' : step === 4 ? '知道了，返回桌面' : '下一步'}</button>
            </div>
            {!ready && <p className="mt-2 text-xs text-slate-500">{step <= 1 ? '请填写并保存完整配置后继续（保存不代表已验证连通性）。' : step === 2 ? '请开启 Sully 的两个记忆开关后继续。' : step === 4 ? '等待聊天页面显示生成按钮；离开后可点击「回到本步页面」。' : '请按上方说明点击页面入口，以继续引导。'}</p>}
        </div>}
    </aside>;
}
