import React, { useEffect, useRef } from 'react';
import { Check, Play, Pause } from '@phosphor-icons/react';
import { chatSize, reactions } from '../../utils/desktopPet/stickerCatalog';
import { petEvent } from '../../utils/desktopPet/actions';

type Draw = Awaited<ReturnType<typeof import('../../utils/desktopPet/prepareReactions').prepareReactions>>;
type Tile = (typeof reactions)[number];
type Props = {
  scenes: readonly Tile[];
  draw?: Draw;
  active: string;
  busy: boolean;
  chosen: string[];
  toggle: (id: string) => void;
  play: (id: string) => void;
  onError: () => void;
};

// One observer and one playback clock for the entire sheet. A checkmark change
// doesn't restart the animation or redraw the other posters.
export default function StickerGrid({
  scenes,
  draw,
  active,
  busy,
  chosen,
  toggle,
  play,
  onError,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const reported = useRef('');
  useEffect(() => {
    if (!active) reported.current = '';
    if (!root.current || busy || !draw) return;
    const ctrl = new AbortController(),
      { signal } = ctrl;
    const canvases = Array.from(root.current.querySelectorAll('canvas'));
    const visible = new Set<HTMLCanvasElement>();
    let raf = 0,
      previous = -1,
      start = -1;
    const current = scenes.findIndex((s) => s.pose === active);
    const fail = () => {
      if (!signal.aborted) {
        ctrl.abort();
        onError();
      }
    };
    function blit(canvas: HTMLCanvasElement, scene: (typeof reactions)[number], i: number) {
      if (!draw) return;
      const ctx = canvas.getContext('2d')!;
      const frame = draw(reactions.indexOf(scene), ((scene.start + i) % scene.frames) / scene.frames);
      ctx.clearRect(0, 0, chatSize, chatSize);
      ctx.drawImage(frame, 0, 0, chatSize, chatSize);
    }
    function schedule() {
      if (!raf && !signal.aborted && !document.hidden && visible.size) raf = requestAnimationFrame(tick);
    }
    function reportedFrame() {
      if (reported.current !== active) {
        reported.current = active;
        petEvent('生成表情');
      }
    }
    function tick(now: number) {
      raf = 0;
      if (signal.aborted || document.hidden) return;
      try {
        const canvas = canvases[current],
          scene = scenes[current];
        const running = canvas && visible.has(canvas);
        if (running) {
          if (start < 0) start = now;
          const i = Math.floor((now - start) / 40) % scene.frames;
          if (previous !== i) {
            previous = i;
            canvas.dataset.poster = 'false';
            blit(canvas, scene, i);
            reportedFrame();
          }
          schedule();
        }
        const mark = performance.now();
        for (const item of visible) {
          if (item === canvas || item.dataset.poster === 'true') continue;
          const tile = scenes[Number(item.dataset.index)];
          blit(item, tile, 0);
          item.dataset.poster = 'true';
          if (performance.now() - mark > 5) {
            schedule();
            break;
          }
        }
      } catch {
        fail();
      }
    }
    function visibility() {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else schedule();
    }
    document.addEventListener('visibilitychange', visibility);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const canvas = entry.target as HTMLCanvasElement;
                if (entry.isIntersecting && entry.intersectionRatio > 0) visible.add(canvas);
                else visible.delete(canvas);
              }
              schedule();
            },
            { threshold: [0, 0.01] },
          );
    for (const canvas of canvases) {
      if (observer) observer.observe(canvas);
      else visible.add(canvas);
    }
    schedule();
    return () => {
      ctrl.abort();
      observer?.disconnect();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [scenes, draw, active, busy, onError]);
  return (
    <div ref={root} className="sw-sheet" role="group" aria-label="点图预览，勾选制作">
      {scenes.map((scene, index) => {
        const selected = chosen.includes(scene.pose),
          playing = active === scene.pose;
        return (
          <div key={scene.pose} className="sw-tile" data-checked={selected} data-playing={playing}>
            <button
              type="button"
              className="sw-watch"
              aria-pressed={playing}
              aria-label={(playing ? '停止预览' : '预览') + scene.name}
              disabled={busy || !draw}
              onClick={() => play(playing ? '' : scene.pose)}
            >
              <canvas aria-hidden="true" width={chatSize} height={chatSize} data-index={index} />
              <span className="sw-play">
                {playing ? <Pause weight="fill" size={12} /> : <Play weight="fill" size={10} />}
              </span>
            </button>
            <label>
              <input
                type="checkbox"
                aria-label={scene.name}
                disabled={busy}
                checked={selected}
                onChange={() => toggle(scene.pose)}
              />
              <span className="sw-tick">{selected && <Check size={12} weight="bold" />}</span>
              <span>{scene.name}</span>
            </label>
          </div>
        );
      })}
    </div>
  );
}
