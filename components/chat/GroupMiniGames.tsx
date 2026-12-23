import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from '@phosphor-icons/react/ArrowLeft';
import { ArrowRight } from '@phosphor-icons/react/ArrowRight';
import { Cards } from '@phosphor-icons/react/Cards';
import { Check } from '@phosphor-icons/react/Check';
import { CirclesThree } from '@phosphor-icons/react/CirclesThree';
import { PaperPlaneTilt } from '@phosphor-icons/react/PaperPlaneTilt';
import { PencilSimple } from '@phosphor-icons/react/PencilSimple';
import { UsersThree } from '@phosphor-icons/react/UsersThree';
import { X } from '@phosphor-icons/react/X';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { APIConfig, CharacterProfile, GroupProfile, UserProfile } from '../../types';
import { trackGroupGame } from '../../utils/groupChat/gameAnalytics';
import { createGroupGameModel } from '../../utils/groupChat/gameModel';
import {
    addGameStroke, createGameRound, GAME_USER_ID, newGameDraft, revealGameRound, submitGameChoice,
    type GameKind, type GameMember, type GameRound,
} from '../../utils/groupChat/gameRounds';
import { describeGenerationError } from '../../utils/generationRuns';
import { logShownInPlace, readFailureAdvice } from '../../utils/requestFailure';
import './GroupMiniGames.css';

interface Props {
    group: GroupProfile;
    characters: CharacterProfile[];
    user: UserProfile;
    apiConfig: APIConfig;
    onClose(): void;
    onPublish(recap: { text: string; html?: string }, roundId: string): Promise<void>;
}

const games = {
    avoid: { title: '默契避雷', rule: '各选一项，与他人不同即可得分。', icon: CirclesThree },
    know: { title: '谁最懂 TA', rule: '猜出题人的私藏答案，由 TA 选出最懂的人。', icon: Cards },
    draw: { title: '你画我猜', rule: '看群友画的草图，三次机会猜中谜底。', icon: PencilSimple },
} as const;
const kinds: GameKind[] = ['avoid', 'know', 'draw'];
type Task = 'start' | 'submit' | 'hint' | 'reveal' | 'publish';
const busyText: Record<Task, string> = {
    start: '正在准备本局…', submit: '正在收集所有人的答案…', hint: '画手正在补一笔…',
    reveal: '正在揭晓谜底…', publish: '正在发送战报…',
};
const failureText: Record<Task, string> = {
    start: '本局准备失败。已收到的答案会保留，重试时仅询问尚未作答的成员。',
    submit: '未能收齐答案，你的选择已保留。',
    hint: '本次未收到新笔画。可以重试，也可以直接猜测。',
    reveal: '暂时无法揭晓。',
    publish: '战报未能写入群聊。请重试。',
};

function sketchLabel(index: number) {
    return index === 0 ? '原画' : `第 ${index} 次补笔`;
}

function Sketch({ svg, label }: { svg: string; label: string }) {
    return <img className="gg-sketch" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={label} />;
}

// The engine creates each SVG locally from bounded numeric pencil coordinates.
function sketchRecap(sketches: string[]) {
    return '<div style="display:flex;flex-wrap:wrap;gap:8px;background:#fffaf0;padding:8px">' +
        sketches.map((svg, i) => '<figure style="margin:0;flex:1 1 95px;max-width:180px">' +
            svg + '<figcaption style="color:#4b4037;font:14px sans-serif;text-align:center">' +
            sketchLabel(i) + '</figcaption></figure>').join('') + '</div>';
}

function RoundResult({ round, members }: { round: GameRound; members: GameMember[] }) {
    const winners = members.filter(m => round.scores[m.id] > 0);
    const knowWinner = winners[0];
    const contestants = members.filter(member => {
        if (member.id === round.hostId) return false;
        return round.kind !== 'draw' || member.id === GAME_USER_ID || round.guesses.some(g => g.memberId === member.id)
            || round.skippedGuessers.includes(member.id);
    });
    return <div className="gg-results">
        <div className="gg-answer">
            <span>{round.kind === 'avoid' ? '本轮避雷' : round.kind === 'draw' ? '谜底' : 'TA 的原答'}</span>
            <strong>{round.kind === 'avoid' ? (winners.length ? winners.map(m => m.name).join('、') + ' 避开了' : '大家都撞车了') : round.answer}</strong>
        </div>
        {round.kind === 'draw' && <div className="gg-gallery">
            {round.sketches.map((svg, i) => <figure key={i}><Sketch svg={svg} label={sketchLabel(i)} /><figcaption>{sketchLabel(i)}</figcaption></figure>)}
        </div>}
        {round.kind === 'know' && knowWinner && <p className="gg-verdict">这一局，{knowWinner.name} 最懂 TA。</p>}
        {round.kind === 'draw' && <p className="gg-verdict">{winners.length ? winners.map(m => m.name).join('、') + ' 猜中了。' : '这一局无人猜中。'}</p>}
        <ul className="gg-ledger">
            {contestants.map(member => {
                const guesses = round.guesses.filter(g => g.memberId === member.id);
                const score = round.scores[member.id] ?? 0;
                return <li key={member.id}>
                    <div><b>{member.name}</b><span className={score ? 'gg-point' : ''}>
                        {round.skippedGuessers.includes(member.id) ? '本次识图跳过' : guesses.length ? <>
                            {round.kind === 'avoid' && (score ? '独选 · ' : '撞车 · ')}{score > 0 ? '+' : ''}{score} 分
                        </> : '未作答'}
                    </span></div>
                    {guesses.length > 0 && <p>{guesses.map(g => g.text).join(' → ')}</p>}
                    {round.reasons[member.id] && <p className="gg-note">{round.reasons[member.id]}</p>}
                </li>;
            })}
        </ul>
    </div>;
}

export default function GroupMiniGames(props: Props) {
    // Re-entering the same view for another group must dispose of its private round and requests.
    return <GameTable key={JSON.stringify([props.group.id, props.group.members])} {...props} />;
}

function GameTable({ group, characters, user, apiConfig, onPublish, onClose }: Props) {
    const titleId = useId();
    const dialog = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const scrollBody = useRef<HTMLDivElement>(null);
    const controller = useRef<AbortController | null>(null);
    const confirming = useRef(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const roster = useMemo(() => [...new Set(group.members)].flatMap(id => {
        const char = characters.find(c => c.id === id);
        return char && id !== GAME_USER_ID ? [{ id, name: char.name }] : [];
    }), [group.members, characters]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [hostChoice, setHostChoice] = useState('');
    const members = roster.filter(member => selectedIds.includes(member.id));
    const userName = user.name || '我';
    const players = [{ id: GAME_USER_ID, name: userName }, ...members];
    const model = useMemo(() => createGroupGameModel({ group, characters, user, apiConfig }), [group, characters, user, apiConfig]);
    const [kind, setKind] = useState<GameKind | null>(null);
    const [setup, setSetup] = useState(false);
    const [round, setRound] = useState<GameRound | null>(null);
    const [roundNumber, setRoundNumber] = useState(1);
    const [choice, setChoice] = useState('');
    const [published, setPublished] = useState(false);
    const [busy, setBusy] = useState<Task | null>(null);
    const [error, setError] = useState<{ task: Task; message: string; reason?: string; retry: () => void } | null>(null);
    const boardHistory = useRef<Record<GameKind, { count: number; topics: string[]; lastHost?: string }>>({
        avoid: { count: 0, topics: [] }, know: { count: 0, topics: [] }, draw: { count: 0, topics: [] },
    });
    function nextHost(game: GameKind) {
        if (!members.length) return undefined;
        const previous = members.findIndex(member => member.id === boardHistory.current[game].lastHost);
        return members[(previous + 1) % members.length]?.id;
    }
    const selectedHost = members.find(member => member.id === hostChoice)?.id || (kind && nextHost(kind)) || '';
    const roundId = useRef('');
    const host = members.find(m => m.id === round?.hostId);
    const finished = round?.phase === 'revealed';

    useLayoutEffect(() => {
        const el = dialog.current!;
        const opener = document.activeElement;
        if (el.showModal) el.showModal();
        else el.setAttribute('open', '');
        return () => {
            controller.current?.abort();
            controller.current = null;
            el.close?.();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
        };
    }, []);
    useEffect(() => {
        heading.current?.focus({ preventScroll: true });
        if (scrollBody.current) scrollBody.current.scrollTop = 0;
    }, [kind, setup, roundNumber, round?.phase]);

    const leave = async (close: boolean) => {
        if (confirming.current || busy === 'publish') return;
        const active = kind && (round?.phase === 'playing' || busy === 'start');
        if (active) {
            confirming.current = true;
            const confirmed = await requestConfirm({
                title: '退出本局？', message: '未完成的答案和进度会丢失。', confirmText: '退出本局', cancelText: '继续游戏', variant: 'warning',
            });
            confirming.current = false;
            if (!confirmed) return;
            trackGroupGame(kind, 'quit');
        }
        controller.current?.abort();
        controller.current = null;
        if (close) { onClose(); return; }
        setBusy(null); setError(null); setChoice(''); setRound(null); setSetup(false); setKind(null);
    };
    useLocalBackHandler(() => { void leave(!kind); return true; }, 60);

    function run<T>(game: GameKind, task: Task, work: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void, retry = false) {
        if (controller.current) return;
        const current = new AbortController();
        controller.current = current;
        setBusy(task); setError(null);
        if (retry) trackGroupGame(game, 'retry');
        if (task === 'start' && !retry) trackGroupGame(game, 'start');
        void (async () => {
            try {
                const result = await work(current.signal);
                if (current.signal.aborted) return;
                apply(result);
                if (task !== 'start' && task !== 'reveal') trackGroupGame(game, task);
            } catch (cause) {
                if (current.signal.aborted) return;
                const detail = cause instanceof Error ? cause.message : '';
                if (!readFailureAdvice(cause)) logShownInPlace(`[群聊小游戏] ${task} 失败`, cause);
                const badSketch = task === 'hint' || (game === 'draw' && detail.startsWith('画手没有交出'));
                let message = failureText[task];
                const advice = badSketch || task === 'publish' ? null : describeGenerationError(cause);
                if (badSketch) message = task === 'start' ? '未能生成可显示的草图，请让画手重试。' : failureText.hint;
                trackGroupGame(game, 'error', task === 'publish' ? 'storage' : badSketch ? 'drawing' : 'model');
                setError({ task, message, ...(advice ? { reason: `${advice.title}。${advice.action}` } : {}), retry: () => run(game, task, work, apply, true) });
            } finally {
                if (controller.current === current) {
                    controller.current = null;
                    setBusy(null);
                }
            }
        })();
    }

    /** 停止本次等待：开局回到选人页，其余留在当前局面，已选的答案不动。 */
    function stop() {
        controller.current?.abort();
        controller.current = null;
        if (busy === 'start') setSetup(true);
        setBusy(null);
    }

    function chooseGame(game: GameKind) {
        setSelectedIds(roster.map(member => member.id)); setHostChoice('');
        setKind(game); setSetup(true); setError(null); setRoundNumber(boardHistory.current[game].count + 1);
    }

    function start(game: GameKind, hostId?: string) {
        if (!members.length || controller.current) return;
        const history = boardHistory.current[game];
        const draft = newGameDraft();
        setSetup(false); setRound(null); setChoice(''); setPublished(false); setRoundNumber(history.count + 1);
        run(game, 'start', signal => createGameRound({
            kind: game, members, userName, hostId, roundIndex: history.count, previousTopics: history.topics, model, signal, draft,
        }), next => {
            history.count++;
            history.lastHost = next.hostId || undefined;
            if (game !== 'draw') history.topics = [...history.topics.slice(-9), next.topic];
            roundId.current = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
            setRound(next);
        });
    }

    function keepRound(next: GameRound) {
        setRound(next); setChoice('');
        if (next.phase !== 'revealed') return;
        trackGroupGame(next.kind, 'reveal');
        if (next.kind === 'draw' && next.answer) {
            const history = boardHistory.current.draw;
            history.topics = [...history.topics.slice(-9), next.answer];
        }
    }

    const submit = () => {
        if (!round || !choice.trim() || finished) return;
        run(round.kind, 'submit', signal => submitGameChoice(round, choice.trim(), model, signal), next => {
            if (next.skippedGuessers.length) trackGroupGame(round.kind, 'visionSkipped');
            keepRound(next);
        });
    };
    const setAnswer = (text: string) => {
        setChoice(text);
        if (error?.task === 'submit') setError(null);
    };
    const publish = () => {
        if (!round || !finished || published) return;
        const recap = { text: round.recap, ...(round.kind === 'draw' ? { html: sketchRecap(round.sketches) } : {}) };
        run(round.kind, 'publish', () => onPublish(recap, roundId.current), () => setPublished(true));
    };
    const endDrawing = async () => {
        if (!round || confirming.current || controller.current) return;
        confirming.current = true;
        const confirmed = await requestConfirm({
            title: '现在揭晓谜底？', message: '揭晓后无法继续猜测此画。', confirmText: '揭晓谜底', cancelText: '继续猜', variant: 'info',
        });
        confirming.current = false;
        if (confirmed) run(round.kind, 'reveal', signal => revealGameRound(round, model, signal), keepRound);
    };

    return createPortal(<>
        <dialog ref={dialog} className="gg-table" aria-labelledby={titleId}
            onCancel={e => { e.preventDefault(); void leave(!kind); }}>
            <div className="gg-sheet">
                <header className="gg-header">
                    <button type="button" className="gg-icon" disabled={busy === 'publish'} aria-label={kind ? '返回小游戏' : '关闭小游戏'}
                        onClick={() => void leave(!kind)}>{kind ? <ArrowLeft /> : <X />}</button>
                    <h2 id={titleId} ref={heading} tabIndex={-1}>{kind ? games[kind].title : '群聊小游戏'}</h2>
                    {kind && <span className="gg-round">第 {roundNumber} 局</span>}
                </header>
                <div className="gg-body" ref={scrollBody}>
                    {!kind && <>
                        <details className="gg-players"><summary><UsersThree aria-hidden="true" />{group.name} · {roster.length + 1} 人</summary>
                            <p>{[userName, ...roster.map(m => m.name)].join('、')}</p>
                        </details>
                        <div className="gg-menu">{kinds.map(game => {
                            const { title, rule, icon: Icon } = games[game];
                            return <button type="button" key={game} disabled={!roster.length} onClick={() => chooseGame(game)}>
                                <Icon size={32} weight="duotone" aria-hidden="true" />
                                <span><strong>{title}</strong><small>{rule}</small></span>
                                <ArrowRight size={19} aria-hidden="true" />
                            </button>;
                        })}</div>
                        {!roster.length && <p className="gg-note">请先在群聊设置中加入一位角色。</p>}
                    </>}
                    {kind && setup && <form className="gg-form gg-setup" onSubmit={e => { e.preventDefault(); start(kind, selectedHost); }}>
                        <p className="gg-rule">{games[kind].rule}</p>
                        <fieldset>
                            <legend>本局玩家 · {players.length} 人</legend>
                            <div className="gg-roster">
                                <span className="gg-self"><UsersThree aria-hidden="true" />{userName === '我' ? '我' : userName + '（我）'}</span>
                                {roster.map(member => <label key={member.id}>
                                    <input type="checkbox" checked={selectedIds.includes(member.id)} onChange={e => {
                                        const checked = e.target.checked;
                                        setSelectedIds(ids => checked ? [...ids, member.id] : ids.filter(id => id !== member.id));
                                    }} />
                                    <span>{member.name}</span>
                                </label>)}
                            </div>
                        </fieldset>
                        {kind !== 'avoid' && members.length > 0 && <label className="gg-field"><span>{kind === 'know' ? '出题人' : '画手'}</span>
                            <select value={selectedHost} onChange={e => setHostChoice(e.target.value)}>
                                {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                            </select>
                        </label>}
                        {kind === 'draw' && !model.canGuessDrawing && members.length > 1 && <p className="gg-note">
                            本局由你猜图。开启独立识图 API 后，其他群友也可参与猜测。
                        </p>}
                        {!members.length && <p className="gg-note">请至少选择一位群友。</p>}
                        <button type="submit" className="gg-primary" disabled={!members.length}>开始本局<ArrowRight aria-hidden="true" /></button>
                    </form>}
                    {round && <>
                        <div className="gg-meta">{host ? `${round.kind === 'draw' ? '画手' : '出题人'} · ${host.name}` : '全员秘密选择'}
                            {round.kind === 'draw' && !finished && <span>第 {round.attempt} / 3 猜</span>}
                        </div>
                        <h3 className="gg-topic">{round.topic}</h3>
                        {round.skippedGuessers.length > 0 && <p className="gg-note" role="status">
                            本次识图失败，已跳过{round.skippedGuessers.map(id => members.find(m => m.id === id)?.name).join('、')}的猜测。
                        </p>}
                        {finished ? <RoundResult round={round} members={players} /> : <>
                            {round.kind === 'draw' && round.sketchHtml && <>
                                <div className="gg-canvas"><Sketch svg={round.sketchHtml} label={`${host?.name || '画手'} 的草图`} /></div>
                                {round.guesses.length > 0 && <ul className="gg-guesses">{round.guesses.map((g, index) =>
                                    <li key={index}><b>{players.find(m => m.id === g.memberId)?.name}</b> 猜「{g.text}」</li>)}</ul>}
                            </>}
                            <form className="gg-form" onSubmit={e => { e.preventDefault(); submit(); }}>
                                {round.kind === 'avoid' ? <fieldset disabled={!!busy}><legend>选择一个你认为其他人不会选的选项</legend>
                                    {round.options.map((option, i) => <label className="gg-option" key={option}>
                                        <input type="radio" name="group-game-choice" checked={choice === option} onChange={() => setAnswer(option)} />
                                        <span className="gg-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                                        <span>{option}</span><Check className="gg-tick" aria-hidden="true" />
                                    </label>)}
                                </fieldset> : <label className="gg-field">
                                    <span>{round.kind === 'draw' ? '你的猜词' : `猜猜${host?.name || '出题人'}会怎么答`}</span>
                                    <input type="text" value={choice} maxLength={180} autoComplete="off" disabled={!!busy}
                                        placeholder={round.kind === 'draw' ? '写下一个词' : '写下你的猜测'}
                                        onChange={e => setAnswer(e.target.value)} />
                                </label>}
                                <button type="submit" className="gg-primary" disabled={!choice.trim() || !!busy}>
                                    {round.kind === 'avoid' ? '锁定选择' : '提交猜测'}<ArrowRight aria-hidden="true" />
                                </button>
                            </form>
                            {round.kind === 'draw' && <div className="gg-extra">
                                {round.canAddStroke && <button type="button" disabled={!!busy} onClick={() =>
                                    run(round.kind, 'hint', signal => addGameStroke(round, model, signal), setRound)}>请画手补一笔</button>}
                                <button type="button" disabled={!!busy} onClick={() => void endDrawing()}>结束猜测并揭晓</button>
                            </div>}
                        </>}
                        {finished && <div className="gg-actions">
                            <button type="button" className="gg-primary" disabled={!!busy || published} onClick={publish}>
                                {published ? <Check aria-hidden="true" /> : <PaperPlaneTilt aria-hidden="true" />}{published ? '战报已发送至群聊' : '发送战报至群聊'}
                            </button>
                            <button type="button" className="gg-secondary" disabled={!!busy} onClick={() => start(round.kind, nextHost(round.kind))}>再来一局</button>
                        </div>}
                    </>}
                    {busy && <div className="gg-status"><p role="status">{busyText[busy]}</p>
                        {busy !== 'publish' && <button type="button" onClick={stop}>停止</button>}</div>}
                    {error && <div className="gg-error" role="alert"><div><p>{error.message}</p>{error.reason && <p>{error.reason}</p>}</div><button type="button" onClick={error.retry}>重试</button></div>}
                </div>
            </div>
        </dialog>
        {confirmDialog}
    </>, document.body);
}
