import React, { useEffect, useMemo, useState } from 'react';
import { CaretDown, CaretRight, Robot } from '@phosphor-icons/react';
import type { Live2DTouchElement } from '../../types';
import { avatarTouchPartLabel, partForTouchZone, type AvatarTouchPart } from '../../utils/avatarTouch';
import type { useLive2DTouchCalibration } from './Live2DTouchCalibration';

type Calibration = ReturnType<typeof useLive2DTouchCalibration>;
const PAGE_SIZE = 16;

function Pager({ page, count, change, label }: { page: number; count: number; change: (page: number) => void; label: string }) {
  const total = Math.ceil(count / PAGE_SIZE);
  if (total < 2) return null;
  return <nav className="live2d-calibration__pager" aria-label={label}>
    <button type="button" disabled={page === 0} onClick={() => change(page - 1)}>上一页</button>
    <span>{page + 1} / {total}</span>
    <button type="button" disabled={page + 1 >= total} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}

function useElementSearch(elements: readonly Live2DTouchElement[]) {
  const [query, setQuery] = useState(''), [requestedPage, setPage] = useState(0);
  const matched = useMemo(() => {
    const text = query.trim().toLowerCase();
    return text ? elements.filter(e => [e.name, e.parentName, e.id].some(value => value?.toLowerCase().includes(text))) : elements;
  }, [elements, query]);
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(matched.length / PAGE_SIZE) - 1));
  return {
    query, search: (value: string) => { setQuery(value); setPage(0); },
    page, count: matched.length, setPage, matched, visible: matched.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
  };
}

function ElementSearch({ label, value, change }: { label: string; value: string; change: (text: string) => void }) {
  return <input className="live2d-calibration__search" type="search" aria-label={label} placeholder={label}
    value={value} onChange={e => change(e.target.value)} />;
}

function SinglePart({ c, options }: { c: Calibration; options: React.ReactNode }) {
  const list = useElementSearch(c.elements);
  const selected = c.elements.find(item => item.id === c.selectedId);
  const binding = c.byId.get(c.selectedId);
  const visible = selected && !list.visible.some(item => item.id === selected.id) ? [selected, ...list.visible] : list.visible;
  return <div className="live2d-calibration__single">
    <ElementSearch label="搜索模型部件" value={list.query} change={list.search} />
    <label className="live2d-calibration__field">模型部件
      <select aria-label="模型部件" value={selected?.id || ''} onChange={e => c.selectElement(e.target.value)}>
        <option value="">{list.count ? '选择部件' : '未找到匹配的部件'}</option>
        {visible.map(item => <option key={item.id} value={item.id}>{item.name || item.id}{item.parentName && item.parentName !== item.name ? ' · ' + item.parentName : ''}</option>)}
      </select>
    </label>
    <Pager label="模型部件分页" page={list.page} count={list.count} change={list.setPage} />
    {selected && <label className="live2d-calibration__field">此部件归类为
      <select aria-label="此部件归类为" value={binding ? binding.part || partForTouchZone(binding.zone) : ''} onChange={e => c.setPart(e.target.value as AvatarTouchPart | '')}>
        <option value="">跟随模型默认识别</option>{options}
      </select>
    </label>}
  </div>;
}

function GroupMembers({ members, checked, toggle }: {
  members: Live2DTouchElement[]; checked: ReadonlySet<string>; toggle: (ids: readonly string[], on: boolean) => void;
}) {
  const list = useElementSearch(members);
  const searchActive = Boolean(list.query.trim()) && list.count > 0;
  const matchedChecked = searchActive ? list.matched.reduce((sum, item) => sum + Number(checked.has(item.id)), 0) : 0;
  return <div className="live2d-calibration__members">
    <ElementSearch label="搜索组内成员" value={list.query} change={list.search} />
    {searchActive && <label className="live2d-calibration__member">
      <input type="checkbox" aria-label="全选搜索结果" checked={matchedChecked === list.count}
        ref={el => { if (el) el.indeterminate = matchedChecked > 0 && matchedChecked < list.count; }}
        onChange={e => toggle(list.matched.map(item => item.id), e.target.checked)} />
      全选搜索结果 · {list.count} 件
    </label>}
    {list.visible.map(item => <label className="live2d-calibration__member" key={item.id}>
      <input type="checkbox" aria-label={'选择成员 ' + item.id} aria-description={item.name} checked={checked.has(item.id)} onChange={e => toggle([item.id], e.target.checked)} />
      <span>{item.name || item.id}<small>{[item.parentName, item.id].filter(Boolean).join(' · ')}</small></span>
    </label>)}
    {!list.count && <p className="live2d-calibration__hint">未找到匹配的成员</p>}
    <Pager label="组内成员分页" page={list.page} count={list.count} change={list.setPage} />
  </div>;
}

export function Live2DCalibrationParts({ c, options, probeLabel }: { c: Calibration; options: React.ReactNode; probeLabel: string }) {
  const [singleOpen, setSingleOpen] = useState(false), [confirmRegroup, setConfirmRegroup] = useState(false);
  const [openGroup, setOpenGroup] = useState(''), [requestedPage, setPage] = useState(0);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState<AvatarTouchPart | 'default' | ''>('');
  const [applied, setApplied] = useState('');
  const members = useMemo(() => new Map(c.groupCandidates.map(e => [e.id, e])), [c.groupCandidates]);
  const groups = useMemo(() => {
    const assigned = new Set(c.groups.flatMap(group => group.elementIds));
    const pending = c.groupCandidates.filter(item => !assigned.has(item.id)).map(item => item.id);
    const result = c.groups.map(group => ({ ...group, key: group.elementIds[0] }));
    return pending.length ? [...result, { label: '待分组', key: 'pending', elementIds: pending }] : result;
  }, [c.groups, c.groupCandidates]);
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(groups.length / PAGE_SIZE) - 1));
  const selected = useMemo(() => [...checked].filter(id => members.has(id)), [checked, members]);
  useEffect(() => { if (c.probe?.elementId) setSingleOpen(true); }, [c.probe]);
  useEffect(() => {
    c.setPreviewIds(c.mode === 'pick' && selected.length ? new Set(selected) : null);
    return () => c.setPreviewIds(null);
  }, [c.setPreviewIds, c.mode, selected]);

  function toggle(ids: readonly string[], on: boolean) {
    setApplied('');
    setChecked(previous => {
      const next = new Set(previous);
      for (const id of ids) { if (on) next.add(id); else next.delete(id); }
      return next;
    });
  }
  function apply() {
    if (!target || !selected.length) return;
    c.setParts(selected, target === 'default' ? '' : target);
    setApplied(`已将 ${selected.length} 件设为${target === 'default' ? '模型默认' : avatarTouchPartLabel(target)}`);
    setChecked(new Set()); setTarget('');
  }
  function classify() {
    if (c.classified && c.groups.length && !confirmRegroup) { setConfirmRegroup(true); return; }
    setConfirmRegroup(false); setApplied('');
    void c.classify();
  }
  if (c.mode !== 'pick') return null;
  return <div className="live2d-calibration__parts">
    <div className="live2d-calibration__assistance">
      <button type="button" onClick={classify} disabled={c.busy || !c.groupCandidates.length}>
        <Robot size={15} aria-hidden />{c.busy ? '正在归纳…' : confirmRegroup ? '确认重新归纳' : c.classified ? '重新归纳分组' : 'AI 归纳分组'}
      </button>
      {c.busy && <button type="button" onClick={c.cancelClassify}>停止</button>}
      {confirmRegroup && <button type="button" aria-label="取消重新归纳" onClick={() => setConfirmRegroup(false)}>取消</button>}
      <button type="button" className="live2d-calibration__disclose" aria-expanded={singleOpen} onClick={() => setSingleOpen(!singleOpen)}>
        单件修正<CaretDown size={12} aria-hidden />
      </button>
      {(confirmRegroup || !c.classified) && <p className="live2d-calibration__hint">{confirmRegroup ? '重新发送部件及上级名称，替换分组并保留手动分配。' : '仅发送部件及上级名称'}</p>}
      {(applied || c.report) && <p role="status">{applied || c.report}</p>}
    </div>
    {c.probe !== undefined && <p role="status">{c.probe === null ? '点击位置不在模型上。' : `试点结果 · ${probeLabel}${c.probe.source === 'live2d-custom-region' ? '（手画区域优先）' : ''}`}</p>}
    {singleOpen && <SinglePart c={c} options={options} />}
    {groups.length > 0 && <div className="live2d-calibration__groups" aria-label="部件分组" role="group">
      {selected.length > 0 && <div className="live2d-calibration__batch">
        <span aria-live="polite">已选 {selected.length} 件</span>
        <select aria-label="批量分配部位" value={target} onChange={e => setTarget(e.target.value as typeof target)}>
          <option value="" disabled>选择部位</option>{options}<option value="default">跟随模型默认识别</option>
        </select>
        <button type="button" aria-label="应用到所选部件" disabled={!target} onClick={apply}>应用</button>
      </div>}
      {groups.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(group => {
        const { elementIds, key, label } = group;
        let totalChecked = 0;
        const parts = new Set<string>();
        for (const id of elementIds) {
          if (checked.has(id)) totalChecked++;
          const value = c.byId.get(id);
          parts.add(value ? avatarTouchPartLabel(value.part || partForTouchZone(value.zone)) : '默认');
        }
        const expanded = openGroup === key;
        const currentPart = parts.size === 1 ? [...parts][0] : '多个部位';
        return <div key={key} className="live2d-calibration__group">
          <div className="live2d-calibration__group-row">
            <label>
              <input type="checkbox" aria-label={'选择分组 ' + label} checked={totalChecked === elementIds.length}
                ref={el => { if (el) el.indeterminate = totalChecked > 0 && totalChecked < elementIds.length; }}
                onChange={e => toggle(elementIds, e.target.checked)} />
              <span title={label}>{label}</span>
            </label>
            <span className="live2d-calibration__group-meta">{elementIds.length} 件 · {currentPart}</span>
            <button type="button" aria-expanded={expanded} aria-label={(expanded ? '收起' : '展开') + label + '成员'} onClick={() => setOpenGroup(expanded ? '' : key)}>
              {expanded ? <CaretDown size={14} aria-hidden /> : <CaretRight size={14} aria-hidden />}
            </button>
          </div>
          {expanded && <GroupMembers key={key} members={elementIds.map(id => members.get(id)!)} checked={checked} toggle={toggle} />}
        </div>;
      })}
      <Pager label="部件分组分页" page={page} count={groups.length} change={setPage} />
    </div>}
  </div>;
}
