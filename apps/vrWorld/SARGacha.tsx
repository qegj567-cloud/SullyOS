import './sar-gacha.css';
import { SARPageNav } from './SARCharacterPicker';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { SARFacilityGuide } from './SARFacilityGuide';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cards, CaretLeft, Check, Coins, Compass, StarFour, X } from '@phosphor-icons/react';
import { SARChipArt } from './SARChipArt';
import { SARCapsule } from './SARCapsule';
import {
    getSARModules,
    isSARFreeDrawAvailable,
    readSARGachaState,
    type SARModuleAccent,
    type SARModuleDefinition,
    type SARModulePool,
    type SARGachaState,
} from '../../utils/vrWorld/sarGacha';
import { drawSARModuleWithPayment, ensureSARCommerce, newSARPurchaseId, readSARCommerceView, SAR_EXTRA_DRAW_PRICE } from '../../utils/vrWorld/sarCommerce';
import { FISHING_MARKET_STORAGE_KEY } from '../../utils/vrWorld/fishingMarket';

const ACCENT_COLORS: Record<SARModuleAccent, string> = {
    blue: '#79b8ef',
    red: '#d66b64',
    olive: '#a7b96c',
    violet: '#a98ade',
    ivory: '#c9b58d',
    graphite: '#9aa7b3',
    rose: '#d38e9b',
    teal: '#71c5c6',
};

type GachaPhase = 'idle' | 'drawing' | 'capsule' | 'opening' | 'revealed';
type GachaView = 'machine' | 'collection';

// A receipt and a reloaded save can list their fields in different orders.
// Only these three fields affect the visible pools and archive.
const displayKey = ({ freeDrawDate, collection, duplicateStreak }: SARGachaState) =>
    JSON.stringify([freeDrawDate, collection, duplicateStreak]);

const poolCopy = (pool: SARModulePool) => pool === 'variant'
    ? { cn: '异界异格', en: 'ALTER EGO', prompt: '这一次，TA 会成为谁？', hint: '抽取一枚身份芯片，遇见另一种可能的 TA。' }
    : { cn: '异界坐标', en: 'OTHERWORLD', prompt: '你们会在哪个世界醒来？', hint: '抽取一枚坐标芯片，从故事最紧张的那一刻开始。' };

const cssVars = (module: SARModuleDefinition): React.CSSProperties => ({
    '--sar-card-accent': ACCENT_COLORS[module.accent],
} as React.CSSProperties);

export const SARModuleCard = React.memo(function SARModuleCard({ module, quantity = 1, compact = false, onSelect }: {
    module: SARModuleDefinition;
    quantity?: number;
    compact?: boolean;
    onSelect?: (module: SARModuleDefinition) => void;
}) {
    const Wrapper = onSelect ? 'button' : 'div';
    return (
        <Wrapper type={onSelect ? 'button' : undefined} onClick={onSelect ? () => onSelect(module) : undefined}
            className={`sarg-card ${compact ? 'sarg-card--compact' : ''}`} style={cssVars(module)}>
            <SARChipArt pool={module.pool} chip={module}/>
            <div className="sarg-card__head"><span>{poolCopy(module.pool).cn}</span><b>№ {module.id.slice(-2)}</b></div>
            <div className="sarg-card__body"><small>{module.group}</small><h3>{module.title}</h3></div>
            {quantity > 1 && <span className="sarg-card__quantity">×{quantity}</span>}
        </Wrapper>
    );
});

const PoolSwitch: React.FC<{
    pool: SARModulePool;
    state: SARGachaState;
    disabled?: boolean;
    onChange: (pool: SARModulePool) => void;
}> = ({ pool, state, disabled, onChange }) => (
    <div className="sarg-pool-switch" role="tablist" aria-label="选择卡池">
        {(['variant', 'story'] as SARModulePool[]).map(item => {
            const available = isSARFreeDrawAvailable(item, state);
            return (
                <button key={item} type="button" role="tab" aria-selected={pool === item} disabled={disabled}
                    className={pool === item ? 'is-active' : ''} onClick={() => onChange(item)}>
                    {item === 'variant' ? <Cards size={23} weight="duotone" aria-hidden/> : <Compass size={23} weight="duotone" aria-hidden/>}
                    <span>{poolCopy(item).cn}</span>
                    <small>{available ? '今日免费' : `${SAR_EXTRA_DRAW_PRICE} 鳞币 / 次`}</small>
                </button>
            );
        })}
    </div>
);

const SARGachaMachine = React.memo(function SARGachaMachine({ pool, phase, result, onOpenCapsule }: {
    pool: SARModulePool;
    phase: GachaPhase;
    result: SARModuleDefinition | null;
    onOpenCapsule: () => void;
}) {
    return <div className={`sarg-machine sarg-machine--${phase}`}>
        <div className="sarg-orbit" aria-hidden="true"><i/><i/><i/><i/></div>
        {(phase === 'idle' || phase === 'drawing') && (
            <div key={pool} className="sarg-fan" aria-hidden="true">
                <span className="sarg-back sarg-back--left"><SARChipArt pool={pool} back/></span>
                <span className="sarg-back sarg-back--right"><SARChipArt pool={pool} back/></span>
                <span className="sarg-cover">
                    <SARChipArt pool={pool}/>
                    <span>{poolCopy(pool).cn}<small>{poolCopy(pool).en}</small></span>
                </span>
            </div>
        )}
        {(phase === 'capsule' || phase === 'opening') && result && (
            <button type="button" className="sarg-capsule" onClick={onOpenCapsule} disabled={phase === 'opening'}
                aria-label={phase === 'capsule' ? '打开扭蛋' : '正在打开扭蛋'}>
                <SARCapsule pool={pool}/>
            </button>
        )}
    </div>;
});

const SARCollection: React.FC<{
    state: SARGachaState;
    pool: SARModulePool;
    onPoolChange: (pool: SARModulePool) => void;
    onSelect: (module: SARModuleDefinition) => void;
}> = ({ state, pool, onPoolChange, onSelect }) => {
    const modules = useMemo(() => getSARModules(pool).filter(module => (state.collection[module.id] || 0) > 0), [pool, state]);
    const [page, setPage] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const pages = Math.max(1, Math.ceil(modules.length / 8));
    const shownPage = Math.min(page, pages - 1);
    const changePage = (next: number) => { setPage(next); scrollRef.current?.scrollTo({ top: 0 }); };
    const owned = modules.length;
    const totalCopies = modules.reduce((sum, module) => sum + (state.collection[module.id] || 0), 0);
    return (
        <div className="sarg-collection" ref={scrollRef}>
            <div className="sarg-collection__intro">
                <h2>芯片藏品</h2>
                <div className="sarg-collection__count"><b>{owned}</b><span> / {getSARModules(pool).length} 种　共 {totalCopies} 枚</span></div>
            </div>
            <PoolSwitch pool={pool} state={state} onChange={next => { changePage(0); onPoolChange(next); }} />
            <SARPageNav page={shownPage} pages={pages} onChange={changePage} label="模块"/>
            {modules.length ? (
                <div className="sarg-collection__grid">
                    {modules.slice(shownPage * 8, (shownPage + 1) * 8).map(module => <SARModuleCard key={module.id} module={module} compact quantity={state.collection[module.id]} onSelect={onSelect} />)}
                </div>
            ) : (
                <div className="sarg-empty">
                    <Cards size={44} weight="duotone" aria-hidden/>
                    <h3>还没有{poolCopy(pool).cn}芯片</h3>
                    <p>回到扭蛋机抽取，芯片就会出现在这里。</p>
                </div>
            )}
        </div>
    );
};

function SARModuleDetail({ module, quantity, onClose }: {
    module: SARModuleDefinition;
    quantity: number;
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    React.useLayoutEffect(() => {
        const el = dialog.current!;
        el.showModal();
        return () => el.close();
    }, []);
    return <dialog ref={dialog} className="sarg-detail" aria-label={`${module.title}模块详情`}
        onCancel={onClose} onClick={event => { if (event.target === dialog.current) onClose(); }}>
        <section>
            <button type="button" className="sarg-detail__close" onClick={onClose} aria-label="关闭模块详情"><X size={20}/></button>
            <SARModuleCard module={module} quantity={quantity}/>
            <div className="sarg-detail__copy">
                <p>{module.summary}</p>
                {module.routeTags && <div className="sarg-detail__tags">{module.routeTags.map(tag => <span key={tag}>{tag}</span>)}</div>}
                <h3>关系约束</h3><p>{module.memory}</p>
                <small>在 SAR 的「组装柜」中装入异格和坐标，即可铸造。芯片可重复使用。</small>
            </div>
        </section>
    </dialog>;
}

export const SARGachaOverlay: React.FC<{
    onClose: () => void;
}> = ({ onClose }) => {
    // Free draws follow the device calendar even when all commerce data is unchanged.
    useLocalDateKey();
    const [helpOpen, setHelpOpen] = useState(false);
    const [pageVisible, setPageVisible] = useState(() => !document.hidden);
    const [view, setView] = useState<GachaView>('machine');
    const [pool, setPool] = useState<SARModulePool>('variant');
    const [phase, setPhase] = useState<GachaPhase>('idle');
    const [state, setState] = useState<SARGachaState>(() => readSARGachaState());
    const [balance, setBalance] = useState(0);
    const [ready, setReady] = useState(false);
    const [paying, setPaying] = useState(false);
    const [error, setError] = useState('');
    const payingRef = useRef(false);
    const lastSnapshot = useRef({ gacha: displayKey(state), balance: 0 });
    const applySnapshot = useCallback((value: { gacha: SARGachaState; balance: number }) => {
        const key = displayKey(value.gacha);
        // Market ticks often change other facilities only. Keep the existing render snapshot.
        if (lastSnapshot.current.gacha !== key) { lastSnapshot.current.gacha = key; setState(value.gacha); }
        if (lastSnapshot.current.balance !== value.balance) { lastSnapshot.current.balance = value.balance; setBalance(value.balance); }
    }, []);
    useEffect(() => {
        let live = true;
        const refresh = () => { try { const value = readSARCommerceView(); if (live) { applySnapshot(value); } } catch (cause) { if(live)setError(cause instanceof Error ? cause.message : '余额读取失败'); } };
        void ensureSARCommerce().then(value => { if(live){applySnapshot(value);setReady(true);} }).catch(cause=>{if(live)setError(cause.message);});
        const onStorage = (event: StorageEvent) => { if(event.key === FISHING_MARKET_STORAGE_KEY)refresh(); };
        window.addEventListener('vr-fishing-market-updated',refresh);window.addEventListener('storage',onStorage);window.addEventListener('focus',refresh);
        const onVisibility = () => { setPageVisible(!document.hidden); if (!document.hidden) refresh(); };
        document.addEventListener('visibilitychange', onVisibility);
        const timer = window.setInterval(() => { if (!document.hidden) refresh(); },30000);
        return()=>{live=false;document.removeEventListener('visibilitychange',onVisibility);window.clearInterval(timer);window.removeEventListener('vr-fishing-market-updated',refresh);window.removeEventListener('storage',onStorage);window.removeEventListener('focus',refresh);};
    },[applySnapshot]);
    const [result, setResult] = useState<SARModuleDefinition | null>(null);
    const [firstCopy, setFirstCopy] = useState(false);
    const [detail, setDetail] = useState<SARModuleDefinition | null>(null);
    const timer = useRef<number | null>(null);
    const reducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

    useEffect(() => {
        const gameWindow = window as unknown as {
            render_game_to_text?: () => string;
            advanceTime?: (ms: number) => void;
        };
        const previousRender = gameWindow.render_game_to_text;
        const previousAdvance = gameWindow.advanceTime;
        gameWindow.render_game_to_text = () => JSON.stringify({
            screen: view,
            pool,
            phase,
            balance,
            price: isSARFreeDrawAvailable(pool, state) ? 0 : SAR_EXTRA_DRAW_PRICE,
            freeDrawAvailable: isSARFreeDrawAvailable(pool, state),
            collectedUnique: Object.keys(state.collection).filter(id => state.collection[id] > 0).length,
            result: result ? { id: result.id, title: result.title, group: result.group } : null,
        });
        gameWindow.advanceTime = () => {
            if (phase !== 'drawing' && phase !== 'opening') return;
            if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
            if (phase === 'drawing') setPhase('capsule');
            if (phase === 'opening') setPhase('revealed');
        };
        return () => {
            gameWindow.render_game_to_text = previousRender;
            gameWindow.advanceTime = previousAdvance;
        };
    }, [phase, pool, result, state, view, balance]);

    const schedule = useCallback((callback: () => void, normalDelay: number) => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(callback, reducedMotion.current ? 80 : normalDelay);
    }, []);

    const startDraw = async () => {
        if (phase !== 'idle' || payingRef.current || !ready) return;
        payingRef.current=true;setPaying(true);setError('');
        try {
            const draw = await drawSARModuleWithPayment(pool,{requestId:newSARPurchaseId(),maxCost:isSARFreeDrawAvailable(pool,state)?0:SAR_EXTRA_DRAW_PRICE});
            applySnapshot(draw);setResult(draw.module);setFirstCopy(draw.firstCopy);
            setPhase('drawing');schedule(() => setPhase('capsule'), 1550);
        } catch(cause) { setError(cause instanceof Error?cause.message:'抽取未完成，未扣款'); }
        finally { payingRef.current=false;setPaying(false); }
    };

    const openCapsule = useCallback(() => {
        if (phase !== 'capsule') return;
        setPhase('opening');
        schedule(() => setPhase('revealed'), 920);
    }, [phase, schedule]);

    const resetMachine = () => {
        setResult(null);
        setFirstCopy(false);
        setPhase('idle');
    };

    const changePool = (next: SARModulePool) => {
        if (phase !== 'idle' || payingRef.current) return;
        setError('');
        setPool(next);
        setResult(null);
    };

    const free = isSARFreeDrawAvailable(pool, state);
    const available = ready && (free || balance >= SAR_EXTRA_DRAW_PRICE);
    const modules = getSARModules(pool);
    const owned = modules.filter(module => state.collection[module.id] > 0).length;
    const guaranteed = owned < modules.length && (state.duplicateStreak?.[pool] || 0) >= 2;
    const showCollection = () => { resetMachine(); setView('collection'); };
    const busy = paying || phase === 'drawing' || phase === 'capsule' || phase === 'opening';

    return (
        <div className={`sully-side-inset sarg-root sarg-root--${pool} sarg-root--${phase}`} role="dialog" aria-modal="true" aria-label="SAR 异世界异格扭蛋机" data-motion-paused={!pageVisible || helpOpen}>
            <div className="sarg-sky" aria-hidden="true"/>
            <header className="sarg-header" data-statusbar-tone="light">
                <button type="button" onClick={view === 'collection' ? () => setView('machine') : onClose} aria-label={view === 'collection' ? '返回扭蛋机' : '离开扭蛋机'}>
                    {view === 'collection' ? <CaretLeft size={22} /> : <X size={20} />}
                </button>
                <h1>异世界异格扭蛋</h1>
                {view === 'machine' && <button type="button" className="sarg-header__archive" onClick={showCollection}
                    disabled={busy} aria-label="打开异世界模块陈列"><Cards size={19} weight="duotone" aria-hidden/>藏品</button>}
                <SARFacilityGuide facility="gacha" onOpenChange={setHelpOpen}/>
            </header>
            {view === 'collection' ? (
                <SARCollection state={state} pool={pool} onPoolChange={setPool} onSelect={setDetail} />
            ) : (
                <main className="sarg-main">
                    {phase === 'revealed' && result ? (
                        <div className="sarg-reveal" style={cssVars(result)}>
                            <div className="sarg-reveal__eyebrow" role="status">
                                <StarFour size={15} weight="fill" aria-hidden/>
                                {firstCopy ? '首次收录' : `已收录 · 现有 ${state.collection[result.id]} 枚`}
                                <StarFour size={15} weight="fill" aria-hidden/>
                            </div>
                            <div className="sarg-reveal__card">
                                <SARModuleCard module={result}/>
                            </div>
                            <p>{result.summary}</p>
                            <div className="sarg-reveal__actions">
                                <button type="button" className="sarg-primary" onClick={showCollection}><Check size={16} weight="bold" aria-hidden/>收入陈列</button>
                                <button type="button" className="sarg-secondary" onClick={resetMachine}>再看看机器</button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <PoolSwitch pool={pool} state={state} disabled={busy} onChange={changePool} />
                            <div className="sarg-pool-copy">
                                <h2>{poolCopy(pool).prompt}</h2>
                                <p>{poolCopy(pool).hint}</p>
                            </div>
                            <SARGachaMachine pool={pool} phase={phase} result={result} onOpenCapsule={openCapsule}/>
                            <div className="sarg-draw-panel">
                                {phase === 'idle' ? (
                                    <>
                                        <div className="sarg-draw-panel__meta">
                                            <span><Cards size={17} aria-hidden/>已收录 <b>{owned} / {modules.length}</b></span>
                                            <span><Coins size={17} aria-hidden/><b>{balance}</b> 鳞币</span>
                                        </div>
                                        <button type="button" className="sarg-draw-button" disabled={!available||paying} onClick={()=>void startDraw()}>
                                            <StarFour weight="fill" size={14} aria-hidden/>
                                            {paying?'正在保存…':!ready?'正在读取…':available?(free?'今日免费抽取':`支付 ${SAR_EXTRA_DRAW_PRICE} 鳞币抽取`):'鳞币不足'}
                                            <StarFour weight="fill" size={14} aria-hidden/>
                                        </button>
                                        {error ? <p role="alert">{error}</p> : <p>
                                            {!ready ? '正在读取藏品…' : !available ? '去钓鱼赚取鳞币，或等明天的免费机会。'
                                                : guaranteed ? '本次必得一枚未收录的芯片。'
                                                : `每池每天免费一次，之后每次 ${SAR_EXTRA_DRAW_PRICE} 鳞币。`}
                                        </p>}
                                    </>
                                ) : (
                                    <div className="sarg-machine-status" role="status">
                                        <strong>{phase === 'drawing' ? '命运正在洗牌' : phase === 'opening' ? '封印解开了…' : '轻触扭蛋，揭开卡面'}</strong>
                                        <p>芯片已保存到藏品</p>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </main>
            )}
            {detail && <SARModuleDetail module={detail} quantity={state.collection[detail.id] || 1} onClose={() => setDetail(null)} />}
        </div>
    );
};
