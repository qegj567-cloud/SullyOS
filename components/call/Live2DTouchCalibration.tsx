import { generationErrorText } from '../../utils/generationErrorText';
import { logShownInPlace, markSignalShownInPlace, readFailureAdvice } from '../../utils/requestFailure';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDashed, CursorClick } from '@phosphor-icons/react';
import { Live2DCalibrationParts } from './Live2DCalibrationParts';
import type { APIConfig, AvatarTouchRegion, Live2DTouchBinding, Live2DTouchElement, Live2DTouchGroup } from '../../types';
import {
  AVATAR_TOUCH_PARTS, AVATAR_TOUCH_ZONES, avatarTouchPartLabel, avatarTouchTargetLabel,
  partForTouchZone, zoneForTouchPart, type AvatarTouchHit, type AvatarTouchPart,
} from '../../utils/avatarTouch';
import { trackEvent } from '../../utils/analytics';
import type { Live2DAvatarConfig } from '../../utils/live2dModelStore';
import { groupLive2DTouchElements } from '../../utils/live2dTouchClassifier';
import { LIVE2D_TOUCH_ZONE_COLORS, LIVE2D_TOUCH_ZONE_LABELS } from '../../utils/live2dTouchGeometry';
import './live2dTouchCalibration.css';

const noBindings: Live2DTouchBinding[] = [];
const noRegions: AvatarTouchRegion[] = [];
const noGroups: Live2DTouchGroup[] = [];
type Probe = AvatarTouchHit & { elementId?: string };

export function useLive2DTouchCalibration(config: Live2DAvatarConfig, characterId: string, characterName: string, apiConfig: APIConfig) {
  const [elements, setElements] = useState<Live2DTouchElement[]>([]);
  const [bindings, setBindings] = useState<Live2DTouchBinding[] | null>(null);
  const [draftGroups, setDraftGroups] = useState<Live2DTouchGroup[] | null>(null);
  const [regions, setRegions] = useState<AvatarTouchRegion[] | null>(null);
  const [mode, setMode] = useState<'pick' | 'draw'>('pick');
  const [drawPart, setDrawPart] = useState<AvatarTouchPart>('hair');
  const [colorsVisible, setColorsVisible] = useState(true);
  const [previewIds, setPreviewIds] = useState<ReadonlySet<string> | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [probe, setProbe] = useState<Probe | null | undefined>();
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const manuallyEdited = useRef(new Set<string>());
  const originalBindings = config.touchBindings ?? noBindings;
  const originalRegions = config.touchRegions ?? noRegions;
  const originalGroups = Array.isArray(config.touchGroups) ? config.touchGroups : undefined;
  const effectiveBindings = bindings ?? originalBindings;
  const effectiveRegions = regions ?? originalRegions;
  const effectiveGroups = draftGroups ?? originalGroups ?? noGroups;
  const configPatch = useMemo<Partial<Live2DAvatarConfig>>(() => ({
    ...(bindings !== null && JSON.stringify(bindings) !== JSON.stringify(originalBindings) ? { touchBindings: bindings } : {}),
    ...(regions !== null && JSON.stringify(regions) !== JSON.stringify(originalRegions) ? { touchRegions: regions } : {}),
    ...(draftGroups !== null && JSON.stringify(draftGroups) !== JSON.stringify(originalGroups) ? { touchGroups: draftGroups } : {}),
  }), [bindings, regions, originalBindings, originalRegions, draftGroups, originalGroups]);

  useEffect(() => {
    setBindings(null); setRegions(null); setElements([]); setSelectedId(''); setProbe(undefined);
    setDraftGroups(null); setPreviewIds(null); manuallyEdited.current.clear();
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
  const groupCandidates = useMemo(() => {
    const meshes = elements.filter(element => element.kind === 'drawable');
    return meshes.length ? meshes : elements;
  }, [elements]);
  const groups = useMemo(() => {
    const available = new Set(groupCandidates.map(element => element.id));
    return effectiveGroups.flatMap(group => {
      if (typeof group?.label !== 'string' || !group.label.trim() || !Array.isArray(group.elementIds)) return [];
      const elementIds = group.elementIds.filter(id => available.delete(id));
      return elementIds.length ? [{ ...group, elementIds }] : [];
    });
  }, [effectiveGroups, groupCandidates]);

  const setParts = (ids: readonly string[], part: AvatarTouchPart | '') => {
    const selected = new Set(ids);
    if (!selected.size) return;
    for (const id of selected) manuallyEdited.current.add(id);
    setBindings(current => {
      const others = (current ?? originalBindings).filter(item => !selected.has(item.elementId));
      if (part) for (const elementId of selected) others.push({ elementId, zone: zoneForTouchPart(part), part, source: 'manual' });
      return others;
    });
    setProbe(undefined);
  };
  const setPart = (part: AvatarTouchPart | '') => { if (selectedId) setParts([selectedId], part); };
  const classify = async () => {
    if (!groupCandidates.length || activeRequest.current) return;
    const controller = new AbortController();
    markSignalShownInPlace(controller.signal);
    activeRequest.current = controller;
    setBusy(true); setReport('');
    try {
      const result = await groupLive2DTouchElements(elements, apiConfig, { id: characterId, name: characterName }, controller.signal);
      if (controller.signal.aborted) return;
      if (result.length) {
        setDraftGroups(result);
        setBindings(current => {
          const previous = current ?? originalBindings;
          const next = new Map(previous.map(binding => [binding.elementId, binding]));
          for (const { elementIds, part } of result) {
            for (const elementId of elementIds) {
              const existing = next.get(elementId);
              if (manuallyEdited.current.has(elementId) || (existing && existing.source !== 'ai')) continue;
              if (part) next.set(elementId, { elementId, part, zone: zoneForTouchPart(part), source: 'ai' });
              else next.delete(elementId);
            }
          }
          return [...next.values()];
        });
        const count = result.reduce((sum, group) => sum + group.elementIds.length, 0);
        const pending = groupCandidates.length - count;
        setReport(`已归纳 ${result.length} 组，共 ${count} 件。${pending ? `另有 ${pending} 件待分组。` : ''}`);
        trackEvent('AI 识别 Live2D 触摸部位', { 结果: '已识别' });
      } else {
        if (!effectiveGroups.length) setDraftGroups([]);
        setReport(effectiveGroups.length ? '本次未识别出分组，已保留原有分组。' : '无法根据名称判断部位，可在「待分组」中勾选后批量修改。');
        trackEvent('AI 识别 Live2D 触摸部位', { 结果: '无匹配' });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!readFailureAdvice(error)) logShownInPlace('[Live2D] 识别触摸部位失败', error);
      setReport(generationErrorText(error) || '识别失败。可以重试，或手动指定部位。');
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
    touchPreviewIds: mode === 'pick' ? previewIds : null,
    onTouchProbe,
    touchRegionEditingZone: mode === 'draw' ? zoneForTouchPart(drawPart) : undefined,
    onTouchRegionsChange,
  };
  return {
    canvasProps, configPatch, dirty: Object.keys(configPatch).length > 0,
    markSaved: () => trackEvent('保存 Live2D 触摸校准'),
    elements, byId, probe, selectedId, selectElement, setPart,
    groupCandidates, groups, setParts, setPreviewIds, classified: draftGroups !== null || originalGroups !== undefined,
    mode, setMode, drawPart, setDrawPart, colorsVisible, setColorsVisible, busy, classify, cancelClassify: () => activeRequest.current?.abort(), report,
    regions: effectiveRegions, removeRegion: (id: string) => setRegions(effectiveRegions.filter(region => region.id !== id)),
  };
}

type Calibration = ReturnType<typeof useLive2DTouchCalibration>;
const partOptions = AVATAR_TOUCH_PARTS.map(part => <option key={part} value={part}>{part === 'other' ? '其他（角色身边）' : avatarTouchPartLabel(part)}</option>);

export function Live2DTouchCalibrationPanel({ calibration: c }: { calibration: Calibration }) {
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
      <Live2DCalibrationParts c={c} options={partOptions} probeLabel={probeLabel} />
      {c.mode === 'draw' && <>
        <label className="live2d-calibration__field">圈选部位<select aria-label="圈选部位" value={c.drawPart} onChange={e => c.setDrawPart(e.target.value as AvatarTouchPart)}>{partOptions}</select></label>
        <p className="live2d-calibration__hint">在模型上拖出一个椭圆。手画区域优先，重叠时取较小的圈。</p>
        {c.regions.map((region, index) => <div className="live2d-calibration__region" key={region.id}>
          <span>{index + 1} · {avatarTouchPartLabel(region.part ?? partForTouchZone(region.zone))}</span>
          <button type="button" onClick={() => {
            if (confirmRemove !== region.id) { setConfirmRemove(region.id); return; }
            c.removeRegion(region.id); setConfirmRemove('');
          }}>{confirmRemove === region.id ? '确认移除' : '移除'}</button>
        </div>)}
      </>}
    </section>
  );
}
