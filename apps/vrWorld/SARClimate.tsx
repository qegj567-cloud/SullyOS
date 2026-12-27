import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Snowflake, X } from '@phosphor-icons/react';
import { fishingWeatherIcons } from './fishingWeatherIcons';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { RealtimeConfig } from '../../types';
import { trackFishingClimate } from '../../utils/sarAnalytics';
import {
    changeFishingClimate, ClimateChoiceError, remainingClimateChanges, unlockFishingClimate,
    WEATHER_LABELS, WEEKLY_CLIMATE_LIMIT, type FishingWeatherKind,
} from '../../utils/vrWorld/fishingClimate';
import { FISH_CATALOG, inFishingSeason, mutateFishingMarket } from '../../utils/vrWorld/fishingMarket';
import { sarNpcContentEnabled } from '../../utils/vrWorld/sarNpcPreference';
import { FishArt } from './FishArt';
import { useKanataSeason } from './KanataSeason';
import { SARDialogueWindow } from './SARDialogueWindow';
import { useFishingWeather } from './useFishingWeather';
import './sar-climate.css';

const scene = [
    ['caian', 'curious', '艾文，你手里那罐玩意是什么？'],
    ['aiven', 'normal', '圣诞节没用完的雪喷雾。'],
    ['caian', 'normal2', '那是往窗玻璃上喷的吧？你对着鱼池喷，难道还指望它下……'],
    ['aiven', 'interested', '呲——'],
    ['caian', 'embarrassed', '……雪？！等一下，怎么真下雪了！'],
    ['aiven', 'happy', '嗯。雪灯鱼出来了。'],
    ['caian', 'avoidant', '你倒是先把落在我头上的雪拍掉啊！'],
    ['aiven', 'normal', '实验成功了。'],
    ['caian', 'warm', '……彼方真是个神秘的地方。'],
] as const;
const kinds = Object.keys(WEATHER_LABELS) as FishingWeatherKind[];

function SnowSpray({ spraying }: { spraying: boolean }) {
    return <div className="sar-snow-spray" role="img" aria-label="没用完的圣诞雪喷雾">
        <div className="sar-snow-nozzle">{spraying && <i/>}</div>
        <div className="sar-snow-can"><Snowflake size="72%" weight="bold"/><span>SNOW</span></div>
    </div>;
}

function Snowfall() {
    return <div className="sar-climate-snow" aria-hidden="true"/>;
}

function ClimateDialog({ title, onClose, busy, children }: {
    title: string; onClose: () => void; busy: boolean; children: React.ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return createPortal(<dialog ref={ref} className="sar-climate" aria-label={title} aria-busy={busy}
        onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}>
        <button className="sar-climate-close" aria-label="关闭人造气候" disabled={busy} onClick={onClose}><X size={19}/></button>
        {children}
    </dialog>, document.body);
}

export function SARClimate({ mode, config, onClose, onFish }: {
    mode: 'intro' | 'picker'; config?: RealtimeConfig; onClose: () => void; onFish: () => void;
}) {
    const { fishingClimate, seed } = useKanataSeason();
    const [line, setLine] = useState(0);
    const [unlocked, setUnlocked] = useState(false);
    const [choice, setChoice] = useState<{ kind: FishingWeatherKind; day: string; remaining: number }>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const lock = useRef(false), counted = useRef(false);
    const intro = mode === 'intro';
    const [speaker, expression, text] = scene[line];
    const spraying = line === 3;
    const { weather, day } = useFishingWeather(intro ? undefined : { seed, fishingClimate }, config);
    const remaining = fishingClimate ? remainingClimateChanges(fishingClimate) : 0;
    const selected = choice?.day === day && choice.remaining === remaining ? choice.kind : weather?.kind;
    const fish = FISH_CATALOG.filter(f => f.category === 'fish' && selected && f.weathers.includes(selected) && inFishingSeason(f));
    const canChange = !busy && !!remaining && !!weather && !!selected && selected !== weather.kind;
    const close = () => {
        if (lock.current) return;
        if (!unlocked) trackFishingClimate(intro ? 'leave' : 'cancel');
        onClose();
    };
    useLocalBackHandler(() => { close(); return true; }, 120);
    useEffect(() => {
        if (!counted.current) trackFishingClimate(intro ? 'intro' : 'open');
        counted.current = true;
    }, [intro]);
    useEffect(() => {
        const target = window as Window & { render_game_to_text?: () => string };
        const previous = target.render_game_to_text;
        const render = () => JSON.stringify({ mode: 'sar-climate', page: unlocked ? 'unlocked' : mode,
            ...(intro ? { speaker, line, text } : { current: weather?.kind, selected, remaining, canChange }), busy, error });
        target.render_game_to_text = render;
        return () => { if (target.render_game_to_text === render) target.render_game_to_text = previous; };
    }, [mode, intro, unlocked, line, speaker, text, weather, selected, remaining, canChange, busy, error]);

    const save = async () => {
        if (lock.current || (!intro && !canChange)) return;
        lock.current = true;
        setBusy(true);
        setError('');
        try {
            let changed = false;
            await mutateFishingMarket(state => {
                if (!sarNpcContentEnabled()) throw new ClimateChoiceError('常驻 NPC 已关闭。');
                if (!intro && !choice) throw new ClimateChoiceError('请先选择天气。');
                const next = choice ? changeFishingClimate(state, choice.kind, choice) : unlockFishingClimate(state);
                changed = next !== state;
                return next;
            });
            if (changed) trackFishingClimate(intro ? 'unlock' : 'change');
            if (intro && changed) setUnlocked(true);
            else if (intro) onClose();
            else onFish();
        } catch (cause) {
            console.warn('[彼方] 人造气候结算失败', cause);
            if (cause instanceof ClimateChoiceError) {
                trackFishingClimate('stale');
                setChoice(undefined);
                setError(cause.message);
            } else {
                trackFishingClimate(intro ? 'unlock-failed' : 'change-failed');
                setError(intro ? '没能保存解锁进度，点对白重试。' : '没能修改天气，次数未扣除。请重试。');
            }
        } finally {
            lock.current = false;
            setBusy(false);
        }
    };

    if (unlocked) return <ClimateDialog title="已解锁人造气候" onClose={close} busy={busy}>
        <div className="sar-climate-scene">
            <Snowfall/><FishArt speciesId="snow-lantern" size={120} animated/>
        </div>
        <div className="sar-climate-content is-unlocked">
            <h2>已解锁人造气候</h2>
            <p>水域下雪了，今天更容易钓到雪灯鱼。<br/>这场雪不消耗次数。</p>
            <div className="sar-climate-route">彼方 → SAR → 与艾文交谈 → 修改气候</div>
            <p>每周可改 {WEEKLY_CLIMATE_LIMIT} 次，周一零点恢复。<br/>选好的天气持续到当天结束。</p>
            <button className="sar-climate-action" onClick={onFish}>去水域钓鱼</button>
            <button className="sar-climate-later" onClick={close}>知道了</button>
        </div>
    </ClimateDialog>;
    if (intro) return <SARDialogueWindow modal npc="caian" label="没用完的圣诞雪喷雾" stepKey={line}
        castSpeaker={speaker} expression={expression} keepGuest={line > 0} text={text}
        prop={line > 0 && line <= 4 && <SnowSpray spraying={spraying}/>}
        speaker={spraying ? '旁白' : undefined} lineClassName={spraying ? 'is-narration' : undefined}
        busy={busy} error={error} onClose={close}
        hint={error ? '重试保存' : line === scene.length - 1 ? '解锁人造气候' : undefined}
        onAdvance={() => line === scene.length - 1 ? void save() : setLine(line + 1)}>
        {line >= 4 && <Snowfall/>}
    </SARDialogueWindow>;

    return <ClimateDialog title="修改气候" onClose={close} busy={busy}>
        <div className="sar-climate-content">
            <h2>修改气候</h2>
            <p>当前 · {weather ? WEATHER_LABELS[weather.kind] : '同步中'}　<span>本周剩余 {remaining} / {WEEKLY_CLIMATE_LIMIT} 次</span></p>
            <div className="sar-climate-options" role="group" aria-label="选择水域天气">
                {kinds.map(kind => {
                    const Icon = fishingWeatherIcons[kind];
                    return <button key={kind} disabled={busy} aria-pressed={selected === kind}
                        onClick={() => { setChoice({ kind, day, remaining }); setError(''); }}>
                        <Icon size={26} weight="duotone"/>{WEATHER_LABELS[kind]}
                    </button>;
                })}
            </div>
            <div className="sar-climate-preview" aria-live="polite">
                {fish.length > 0 && <FishArt speciesId={fish[0].id} size={74}/>}
                <div><strong>{selected ? WEATHER_LABELS[selected] + '时更容易遇到' : '选择天气，查看活跃鱼种'}</strong>
                    <p>{fish.map(f => f.name).join('、')}</p></div>
            </div>
            <p>{remaining ? '新天气持续到今天结束。每周一零点恢复次数。' : '本周次数已用完，周一零点恢复。'}</p>
            {error && <p role="alert">{error}</p>}
            <button className="sar-climate-action" disabled={!canChange} onClick={() => void save()}>
                {busy ? '正在修改…' : !remaining ? '本周次数已用完' : !weather ? '正在同步水域天气…' : canChange && selected ? '改为' + WEATHER_LABELS[selected] + '并去钓鱼 · 用 1 次' : '当前天气无需修改'}
            </button>
            <button className="sar-climate-later" onClick={close} disabled={busy}>返回对话</button>
        </div>
    </ClimateDialog>;
}
