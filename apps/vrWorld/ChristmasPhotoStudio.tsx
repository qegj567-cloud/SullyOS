import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowClockwise, Camera, Check, CoatHanger, ImageSquare, Minus, Plus, Swap, Users, X } from '@phosphor-icons/react';
import type { CharacterProfile, UserProfile } from '../../types';
import { isImageValue } from '../../utils/blobRef';
import { trackChristmasFeature } from '../../utils/sarAnalytics';
import { CHRISTMAS_COSTUMES, type KanataChristmasState } from '../../utils/vrWorld/kanataChristmas';
import { saveChristmasPhoto } from '../../utils/vrWorld/kanataChristmasPhoto';
import caian from '../../assets/sar/caian-chibi.png';
import aiven from '../../assets/sar/aiven-chibi.png';
import TokenImg from '../../components/os/TokenImg';
import SearchField from '../../components/os/SearchField';
import { matchesSearch } from '../../utils/textSearch';
import { useKanataSeason } from './KanataSeason';
import { SARDialogueWindow } from './SARDialogueWindow';
import { DinoIcon } from './dinosaur/DinoIcon';
import { ChristmasPhotoPrint } from './ChristmasPhotoPrint';
import { useFrameGesture } from '../../hooks/useFrameGesture';
import { backgroundArt, backgroundSize, capturePhoto, drawPhoto, loadPhotoArt,
    locations, sources, type Person } from './christmasPhotoFrame';
import { arrange, constrain, frame, fullFrame, initialView, maxZoom, poseWidth, transformView,
    type Pose } from './christmasPhotoLayout';
import './christmas-photo.css';

type Props = {
    user?: UserProfile | null;
    characters: CharacterProfile[];
    onClose: () => void;
    onEdit?: (char?: CharacterProfile) => void;
    paused?: boolean;
    backRef?: React.MutableRefObject<(() => void) | null>;
};
const maxPeople = 10;
const defaults = ['caian', 'user', 'aiven'];
function face(profile?: UserProfile | CharacterProfile | null) {
    const chibi = profile?.vrState?.chibi;
    return { img: chibi?.img || (isImageValue(profile?.avatar) ? profile.avatar : undefined), avatar: !chibi?.img };
}
const cameraLines = ['等一下。', '怎么了？', '……它又只露了个帽子。'];

export default function ChristmasPhotoStudio(props: Props) {
    const { christmas } = useKanataSeason();
    return <ChristmasCamera {...props} outfits={christmas?.costumes} saved={christmas?.photo} onCollect={saveChristmasPhoto}/>;
}

export function ChristmasCamera({user, characters, onClose, onEdit, paused, backRef, outfits, saved, onCollect}: Props & {
    outfits?: KanataChristmasState['costumes'];
    saved?: string | Blob;
    onCollect: (image: Blob) => Promise<unknown>;
}) {
    const [poses, setPoses] = useState(() => arrange(defaults.map(id => ({
        id, x: 0, y: 0, flip: id === 'user' && !!user?.vrState?.chibi?.flip, scale: 1,
    }))));
    const [selected, select] = useState('user');
    const [tab, setTab] = useState<'location'|'people'|'dress'>('location');
    const [location, setLocation] = useState(locations[0]);
    const [view, setView] = useState(fullFrame);
    const [query, setQuery] = useState('');
    const guests = characters.filter(char => matchesSearch(char.name, query));
    const [print, setPrint] = useState<Blob>();
    const [line, setLine] = useState(-1);
    const posed = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [retry, setRetry] = useState(0);
    const [assetError, setAssetError] = useState('');
    const [backgroundError, setBackgroundError] = useState('');
    const [ready, setReady] = useState(false);
    const [background, setBackground] = useState<HTMLImageElement | HTMLCanvasElement>();
    const [offline, setOffline] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null), stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const toy = useRef<HTMLSpanElement>(null), cache = useRef(new Map<string, HTMLImageElement>());
    const locked = useRef(false), counted = useRef(false);
    const friends = useMemo(() => new Map(characters.map(c => ['char:' + c.id, c])), [characters]);
    const people = useMemo<Person[]>(() => poses.map((p, i) => {
        const char = friends.get(p.id);
        const person = p.id === 'caian' ? {name: '凯恩', img: caian} : p.id === 'aiven' ? {name: '艾文', img: aiven}
            : {name: (char || user)?.name || '我', ...face(char || user)};
        const key = char?.id ?? (p.id === 'user' ? 'user' : 'sar-npc-' + p.id);
        const outfit = outfits?.[key];
        return { ...person, ...p, costume: p.costume !== undefined ? p.costume :
            outfit !== undefined ? outfit : CHRISTMAS_COSTUMES[[3,0,2,4,1][i % 5]].id };
    }), [poses, friends, user, outfits]);
    const current = people.find(p => p.id === selected);
    const locationActive = !current;
    const currentCharacter = friends.get(selected);
    const bodyKey = useMemo(() => sources(people), [people]);
    const [required, setRequired] = useState(bodyKey);
    const visible = !saved && !print;
    const edit = (id: string, patch: Partial<Pose>) =>
        setPoses(prev => prev.map(p => p.id === id ? constrain({...p, ...patch}) : p));
    const size = background && backgroundSize(background);
    const interactive = visible && !paused && !busy && line < 0 && ready && !!size && !backgroundError && !assetError;
    const drag = useFrameGesture(stage, (id, x, y) => edit(id, {x, y}), interactive && size ? (scale, from, to) => {
        select('background');
        setView(prev => transformView(prev, size, prev.zoom * scale, from, to));
    } : undefined);
    const start = (e: React.PointerEvent, id: string, origin: {x: number; y: number}) => {
        if (!interactive) return;
        const target = drag.start(e, id, origin);
        if (target) select(target);
    };
    const toggle = (char: CharacterProfile) => {
        const id = 'char:' + char.id;
        const added = poses.some(p => p.id === id);
        if (!added && poses.length >= maxPeople) return;
        const next = added ? poses.filter(p => p.id !== id) : [...poses, { id, x: 0, y: 0, scale: 1, flip: !!char.vrState?.chibi?.flip }];
        setPoses(arrange(next));
        select(added ? 'user' : id);
    };

    const back = () => {
        if (locked.current || drag.active()) return;
        if (line >= 0) setLine(-1);
        else if (print && !saved) { setPrint(undefined); setError(''); }
        else onClose();
    };
    useLayoutEffect(() => {
        if (backRef) backRef.current = back;
        return () => { if (backRef) backRef.current = null; };
    });
    useLayoutEffect(() => {
        const el = dialog.current;
        if (paused || !el) return;
        if (!el.open) el.showModal();
        if (!counted.current && !saved) { counted.current = true; trackChristmasFeature('photo-open'); }
        return () => el.close();
    }, [paused]);

    useEffect(() => {
        if (saved) return;
        const controller = new AbortController();
        setBackground(undefined); setBackgroundError(''); setOffline(false);
        void backgroundArt(location, controller.signal).then(bg => {
            if (controller.signal.aborted) return;
            setOffline(bg instanceof HTMLCanvasElement);
            setView(initialView(location.id, backgroundSize(bg)));
            setBackground(bg);
        }).catch(error => {
            if (controller.signal.aborted) return;
            console.warn('[圣诞合照] 背景加载失败', error);
            setBackgroundError('背景加载失败，请更换取景地后重试。');
        });
        return () => controller.abort();
    }, [location, saved, retry]);

    // Dragging and zooming should not resolve a single blob or decode an outfit again.
    if (required.length !== bodyKey.length || bodyKey.some(({src, optional},i) =>
        required[i].src !== src || required[i].optional !== optional)) {
        setRequired(bodyKey);
        setReady(false);
    }
    useEffect(() => {
        if (!visible || !toy.current) return;
        const controller = new AbortController(), { signal } = controller;
        const images = cache.current;
        for (const key of images.keys()) if (key !== 'dino' && !required.some(item => item.src === key)) images.delete(key);
        setAssetError('');
        const svg = toy.current.querySelector('svg')!.cloneNode(true) as SVGElement;
        svg.setAttribute('width', '320'); svg.setAttribute('height', '300');
        const dinoSrc = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
        void Promise.all([...required, { src: 'dino', optional: false }].map(async ({src, optional}) => {
            if (images.has(src)) return;
            try {
                const image = await loadPhotoArt(src === 'dino' ? dinoSrc : src, signal);
                if (!signal.aborted) images.set(src, image);
            } catch (e) { if (!optional) throw e; }
        })).then(() => { if (!signal.aborted) setReady(true); }).catch(error => {
            if (signal.aborted) return;
            console.warn('[圣诞合照] 形象或装扮加载失败', error);
            setAssetError('部分形象或装扮加载失败，请重试或更换形象。');
        });
        return () => controller.abort();
    }, [required, retry, visible]);

    const loadError = assetError || backgroundError;
    const canShoot = interactive;
    useLayoutEffect(() => {
        if (!visible || !ready || !background || !canvas.current) return;
        const ctx = canvas.current.getContext('2d');
        if (!ctx) return setAssetError('设备暂时无法绘制合照。');
        const images = cache.current;
        if (!images.has('dino') || bodyKey.some(({src, optional}) => !optional && !images.has(src))) return;
        try { drawPhoto(ctx, background, view, people, images, images.get('dino')!); }
        catch (error) {
            console.warn('[圣诞合照] 绘制失败', error);
            canvas.current.width = frame.w;
            setAssetError('合照绘制失败，请重试或更换取景地。');
        }
    }, [background, ready, people, location, view, visible, bodyKey]);

    const act = async (save: boolean) => {
        if (locked.current || drag.active()) return;
        locked.current = true; setBusy(true); setError(''); setLine(-1);
        try {
            if (save && print) {
                await onCollect(print);
                trackChristmasFeature('photo-save');
            } else if (canvas.current) {
                posed.current = true;
                setPrint(await capturePhoto(canvas.current));
            }
        } catch (error) {
            console.warn(save ? '[圣诞合照] 收录失败' : '[圣诞合照] 拍照失败', error);
            if (save) trackChristmasFeature('photo-failed');
            setError(save ? '收录失败，请检查本机空间后重试。' : '拍照失败，请重新拍摄。');
        } finally { setBusy(false); locked.current = false; }
    };

    return createPortal(<dialog className="k-photo" aria-label="圣诞合照" ref={dialog} onKeyDown={e => e.stopPropagation()}
        onCancel={e => {e.preventDefault(); back();}}
        onClickCapture={e => { if (drag.active()) { e.preventDefault(); e.stopPropagation(); } }}>
        <section className="k-photo-sheet">
            <header><span><small>SAR　·　CHRISTMAS EXPRESS</small><strong>{saved ? '合照已收进图鉴' : print ? '这张怎么样？' : '圣诞合照'}</strong></span>
                <button type="button" className="relative before:absolute before:-inset-[2px] before:content-['']" onClick={back} aria-label={print && !saved ? '返回构图' : '关闭相机'} disabled={busy}><X size={20}/></button></header>
            {saved || print ? <section className="k-photo-result">
                <ChristmasPhotoPrint image={(saved || print)!}/>
                <p>{saved ? '在「仓库 → 图鉴 → 圣诞节」随时可以再看。' : '图鉴只留一张。收好之前，可以多试几次。'}</p>
                <footer>{saved ? <button className="k-photo-primary" onClick={onClose}>完成</button> : <>
                    <button onClick={back} disabled={busy}><ArrowClockwise size={17}/>重拍</button>
                    <button className="k-photo-primary" disabled={busy} onClick={() => void act(true)}><Check size={18}/>{busy ? '收录中…' : '收进图鉴'}</button>
                </>}</footer>
            </section> : <>
                <div className="k-photo-paper">
                    <canvas width={frame.w} height={frame.h} ref={canvas} aria-label="圣诞拍立得预览"/>
                    <span hidden ref={toy}><DinoIcon species="christmas-dinosaur" color="#fffbf0"/></span>
                    <div className="k-photo-stage" ref={stage} style={{left:frame.x/frame.w*100+'%', top:frame.y/frame.h*100+'%',width:frame.width/frame.w*100+'%',height:frame.height/frame.h*100+'%'}}>
                        <button aria-label="调整背景" className="k-photo-bg" {...drag.handlers} onPointerDown={e => start(e, 'background', view)} onClick={e => { if (!e.detail) select('background'); }}/>
                        {people.map(actor => <button key={actor.id} aria-label={'调整'+actor.name+'的位置'} aria-pressed={selected===actor.id}
                            className="k-photo-person" style={{ left: actor.x+'%', top: actor.y+'%', width:poseWidth(actor)+'%', zIndex:Math.round(actor.y) }}
                            onClick={e => { if (!e.detail) select(actor.id); }} onPointerDown={e => start(e, actor.id, actor)} {...drag.handlers}
                            onKeyDown={e => {
                                if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
                                e.preventDefault();
                                edit(actor.id, { x: actor.x + Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),
                                    y: actor.y + Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp') });
                            }}/>)}
                        {(!background || !ready || loadError) && <div className="k-photo-wait" role="status">{loadError || '正在布置场景…'}
                            {loadError && <button onClick={() => setRetry(r=>r+1)}>重试</button>}</div>}
                    </div>
                </div>
                <div className="k-photo-tools">
                    <select aria-label="选择要调整的人物或背景" value={selected} onChange={e => select(e.target.value)}>
                        <option value="background">背景</option>{people.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
                    </select>
                    <Minus size={13}/><input type="range" aria-label={locationActive?'背景大小':'人物大小'} min={locationActive?1:.55}
                        max={locationActive ? maxZoom : 1.6} step={locationActive ? .01 : .05} value={current?.scale ?? view.zoom}
                        disabled={locationActive && !size}
                        onChange={e => {
                            const value = Number(e.target.value);
                            if (current) edit(current.id, { scale: value });
                            else if (size) setView(prev => transformView(prev, size, value));
                        }}/><Plus size={13}/>
                    <button className="relative before:absolute before:-inset-x-[3px] before:-inset-y-px before:content-['']" aria-label="翻转人物" disabled={!current} onClick={() => current && edit(selected,{flip:!current.flip})}><Swap size={17}/></button>
                    <button className="relative before:absolute before:-inset-x-[3px] before:-inset-y-px before:content-['']" aria-label={locationActive ? '还原取景' : '自动排队'} onClick={() => {
                        if (locationActive && size) setView(initialView(location.id, size));
                        else if (current) setPoses(arrange(poses));
                    }}><ArrowClockwise size={17}/></button>
                </div>
                <nav aria-label="合照设置">
                    <button aria-pressed={tab==='location'} onClick={() => setTab('location')}><ImageSquare/>取景地</button>
                    <button aria-pressed={tab==='people'} onClick={() => setTab('people')}><Users/>入镜成员</button>
                    <button aria-pressed={tab==='dress'} onClick={() => {if (!current) select('user');setTab('dress');}}><CoatHanger/>换装</button>
                </nav>
                <div key={tab} className="k-photo-panel">
                    {tab === 'location' ? <>
                        <div className="k-photo-grid">{locations.map(l => <button key={l.id} aria-pressed={location.id === l.id}
                            onClick={() => { if (l.id !== location.id) {setBackground(undefined); setLocation(l);} select('background'); }}>{l.name}</button>)}</div>
                        <p>{offline ? '正在使用该房间的离线插画。' : '拖动小人或背景，双指或滚轮缩放背景。'}</p>
                    </> : tab === 'people' ? <>
                        <div className="k-photo-guest-title"><strong>{people.length} / {maxPeople} 人</strong>
                            {characters.length > 6 && <SearchField icon={false} inputClassName="" placeholder="搜索角色" aria-label="搜索角色" value={query} onChange={setQuery}/>}
                            <span>点选加入或移出</span></div>
                        <div className="k-photo-guests">{guests.map(char => {
                            const added = poses.some(p => p.id === 'char:'+char.id), image = face(char).img;
                            return <button key={char.id} aria-label={(added?'移出':'邀请')+char.name} aria-pressed={added}
                                disabled={!added && people.length >= maxPeople} onClick={() => toggle(char)}>
                                {image ? <TokenImg value={image} loading="lazy" alt=""/> : <span>{char.name.slice(0,1)}</span>}<strong>{char.name}</strong>{added ? <Check/> : <Plus/>}
                            </button>;
                        })}</div>
                        {!guests.length && !!characters.length && <p>未找到匹配的角色。</p>}
                        {!characters.length && <p>还没有可以邀请的角色，先和凯恩、艾文拍一张吧。</p>}
                    </> : current ? <>
                        <div className="k-photo-grid">{[...CHRISTMAS_COSTUMES, {id:null,name:'日常装扮'}].map(c => <button key={c.id || 'none'}
                            aria-pressed={current.costume===c.id} onClick={() => edit(current.id,{costume:c.id})}>{c.name}</button>)}</div>
                        {onEdit && (currentCharacter || selected === 'user') && <button className="k-photo-edit" onClick={() => onEdit(currentCharacter)}>
                            {current.avatar ? '当前以雪人代替 · 设置' : '编辑'}{selected === 'user'?'我的':current.name+'的'}彼方形象</button>}
                        <p>换装只用在这张照片里。</p>
                    </> : <p>点一下想换装的小人。</p>}
                </div>
                <footer><button className="k-photo-primary" disabled={!canShoot} onClick={() => posed.current ? void act(false) : setLine(0)}><Camera size={21} weight="duotone"/>拍照</button></footer>
            </>}
            {!!error && <p role="alert">{error}</p>}
        </section>
        {line >= 0 && !saved && <SARDialogueWindow modal label="按快门之前" npc="aiven" keepGuest castSpeaker={line===1?'caian':'aiven'}
            stepKey={line} expression={line===1?'curious':line===2?'shy':'normal'} text={cameraLines[line]}
            hint={line === 2 ? '咔嚓' : undefined} onClose={() => setLine(-1)}
            onAdvance={() => line===2 ? void act(false) : setLine(line+1)}/>}
    </dialog>, document.body);
}
