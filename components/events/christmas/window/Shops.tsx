import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
    counter, firstReview, finish, isPair, lookOf, partAt, ringBell, validLook, pieces, placeNames, portraitReason, portraitSlots, prediction,
    rewrite, scene, stageLine,
} from './stalls';
import type { Choice, Draft, Extra, Look, Rewrite, ShopContext, Visit } from './stalls';
import { Paper, Portrait, PrintedLeaf } from './StallPaper';
import './shops.css';

type Props = ShopContext & {
    draft?: unknown;
    onDraft: (value: Draft) => void;
    onBoundary?: (choice: 'drop' | 'correct') => void;
    onComplete: (visit: Visit) => void;
};

function Action({ id, next = false, active, onClick, children }: {
    id: string; next?: boolean; active?: boolean; onClick: () => void; children: ReactNode;
}) {
    return <button type="button" className="six-stall-btn" data-stall-action={id}
        data-stall-next={next ? '' : undefined} aria-pressed={active} onClick={onClick}>{children}</button>;
}

function Drawer({ id, label, children, alongside }: {
    id: 'more' | 'customize'; label: ReactNode; children: ReactNode; alongside?: ReactNode;
}) {
    const [open, toggle] = useState(false);
    const panel = useId();
    const drawer = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (open) drawer.current?.scrollIntoView?.({ block: 'nearest' });
    }, [open]);
    return <div ref={drawer} className={`six-drawer six-${id}`}>
        <button type="button" className="six-disclose" data-stall-action={id} aria-controls={panel}
            aria-expanded={open} onClick={() => toggle(!open)}>{label}</button>
        {alongside}
        <div className="six-options" hidden={!open} id={panel}>{open && children}</div>
    </div>;
}

function restore(raw: unknown, ctx: ShopContext): Draft {
    if (!raw || typeof raw !== 'object') return {};
    const d = raw as Draft;
    if (d.finished) {
        const { visit, reply, interlude } = d.finished;
        if (!visit || visit.place !== ctx.place || (visit.pair && !isPair(visit.pair)) ||
            ![visit.lead, visit.prop, visit.event, visit.result, visit.line ?? '', reply, interlude].every(t => typeof t === 'string')) return {};
        return d;
    }
    if ((d.mine && !validLook(d.mine)) || (d.text != null && typeof d.text !== 'string')) return {};
    const fields = [d.page, d.reason, d.changedSlot, d.keep, d.guess, d.complaint];
    if (fields.some((v, i) => v !== undefined && (!Number.isInteger(v) || v < 0 || v > [counter[ctx.place].open.length, 3, 3, 2, 2, 3][i]))) return {};
    return d;
}

function Pair({ pair, split, names }: { pair: [Look, Look]; split?: boolean; names?: [string, string] }) {
    return <div className="six-diptych" data-split={!!split}>
        {pair.map((look, i) => <figure key={i}><Portrait look={look}/>
            {names && <figcaption>{names[i]}</figcaption>}</figure>)}
    </div>;
}

// The same two independent paper cut-outs can be reassembled from the booklet.
export function Souvenir({ visit: v }: { visit: Visit }) {
    const [split, setSplit] = useState(false);
    const [side, setSide] = useState(0);
    const pair = v.choice !== 'drop' && isPair(v.pair) ? v.pair : undefined;
    const puppet = v.choice !== 'drop' && v.place === 'theatre';
    return <figure className="six-souvenir">
        {pair ? <Pair pair={pair} split={split}/> :
            <Paper place={v.place} page={v.frame == null ? 3 : v.frame + 1} lamp={v.choice === 'drop'} change={v.rewrite} detail={v.detail} side={side}/>}
        <figcaption>{v.prop}</figcaption>
        {typeof v.line === 'string' && <p>{v.line}</p>}
        {pair && <Action id="split" active={split} onClick={() => setSplit(!split)}>{split ? '把两幅画合起来' : '拆成两幅画'}</Action>}
        {puppet && <Action id="move" active={!!side} onClick={() => setSide(1-side)}>{side ? '让纸偶散开' : '让纸偶靠近一点'}</Action>}
    </figure>;
}

function LineBox({ text, write, label, placeholder }: {
    text?: string; write: (v: string) => void; label: string; placeholder: string;
}) {
    return <label className="six-inkline">{label}<input data-stall-input="" value={text || ''} maxLength={44}
        type="text" autoComplete="off" onChange={e => write(e.currentTarget.value)} placeholder="写下你的版本"/>
        {!text?.trim() && <small>留空就用「{placeholder}」</small>}</label>;
}

function Costume({ mine, set }: { mine: Look; set: (v: Look) => void }) {
    return <div className="six-costume">{portraitSlots.map((slot, i) => <label key={slot}>{slot}
            <select value={mine[i]} data-stall-slot={i} onChange={e => {
                const made: Look = [...mine];
                made[i] = Number(e.target.value);
                set(made);
            }}>{pieces[i].map((piece, j) => <option key={piece} value={j}>{piece}</option>)}</select>
        </label>)}</div>;
}

function Replay({ ctx, draft: d, set, end }: {
    ctx: ShopContext; draft: Draft; set: (d: Draft) => void; end: (r: Rewrite) => void;
}) {
    const { previous: old, place } = ctx;
    if (!old) return null;
    const blocked = old.choice === 'drop';
    const guess = d.guess ?? 0;
    const sample = {
        shop: firstReview,
        portrait: '',
        cinema: '请注意，画面外有一位导演正在偷偷看观众。',
        awards: '感谢主持人，暂时还不知道我替谁领奖。',
        theatre: old.choice === 'correct' ? '今天这场戏，请从我这边开始。' : stageLine(ctx, {}),
    }[place];
    return <>
        <div className="six-object"><Paper place={place} page={place === 'portrait' || place === 'theatre' ? 0 : 1} lamp={blocked}/></div>
        <p className="six-stall-prose">{old.lead}</p>
        <p className="six-prediction">{prediction(ctx)}</p>
        {!blocked && (place === 'portrait'
            ? <Drawer id="customize" label={`换顶帽子 · 已选${pieces[2][guess]}`}>
                <div className="six-mini" role="group" aria-label="猜一顶画里的帽子">
                    {pieces[2].map((k,i) => <Action id={`hat-${i}`} key={k} active={guess===i} onClick={() => set({ guess: i })}>{k}</Action>)}
                </div>
            </Drawer>
            : <Drawer id="customize" label={<><span>改抢先的台词</span>「{d.text?.trim() || sample}」</>}>
                <LineBox text={d.text} write={text => set({text})} label="抢先时说这一句" placeholder={sample}/>
            </Drawer>)}
        <div className="six-replay" role="group" aria-label="这一次怎么做">
            <Action id="early" onClick={() => end('early')}><b>抢先</b>{blocked ? '先开灯' : {
                shop:'写第一条短评', portrait:'先戴上选好的帽子', cinema:'替导演说旁白', awards:'先念获奖词', theatre:'先演一遍对方的反应',
            }[place]}</Action>
            <Action id="swap" onClick={() => end('swap')}><b>换招</b>{blocked ? '换个蓝灯罩' : counter[place].swap}</Action>
            <Action id="same" next onClick={() => end('same')}><b>照旧</b>看上一回的结果</Action>
        </div>
    </>;
}

export function Shops({ draft, onDraft, onBoundary, onComplete, ...ctx }: Props) {
    const { place, user, name, previous, first } = ctx;
    const shell = useRef<HTMLDivElement>(null);
    const gesture = useRef<{x: number; y: number}>();
    const dragged = useRef(false);
    const d = restore(draft, ctx);
    const set = (change: Draft) => onDraft({ ...d, ...change });
    const done = d.finished;
    const page = d.page ?? 0;
    const action = counter[place];
    const pages = action.open.length;
    const ready = page === pages;
    const theater = place === 'theatre';
    const movie = place === 'cinema';
    const portrait = place === 'portrait';
    const current = page ? action.tabs[page-1] : placeNames[place];
    const phase = done ? 'saved' : d.editing ? 'edit' : previous ? 'again' : String(page);
    const priorPhase = useRef(phase);
    useLayoutEffect(() => {
        if (priorPhase.current === phase) return;
        priorPhase.current = phase;
        const el = shell.current;
        el?.focus({ preventScroll: true });
        el?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }, [phase]);

    const decide = (choice: Choice, detail?: Extra) => {
        onDraft(finish(ctx, d, choice, detail));
        if (choice !== 'play') onBoundary?.(choice);
    };
    const advance = () => {
        if (!ready) set({ page: page+1, paused: false });
    };
    const back = () => set({ page: Math.max(0,page-1), paused: false });
    const story = scene(ctx);
    const pair = lookOf(ctx, d);
    const slot = d.reason ?? 0;
    const refocus = d.keep ?? 0;
    const offer = {
        shop: '投诉或改标签', portrait: '问画家、换一件', cinema: ready ? '挑胶片或改戏' : '暂停或改戏',
        awards: ready ? '改奖名或拒领' : '改词或回看', theatre: '改词或回看',
    }[place];
    const playLabel = {
        shop: '收下标签，跟撰稿人斗嘴', portrait: '留下双人画，继续斗嘴', cinema: `留下第${refocus + 1}格，跟导演斗嘴`,
        awards: '领奖，跟主持人斗嘴', theatre: '照这句演',
    }[place];
    const drop = <Action id="drop" onClick={() => decide('drop')}>{theater ? '不想聊，拉幕' : '不想聊这个'}</Action>;

    function visit() {
        if (done) {
            const { visit: v, reply, interlude } = done;
            return <>
                <p role="status" className="six-stall-event" data-stall-event="">
                    {v.rewrite && <strong>{{ same:'照旧', early:'抢先', swap:'换招' }[v.rewrite]} · </strong>}
                    {v.rewrite === 'same' ? '重看了上一回的原场面' : v.event}
                </p>
                <Souvenir visit={v}/>
                {v.rewrite ? <>
                    <p className="six-stall-prose" data-stall-result="">{v.result}</p>
                    <p className="six-prediction">{reply}</p>
                </> : <>
                    <p className="six-prediction">{reply}</p>
                    <p className="six-stall-prose">{v.lead}</p>
                    <p className="six-stall-prose" data-stall-result="">{v.result}</p>
                </>}
                {interlude && <p className="six-stall-prose">{interlude}</p>}
                <Action id="complete" next onClick={() => onComplete(v)}>收好，出门</Action>
            </>;
        }
        if (previous) return <Replay ctx={ctx} draft={d} set={set} end={change => onDraft(rewrite(ctx, d, change))}/>;
        if (d.editing) return <>
            <p className="six-stall-prose">「好，是我猜错了。你愿意怎么写？」</p>
            <LineBox label={action.edit} placeholder={action.suggestion} text={d.text} write={text => set({text})}/>
            <div className="six-stall-actions">
                <Action id="approve" next onClick={() => decide('correct')}>换这版</Action>
                <div className="six-mini"><Action id="undo" onClick={() => set({ editing: false, text: '' })}>先不改</Action>{drop}</div>
            </div>
        </>;

        return <>
            {!page && first && first.place !== place && first.choice !== 'drop' &&
                <p className="six-stall-link">进门前，{name}先找了张干纸，把{first.prop}仔细垫好。</p>}
            {portrait ? page ? <Pair pair={pair} names={[user || '你', name]} split={d.split}/> :
                <><p className="six-stall-prose">{story.scene}</p>
                    <div className="six-sitter"><Portrait look={pair[1]}/></div>
                    <Drawer id="customize" label={<>给{name}换装</>}><Costume mine={pair[1]} set={mine => set({mine})}/></Drawer></> :
                <button className="six-object" type="button" data-stall-object={place} disabled={ready && !movie && !theater}
                    aria-label={!ready ? action.open[page] : movie ? '暂停或继续' : theater ? '移动两只纸偶' : current}
                    onPointerDown={e => { gesture.current = { x: e.clientX, y: e.clientY }; dragged.current = false; }}
                    onPointerCancel={() => { gesture.current = undefined; }}
                    onPointerUp={e => {
                        const start = gesture.current;
                        gesture.current = undefined;
                        if (!start || ready) return;
                        const dx = Math.abs(start.x - e.clientX);
                        if (dx > 30 && dx > Math.abs(start.y - e.clientY)) { dragged.current = true; advance(); }
                    }}
                    onClick={e => {
                        if (dragged.current && e.detail) { dragged.current = false; return; }
                        if (ready && theater) set({side: d.side ? 0 : 1});
                        else if (ready && movie) set({paused: !d.paused});
                        else advance();
                    }}>
                    <Paper place={place} page={page} paused={d.paused} side={d.side}/>
                </button>}
            {!page && !portrait && <p className="six-stall-prose">{story.scene}</p>}
            {page > 0 && <PrintedLeaf key={page} place={place} current={current} page={page} pages={pages}
                title={place !== 'awards' || ready ? story.title : undefined}>
                <p>{partAt(story, page-1)}</p>
                {portrait && <><p>{story.part2}</p><p>{story.part3}</p></>}
            </PrintedLeaf>}
            {movie && d.paused && <p className="six-prediction">胶片停住，银幕上看得见一点一点飘过的灰尘。{name}把这格拿下来，留给你仔细看。</p>}
            {theater && ready && <Drawer id="customize" label={<><span>换句台词</span>「{stageLine(ctx,d)}」</>}>
                <LineBox label={`换你模仿${name}`} text={d.text} write={text => set({text})} placeholder={stageLine(ctx,{})}/>
            </Drawer>}
            <div className="six-stall-actions">
                {ready ? <Action id="play" next onClick={() => decide('play')}>{playLabel}</Action>
                    : <Action id="open" next onClick={advance}>{action.open[page]}</Action>}
                {page > 0 ? <Drawer key={page} id="more" label={offer} alongside={drop}>
                    {place === 'shop' && <>
                        <Action id="complain" active={d.complaint === page} onClick={() => set({complaint: d.complaint === page ? undefined : page})}>
                            {d.complaint === page ? '收回这一条投诉' : `按铃投诉 · ${current}`}
                        </Action>
                        {d.complaint === page && <p role="status" className="six-prediction">{ringBell(ctx, page)}</p>}
                    </>}
                    {portrait && ready && <>
                        <div className="six-mini" role="group" aria-label="点选部件听画家的理由">
                            {portraitSlots.map((s,i) => <Action key={s} id={`reason-${i}`} active={i===slot} onClick={() => set({ reason: i })}>
                                {pieces[i][pair[0][i]]}
                            </Action>)}
                        </div>
                        <p className="six-prediction">{d.changedSlot === slot
                            ? `「换好了，这回按你的。${pieces[slot][pair[0][slot]]}，就它。」`
                            : portraitReason(pair[0], slot)}</p>
                        <div className="six-mini">
                            <Action id="replace" active={d.changedSlot === slot}
                                onClick={() => set({changedSlot: d.changedSlot === slot ? undefined : slot})}>
                                {d.changedSlot === slot ? '换回原来那件' : `重配一件 · ${portraitSlots[slot]}`}
                            </Action>
                            <Action id="split" onClick={() => set({split: !d.split})}>{d.split ? '合起来' : '拆开看'}</Action>
                        </div>
                    </>}
                    {movie && <>
                        <div className="six-mini">
                            <Action id="pause" active={d.paused} onClick={() => set({paused: !d.paused})}>{d.paused ? '继续放映' : '暂停看看'}</Action>
                            <Action id="keep" active={refocus===page-1} onClick={() => set({keep:page-1})}>{refocus===page-1 ? '已选这一格' : '留下这一格'}</Action>
                        </div>
                        {ready && <div className="six-mini" role="group" aria-label="挑一格胶片">
                            {action.tabs.map((label,i) => <Action key={label} id={`frame-${i}`} active={refocus===i}
                                onClick={() => set({keep:i})}>{label}</Action>)}
                        </div>}
                    </>}
                    {ready && <>
                        {place === 'shop' && <>
                            <Action id="accept" onClick={() => decide('play','accept')}>就用这张标签</Action>
                            <Action id="list" onClick={() => decide('play','list')}>把撰稿人也摆上货架</Action>
                        </>}
                        {movie && <>
                            <Action id="ask" onClick={() => decide('play','ask')}>问导演，刚才在看什么？</Action>
                            <Action id="cut" onClick={() => decide('play','cut')}>剪掉第{refocus+1}格，留第{(refocus+1)%3+1}格</Action>
                        </>}
                        {place === 'awards' && <>
                            <Action id="host" onClick={() => decide('play','host')}>反颁给主持人</Action>
                            <Action id="decline" onClick={() => decide('play','decline')}>不领奖，带走一截绶带</Action>
                        </>}
                    </>}
                    {page > 0 && <Action id="correct" onClick={() => set({editing: true, text: ''})}>你猜错了 · {action.edit}</Action>}
                    {page > 0 && <Action id="back" onClick={back}>{page === 1 ? '回看开场' : `回看${action.tabs[page-2]}`}</Action>}
                </Drawer> : drop}
            </div>
        </>;
    }

    return <div className="six-stall" ref={shell} tabIndex={-1} data-stall={place} data-stall-phase={phase}
        aria-label={placeNames[place]} role="region">{visit()}</div>;
}
