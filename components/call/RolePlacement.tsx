import React, { useRef, useState } from 'react';
import type { CallRolePlacement } from '../../types';
import { transformAroundFingers, type CameraPoint } from '../../utils/cameraStickerGesture';
import { DEFAULT_PLACEMENT, normalizePlacement, OFFSET_LIMIT, SCALE_MIN, SCALE_MAX } from '../../utils/callRolePlacement';
import { trackEvent } from '../../utils/analytics';
import './rolePlacement.css';

export interface RolePlacementControl {
  value: CallRolePlacement;
  save(value: CallRolePlacement): void;
}

function commit(control: RolePlacementControl, draft: CallRolePlacement) {
  const value = normalizePlacement(draft);
  const previous = control.value;
  if (value.x === previous.x && value.y === previous.y && value.angle === previous.angle && value.scale === previous.scale) return;
  control.save(value);
  trackEvent('调整角色构图');
}

// Portrait taps finish on pointerup, before the corresponding touchend.
export const RolePlacementTouchLock = React.createContext<React.RefObject<boolean> | null>(null);
// WebGL places the model before rasterization, so dragging can reveal pixels
// that were outside the previous frame. CSS layers use the same gesture pivot.
export const ModelPlacement = React.createContext<React.MutableRefObject<CallRolePlacement> | null>(null);
function cssPose(value: CallRolePlacement) {
  return `translate(${value.x}cqw, ${value.y}cqh) rotate(${value.angle}deg) scale(${value.scale})`;
}

type Pair = {
  ids: number[];
  points: CameraPoint[];
  pivot: CameraPoint;
  width: number;
  height: number;
  initial: CallRolePlacement;
};
const placementControls = 'button,input,textarea,select,summary,a,[contenteditable="true"],[data-placement-editor]';

/** The touch surface stays fixed while only its character layer moves. */
export function RolePlacementLayer({ control, children, className = '', view, label, sceneModel = false }: {
  control: RolePlacementControl; children: React.ReactNode; className?: string; view?: string; label?: string;
  sceneModel?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const pair = useRef<Pair>();
  const mouse = useRef<{ id: number; x: number; y: number; width: number; height: number; initial: CallRolePlacement }>();
  const latest = useRef<CallRolePlacement>();
  const multiTouch = useRef(false);
  const value = latest.current ?? control.value;
  const modelPlacement = useRef(value);
  modelPlacement.current = value;
  const paint = (pose: CallRolePlacement) => {
    modelPlacement.current = pose;
    if (!sceneModel && layer.current) layer.current.style.transform = cssPose(pose);
  };
  const cancel = () => { pair.current = undefined; mouse.current = undefined; latest.current = undefined; paint(control.value); };
  const sceneTouches = (event: React.TouchEvent<HTMLDivElement>) => Array.from(event.touches).filter(touch =>
    touch.target instanceof Element && event.currentTarget.contains(touch.target) && !touch.target.closest(placementControls));
  const begin = (event: React.TouchEvent<HTMLDivElement>) => {
    if (pair.current || mouse.current || !layer.current) return;
    const touches = sceneTouches(event);
    if (touches.length === 1) multiTouch.current = false;
    if (touches.length !== 2) return;
    multiTouch.current = true;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const item = layer.current;
    pair.current = {
      ids: touches.map(t => t.identifier), points: touches.map(t => ({ x: t.clientX, y: t.clientY })),
      pivot: { x: rect.left + item.offsetLeft + item.offsetWidth / 2 + value.x * rect.width / 100,
        y: rect.top + item.offsetTop + item.offsetHeight / 2 + value.y * rect.height / 100 },
      initial: value, width: rect.width, height: rect.height,
    };
  };
  const move = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = pair.current;
    if (!start) return;
    const touches = Array.from(event.touches);
    const [a, b] = start.ids.map(id => touches.find(t => t.identifier === id));
    if (!a || !b) return;
    const points = [a, b].map(t => ({ x: t.clientX, y: t.clientY }));
    const result = transformAroundFingers(start.points, points, start.pivot, start.initial.scale, start.initial.angle, SCALE_MIN, SCALE_MAX);
    if (!result) {
      if (Math.hypot(start.points[0].x - start.points[1].x, start.points[0].y - start.points[1].y) < 2) start.points = points;
      return;
    }
    const next = normalizePlacement({ scale: result.size, angle: result.angle,
      x: start.initial.x + (result.x - start.pivot.x) * 100 / start.width,
      y: start.initial.y + (result.y - start.pivot.y) * 100 / start.height });
    latest.current = next;
    paint(next);
  };
  const end = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = pair.current;
    if (!start || !Array.from(event.changedTouches).some(t => start.ids.includes(t.identifier))) return;
    if (latest.current) commit(control, latest.current);
    pair.current = undefined;
    latest.current = undefined;
  };
  const beginMouse = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target;
    if (event.pointerType !== 'mouse' || event.button !== 0 || pair.current || !(target instanceof Element) || target.closest(placementControls)) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    mouse.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width, height, initial: value };
    // Capture on the hit element so a stationary click still reaches portrait and model touch handlers.
    target.setPointerCapture(event.pointerId);
  };
  const moveMouse = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = mouse.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!latest.current && Math.hypot(dx, dy) <= 10) return; // Same tap slop as avatar touch.
    latest.current = normalizePlacement({ ...start.initial, x: start.initial.x + dx * 100 / start.width, y: start.initial.y + dy * 100 / start.height });
    paint(latest.current);
  };
  const endMouse = (event: React.PointerEvent<HTMLDivElement>) => {
    if (mouse.current?.id !== event.pointerId) return;
    moveMouse(event);
    mouse.current = undefined;
    if (latest.current) commit(control, latest.current);
    latest.current = undefined;
  };
  const cancelMouse = (event: React.PointerEvent<HTMLDivElement>) => { if (mouse.current?.id === event.pointerId) cancel(); };
  return <div className="call-placement-host" onTouchStartCapture={begin} onTouchMoveCapture={move} onTouchEndCapture={end} onTouchCancelCapture={cancel}
    onPointerDownCapture={beginMouse} onPointerMoveCapture={moveMouse} onPointerUpCapture={endMouse}
    onPointerCancelCapture={cancelMouse} onLostPointerCapture={cancelMouse}
    onDragStart={event => { if (mouse.current) event.preventDefault(); }}>
    <div className={'call-placement-content ' + className} data-view={view} aria-label={label} ref={layer}
      data-scene-model={sceneModel || undefined} style={{ transform: sceneModel ? undefined : cssPose(value) }}>
      <RolePlacementTouchLock.Provider value={multiTouch}><ModelPlacement.Provider value={sceneModel ? modelPlacement : null}>{children}</ModelPlacement.Provider></RolePlacementTouchLock.Provider>
    </div>
  </div>;
}

const fields = [
  { key: 'scale', label: '大小', unit: '%', factor: 100, min: SCALE_MIN * 100, max: SCALE_MAX * 100 },
  { key: 'x', label: '水平位置', unit: '%', factor: 1, min: -OFFSET_LIMIT, max: OFFSET_LIMIT },
  { key: 'y', label: '垂直位置', unit: '%', factor: 1, min: -OFFSET_LIMIT, max: OFFSET_LIMIT },
  { key: 'angle', label: '旋转', unit: '°', factor: 1, min: -180, max: 180 },
] as const;

export function ResetRolePlacement({ control }: { control: RolePlacementControl }) {
  return <button className="companion-link" type="button" onClick={() => commit(control, DEFAULT_PLACEMENT)}>恢复默认构图</button>;
}

export function RolePlacementSettings({ control, expanded }: { control: RolePlacementControl; expanded?: boolean }) {
  const [draft, setDraft] = useState<CallRolePlacement>();
  const value = draft ?? control.value;
  return <details className="call-placement-settings" open={expanded || undefined} onToggle={event => {
    if (event.currentTarget.open) trackEvent('打开角色构图');
    else setDraft(undefined);
  }}>
    <summary>角色构图</summary>
    <p>鼠标左键拖动角色。触屏用双指移动、缩放或旋转。</p>
    {fields.map(field => {
      const current = Math.round(value[field.key] * field.factor);
      return <label key={field.key}><span>{field.label}</span><input type="range" min={field.min} max={field.max} step="1"
        aria-label={field.label} aria-valuetext={current + field.unit} value={current}
        onChange={event => setDraft({ ...value, [field.key]: Number(event.target.value) / field.factor })}/>
        <output>{current}{field.unit}</output></label>;
    })}
    <div className="call-placement-buttons"><button type="button" onClick={() => { commit(control, DEFAULT_PLACEMENT); setDraft(undefined); }}>恢复默认</button>
      <button type="button" disabled={!draft} onClick={() => { commit(control, value); setDraft(undefined); }}>应用</button></div>
  </details>;
}
