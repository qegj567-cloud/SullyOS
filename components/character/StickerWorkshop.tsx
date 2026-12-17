import { CaretDown, Sticker, DownloadSimple, Gift, PaperPlaneTilt, Sparkle } from '@phosphor-icons/react';
import './stickerWorkshop.css';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useOS } from '../../context/OSContext';
import { petEvent, openPetChat } from '../../utils/desktopPet/actions';
import { isSelfPet } from '../../utils/desktopPet/self';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterProfile } from '../../types';
import { loadPetRuntime, segmentedProject } from '../../utils/desktopPet/runtime';
import {
  chatSize,
  exportSize,
  gifSize,
  reactions,
  stickerGroups,
} from '../../utils/desktopPet/stickerCatalog';
const StickerGrid = React.lazy(() => import('./StickerGrid'));

type Renderer = Awaited<
  ReturnType<typeof import('../../utils/desktopPet/prepareReactions').prepareReactions>
>;
const displayScenes = stickerGroups.flatMap(group => group.scenes);
type Sample = { pose: string; label: string; blob: Blob; url: string };
function StampShelf({ draw, picked, name }: { draw?:Renderer; picked:typeof displayScenes; name:string }) {
  const rack = useRef<HTMLDivElement>(null);
  // Only three stills. The grid remains the sole animation clock.
  const scenes = React.useMemo(()=> {
    const cover = picked.length ? picked.slice(-3) :
      reactions.filter(s=>['reaction-weep','reaction-plush','reaction-yes'].includes(s.pose));
    return cover.length === 3 ? [cover[0],cover[2],cover[1]] : cover;
  }, [picked]);
  useEffect(()=>{
    if(!draw || !rack.current)return;
    rack.current.querySelectorAll('canvas').forEach((canvas,i)=>{
      const s=scenes[i];
      const ctx=canvas.getContext('2d');
      ctx?.clearRect(0,0,chatSize,chatSize);
      try {
        const frame=draw(reactions.indexOf(s),s.start/s.frames);
        ctx?.drawImage(frame,0,0,chatSize,chatSize);
      } catch { /* The functional grid handles any renderer error. */ }
    });
  },[draw,scenes]);
  return <div className="sw-shelf" aria-hidden="true">
    <svg viewBox="0 0 380 168" preserveAspectRatio="none">
      {[false,true].map(right=><g key={String(right)} transform={right?'translate(380) scale(-1 1)':''}>
        <path fill="var(--sw-porcelain)" opacity=".66" d="M0 0H149Q48 15 40 103C40 38 12 39 0 35M0 42Q31 50 36 93Q23 63 0 65M33 0Q59 19 72 29Q58 11 58 0M80 0L87 19L91 0"/>
        <path fill="var(--sw-porcelain)" opacity=".5" d="M26 169Q34 18 165 0Q41 24 36 169M47 169Q57 36 160 10Q62 44 57 169M0 120L47 112Q65 84 85 106Q126 112 126 144L0 162"/>
        <path fill="var(--sw-porcelain)" d="M0 153V93Q21 90 29 113Q51 100 70 126Q93 117 110 138L190 162V168H0"/>
        <path fill="var(--sw-paper)" d="M0 118Q21 114 36 137Q65 125 86 143Q145 135 191 158V169H0"/>
        <path fill="var(--sw-warm)" d="M22 24H23V76L26 82L22.5 91L19 82L22 76M60 31V51L63 58L59.5 65L56 58L59 51V31"/>
        {[[40,100,8],[92,32,5],[17,64,3],[65,80,4],[80,111,6],[114,19,3],[14,131,5]].map(([x,y,r])=>
          <path key={x} fill={r>5?'var(--sw-warm)':'var(--sw-porcelain)'} transform={'translate('+x+' '+y+') scale('+r+')'} d="M0-1.5Q.09-.09 1 0Q.09.09 0 1.5Q-.09.09-1 0Q-.09-.09 0-1.5"/>)}
      </g>)}
    </svg>
    <div className="sw-postmarks" ref={rack}>
      {draw&&scenes.map(s=><div key={s.pose}><canvas width={chatSize} height={chatSize}/></div>)}
    </div>
    <div className="sw-dedication"><span>{name}</span></div>
  </div>;
}


function PackPreview({ name, scenes, draw, cancel, confirm }: {
  name: string;
  scenes: typeof displayScenes;
  draw?: Renderer;
  cancel: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLocalBackHandler(() => { cancel(); return true; }, 110);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (!draw) return;
    const canvases = ref.current!.querySelectorAll('canvas');
    canvases.forEach((canvas, i) => {
      const scene = scenes[i];
      try {
        const frame = draw(reactions.indexOf(scene), scene.start / scene.frames);
        canvas.getContext('2d')?.drawImage(frame, 0, 0, chatSize, chatSize);
      } catch {
        canvas.hidden = true;
      }
    });
  }, [draw, scenes]);
  return <dialog className="sw-mail" data-pet-private ref={ref} aria-label="寄出表情礼物"
    onClick={e=>{if(e.target===e.currentTarget)cancel();}} onCancel={e=>{e.preventDefault();cancel();}}>
    <div>
      <div className="sw-mail-title"><Sparkle weight="fill" />致 {name}<Sparkle weight="fill" /></div>
      <div className="sw-mail-art">
        {draw ? scenes.slice(0,3).map(s=>
          <canvas key={s.pose} aria-label={s.name} width={chatSize} height={chatSize} />
        ) : <Gift weight="duotone" size={58}/>}
      </div>
      <strong>给你挑了 {scenes.length} 张专属表情，请查收！</strong>
      <p>卡片会送到你们的私聊。重复的会跳过，等对方下次回复再签收。</p>
      <div className="sw-actions">
        <button type="button" onClick={cancel}>再选选</button>
        <button type="button" onClick={confirm}><PaperPlaneTilt weight="fill"/>寄到私聊</button>
      </div>
    </div>
  </dialog>;
}


export default function StickerWorkshop({
  char,
  paper = false,
  standalone = false,
  openStudio,
}: {
  char: CharacterProfile;
  paper?: boolean;
  standalone?: boolean;
  openStudio?: () => void;
}) {
  const os = useOS();
  const self = isSelfPet(char.id);
  const saveLabel = self ? '加入我的表情' : '加入角色专属表情';
  const [confirming, setConfirming] = useState(false);
  const [posted, setPosted] = useState(false);
  const project = segmentedProject(char);
  const look = char.chibiStudio?.vectorPet?.project;
  const [open, setOpen] = useState(standalone),
    [chosen, setChosen] = useState<string[]>([]);
  const [pack, setPack] = useState(0);
  const [active, play] = useState('');
  const [review, setReview] = useState(false);
  const [format, setFormat] = useState<'gif' | 'apng'>('gif');
  const [previewId, resetPreview] = useState(0);
  const selectedScenes = React.useMemo(() => chosen.map(pose=>displayScenes.find(s=>s.pose===pose)!), [chosen]);
  const preparing = useRef<Promise<Renderer> | null>(null);
  const [renderer, setRenderer] = useState<Renderer>();
  const [canStop, setCanStop] = useState(false);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    play('');
    setConfirming(false);
    setPosted(false);
    resetPreview((v) => v + 1);
    setStatus('');
    setBusy(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [look, char.id]);
  useEffect(() => {
    if (!open || !project) return;
    const controller = new AbortController();
    const { signal } = controller;
    const promise = import('../../utils/desktopPet/prepareReactions').then((m) =>
      m.prepareReactions(project, false, signal),
    );
    preparing.current = promise;
    void promise
      .then((draw) => {
        if (!signal.aborted) setRenderer(() => draw);
      })
      .catch(() => {
        if (!signal.aborted) {
          preparing.current = null;
          setStatus('造型预览加载失败，可重新展开或直接生成');
        }
      });
    return () => {
      preparing.current = null;
      controller.abort();
      setRenderer(undefined);
    };
  }, [project, open, char.id]);
  const previewError = useCallback(() => {
    play('');
    setStatus('这个动作暂时无法播放，请重新点开试试');
    petEvent('表情失败');
  }, []);
  const groupScenes = stickerGroups[pack].scenes;
  const selected = groupScenes.filter((s) => chosen.includes(s.pose)).length;
  const select = (ids: string[]) => {
    setStatus('');
    setChosen(ids);
  };
  function toggle(id: string) {
    const next = chosen.includes(id) ? chosen.filter((p) => p !== id) : [...chosen, id];
    if (review && active === id) play('');
    if (!next.length) setReview(false);
    select(next);
  }
  function switchPack(index: number) {
    if (pack === index && !review) return;
    play('');
    setPack(index);
    setReview(false);
    setStatus('');
  }
  function stop() {
    request.current?.abort();
    setStatus('已停止制作，勾选已保留');
  }
  async function run(action: 'save' | 'export' | 'portrait') {
    if (request.current || !look) return;
    const controller = new AbortController();
    request.current = controller;
    play('');
    setBusy(true);
    setCanStop(true);
    const group = self ? { id: 'personal-sticker-export', name: '我的桌宠', personalOnly: true } : {
      id: 'chibi_stickers_' + char.id,
      name: char.name + '的动态表情',
      allowedCharacterIds: [char.id],
      personalOnly: false,
    };
    const originals: string[] = [];
    const variant = action === 'export' ? format : 'chat';
    setPosted(false);
    try {
      if (action === 'portrait') {
        setStatus('正在绘制造型…');
        const [runtime, {shareOrDownloadBlob}] = await Promise.all([loadPetRuntime(), import('../../utils/shareExport')]);
        controller.signal.throwIfAborted();
        const blob = await runtime.exportPetPortrait(look);
        controller.signal.throwIfAborted();
        setCanStop(false);
        const outcome = await shareOrDownloadBlob({
          blob, fileName: '桌宠透明立绘.png', shareTitle: '桌宠透明立绘', nativeChunked: true,
        });
        if (outcome !== 'cancelled') petEvent('导出透明立绘');
        if (!controller.signal.aborted) setStatus(outcome === 'cancelled' ? '已取消分享'
          : outcome === 'shared' ? '已分享透明立绘' : '已下载透明立绘');
        return;
      }
      if (!project) return;
      const { drawReaction } = await import('../../utils/desktopPet/stickers');
      controller.signal.throwIfAborted();
      const result: Sample[] = [];
      const draw = renderer ?? (await preparing.current) ??
        await (await import('../../utils/desktopPet/prepareReactions')).prepareReactions(
          project, false, controller.signal,
        );
      for (const scene of selectedScenes) {
        controller.signal.throwIfAborted();
        setStatus(
          (action === 'export' ? (format === 'gif' ? '制作 GIF ' : '制作动态 PNG ') : '制作中 ') +
            (result.length + 1) +
            ' / ' +
            chosen.length +
            ' · ' +
            scene.name,
        );
        const blob = await drawReaction(scene, draw, controller.signal, variant);
        controller.signal.throwIfAborted();
        const url = action === 'export' ? URL.createObjectURL(blob) : '';
        if (url) originals.push(url);
        result.push({ pose: scene.pose, label: scene.name, blob, url });
      }
      setCanStop(false);
      if (action === 'save') {
        setStatus('正在检查重复的表情…');
        const snapshot = new Blob([JSON.stringify(project)], { type: 'application/vnd.sully.chibi+json' });
        if (self) {
          const { installPersonalStickers } = await import('../../utils/desktopPet/personalStickers');
          const { added, duplicate, folder } = await installPersonalStickers(result, snapshot, controller.signal);
          if (!controller.signal.aborted) setStatus(added
            ? '已加入「' + folder + '」' + added + ' 张，仅自己可用。' + (duplicate ? '跳过 ' + duplicate + ' 张重复表情。' : '')
            : '这些表情已在「' + folder + '」中。');
          return;
        }
        const { deliverStickerPack } = await import('../../utils/desktopPet/stickers');
        controller.signal.throwIfAborted();
        const { queued, duplicate } = await deliverStickerPack(char, result, { project: snapshot, sully: false, signal: controller.signal });
        if (queued) petEvent('寄出表情');
        if (controller.signal.aborted) return;
        setPosted(true);
        setStatus(queued
          ? '已寄出 ' + queued + ' 张，等待签收。' + (duplicate ? '跳过 ' + duplicate + ' 张重复表情。' : '')
          : '这些表情已寄出或已收下。');
      } else if (action === 'export') {
        setStatus('正在打包…');
        const [{prepareEmojiExport}, {shareOrDownloadBlob}] = await Promise.all([
          import('../../utils/emojiExport'), import('../../utils/shareExport'),
        ]);
        controller.signal.throwIfAborted();
        const { blob, fileName } = await prepareEmojiExport(
          result.map((s) => ({ name: (self ? '我' : char.name) + '·' + s.label, url: s.url, categoryId: group.id })),
          group.name,
          [group],
          controller.signal,
        );
        controller.signal.throwIfAborted();
        const outcome = await shareOrDownloadBlob({
          blob,
          fileName,
          shareTitle: group.name,
          nativeChunked: true,
        });
        if (outcome !== 'cancelled') petEvent('导出表情',format);
        if (!controller.signal.aborted) setStatus(outcome === 'cancelled' ? '已取消分享'
          : (outcome === 'shared' ? '已分享 ' : '已下载 ') + result.length +
            (format === 'gif' ? ' 张 GIF 动图' : ' 张动态 PNG（APNG，后缀为 .png）'));
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        if (action === 'export') petEvent('表情失败',format);
        else petEvent(action === 'portrait' ? '立绘导出失败' : '表情失败');
      }
      if (!controller.signal.aborted)
        setStatus(
          action === 'portrait' ? '立绘导出失败，请检查造型素材或系统分享后重试' : e instanceof Error ? e.message : '制作失败，请重试',
        );
    } finally {
      originals.forEach((url) => URL.revokeObjectURL(url));
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
        setCanStop(false);
      }
    }
  }
  const disabled = busy || !chosen.length;
  const portraitButton = <button type="button" className="sw-portrait" disabled={busy}
    onClick={() => void run('portrait')} title="导出当前造型的 1024 × 1024 透明背景 PNG">
    导出透明立绘
  </button>;
  if (!project) return standalone && look ? <div className="pet-sticker-start">
    <p>当前造型可以导出全身透明 PNG。制作动态表情请到造型室保存分片素体 01 或 02。</p>
    {portraitButton}
    {openStudio && <button type="button" disabled={busy} onClick={openStudio}>去造型室</button>}
    {status && <p role="status">{status}</p>}
  </div> : null;
  return (
    <section className={'pet-sticker-workshop' + (paper ? ' pet-card' : ' is-studio')}>
      {!standalone && <button
        type="button"
        className="sw-title"
        disabled={busy}
        aria-expanded={open}
        aria-label="动态表情工坊"
        onClick={() => {
          play('');
          setOpen(!open);
        }}
      >
        <Sticker weight="duotone" size={24} />
        动态表情工坊
        <span>{busy ? '制作中' : reactions.length + ' 款表情'}</span>
        <CaretDown size={16} />
      </button>}
      {open && (
        <>
          <StampShelf name={char.name} picked={selectedScenes} draw={renderer}/>
          <div className="sw-tabs" role="group" aria-label="动作分组">
            {stickerGroups.map(({label, scenes}, i) => (
              <button
                type="button"
                key={i}
                aria-label={label+' · '+scenes.length}
                disabled={busy}
                aria-pressed={!review && pack === i}
                onClick={() => switchPack(i)}
              >
                {label}{!standalone && ' · '+scenes.length}
              </button>
            ))}
          </div>
          <div className="sw-selection">
            <span>
              {review ? '已选动作' : !renderer ? '正在准备造型…' : '点图播放 · 点名称勾选'}
            </span>
            {!review && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const keep = chosen.filter((id) => !groupScenes.some((s) => s.pose === id));
                  select(
                    selected === groupScenes.length ? keep : [...keep, ...groupScenes.map((s) => s.pose)],
                  );
                }}
              >
                {selected === groupScenes.length ? '取消本组' : '全选本组'}
              </button>
            )}
            {review && (
              <button type="button" disabled={busy} onClick={() => switchPack(pack)}>
                返回本组
              </button>
            )}
          </div>
          <React.Suspense fallback={<p role="status">正在载入预览…</p>}>
            <StickerGrid
              key={previewId + '-' + pack + '-' + review}
              scenes={review ? selectedScenes : groupScenes}
              draw={renderer}
              active={active}
              busy={busy}
              chosen={chosen}
              toggle={toggle}
              play={play}
              onError={previewError}
            />
          </React.Suspense>
          <div className="sw-footer">
            <button
              type="button"
              className="sw-review"
              aria-pressed={review}
              disabled={disabled}
              onClick={() => {
                play('');
                setReview(!review);
              }}
            >
              已选 {chosen.length} 张{chosen.length > 0 && !review ? ' ›' : ''}
            </button>
            <div className="sw-format" role="group" aria-label="表情导出格式">
              {(['gif','apng'] as const).map(value=>
                <button key={value} type="button" disabled={busy} aria-pressed={format===value}
                  title={value==='gif'?gifSize+' 像素，适合聊天分享':exportSize+' 像素，保留半透明细节'}
                  onClick={()=>{setFormat(value);setStatus('');}}>
                  {value==='gif'?'GIF':'动态 PNG'}
                </button>
              )}
            </div>
            {portraitButton}
          </div>
          <div className="sw-actions">
            {canStop && busy ? (
              <button type="button" onClick={stop}>
                停止制作
              </button>
            ) : (
              <button type="button" disabled={disabled} onClick={() => void run('export')}>
                <DownloadSimple />
                {chosen.length === 1 ? '导出单张' : '导出表情包'}
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => { play(''); if (self) void run('save'); else setConfirming(true); }}
              aria-label={saveLabel}
            >
              <Gift weight="fill" />
              {saveLabel}
            </button>
          </div>
          {status && <p role="status">{status}
            {!self && posted && !busy && <button type="button" className="sw-read" onClick={()=>openPetChat(os,char.id)}>查看私聊</button>}
          </p>}
          {!self && confirming && <PackPreview name={char.name} scenes={selectedScenes} draw={renderer}
            cancel={()=>setConfirming(false)}
            confirm={()=>{setConfirming(false);void run('save');}}/>}
        </>
      )}
    </section>
  );
}
