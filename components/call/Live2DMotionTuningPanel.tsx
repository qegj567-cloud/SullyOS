import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CaretLeft, CaretRight, Check, Minus, Play, Plus, Stop } from '@phosphor-icons/react';
import { describeLive2DParameter } from '../../utils/live2dParameterSemantics';
import type { MotionTuningEdit, MotionTuningTimeline } from '../../utils/live2dMotionTuning';
import './live2dMotionTuning.css';

interface Props {
  timeline: MotionTuningTimeline;
  time: number;
  playing: boolean;
  dirty: boolean;
  error: string;
  onSeek: (time: number) => void;
  onEdit: (edit: MotionTuningEdit) => boolean;
  onPlay: () => void;
  onBack: () => void;
  onApply: () => void;
}

type Track = MotionTuningTimeline['tracks'][number];
const displayNumber = (value: number) => String(Number(value.toPrecision(7)));

function closestKey(track: Track, time: number) {
  return track.keys.reduce((best, key, i) =>
    Math.abs(key.time - time) < Math.abs(track.keys[best].time - time) ? i : best, 0);
}

function partName(track: Track) {
  const semantics = describeLive2DParameter(track.id);
  const name = track.parameter.name?.trim();
  if (/^Param(?:Angle[XYZ]|BodyAngle[XYZ]|Eye[LR](?:Open|Smile)|EyeBall[XY]|Brow[LR](?:Y|Angle|Form)|Mouth(?:Form|OpenY)|Cheek|Breath)$/.test(track.id)) return semantics.label;
  return name && name !== track.id ? name : semantics.area === 'other' ? track.id : semantics.label;
}

/** Preserve incomplete decimal input until the user commits. Esc leaves the value untouched. */
function NumberField({ label, value, unit, disabled = false, onChange, onPending }: {
  label: string; value: number; unit?: string; disabled?: boolean; onChange: (value: number) => void; onPending: (pending: boolean) => void;
}) {
  const [entry, setEntry] = useState<string>();
  const cancel = useRef(false);
  return <label className="motion-tune__number">
    <input type="number" step="any" inputMode="decimal" aria-label={label} disabled={disabled}
      value={entry ?? displayNumber(value)} onFocus={event => event.currentTarget.select()}
      onChange={event => { setEntry(event.currentTarget.value); onPending(event.currentTarget.value !== ''); }}
      onBlur={() => {
        if (!cancel.current && entry !== undefined && entry.trim()) onChange(Number(entry));
        cancel.current = false;
        setEntry(undefined);
        onPending(false);
      }}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        cancel.current = event.key === 'Escape';
        event.currentTarget.blur();
      }} />
    {unit && <span aria-hidden="true">{unit}</span>}
  </label>;
}

function TuningRange({ label, value, min, max, disabled, onChange }: {
  label: string; value: number; min: number; max: number; disabled: boolean; onChange: (value: number) => void;
}) {
  const dragging = useRef<number | null>(null);
  const readPointer = (event: React.PointerEvent<HTMLInputElement>) => {
    const range = event.currentTarget;
    const bounds = range.getBoundingClientRect();
    const host = range.closest('.live2d-action-settings');
    const transform = host && getComputedStyle(host).transform;
    const rotated = !!transform && transform !== 'none' && new DOMMatrixReadOnly(transform).b > .5;
    const distance = rotated ? event.clientY - bounds.top : event.clientX - bounds.left;
    const length = rotated ? bounds.height : bounds.width;
    // Native thumbs stop one radius short of the edge at either end of the track.
    const fraction = Math.max(0, Math.min(1, (distance - 8) / Math.max(1, length - 16)));
    const decimals = Math.max(0, Math.min(12, Math.ceil(-Math.log10((max - min) / 600))));
    const number = Number((min + fraction * (max - min)).toFixed(decimals));
    onChange(fraction === 0 ? min : fraction === 1 ? max : Math.max(min, Math.min(max, number)));
  };
  return <input type="range" aria-label={label} disabled={disabled} min={min} max={max} step="any" value={value}
    onChange={event => onChange(event.currentTarget.valueAsNumber)}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      dragging.current = event.pointerId;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      readPointer(event);
    }}
    onPointerMove={event => { if (event.pointerId === dragging.current) readPointer(event); }}
    onLostPointerCapture={() => { dragging.current = null; }} />;
}

function KeyTimeline({ track, duration, index, select }: {
  track: Track; duration: number; index: number; select: (index: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const { min, max, defaultValue } = track.parameter;
  const values = track.keys.map(key => key.value);
  const [initial] = useState(() => ({ min: Math.min(defaultValue, ...values), max: Math.max(defaultValue, ...values) }));
  const low = Math.min(initial.min, ...values), high = Math.max(initial.max, ...values);
  const pad = Math.max((high - low) * .15, (max - min) * .015);
  const x = (time: number) => 6 + 288 * time / duration;
  const y = (value: number) => 48 - 44 * (value - low + pad) / (high - low + 2 * pad);
  const points = track.keys.map(key => x(key.time) + ',' + y(key.value)).join(' ');
  return <div className="motion-tune__curve" role="slider" aria-label="选择关键帧" tabIndex={0}
    aria-valuemin={1} aria-valuemax={track.keys.length} aria-valuenow={index + 1}
    aria-valuetext={'第 ' + (index + 1) + ' 帧，' + displayNumber(track.keys[index].time) + ' 秒'}
    onKeyDown={event => {
      const targets: Record<string, number> = { Home: 0, End: track.keys.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1,
        ArrowDown: index - 1, ArrowUp: index + 1 };
      const destination = targets[event.key];
      if (destination === undefined) return;
      event.preventDefault();
      select(Math.max(0, Math.min(track.keys.length - 1, destination)));
    }}
    onClick={event => {
      const matrix = svg.current?.getScreenCTM();
      if (!matrix || !svg.current) return;
      const point = svg.current.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      // Matrix coordinates also work when the whole phone editor is rotated by CSS.
      const time = (point.matrixTransform(matrix.inverse()).x - 6) / 288 * duration;
      select(closestKey(track, time));
    }}>
    <svg ref={svg} viewBox="0 0 300 52" preserveAspectRatio="none" aria-hidden="true">
      <path className="motion-tune__grid" d="M78 0v52 M150 0v52 M222 0v52" />
      <line className="motion-tune__origin" x1="0" x2="300" y1={y(defaultValue)} y2={y(defaultValue)} />
      <polyline className="motion-tune__line" points={points} />
      <line className="motion-tune__cursor" x1={x(track.keys[index].time)} x2={x(track.keys[index].time)} y1="0" y2="52" />
      {track.keys.map((key, i) => <circle key={i} cx={x(key.time)} cy={y(key.value)}
        className={i === index ? 'motion-tune__point is-selected' : 'motion-tune__point'} r={i === index ? 4.4 : 2.3} />)}
    </svg>
  </div>;
}

export function Live2DMotionTuningPanel({ timeline, time, playing, dirty, error, onSeek, onEdit, onPlay, onBack, onApply }: Props) {
  const [trackId, setTrackId] = useState(timeline.tracks[0].id);
  const [pendingNumber, setPendingNumber] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const track = timeline.tracks.find(row => row.id === trackId) ?? timeline.tracks[0];
  const initialSeek = useRef(false);
  useEffect(() => {
    if (initialSeek.current) return;
    initialSeek.current = true;
    heading.current?.focus({ preventScroll: true });
    // Begin at the most visible change; the endpoints of a one-shot are locked.
    const deviation = (value: number) => Math.abs(value - track.parameter.defaultValue);
    const peak = track.keys.reduce((best, key) => deviation(key.value) > deviation(best.value) ? key : best);
    onSeek(peak.time);
  }, [onSeek, track]);

  const index = closestKey(track, time);
  const frame = track.keys[index];
  const previous = track.keys[index - 1], next = track.keys[index + 1];
  const endpoint = !previous || !next;
  const valueLocked = endpoint && !timeline.loop;
  const { min, max } = track.parameter;
  const timeStep = previous && next ? Math.min(.01, (next.time - previous.time) / 200) : .01;
  const firstTime = previous ? Math.min(frame.time, previous.time + timeStep) : 0;
  const lastTime = next ? Math.max(frame.time, next.time - timeStep) : timeline.duration;
  const select = (i: number) => onSeek(track.keys[i].time);
  const edit = (command: MotionTuningEdit, seek: number) => {
    if (onEdit(command)) onSeek(seek);
  };
  const changeTime = (value: number) => edit({ type: 'key', id: track.id, index, time: value }, value);
  const changeValue = (value: number) => edit({ type: 'key', id: track.id, index, value }, frame.time);
  const names = timeline.tracks.map(partName);
  const nameCounts = new Map<string, number>();
  for (const name of names) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  const totalFrames = timeline.tracks.reduce((total, row) => total + row.keys.length, 0);

  return <section className="motion-tune" aria-label="动作微调编辑器">
    <header className="motion-tune__toolbar">
      <button type="button" className="motion-tune__icon" aria-label="退出微调" title="退出微调" onClick={onBack}><ArrowLeft size={17} /></button>
      <h3 ref={heading} tabIndex={-1}>动作微调</h3>
      <button type="button" className="motion-tune__play" aria-label={playing ? '返回选中姿势' : '试播整段'} title={playing ? '返回选中姿势' : '试播整段'}
        onClick={playing ? () => onSeek(frame.time) : onPlay}>
        {playing ? <Stop size={13} weight="fill" /> : <Play size={13} weight="fill" />}
        <span>{playing ? '停止' : '试播'}</span>
      </button>
      <button type="button" className="motion-tune__apply" disabled={(!dirty || !!error) && !pendingNumber} aria-label="应用微调" onClick={onApply}>
        <Check size={15} weight="bold" />应用
      </button>
    </header>
    <div className="motion-tune__body">
      <div className="motion-tune__settings">
        <label className="motion-tune__track"><span>部位</span>
          <select aria-label="动作部位" value={track.id} title={[track.parameter.name, track.id].filter(Boolean).join(' · ')} onChange={event => {
            const row = timeline.tracks.find(item => item.id === event.currentTarget.value);
            if (row) { setTrackId(row.id); onSeek(row.keys[closestKey(row, time)].time); }
          }}>
            {timeline.tracks.map((row, i) => <option key={row.id} value={row.id}>
              {names[i]}{(nameCounts.get(names[i]) ?? 0) > 1 ? ' · ' + row.id : ''}
            </option>)}
          </select>
        </label>
        <div className="motion-tune__duration"><span>总时长</span>
          <NumberField label="动作总时长" value={timeline.duration} unit="秒" onPending={setPendingNumber}
            onChange={duration => onEdit({ type: 'duration', duration })} />
        </div>
      </div>
      <KeyTimeline key={track.id} track={track} duration={timeline.duration} index={index} select={select} />
      <div className="motion-tune__frame-nav" aria-label="关键帧操作">
        <button type="button" className="motion-tune__icon" aria-label="上一关键帧" title="上一关键帧" disabled={!previous} onClick={() => select(index - 1)}><CaretLeft size={15} /></button>
        <span><span className="motion-tune__key-label">关键</span>帧 <b>{index + 1}</b><span className="motion-tune__muted"> / {track.keys.length}</span></span>
        <button type="button" className="motion-tune__icon" aria-label="下一关键帧" title="下一关键帧" disabled={!next} onClick={() => select(index + 1)}><CaretRight size={15} /></button>
        <span className="motion-tune__spacer" />
        <button type="button" className="motion-tune__icon" aria-label="添加关键帧" title="在相邻两帧之间添加一帧" disabled={track.keys.length >= 96 || totalFrames >= 512} onClick={() => {
          const middle = (frame.time + (next ?? previous).time) / 2;
          edit({ type: 'insert', id: track.id, time: middle }, middle);
        }}><Plus size={16} /></button>
        <button type="button" className="motion-tune__icon" aria-label="删除关键帧" title="删除当前关键帧" disabled={endpoint} onClick={() => {
          if (previous) edit({ type: 'remove', id: track.id, index }, previous.time);
        }}><Minus size={16} /></button>
      </div>
      <div className="motion-tune__fields">
        <div className="motion-tune__field">
          <span>幅度</span>
          <TuningRange label="关键帧幅度" disabled={valueLocked} min={min} max={max}
            value={frame.value} onChange={changeValue} />
          <NumberField key={track.id + '-value-' + index} label="关键帧幅度数值" value={frame.value} disabled={valueLocked} onChange={changeValue} onPending={setPendingNumber} />
        </div>
        <div className="motion-tune__field">
          <span>时间</span>
          <TuningRange label="关键帧时间" disabled={endpoint} min={firstTime} max={lastTime}
            value={frame.time} onChange={changeTime} />
          <NumberField key={track.id + '-time-' + index} label="关键帧时间数值" value={frame.time} disabled={endpoint} unit="秒" onChange={changeTime} onPending={setPendingNumber} />
        </div>
      </div>
      {endpoint && <p className="motion-tune__hint">{valueLocked ? '首尾两帧固定为初始姿势。' : '循环的首尾两帧会一起调整。'}</p>}
      {error && <p className="motion-tune__error" role="alert">{error}</p>}
    </div>
  </section>;
}
