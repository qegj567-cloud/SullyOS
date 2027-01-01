import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { trackEvent } from '../../../utils/analytics';
import { segmentedProject } from '../../../utils/desktopPet/runtime';
import { selfPetCharacter } from '../../../utils/desktopPet/self';
import { shelf, type FigureOwners, type Look, type Person } from '../../../utils/figureShelf';
import { HOST } from '../../../utils/platformWording';
import { shareOrDownloadBlob } from '../../../utils/shareExport';
import type { ReceiptMonth } from '../../../utils/supportReceiptQuery';
import TicketStage from './TicketStage';
import { paintPreview, routes, ticketPlates, ticketPortraits, ticketPng, type TicketPhoto, type TicketRoute } from './ticketPrint';
import SettingsSelect from '../SettingsSelect';
import { PortraitCreator } from './ReceiptCastEditor';
import ReceiptNote from './ReceiptNote';
import TicketPassengers, { PassengerAvatar } from './TicketPassengers';
import { UsersThree, Ticket, PenNib, Camera, CaretRight, ImageSquare } from '@phosphor-icons/react';
import './DecemberTicket.css';

function PrintPreview({ image, poster, onSave }: { image: Blob; poster: boolean; onSave: () => void }) {
    const preview = useRef<HTMLImageElement>(null);
    const press = useRef<{ id:number; x:number; y:number; start:number } | null>(null);
    function cancel() { press.current = null; }
    useLayoutEffect(() => {
        const url = URL.createObjectURL(image);
        preview.current!.src = url;
        return () => URL.revokeObjectURL(url);
    }, [image]);
    return <div className="express-result">
        <img ref={preview} draggable={false} alt={poster ? '十二月打赏纪念海报' : '车票正反面合图'}
            onPointerDown={e=>{
                press.current = e.isPrimary && e.button===0
                    ? {id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp} : null;
            }}
            onPointerMove={e=>{
                const p = press.current;
                if (p && (p.id!==e.pointerId || Math.hypot(e.clientX-p.x,e.clientY-p.y)>9)) cancel();
            }}
            onPointerCancel={cancel} onPointerLeave={cancel} onLostPointerCapture={cancel}
            onContextMenu={e=>{ if (press.current) e.preventDefault(); }}
            onPointerUp={e=>{
                const p = press.current;
                cancel();
                // Release keeps the browser user gesture for Web Share.
                if (p?.id===e.pointerId && e.timeStamp-p.start>=520) onSave();
            }}/>
        <small>长按图片或点下方按钮，分享或保存到本机</small>
    </div>;
}

export default function DecemberTicket({ name, memo, month, onClose, onPaper, ...owners }: FigureOwners & {
    name: string; memo: string; month: ReceiptMonth; onClose: () => void; onPaper?: () => void;
}) {
    const people = useMemo(() => shelf(owners), [owners.userProfile, owners.characters]);
    const [ids,setIds] = useState(['user']);
    const [picking,setPicking] = useState(false);
    const [creating,setCreating] = useState('');
    const [looks,setLooks] = useState<Record<string,string>>({});
    const [created,setCreated] = useState<Record<string,Look>>({});
    const [signedTogether, setSignedTogether] = useState(false);
    const pickButton = useRef<HTMLButtonElement>(null);
    const [myName, setMyName] = useState(owners.userProfile?.name?.trim() || name);
    const [route, setRoute] = useState<TicketRoute>(routes[0]);
    // Only the untouched letter follows the route. An edit or imported memo belongs to the user.
    const [customNote, setNote] = useState<string | null>(null);
    const note = customNote ?? route.note;
    const [pets, setPets] = useState(false);
    const [holding, setHolding] = useState(false);
    const [turns, setTurns] = useState(0);
    const reverse = turns % 2 !== 0;
    const returnTo = useRef<HTMLButtonElement | null>(null);
    function showSide(back: boolean) {
        setTurns(t => (t % 2 !== 0) === back ? t : t + 1);
    }
    function back() {
        if (picking) setPicking(false);
        else if (creating) setCreating('');
        else if (image) {
            if (!busy) { setImage(null); setStatus(''); }
        } else if (holding) setHolding(false);
        else onClose();
        return true;
    }
    const [poster, setPoster] = useState(true);
    const [image, setImage] = useState<Blob | null>(null);
    const [status, setStatus] = useState('');
    const [busy, setBusy] = useState(false);
    const working = useRef(false);
    const modal = useRef<HTMLDialogElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const live = useRef(false);
    const passengers = useMemo(() => {
        const selected = ids.map(id=>people.find(p=>p.id===id)).filter((p): p is Person => !!p);
        return (selected.length ? selected : [people[0]]).map(person => {
            const owner = person.isUser
                ? owners.userProfile && selfPetCharacter(owners.userProfile)
                : owners.characters?.find(c => 'char-'+c.id === person.id);
            const project = owner && segmentedProject(owner);
            const options = [...person.looks, ...(created[person.id] ? [created[person.id]] : []), {label:'名字章',src:''}];
            const look = options.find(o=>o.label===looks[person.id]) ?? options[0];
            return {person,project,options,look};
        });
    }, [people,ids,created,looks,owners.userProfile,owners.characters]);
    const maker = passengers.find(p => p.person.id === creating);
    const companions = passengers.filter(p=>!p.person.isUser);
    const personal = myName.trim() || name || '我';
    const signature = [personal,...(signedTogether ? companions.map(p=>p.person.name) : [])].join(' × ');
    const canPose = passengers.every(p => !!p.project);
    const photo = useMemo<TicketPhoto>(() => pets && canPose
        ? {kind:'pet', portraits:passengers.map(p=>p.project!)}
        : {kind:'chibi', portraits:passengers.map(p=>p.look.src)}, [pets,canPose,passengers]);
    const [plates, setPlates] = useState<Awaited<ReturnType<typeof ticketPlates>> | null>(null);
    const [peopleImages, setPeopleImages] = useState<(HTMLImageElement | null)[] | null>(null);
    const ready = !!(plates && peopleImages);
    const [paperError, setPaperError] = useState('');
    const [error, setError] = useState('');
    const [fits, setFits] = useState(true);
    useEffect(() => {
        live.current = true;
        const node = modal.current!;
        node.showModal();
        return () => { live.current = false; node.close(); };
    }, []);
    useLocalBackHandler(back, 80);
    useLayoutEffect(() => {
        let stopped = false;
        setPlates(null);
        setPaperError('');
        ticketPlates(route).then(result => { if (!stopped) setPlates(result); }).catch(() => {
            if (stopped) return;
            setPaperError('车票没能载入，请检查网络或切换票款。');
            trackEvent('制作投喂小票', { 结果:'失败', 原因:'图片生成' });
        });
        return () => { stopped = true; };
    }, [route]);
    useLayoutEffect(() => {
        let stopped = false;
        setPeopleImages(null);
        setError('');
        ticketPortraits(photo).then(result => { if (!stopped) setPeopleImages(result); }).catch(() => {
            if (stopped) return;
            setError('形象没能载入，请切换合影或选择另一套形象。');
            trackEvent('制作投喂小票', { 结果:'失败', 原因:'图片生成' });
        });
        return () => { stopped = true; };
    }, [photo]);
    const ticket = useMemo(() => plates && peopleImages && {
        plates, people: peopleImages, names:passengers.map(p=>p.person.isUser ? personal : p.person.name), pets: photo.kind === 'pet', signature, note, month,
    }, [plates, peopleImages, passengers, personal, photo.kind, signature, note, month]);
    useLayoutEffect(() => {
        setImage(null);
        setStatus('');
        const view = canvas.current;
        if (!ticket || !view) return;
        let paintedWidth = 0;
        const preview = () => {
            if (modal.current?.dataset.proof === 'true' || modal.current?.dataset.editing === 'true') return;
            const width = Math.min(1720, Math.round((view.clientWidth || 360) * Math.min(window.devicePixelRatio || 1, 2)));
            if (paintedWidth === width) return;
            paintedWidth = width;
            setFits(paintPreview(view, ticket, width));
        };
        preview();
        const observer = new ResizeObserver(preview);
        observer.observe(view);
        return () => observer.disconnect();
    }, [ticket]);
    const editing = picking || !!maker;
    const wasEditing = useRef(false);
    useLayoutEffect(() => {
        if (editing) modal.current?.querySelector('h2')?.focus({preventScroll:true});
        else if (wasEditing.current) pickButton.current?.focus({preventScroll:true});
        wasEditing.current = editing;
    }, [editing]);
    useLayoutEffect(() => {
        if (image) {
            modal.current?.querySelector<HTMLButtonElement>('header button')?.focus({ preventScroll:true });
        } else if (holding) {
            modal.current?.querySelector<HTMLButtonElement>('.express-proof')?.focus({ preventScroll: true });
        } else if (returnTo.current) {
            returnTo.current.focus({ preventScroll: true });
            returnTo.current = null;
        }
    }, [holding, image]);
    async function exportPair() {
        if (working.current || !ticket || !fits) return;
        setBusy(true); working.current = true; setStatus('');
        try {
            if (image) {
                const result = await shareOrDownloadBlob({blob:image,nativeChunked:true,fileName:'SullyOS-' + month + '-' + route.title + (poster ? '-纪念海报.png' : '.png'),shareTitle:'下一站，明年'});
                trackEvent('制作投喂小票', {结果: result === 'shared' ? '系统分享' : result === 'downloaded' ? '浏览器下载' : '取消分享'});
                if (live.current) setStatus(result === 'shared' ? '已完成系统分享。' : result === 'downloaded' ? `车票已交由${HOST}下载。` : '');
            } else {
                const png = await ticketPng(ticket, poster);
                if (live.current) {
                    if (!holding) returnTo.current = modal.current?.querySelector<HTMLButtonElement>('footer button') ?? null;
                    setImage(png);
                    trackEvent('制作投喂小票',{结果:'生成成功'});
                }
            }
        } catch {
            if (live.current) {
                setStatus(image ? '保存失败，请重试。' : '图片生成失败，请重试。');
                trackEvent('制作投喂小票', {结果:'失败',原因:image ? '保存图片' : '图片生成'});
            }
        } finally {
            working.current = false;
            if (live.current) setBusy(false);
        }
    }
    return <dialog ref={modal} className="feeding-dialog support-safe-dialog express-ticket" data-holding={holding && !image} data-proof={!!image} data-editing={editing} data-route={route.title} aria-labelledby="ticket-title"
        onCancel={e=>{e.preventDefault(); back();}} onKeyDown={e=>e.stopPropagation()}>
        <header><h2 id="ticket-title" tabIndex={-1}>
            {picking ? '选择合影成员' : maker ? '本票新形象' : image ? (poster ? '纪念海报' : '车票正反面') :
                <><Ticket aria-hidden="true" size={22} weight="duotone"/>下一站，明年</>}
        </h2>
            <button type="button" onClick={back} disabled={!!image && busy}>{picking || maker ? '取消' : image ? (holding ? '返回车票' : '返回编辑') : holding ? '返回编辑' : '关闭'}</button>
        </header>
        {picking && <TicketPassengers owners={owners} people={people} initial={ids} onApply={next=>{
            setIds(next);
            if (!next.some(id=>id!=='user')) setSignedTogether(false);
            setPicking(false);
            showSide(true);
        }}/>}
        {maker && <div className="receipt-creator"><React.Suspense fallback={<p role="status">正在打开捏人器…</p>}>
            <PortraitCreator mode={maker.person.isUser ? 'user' : 'char'} charName={maker.person.name}
                title={'给'+maker.person.name+'捏个合影形象'} subtitle="SULLYOS · 2026.12"
                isSully={!maker.person.isUser && maker.person.name.toLowerCase().includes('sully')}
                savedState={created[creating]?.state ?? ('state' in maker.look ? maker.look.state : undefined)}
                onConfirm={r=>{
                    const look = {label:'本票新形象',src:r.transparentDataUrl || r.dataUrl,state:r.state};
                    setCreated(prev=>({...prev,[creating]:look}));
                    setLooks(prev=>({...prev,[creating]:look.label}));
                    setCreating('');
                    showSide(true);
                }}/>
        </React.Suspense></div>}
        {image && <PrintPreview image={image} poster={poster} onSave={exportPair}/>}
        <div className="feeding-dialog-scroll">
            {onPaper && <button type="button" disabled={busy} className="feeding-winter-link" onClick={onPaper}>← 返回 11 月纪念小票</button>}
            <div role="group" aria-label="选择车票" className="express-routes">
                {routes.map((item, i) => <button key={item.title} type="button" aria-pressed={route === item}
                    disabled={busy} onClick={() => { setRoute(item); showSide(false); }}>
                    <span aria-hidden="true">0{i+1}</span>{item.title}
                </button>)}
            </div>
            <section className="express-display" aria-label={route.title}>
                {holding && <div className="express-address">
                    <span>SullyOS 2026 十二月打赏纪念</span>
                    <h3>{route.title}</h3>
                    <div>给 <bdi>{signature}</bdi></div>
                </div>}
                <TicketStage canvas={canvas} front={plates?.face.src} title={route.title} signature={signature}
                    ready={ready} error={paperError || error} holding={holding} turns={turns}
                    onTurn={step => setTurns(t => t + step)}/>
                {holding && <div className="express-letter" aria-live="polite">
                    <p>{reverse ? note.trim() || route.note : route.line}</p>
                    <span>—— Sully</span>
                </div>}
                <div className="express-hints">
                    <small>{reverse ? '背面' : '正面'} · 轻点或横划翻面<span className="express-light-hint">，轻拖看反光</span></small>
                    {!holding && <button type="button" disabled={!ready || busy} onClick={e=>{
                        returnTo.current = e.currentTarget;
                        setHolding(true);
                    }}>拿在手里
                        <svg aria-hidden="true" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                            <path d="M4 8V4h4m4 0h4v4m0 4v4h-4m-4 0H4v-4"/>
                        </svg>
                    </button>}
                </div>
            </section>
            <fieldset className="express-controls" disabled={busy} onChangeCapture={()=>showSide(true)}>
                <div className="express-section">
                    <h3><Camera weight="duotone" size={19}/>车窗合影</h3>
                    <button className="express-choose" ref={pickButton} type="button" aria-label="选择合影成员"
                        onClick={()=>setPicking(true)}><UsersThree size={18}/>选人 · {passengers.length}/3<CaretRight size={13}/></button>
                </div>
                <div role="group" aria-label="合影样式" className="express-switch">
                    <button type="button" aria-pressed={photo.kind==='chibi'} onClick={()=>{setPets(false);showSide(true);}}>Q 版形象</button>
                    <button type="button" aria-pressed={photo.kind==='pet'} disabled={!canPose} onClick={()=>{setPets(true);showSide(true);}}>桌宠趴趴</button>
                </div>
                <div className="express-passengers">
                    {passengers.map(({person,options,look})=><div key={person.id}>
                        <PassengerAvatar person={person}/>
                        <div><b>{person.name}</b><small>{person.isUser ? '我' : '同行角色'}</small></div>
                        {photo.kind==='pet' ? <small>桌宠趴趴</small> :
                            <SettingsSelect label={person.name+'的形象'} value={look.label} searchPlaceholder="搜索形象"
                                options={[...options.map(o=>({value:o.label,label:o.label})),{value:'create',label:'＋ 捏个形象'}]}
                                onChange={value=>{
                                    if (value==='create') setCreating(person.id);
                                    else { setLooks(prev=>({...prev,[person.id]:value})); showSide(true); }
                                }}/>}
                    </div>)}
                </div>
                {!canPose && <small>所有合影成员都设置了分片桌宠后，就能一起趴在车窗上。</small>}
                <div className="express-section"><h3><PenNib size={18} weight="duotone"/>车票署名</h3></div>
                <input aria-label="我的名字" value={myName} maxLength={40} onChange={e=>setMyName(e.target.value)} placeholder={name || '我的名字'}/>
                {!!companions.length && <div role="group" aria-label="车票署名" className="express-switch">
                    <button type="button" aria-pressed={!signedTogether} onClick={()=>{setSignedTogether(false);showSide(true);}}>只署我的名字</button>
                    <button type="button" aria-pressed={signedTogether} onClick={()=>{setSignedTogether(true);showSide(true);}}>我 × 同行角色</button>
                </div>}
                <div className="express-section"><h3>车票寄语</h3><small>{Array.from(note).length} 字</small></div>
                <ReceiptNote label="车票寄语" placeholder="写下想带到明年的话" value={note} fits={fits} onChange={setNote}/>
                <div className="express-note" onClick={()=>showSide(true)}>
                    <button type="button" onClick={()=>setNote(null)}>猫儿的感谢信</button>
                    {memo.trim() && <button type="button" onClick={()=>setNote(memo)}>带入打赏备注</button>}
                    <button type="button" onClick={()=>setNote('')}>自己写</button>
                </div>
                <div className="express-section"><h3><ImageSquare size={18} weight="duotone"/>图片排版</h3><small>{poster ? '2000 × 2500' : '1720 × 1680'}</small></div>
                <div role="group" aria-label="图片排版" className="express-switch">
                    <button type="button" aria-pressed={poster} onClick={()=>setPoster(true)}>纪念海报</button>
                    <button type="button" aria-pressed={!poster} onClick={()=>setPoster(false)}>纯票面</button>
                </div>
                <small>上方是正面，下方是合影和寄语。生成后可以预览，保存前请检查署名。</small>
            </fieldset>
        </div>
        {!editing && <footer>{!fits && <p role="alert">寄语放不下了，请精简文字或减少换行。</p>}
            {status && <p role="status">{status}</p>}
            <button className="feeding-primary" type="button" disabled={!fits || !ready || busy} onClick={exportPair}>
                {busy ? '处理中…' : image ? (poster ? '保存纪念海报' : '保存正反面合图') : '生成车票图片'}</button></footer>}
    </dialog>;
}
