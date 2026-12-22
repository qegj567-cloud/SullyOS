import React, { useRef, useState } from 'react';
import { Badge, Parcel, Scale, ShopWindow, Toy } from './BazaarArt';
import { skinKeys, skins, type Skin } from './bazaarScript';
import { illustrationIndex, type StoreText } from './catalog';
import './bazaar.css';

type Mode = 'mine' | 'peer' | 'duel';
type Receipt = 'none' | 'open' | 'closed';
type Product = {
    shell: Skin; title: string; price?: string; pitch?: string; origin?: string; manual?: string;
    trial?: string; review?: string; reply?: string; appeal?: string; receipt?: string;
};
type Props = {
    text: StoreText; name: string; user: string; onDone: (souvenir: string) => void; company?: React.ReactNode;
};

function shape(title: string, pitch: string | undefined, legacy?: string, other?: Skin): Skin {
    const saved = skinKeys.find(k => k === legacy);
    if (saved) return saved;
    const options = skinKeys.filter(k => k !== other);
    return options[illustrationIndex(title + ' ' + (pitch || ''), options.map(k => skins[k]))];
}

// 只挪到刚点开的回执。切回看过的商品时仍保留橱窗，避免跟着旧回执跳到底部。
function revealBelow(trigger: Element | null) {
    window.requestAnimationFrame?.(() => trigger?.nextElementSibling?.scrollIntoView?.({ block: 'nearest' }));
}

function prepare(text: StoreText) {
    const mine: Product = {
        title: text.title, price: text.price, pitch: text.pitch, origin: text.origin, manual: text.manual,
        review: text.review, reply: text.reply, appeal: text.appeal, receipt: text.receipt,
        shell: shape(text.title, text.pitch, text.shell), trial: text.trial,
    };
    // 旧票根可能只有 A，截断的 B 也可能只剩标题。缺少详情的商品不陈列。
    const hasPeer = text.peerTitle && (text.peerPitch || text.peerOrigin || text.peerManual ||
        text.peerPrice || text.peerTrial || text.peerReview || (text.peerAppeal && text.peerReceipt));
    const peer: Product | undefined = hasPeer ? {
        title: text.peerTitle, price: text.peerPrice, pitch: text.peerPitch, origin: text.peerOrigin, manual: text.peerManual,
        review: text.peerReview, reply: text.peerReply, appeal: text.peerAppeal, receipt: text.peerReceipt,
        shell: shape(text.peerTitle, text.peerPitch, text.peerShell, mine.shell), trial: text.peerTrial,
    } : undefined;
    return { mine, peer };
}

function Duel({ mine, peer, text, judgment, vote }: {
    mine: Product; peer: Product; text: StoreText;
    judgment?: 'a' | 'b'; vote: (winner: 'a' | 'b') => void;
}) {
    const [rebut, reveal] = useState(!!judgment);
    const hasRebuttal = !!(text.comebackA && text.comebackB);
    const hasVerdicts = !!(text.verdictA && text.verdictB);
    const lines = [text.roastA, text.roastB];
    if (hasRebuttal && rebut) lines.push(text.comebackA, text.comebackB);
    return <div className="bz-duel">
        <h1>两件商品，互打一星</h1>
        {lines.map((line,i) => <div key={i} className={'bz-speaker' + (i % 2 ? ' bz-right' : '')}>
            <Toy skin={i % 2 ? peer.shell : mine.shell} peer={!!(i % 2)} active={i > 1}/>
            <div><b>{i % 2 ? peer.title : mine.title}</b><p>{line}</p></div>
        </div>)}
        {hasRebuttal && !rebut && <button type="button" className="bz-action" data-act="shop-rebut"
            onClick={e => { revealBelow(e.currentTarget.previousElementSibling); reveal(true); }}>叫它们当面对质</button>}
        {hasVerdicts && (!hasRebuttal || rebut) && (judgment ?
            <div className="bz-result bz-return" role="status">
                <Parcel skin={judgment === 'a' ? mine.shell : peer.shell} peer={judgment === 'b'}/>
                <span>{judgment === 'a' ? text.verdictA : text.verdictB}</span>
            </div> : <>
            <strong>你是店长。退哪件？</strong>
            <div className="bz-verdict">
                {([mine,peer]).map((p,i) => {
                    const side = i ? 'b' : 'a';
                    return <button key={side} type="button" data-act={'shop-vote-' + side}
                        onClick={() => vote(side)}>退 {i ? 'B' : 'A'} 款<br/>{p.title}</button>;
                })}
            </div>
        </>)}
    </div>;
}

export function Bazaar({ text, user, name, onDone, company }: Props) {
    const [mode, setMode] = useState<Mode>('mine');
    const [tested, trial] = useState(false);
    const [receipts, file] = useState<Record<'mine' | 'peer', Receipt>>({ mine: 'none', peer: 'none' });
    const [judgment, vote] = useState<'a'|'b'>();
    const stand = useRef<HTMLDivElement>(null);
    const { mine, peer } = prepare(text);
    const canDuel = !!(peer && text.roastA && text.roastB);
    // 所有入口与页面共用同一判断，缺稿时不能通过「接着看」绕过橱窗。
    const page = (mode === 'peer' && !peer) || (mode === 'duel' && !canDuel) ? 'mine' : mode;
    const next = page === 'mine' && peer ? 'peer' : page === 'peer' && canDuel ? 'duel' : undefined;
    const item = page === 'peer' && peer ? peer : mine;
    const key = page === 'peer' ? 'peer' : 'mine';
    const appealed = receipts[key] === 'open';
    const note = mine.title + (peer ? ' × ' + peer.title : '')
        + (receipts.mine !== 'none' || (peer && receipts.peer !== 'none') ? ' · 已申诉' : '')
        + (canDuel && judgment && text.verdictA && text.verdictB ? ' · 退回' + judgment.toUpperCase() + '款' : '');
    function go(next: Mode, top = false) {
        setMode(next);
        trial(false);
        if (top) stand.current?.scrollIntoView?.({block:'start'});
    }
    return <>
        <div ref={stand} className="bz-window">
            <ShopWindow/>
            <div className="bz-sign">
                <small>★　CHRISTMAS SPECIAL　★</small>
                <div className="bz-title">{peer ? '今日上架两位熟客' : '今日上架'}</div>
            </div>
            <div className="bz-pair" role="group" aria-label="商品橱窗，点按查看">
                {([mine, peer]).map((product, i) => {
                    if (!product) return null;
                    const id = i ? 'peer' : 'mine';
                    return <button key={id} type="button" data-act={'shop-' + id}
                        aria-pressed={page === id} onClick={() => go(id)}>
                        <span className="bz-stand">
                            <Toy skin={product.shell} peer={!!i} active={tested && page === id}/>
                            <Scale peer={!!i} run={page === id}/>
                        </span>
                        <span className="bz-label">{peer && <i>{i ? 'B' : 'A'}</i>}{i ? name : user}款</span>
                    </button>;
                })}
            </div>
            {canDuel && <div className="bz-tools">
                <button type="button" data-act="shop-duel" aria-pressed={page === 'duel'} onClick={()=>go('duel')}><Badge icon="chat"/>看它俩互怼</button>
            </div>}
        </div>
        <div key={page} className="bz-paper">
            <Badge icon="bow"/>
            {page === 'duel' && peer ? <Duel mine={mine} peer={peer} text={text} judgment={judgment} vote={vote}/> :
                <>
                    <div className="bz-article">
                        <small>原型　/　{page === 'mine' ? user : name}</small>
                        <h1>{item.title}</h1>{item.pitch && <b>{item.pitch}</b>}
                        {item.price && <div className="bz-price">
                            <span className="bz-dial">
                                <Toy skin={item.shell} peer={page === 'peer'}/>
                                <Scale peer={page === 'peer'} run/>
                            </span>
                            <span>圣诞到手价</span>
                            <strong>{item.price}</strong>
                        </div>}
                    </div>
                    {item.origin && <><h3><Badge icon="book"/>发明人手记　/　{name}</h3><p>{item.origin}</p></>}
                    {item.manual && <><h3><Badge icon="use"/>使用说明</h3><p>{item.manual}</p></>}
                    {item.trial && <>
                        <button type="button" className="bz-action" data-act="shop-test" aria-expanded={tested}
                            onClick={e => { if (!tested) revealBelow(e.currentTarget); trial(!tested); }}><Badge icon="trial"/>{tested ? '收起试用装' : '按一下，当场试用'}</button>
                        {tested && <div role="status" className="bz-test">
                            <div className="bz-burst"><Toy skin={item.shell} peer={page === 'peer'} active/></div><span>{item.trial}</span>
                        </div>}
                    </>}
                    {item.review && <>
                        <h3><Badge icon="star"/>匿名买家　<span aria-label="一星">★☆☆☆☆</span></h3>
                        <p>{item.review}</p>
                        {item.reply && <p className="bz-support"><b>商家回复　</b>{item.reply}</p>}
                    </>}
                    {item.appeal && item.receipt && <>
                        <button type="button" className="fs-control" data-act="shop-appeal" aria-expanded={appealed}
                            onClick={e => { if (!appealed) revealBelow(e.currentTarget); file({ ...receipts, [key]: appealed ? 'closed' : 'open' }); }}>
                            {appealed ? '收起回执' : receipts[key] === 'closed' ? '再看回执' : item.appeal}</button>
                        {appealed && <div className="bz-result bz-receipt" role="status"><Badge icon="stamp"/>{item.receipt}</div>}
                    </>}
                    {next && <button type="button" className="bz-link" data-act="shop-next" onClick={() => go(next, true)}>
                        {next === 'peer' ? '接着看 ' + name + ' 款' : '去看两件货当面互怼'}　→</button>}
                </>}
            <div className="bz-code" aria-hidden="true"/>
        </div>
        {company}
        <button type="button" className="fs-take" data-act="shop-done" onClick={() => onDone(note)}>收好{peer ? '双人' : ''}小票，出门逛逛　↗</button>
    </>;
}
