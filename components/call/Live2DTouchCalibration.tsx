import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDashed, CursorClick, Robot } from '@phosphor-icons/react';
import type { APIConfig, AvatarTouchRegion, Live2DTouchBinding, Live2DTouchElement } from '../../types';
import {
  AVATAR_TOUCH_PARTS, AVATAR_TOUCH_ZONES, avatarTouchPartLabel, avatarTouchTargetLabel,
  partForTouchZone, zoneForTouchPart, type AvatarTouchHit, type AvatarTouchPart,
} from '../../utils/avatarTouch';
import { trackEvent } from '../../utils/analytics';
import type { Live2DAvatarConfig } from '../../utils/live2dModelStore';
import { classifyLive2DTouchElements } from '../../utils/live2dTouchClassifier';
import { LIVE2D_TOUCH_ZONE_COLORS, LIVE2D_TOUCH_ZONE_LABELS } from '../../utils/live2dTouchGeometry';
import './live2dTouchCalibration.css';

const noBindings: Live2DTouchBinding[] = [];
const noRegions: AvatarTouchRegion[] = [];
type Probe = AvatarTouchHit & { elementId?: string };

export function useLive2DTouchCalibration(config: Live2DAvatarConfig, characterId: string, characterName: string, apiConfig: APIConfig) {
  const [elements, setElements] = useState<Live2DTouchElement[]>([]);
  const [bindings, setBindings] = useState<Live2DTouchBinding[] | null>(null);
  const [regions, setRegions] = useState<AvatarTouchRegion[] | null>(null);
  const [mode, setMode] = useState<'pick' | 'draw'>('pick');
  const [drawPart, setDrawPart] = useState<AvatarTouchPart>('hair');
  const [colorsVisible, setColorsVisible] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [probe, setProbe] = useState<Probe | null | undefined>();
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const originalBindings = config.touchBindings ?? noBindings;
  const originalRegions = config.touchRegions ?? noRegions;
  const effectiveBindings = bindings ?? originalBindings;
  const effectiveRegions = regions ?? originalRegions;
  const configPatch = useMemo<Partial<Live2DAvatarConfig>>(() => ({
    ...(bindings !== null && JSON.stringify(bindings) !== JSON.stringify(originalBindings) ? { touchBindings: bindings } : {}),
    ...(regions !== null && JSON.stringify(regions) !== JSON.stringify(originalRegions) ? { touchRegions: regions } : {}),
  }), [bindings, regions, originalBindings, originalRegions]);

  useEffect(() => {
    setBindings(null); setRegions(null); setElements([]); setSelectedId(''); setProbe(undefined);
    setReport(''); setBusy(false); setMode('pick');
    return () => { activeRequest.current?.abort(); activeRequest.current = null; };
  }, [characterId, config.assetId]);

  const selectElement = (id: string) => { setSelectedId(id); setProbe(undefined); };
  const onTouchProbe = useCallback((hit: Probe | null) => {
    setProbe(hit); setSelectedId(hit?.elementId ?? '');
  }, []);
  const onTouchRegionsChange = useCallback((next: AvatarTouchRegion[]) => {
    // The existing canvas appends one ellipse per completed gesture.
    setRegions(next.map((region, index) => index === next.length - 1 ? { ...region, part: drawPart } : region));
  }, [drawPart]);
  const byId = useMemo(() => new Map(effectiveBindings.map(binding => [binding.elementId, binding])), [effectiveBindings]);
  const remaining = useMemo(() => elements.filter(element => !byId.has(element.id)), [elements, byId]);

  const setPart = (part: AvatarTouchPart | '') => {
    if (!selectedId) return;
    setBindings(current => {
      const others = (current ?? originalBindings).filter(item => item.elementId !== selectedId);
      return part ? [...others, { elementId: selectedId, zone: zoneForTouchPart(part), part, source: 'manual' }] : others;
    });
    setProbe(undefined);
  };
  const classify = async () => {
    if (!remaining.length || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true); setReport('');
    try {
      const result = await classifyLive2DTouchElements(remaining, apiConfig, { id: characterId, name: characterName }, controller.signal);
      if (controller.signal.aborted) return;
      if (result.length) {
        setBindings(current => {
          const previous = current ?? originalBindings;
          const assigned = new Set(previous.map(item => item.elementId));
          return [...previous, ...result.filter(item => !assigned.has(item.elementId))];
        });
        setReport('识别完成。点模型上的颜色可以核对或改部位。');
        trackEvent('AI 识别 Live2D 触摸部位', { 结果: '已识别' });
      } else {
        setReport('剩余名称看不出部位，可以点模型手动指定。');
        trackEvent('AI 识别 Live2D 触摸部位', { 结果: '无匹配' });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setReport(error instanceof Error ? error.message : '识别失败。可以重试，或手动指定部位。');
      trackEvent('AI 识别 Live2D 触摸部位', { 结果: '失败' });
    } finally {
      if (activeRequest.current === controller) { activeRequest.current = null; setBusy(false); }
    }
  };
  const canvasProps = {
    onTouchElementsChange: setElements,
    touchBindings: effectiveBindings,
    touchRegions: effectiveRegions,
    showTouchOverlay: colorsVisible || mode === 'draw',
    onTouchProbe,
    touchRegionEditingZone: mode === 'draw' ? zoneForTouchPart(drawPart) : undefined,
    onTouchRegionsChange,
  };
  return {
    canvasProps, configPatch, dirty: Object.keys(configPatch).length > 0,
    markSaved: () => trackEvent('保存 Live2D 触摸校准'),
    elements, byId, remaining, probe, selectedId, selectElement, setPart,
    mode, setMode, drawPart, setDrawPart, colorsVisible, setColorsVisible, busy, classify, report,
    regions: effectiveRegions, removeRegion: (id: string) => setRegions(effectiveRegions.filter(region => region.id !== id)),
  };
}

type Calibration = ReturnType<typeof useLive2DTouchCalibration>;
const partOptions = AVATAR_TOUCH_PARTS.map(part => <option key={part} value={part}>{part === 'other' ? '其他（角色身边）' : avatarTouchPartLabel(part)}</option>);

export function Live2DTouchCalibrationPanel({ calibration: c }: { calibration: Calibration }) {
  const selected = c.elements.find(item => item.id === c.selectedId);
  const binding = c.byId.get(c.selectedId);
  const [confirmRemove, setConfirmRemove] = useState('');
  useEffect(() => { trackEvent('打开 Live2D 触摸校准'); }, []);
  const probeLabel = c.probe?.zone === 'other' ? '其他（角色身边）' : c.probe ? avatarTouchTargetLabel(c.probe) : '';
  return (
    <section className="live2d-calibration" aria-label="触摸校准">
      <div className="live2d-calibration__toolbar">
        <div className="live2d-calibration__modes" role="group" aria-label="校准方式">
          <button type="button" aria-pressed={c.mode === 'pick'} onClick={() => c.setMode('pick')}>
            <span><CursorClick size={14} aria-hidden />点选部件</span>
          </button>
          <button type="button" aria-pressed={c.mode === 'draw'} onClick={() => c.setMode('draw')}>
            <span><CircleDashed size={14} aria-hidden />手动画圈</span>
          </button>
        </div>
        <label className="live2d-calibration__toggle">
          <input type="checkbox" checked={c.canvasProps.showTouchOverlay} disabled={c.mode === 'draw'} onChange={e => c.setColorsVisible(e.target.checked)} /> 显示色块
        </label>
      </div>
      <div className="live2d-calibration__legend" aria-label="色块对应部位">
        {AVATAR_TOUCH_ZONES.map(zone => <span key={zone}><i aria-hidden="true" style={{ background: LIVE2D_TOUCH_ZONE_COLORS[zone] }} />{LIVE2D_TOUCH_ZONE_LABELS[zone]}</span>)}
      </div>
      {c.mode === 'pick' ? <>
        <p role="status">{c.probe === null ? '这里没有点到模型。' : c.probe ? `试点结果 · ${probeLabel}${c.probe.source === 'live2d-custom-region' ? '（手画区域优先）' : ''}` : '点一下模型，查看这里会被认成哪里。'}</p>
        <label className="live2d-calibration__field">模型部件
          <select aria-label="模型部件" value={selected?.id ?? ''} onChange={e => c.selectElement(e.target.value)}>
            <option value="">{c.elements.length ? '点模型或从名称中选择' : '暂无可选部件，可手动画圈'}</option>
            {c.elements.map(item => <option key={item.id} value={item.id}>{item.name || item.id}{item.parentName && item.parentName !== item.name ? ` · ${item.parentName}` : ''}</option>)}
          </select>
        </label>
        {selected && <label className="live2d-calibration__field">这个部件算作
          <select aria-label="这个部件算作" value={binding ? binding.part || partForTouchZone(binding.zone) : ''} onChange={e => c.setPart(e.target.value as AvatarTouchPart | '')}>
            <option value="">跟随模型默认识别</option>{partOptions}
          </select>
        </label>}
      </> : <>
        <label className="live2d-calibration__field">要圈的部位<select aria-label="要圈的部位" value={c.drawPart} onChange={e => c.setDrawPart(e.target.value as AvatarTouchPart)}>{partOptions}</select></label>
        <p className="live2d-calibration__hint">在模型上拖出一个椭圆。手画区域优先，重叠时取较小的圈。</p>
        {c.regions.map((region, index) => <div className="live2d-calibration__region" key={region.id}>
          <span>{index + 1} · {avatarTouchPartLabel(region.part ?? partForTouchZone(region.zone))}</span>
          <button type="button" onClick={() => {
            if (confirmRemove !== region.id) { setConfirmRemove(region.id); return; }
            c.removeRegion(region.id); setConfirmRemove('');
          }}>{confirmRemove === region.id ? '确认移除' : '移除'}</button>
        </div>)}
      </>}
      <div className="live2d-calibration__assistance">
        <button type="button" onClick={() => void c.classify()} disabled={c.busy || !c.remaining.length}>
          <Robot size={15} aria-hidden />{c.busy ? '正在识别部件…' : 'AI 识别部件名'}
        </button>
        <p className="live2d-calibration__hint">仅发送未分配的部件名</p>
        {c.report && <p role="status">{c.report}</p>}
      </div>
    </section>
  );
}
