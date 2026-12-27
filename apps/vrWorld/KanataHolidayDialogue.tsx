import React, { useEffect, useMemo, useRef, useState } from 'react';
import { trackHalloweenFeature } from '../../utils/octoberAnalytics';
import { trackChristmasFeature } from '../../utils/sarAnalytics';
import { mutateFishingMarket } from '../../utils/vrWorld/fishingMarket';
import { CHRISTMAS_TITLES, christmasPhase, finishChristmasDialogue } from '../../utils/vrWorld/kanataChristmas';
import { finishHalloweenDialogue, halloweenActive, HALLOWEEN_CANDIES } from '../../utils/vrWorld/kanataHalloween';
import { christmasScenes, halloweenScenes, type HolidayTalk } from '../../utils/vrWorld/kanataHolidayScenes';
import { SAR_NPC_NAMES } from '../../utils/vrWorld/sarArt';
import { keepDialogueGuest } from '../../utils/vrWorld/sarDialogueStaging';
import { sarNpcContentEnabled } from '../../utils/vrWorld/sarNpcPreference';
import { ChristmasTicket } from './ChristmasTicket';
import { FishArt } from './FishArt';
import { HalloweenCandyArt } from './KanataHalloween';
import { useKanataSeason } from './KanataSeason';
import { SARDialogueWindow, visibleDialogueChoices } from './SARDialogueWindow';

type Props = HolidayTalk & {
    userName: string;
    onClose: () => void;
    replay?: boolean;
    saving?: React.MutableRefObject<boolean>;
    onSellFish?: () => void;
    onChangeClimate?: () => void;
    onPhoto?: () => void;
};

function HolidayGift({ holiday, npc, reward, onClose, onSellFish, onChangeClimate }: Props & { reward: string }) {
    const christmas = holiday === 'christmas';
    const dinosaur = npc === 'aiven';
    const candy = HALLOWEEN_CANDIES.find(c => c.id === reward);
    const name = dinosaur ? (christmas ? '圣诞小恐龙' : '万圣小恐龙') : christmas ? '圣诞特快车票' : candy?.name;
    return <div className="kanata-dialogue-reward" role="status">
        {reward === 'received' ? <p>这份心意已经收好啦。</p> : <>
            {dinosaur ? <FishArt speciesId={christmas ? 'christmas-dinosaur' : 'halloween-dinosaur'} size={112}/>
                : christmas ? <ChristmasTicket/> : <HalloweenCandyArt id={reward} size={80}/>}
            <p>收到{name}！</p>
            <small>{dinosaur ? '已收入收藏册，也可以带去恐龙箱庭。' : christmas ? '发车时间 · 等你坐好' : '已收入收藏册 · 万圣节'}</small>
        </>}
        <div className="kanata-reward-actions">
            <button type="button" onClick={onClose}>收好</button>
            {dinosaur && onSellFish && <button type="button" onClick={onSellFish}>卖鱼</button>}
            {dinosaur && onChangeClimate && <button type="button" onClick={onChangeClimate}>修改气候</button>}
        </div>
    </div>;
}

export function KanataHolidayDialogue(props: Props) {
    const { holiday, npc, userName, onClose, replay = false, saving, phase = 'christmas' } = props;
    const { dialogueHoliday: active, phase: activePhase } = useKanataSeason();
    const christmas = holiday === 'christmas';
    const storyOnly = christmas && phase !== 'christmas';
    const title = christmas ? CHRISTMAS_TITLES[phase] : '万圣节';
    const track = christmas ? trackChristmasFeature : trackHalloweenFeature;
    const scenes = useMemo(() => christmas ? christmasScenes(npc, userName, phase) : halloweenScenes(npc, userName), [christmas, phase, npc, userName]);
    const [{ node, line, guest }, setCursor] = useState({ node: 'start', line: 0, guest: false });
    const scene = scenes[node], current = scene.lines[line], last = line === scene.lines.length - 1;
    const keepGuest = keepDialogueGuest(scenes, node, line, npc, guest);
    const options = last && 'choices' in scene ? scene.choices : undefined;
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reward, setReward] = useState('');
    const counted = useRef(false), lock = useRef(false);
    const [invitation, setInvitation] = useState(0);

    useEffect(() => {
        if (!replay && !busy && (active !== holiday || (christmas && phase !== activePhase))) { onClose(); return; }
        if (!counted.current) {
            counted.current = true;
            if (storyOnly && !replay) trackChristmasFeature('story');
            else track(replay ? 'replay' : 'dialogue');
        }
    }, [active, activePhase, holiday, christmas, phase, storyOnly, replay, busy, track, onClose]);

    useEffect(() => {
        const target = window as Window & { render_game_to_text?: () => string };
        const render = () => JSON.stringify({ mode: 'sar-holiday', holiday, npc, phase: props.phase, replay, node, line, speaker: current.speaker,
            choices: visibleDialogueChoices(), busy, reward, failed: !!error });
        target.render_game_to_text = render;
        return () => { if (target.render_game_to_text === render) delete target.render_game_to_text; };
    }, [holiday, npc, props.phase, replay, node, line, current, options, busy, reward, error]);

    const go = (target: string, index = 0) => {
        setCursor({ node: target, line: index, guest: keepGuest });
    };
    const advance = async () => {
        if (lock.current || reward || options) return;
        if (!last) return go(node, line + 1);
        if ('next' in scene) return go(scene.next);
        if (!('end' in scene)) return;
        if (replay) return onClose();

        lock.current = true;
        if (saving) saving.current = true;
        setBusy(true);
        setError('');
        try {
            let gift = 'received';
            let recorded = false;
            await mutateFishingMarket(state => {
                const now = Date.now();
                if (!sarNpcContentEnabled() || !(christmas ? christmasPhase(new Date(now)) === phase : halloweenActive(state))) {
                    throw new Error('这段节日对话已结束。');
                }
                // Recheck receipts inside the market lock. A second tab may have just finished.
                if (christmas) {
                    const next = finishChristmasDialogue(state, npc, userName, now, phase);
                    recorded = next !== state;
                    if (recorded && !storyOnly) gift = npc === 'caian' ? 'ticket' : 'christmas-dinosaur';
                    return next;
                }
                if (state.kanataHalloween?.completed.includes(npc)) return state;
                const next = finishHalloweenDialogue(state, npc, userName, scene.end === 'withdraw');
                if (next !== state && scene.end === 'reward') {
                    gift = npc === 'aiven' ? 'halloween-dinosaur' : HALLOWEEN_CANDIES.find(c =>
                        (next.kanataHalloween?.candies[c.id] || 0) > (state.kanataHalloween?.candies[c.id] || 0))?.id || 'received';
                }
                return next;
            });
            if (storyOnly) {
                if (recorded) trackChristmasFeature('story-complete');
                return onClose();
            }
            if (scene.end === 'withdraw') return onClose();
            if (gift !== 'received') track('gift');
            setReward(gift);
        } catch (error) {
            console.warn('[彼方节日] 对话进度保存失败', error);
            lock.current = false;
            if (christmas && (christmasPhase() !== phase || !sarNpcContentEnabled())) return onClose();
            if (christmas) trackChristmasFeature('failed');
            setError('没能保存这段回忆，点对话框重试。');
        } finally {
            if (saving) saving.current = false;
            setBusy(false);
        }
    };

    // Both receipts are committed before this optional epilogue. Leaving skips only the invitation.
    if (invitation && props.onPhoto) return <SARDialogueWindow modal npc="caian" label="圣诞合照邀请"
        stepKey={'invite-' + invitation} keepGuest expression={invitation === 1 ? 'curious' : 'happy'}
        text={invitation === 1 ? '诶，等一下！' : '难得人这么齐，拍张合照呗？'}
        onAdvance={() => setInvitation(2)} onClose={onClose}
        choices={invitation === 2 ? <>
            <button type="button" onClick={props.onPhoto}>好啊！</button>
            <button type="button" onClick={onClose}>等我换个衣服！</button>
        </> : undefined}/>;

    return <SARDialogueWindow modal npc={npc} label={`${SAR_NPC_NAMES[npc]}的${title}对话`} stepKey={`${node}:${line}`}
        onClose={onClose} onAdvance={() => void advance()} busy={busy} error={error} text={current.text}
        speaker={SAR_NPC_NAMES[current.speaker]} castSpeaker={current.speaker} keepGuest={keepGuest} expression={current.expression}
        replayTitle={replay ? title : undefined}
        hint={error ? '重试保存' : last && 'end' in scene ? (replay ? '结束回看' : storyOnly ? '收录回忆' : scene.end === 'withdraw' ? '撤下活动' : '领取礼物') : undefined}
        choices={options?.map(choice => <button type="button" key={choice.text} onClick={() => go(choice.next)}>{choice.text}</button>)}
        reward={reward ? <HolidayGift {...props} reward={reward}
            onClose={props.onPhoto && !replay && christmas && !storyOnly && reward !== 'received' ? () => setInvitation(1) : onClose}/> : undefined}/>;
}
