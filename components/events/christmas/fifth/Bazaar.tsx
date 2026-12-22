import React, { useRef, useState } from 'react';
import { Badge, Parcel, Scale, ShopWindow, Toy } from './BazaarArt';
import { fallbackPeer, skinKeys, skins, type Skin } from './bazaarScript';
import type { StoreText } from './catalog';
import './bazaar.css';

type Mode = 'mine' | 'peer' | 'duel' | 'design';
type Receipt = 'none' | 'open' | 'closed';
type Product = typeof fallbackPeer;
export type Draft = { skin: Skin; title: string; pitch: string; fault: string };
type Props = {
    text: StoreText; name: string; user: string; onDone: (souvenir: string) => void; company?: React.ReactNode;
    handmade?:Draft; onList?:(draft:Draft)=>void;
};

const patterns: Record<Skin, [string, string, string, string, string]> = {
    press: ['已阅乱盖机', '嘴上不同意，手已经盖好了。', '说了三次不行，盖了四个同意。', '把便签递到印台下方。印章很倔，得先说一句「你肯定不敢」。', '啪。柜台上印着「同意退货」。翻过来还有一面，「不同意刚才的同意」。'],
    clock: ['最后五分钟', '催你早睡，陪你熬夜。', '每说一次晚安，时间就加五分钟。', '睡前上好发条，说一句晚安。听见秒针停住的声音就赶快闭眼。', '嗒、嗒。它悄悄把分针拆下来，藏在你的袖子里。现在谁也不知道几点了。'],
    radio: ['正经话翻译台', '信号很强，嘴比信号硬。', '明明收到的是想你，播出来却是路过。', '把频道调到两格之间，贴近一点。听见杂音后再退半步，给它留点面子。', '滋啦——现在播送一则更正。刚才的话纯属信号太好。请各位一律假装没听见。'],
    jar: ['小事记仇罐', '保鲜三年，随时翻旧账。', '忘了盖盖子，翻了一地上周的旧账。', '拧开瓶盖，投进一件米粒大的事。隔夜开盖前请后退两米。', '啵。瓶塞直接顶到了天花板上，瓶身多出一行小字「连这笔我也记下了」。'],
    tin: ['一人份醋罐头', '吃起来酸，配料表只有糖。', '一拉开拉环，自己先酸了。', '平放，拉开一条小缝。别当着它的面夸别的罐头好吃。', '嘶——货架上的第二件半价牌被它掰成了两半。'],
    box: ['惊喜保密套装', '绝对保密，除非你一问。', '我还没拆，它把谜底写在了包装上。', '闭眼数到三。中途听见剧透，请大声数第四下。', '哗啦。包装纸自己散开了。里面还站着一只很努力在保密的小盒子。'],
};

const shape = (shell: string, fallback: Skin): Skin => skinKeys.find(k => k === shell) || fallback;
const peerKeys = ['peerTitle','peerPrice','peerPitch','peerOrigin','peerManual','peerReview','peerReply','peerAppeal','peerReceipt'];
// 只挪到刚点开的回执。切回看过的商品时仍保留橱窗，避免跟着旧回执跳到底部。
function revealBelow(trigger: Element | null) {
    window.requestAnimationFrame?.(() => trigger?.nextElementSibling?.scrollIntoView?.({ block: 'nearest' }));
}

function invent(draft: Draft, name: string, user: string): Product {
    const [title, pitch, fault, manual, trial] = patterns[draft.skin];
    return {
        shell: draft.skin, title: draft.title.trim() || name + '™ ' + title, pitch: draft.pitch.trim() || pitch,
        origin: user + '趁店员去找胶带，把' + name + '的出厂说明换了一份。本人刚要抗议，发现封条已经贴在了嘴上。',
        manual, trial, price: '请本人签个字', review: draft.fault.trim() || fault,
        reply: '你把我做成这样，现在又给我一星？', appeal: '这叫如实描述',
        receipt: '被投诉商品要求参照原型当面复验。原型拒绝，因为刚刚照着说明试了一遍，成功了。',
    };
}

function prepare(text: StoreText) {
    const mine: Product = {
        title: text.title, price: text.price, pitch: text.pitch, origin: text.origin, manual: text.manual,
        review: text.review, reply: text.reply, appeal: text.appeal, receipt: text.receipt,
        shell: shape(text.shell, 'press'), trial: text.trial || '柜台震了一下。机器吐出一张新的说明书，本次试用已列入反面教材。',
    };
    const paired = peerKeys.every(key => !!text[key]);
    const peer: Product = paired ? {
        title: text.peerTitle, price: text.peerPrice, pitch: text.peerPitch, origin: text.peerOrigin, manual: text.peerManual,
        review: text.peerReview, reply: text.peerReply, appeal: text.peerAppeal, receipt: text.peerReceipt,
        shell: shape(text.peerShell, 'box'), trial: text.peerTrial || '试用按钮陷了进去。柜台底下有谁轻轻叹了口气。',
    } : fallbackPeer;
    return { mine, peer, paired };
}

function Workshop({ draft, change, list, name }: {
    draft: Draft; change: (d: Draft) => void; list: () => void; name: string;
}) {
    const model = patterns[draft.skin];
    return <>
        <h1>把{name}捏成一件商品</h1>
        <p>挑个外壳，剩下的你说了算。空着的地方，店员会帮你瞎编。</p>
        <div className="bz-skins" role="group" aria-label="商品外壳">
            {skinKeys.map(k => <button key={k} type="button" data-act={'shop-skin-' + k} aria-pressed={draft.skin === k}
                onClick={() => change({ ...draft, skin: k })}><Toy skin={k} peer />{skins[k]}</button>)}
        </div>
        <label>新商品名<input data-act="shop-name" maxLength={24} autoComplete="off" value={draft.title}
            placeholder={name + '™ ' + model[0]} onChange={e => change({ ...draft, title: e.target.value })}/></label>
        <label>吹一句广告词<input data-act="shop-pitch" maxLength={64} autoComplete="off" value={draft.pitch}
            placeholder={model[1]} onChange={e => change({ ...draft, pitch: e.target.value })}/></label>
        <label>再给自己造的货写个差评<textarea data-act="shop-fault" rows={2} maxLength={144} autoComplete="off"
            value={draft.fault} placeholder={model[2]} onChange={e => change({ ...draft, fault: e.target.value })}/></label>
        <small>上架后可以回来再看。手写内容不会发给模型，刷新或离开本次约会后消失。</small>
        <button type="button" className="bz-action" data-act="shop-list" onClick={list}><Badge icon="stamp"/>盖章上架，看看谁来投诉</button>
    </>;
}

function Duel({ mine, peer, text, custom, judgment, vote }: {
    mine: Product; peer: Product; text?: StoreText; custom: boolean;
    judgment?: 'a' | 'b'; vote: (winner: 'a' | 'b') => void;
}) {
    const [rebut, reveal] = useState(!!judgment);
    const [a, b, aa, bb, verdictA, verdictB] = text &&
        ['roastA','roastB','comebackA','comebackB','verdictA','verdictB'].every(k => text[k])
        ? [text.roastA,text.roastB,text.comebackA,text.comebackB,text.verdictA,text.verdictB]
        : [
            custom ? '刚才看到你的买家留言了。「' + peer.review + '」这也能上架？' : '你标价「' + peer.price + '」就想跟我挤同一个货架？去问问收银台，找得开吗？',
            '你先看看自己的差评。「' + mine.review + '」你还好意思管别人叫什么？',
            '我那个叫用户反馈。你呢？广告里写「' + peer.pitch + '」，拿什么保证？',
            custom ? '拿设计师保证。你看看设计师签名，是不是跟你长得特别像？' : '我已经替你排到收银台了。快过来，后面的人在催。',
            '退回原厂。原厂刚接到货，发现它带着另一件的保修单，又把它送回来了。',
            '退货车开出两米，被另一件按停了。它说虽然打了一星，星星还在对方手里，得先拿回来。',
        ];
    return <div className="bz-duel">
        <h1>两件商品，互打一星</h1>
        {[a,b,...(rebut ? [aa,bb] : [])].map((line,i) => <div key={i} className={'bz-speaker' + (i % 2 ? ' bz-right' : '')}>
            <Toy skin={shape(i % 2 ? peer.shell : mine.shell, 'box')} peer={!!(i % 2)} active={i > 1}/>
            <div><b>{i % 2 ? peer.title : mine.title}</b><p>{line}</p></div>
        </div>)}
        {!rebut ? <button type="button" className="bz-action" data-act="shop-rebut"
            onClick={e => { revealBelow(e.currentTarget.previousElementSibling); reveal(true); }}>叫它们当面对质</button> : <>
            <strong>你是店长。退哪件？</strong>
            <div className="bz-verdict">
                {([mine,peer]).map((p,i) => {
                    const side = i ? 'b' : 'a';
                    return <button key={side} type="button" data-act={'shop-vote-' + side}
                        aria-pressed={judgment === side} onClick={e => { revealBelow(e.currentTarget.parentElement); vote(side); }}>退 {i ? 'B' : 'A'} 款<br/>{p.title}</button>;
                })}
            </div>
            {judgment && <div className="bz-result bz-return" role="status" key={judgment}>
                <Parcel skin={shape(judgment === 'a' ? mine.shell : peer.shell,'box')} peer={judgment === 'b'}/>
                <span>{judgment === 'a' ? verdictA : verdictB}</span>
            </div>}
        </>}
    </div>;
}

export function Bazaar({ text, user, name, onDone, company, handmade, onList }: Props) {
    const [mode, setMode] = useState<Mode>('mine');
    const [draft, change] = useState<Draft>(handmade || { skin: 'radio', title: '', pitch: '', fault: '' });
    const [custom, setCustom] = useState<Product|undefined>(()=>handmade && invent(handmade,name,user));
    const [original, showOriginal] = useState(false);
    const [tested, trial] = useState(false);
    const [weighing, weigh] = useState(0);
    const [receipts, file] = useState<Record<'mine' | 'peer' | 'custom', Receipt>>({ mine: 'none', peer: 'none', custom: 'none' });
    const [judgment, vote] = useState<'a'|'b'>();
    const stand = useRef<HTMLDivElement>(null);
    const pair = prepare(text);
    const mine = pair.mine, peer = (!original && custom) || pair.peer;
    const invented = peer === custom;
    const item = mode === 'mine' ? mine : peer;
    const key = mode === 'mine' ? 'mine' : invented ? 'custom' : 'peer';
    const appealed = receipts[key] === 'open';
    const note = [mine.title, invented ? '自制款' : peer.title].join(' × ')
        + (Object.values(receipts).some(r => r !== 'none') ? ' · 已申诉' : '') + (judgment ? ' · 退回' + judgment.toUpperCase() + '款' : '');
    function go(next: Mode, top = false) {
        setMode(next);
        weigh(n => n + 1);
        trial(false);
        if (top) stand.current?.scrollIntoView?.({block:'start'});
    }
    function list() {
        onList?.(draft);
        setCustom(invent(draft, name, user));
        file({ ...receipts, custom: 'none' });
        showOriginal(false);
        vote(undefined);
        go('peer', true);
    }
    return <>
        <div ref={stand} className="bz-window">
            <ShopWindow/>
            <div className="bz-sign">
                <small>★　CHRISTMAS SPECIAL　★</small>
                <div className="bz-title">今日上架两位熟客</div>
            </div>
            <div className="bz-pair" role="group" aria-label="两件商品，点按查看">
                {(['mine','peer'] as const).map((id,i) => <button key={id} type="button" data-act={'shop-' + id}
                    aria-pressed={mode === id} onClick={() => go(id)}>
                    <span className="bz-stand" key={mode === id ? weighing : id}>
                        <Toy skin={i && mode === 'design' ? draft.skin : shape(i ? peer.shell : mine.shell, 'box')}
                            peer={!!i} active={tested && mode === id}/>
                        <Scale peer={!!i} run={mode === id}/>
                    </span>
                    <span className="bz-label"><i>{i ? 'B' : 'A'}</i>{i ? name : user}款</span>
                </button>)}
            </div>
            <div className="bz-tools">
                <button type="button" data-act="shop-duel" aria-pressed={mode === 'duel'} onClick={()=>go('duel')}><Badge icon="chat"/>看它俩互怼</button>
                <button type="button" data-act="shop-design" aria-pressed={mode === 'design'} onClick={()=>go('design')}><Badge icon="make"/>我来捏 TA</button>
            </div>
        </div>
        <div key={mode} className="bz-paper">
            <Badge icon="bow"/>
            {mode === 'design' ? <Workshop draft={draft} change={change} list={list} name={name}/> :
                mode === 'duel' ? <Duel mine={mine} peer={peer} text={pair.paired && !invented ? text : undefined}
                    custom={invented} judgment={judgment} vote={vote}/> :
                <>
                    <div className="bz-article">
                        <small>原型　/　{mode === 'mine' ? user : name}{mode === 'peer' && invented ? '　·　你的手作版' : ''}</small>
                        <h1>{item.title}</h1><b>{item.pitch}</b>
                        <button type="button" className="bz-price" data-act="shop-weigh" onClick={() => weigh(n => n+1)}>
                            <span className="bz-dial" key={weighing}>
                                <Toy skin={shape(item.shell, 'box')} peer={mode === 'peer'}/>
                                <Scale peer={mode === 'peer'} run/>
                            </span>
                            <span>圣诞到手价<small>再称一次</small></span>
                            <strong key={'price' + weighing}>{item.price}</strong>
                        </button>
                    </div>
                    {mode === 'peer' && custom && <button type="button" data-act="shop-original" className="fs-control"
                        onClick={() => {showOriginal(!original); vote(undefined); trial(false);}}>
                        {invented ? '换回原装款' : '换上我的手作版'}</button>}
                    <h3><Badge icon="book"/>发明人手记　/　{mode === 'peer' && invented ? user : name}</h3><p>{item.origin}</p>
                    <h3><Badge icon="use"/>使用说明</h3><p>{item.manual}</p>
                    <button type="button" className="bz-action" data-act="shop-test" aria-expanded={tested}
                        onClick={e => { if (!tested) revealBelow(e.currentTarget); trial(!tested); }}><Badge icon="trial"/>{tested ? '收起试用装' : '按一下，当场试用'}</button>
                    {tested && <div role="status" className="bz-test">
                        <div className="bz-burst"><Toy skin={shape(item.shell,'box')} peer={mode === 'peer'} active/></div><span>{item.trial}</span>
                    </div>}
                    <h3><Badge icon="star"/>匿名买家　<span aria-label="一星">★☆☆☆☆</span></h3><p>{item.review}</p>
                    <p className="bz-support"><b>商家回复　</b>{item.reply}</p>
                    <button type="button" className="fs-control" data-act="shop-appeal" aria-expanded={appealed}
                        onClick={e => { if (!appealed) revealBelow(e.currentTarget); file({ ...receipts, [key]: appealed ? 'closed' : 'open' }); }}>
                        {appealed ? '收起回执' : receipts[key] === 'closed' ? '再看回执' : item.appeal}</button>
                    {appealed && <div className="bz-result bz-receipt" role="status"><Badge icon="stamp"/>{item.receipt}</div>}
                    <button type="button" className="bz-link" data-act="shop-next"
                        onClick={() => go(mode === 'mine' ? 'peer' : 'duel', true)}>
                        {mode === 'mine' ? '接着看 ' + name + ' 款' : '去看两件货当面互怼'}　→</button>
                </>}
            <div className="bz-code" aria-hidden="true"/>
        </div>
        {company}
        <button type="button" className="fs-take" data-act="shop-done" onClick={() => onDone(note)}>收好双人小票，出门逛逛　↗</button>
    </>;
}
