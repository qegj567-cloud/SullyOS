import React, { useState } from 'react';
import { motifs, parseShop, placeNames, type Place, type StoreText } from './catalog';
import './shops.css';
import { FieldStudy, Movie, Flask } from './ShopArt';
import { Ceremony, Theatre } from './StageShops';
import { Bazaar, type Draft } from './Bazaar';

export type Performance = {
    text: StoreText; name: string; user: string;
    onDone: (souvenir: string) => void;
    company?: React.ReactNode;
};
type Props = Performance & { place: Place; onExit: () => void; handmade?: Draft; onList?:(draft:Draft)=>void; album?:boolean };

export function Take({ onDone, souvenir, label }: Pick<Performance, 'onDone'> & { souvenir: string; label: string }) {
    return <button type="button" className="fs-take" data-act="shop-done" onClick={() => onDone(souvenir)}>
        {label}，出门逛逛<span aria-hidden="true"> ↗</span>
    </button>;
}

// The model only picks a starting motif. Every guest gets the entire workshop.
export function useArt(place: keyof typeof motifs, initial?: string) {
    const options = motifs[place];
    const [index, set] = useState(() => Math.max(0, options.indexOf(initial || '')));
    const label = { portrait:'换个原型', cinema:'换场景', awards:'换奖徽', theatre:'换布景' }[place];
    const picker = <div className="fs-palette" role="group" aria-label={label}>
        <small>{label}</small>
        {options.map((option, i) => <button type="button" key={option} data-act={place + '-art-' + i}
            aria-pressed={index === i} onClick={() => set(i)}>{option}</button>)}
    </div>;
    return { index, picker, motif: options[index] };
}

export function Aside({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
    const [seen, toggle] = useState(false);
    return <div className="fs-aside">
        <button type="button" data-act={id} aria-expanded={seen} onClick={() => toggle(!seen)}>
            {title}<span aria-hidden>{seen ? '−' : '＋'}</span>
        </button>
        {seen && <div className="fs-inside" role="status">{children}</div>}
    </div>;
}

function Institute({ text: s, name, user, onDone, company }: Performance) {
    const [page, observe] = useState(0);
    const [challenged, challenge] = useState(false);
    const [test, perform] = useState<number>();
    const [lens, focus] = useState<[number,number]>();
    const tracking = React.useRef<number>();
    const art = useArt('portrait',s.art);
    const experiments = [s.experimentA,s.experimentB];
    function view(index:number) { observe(index); focus(undefined); }
    function inspect(event:React.PointerEvent<HTMLButtonElement>) {
        if (tracking.current !== event.pointerId) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.min(315, Math.max(45, (event.clientX-rect.left)*360/rect.width));
        const y = Math.min(162, Math.max(45, (event.clientY-rect.top)*216/rect.height));
        focus([x,y]);
        observe(x<120 ? 0 : x<240 ? 1 : 2);
    }
    return <>
        <div className="fs-study">
            <small>自然志　/　稀有生物卷　　PL. 25</small>
            <h1>{s.title}</h1><i>{s.latin}</i>
            <button type="button" className="fs-woods" data-act="portrait-lens" aria-label="拖动放大镜，或按下查看下一个观察点"
                onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return;
                    tracking.current=event.pointerId;
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={inspect}
                onPointerUp={event => { inspect(event); tracking.current=undefined; }}
                onLostPointerCapture={() => { tracking.current=undefined; }}
                onClick={event => { if (event.detail===0) view((page+1)%3); }}>
                <FieldStudy view={page} kind={art.index} lens={lens}/>
            </button>
            <small className="fs-observe">移动放大镜，看看林子里的小动静</small>
            <div className="fs-select" role="group" aria-label="翻阅观察笔记">
                {['栖息地', '行为', '叫声'].map((item, i) =>
                    <button type="button" key={item} aria-pressed={i === page} data-act={'portrait-' + i} onClick={() => view(i)}>{item}</button>)}
            </div>
            <p className="fs-note" key={page} aria-live="polite">{[s.habitat, s.behavior, s.call][page]}</p>
            {art.picker}
            <dl><dt>观察对象</dt><dd>{user}</dd><dt>研究员</dt><dd>{name}</dd></dl>
            <p>{s.find}</p>
            {experiments.some(Boolean) && <div className="fs-lab">
                <small>现场实验　/　选一件放到观察台上</small>
                <div role="group" aria-label="实验道具">
                    {experiments.map((result,i) => result && <button key={i} type="button" data-act={'portrait-trial-'+i}
                        aria-pressed={test === i} onClick={() => perform(i)}>
                        <Flask second={!!i} active={test===i}/>
                        <b>{i ? '乙' : '甲'}</b>{[s.baitA,s.baitB][i]}
                    </button>)}
                </div>
                {test !== undefined && experiments[test] && <p key={test} className="fs-jot" role="status">{experiments[test]}</p>}
            </div>}
            {s.footnote && <Aside id="portrait-note" title="把涂黑的脚注对着灯看">{s.footnote}</Aside>}
            <h3>附录　/　学术危机</h3><p>{s.crisis}</p>
            <button type="button" data-act="portrait-object" className="fs-control" aria-expanded={challenged}
                onClick={() => challenge(!challenged)}>{challenged ? '折起异议书' : '研究对象提出异议'}</button>
            {challenged && <div role="status" className="fs-verdict">
                <p>{s.dissent}</p>
                <div className="fs-stamp">调查通报</div><p>{s.verdict}</p>
            </div>}
        </div>
        {company}
        <Take label="夹好图鉴页" souvenir={s.title + (challenged ? '的调查通报' : '的观察图鉴') + ' · ' + art.motif + '版'} onDone={onDone} />
    </>;
}

function Cinema({ text: s, name, onDone, company }: Performance) {
    const [cut, splice] = useState(0);
    const [exposed, expose] = useState(false);
    const [track, tune] = useState('');
    const [alt, replace] = useState(false);
    const art = useArt('cinema',s.art);
    const alternate = alt && cut === 2 && !!s.endingB;
    return <>
        <div className="fs-screen">
            <small>{s.genre}</small>
            <h1>{s.title}</h1>
            <p>{s.tagline}</p>
            <div className="fs-reel">
                <button className="fs-project" type="button" data-act="cinema-project" onClick={() => splice((cut+1)%3)}>
                    <Movie shot={cut} kind={art.index} alt={alternate}/>
                    <span>{cut===2 ? '再放一遍' : '放映下一格'}　▶</span>
                </button>
                <p key={cut + '-' + alternate} aria-live="polite">{[s.first, s.second, alternate ? s.endingB : s.third][cut]}</p>
            </div>
            <div className="fs-select" role="group" aria-label="放映并选择带走的胶片">
                {['开场', '高潮', '结局'].map((item, i) => <button type="button" key={item}
                    aria-pressed={i === cut} data-act={'cinema-' + i} onClick={() => splice(i)}>0{i + 1}　{item}</button>)}
            </div>
            {art.picker}
            {s.endingB && <button type="button" className="fs-control" data-act="cinema-alt" aria-pressed={!!alternate}
                onClick={() => { replace(!alternate); splice(2); }}>{alternate ? '放回原版结尾' : '接上另一卷结尾 ↝'}</button>}
            {(s.commentary || s.foley) && <div className="fs-tracks">
                <div role="group" aria-label="幕后声轨文字稿">
                    {[['commentary','导演解说'],['foley','拟音师手记']].map(([key,label]) => s[key] && <button key={key}
                        type="button" data-act={'cinema-'+key} aria-pressed={track === key}
                        onClick={() => tune(track === key ? '' : key)}><i aria-hidden />{label}</button>)}
                </div>
                {track && s[track] && <p key={track} role="status">{s[track]}</p>}
            </div>}
            {s.outtake && <Aside id="cinema-outtake" title="从剪辑台上捡到一截废片">
                <p>{s.outtake}</p>{s.cutReason && <><small>删掉这场戏的理由</small><p>{s.cutReason}</p></>}
            </Aside>}
        </div>
        <div className="fs-review">
            <h3>首映夜短评</h3>
            <small>观众短评</small>
            <p>{s.critic}</p>
            <blockquote>
                <small>{s.alias}</small><p>{s.defense}</p>
                <button type="button" className="fs-link" data-act="cinema-expose" aria-expanded={exposed}
                    onClick={() => expose(!exposed)}>{exposed ? '收起争论 ↑' : '展开楼中楼 · 2 条回复 ↓'}</button>
                {exposed && <div role="status">
                    <small>观众回复</small><p>{s.expose}</p>
                    <small>{name}　·　导演本人</small><p>{s.rebuttal}</p>
                </div>}
            </blockquote>
        </div>
        {company}
        <Take label={alternate ? '剪下另一版结尾' : '剪下第 ' + (cut + 1) + ' 格胶片'}
            souvenir={'《' + s.title + '》' + (alternate ? '另一版结尾' : '第' + (cut + 1) + '格胶片') + ' · ' + art.motif + '版'} onDone={onDone} />
    </>;
}

export function Shops({ place, text, onExit, album, ...props }: Props) {
    const Store = { shop: Bazaar, portrait: Institute, cinema: Cinema, awards: Ceremony, theatre: Theatre }[place];
    // Imported archives may have the valid base script plus untrusted optional extensions.
    const script = React.useMemo(() => parseShop(place,text),[place,text]);
    return <section className={album?'fifth-store fs-replay':'fifth-store'} data-store={place} aria-label={placeNames[place]}>
        <div className="fs-top">
            <button type="button" data-act="shop-exit" onClick={onExit}>‹ {album?'回收藏':'回街上'}</button>
            <strong>{placeNames[place]}</strong>
        </div>
        {script ? <Store {...props} text={script} /> :
            <div className="fs-unavailable" role="status">店铺内容缺失或格式异常，暂时无法展示。</div>}
        {album&&<button type="button" className="fs-take" data-act="shop-back" onClick={onExit}>回到收藏</button>}
    </section>;
}
