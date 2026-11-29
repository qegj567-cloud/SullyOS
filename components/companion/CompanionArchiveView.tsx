import React, { useEffect, useState } from 'react';
import { ArrowLeft, CaretRight } from '@phosphor-icons/react';
import type { CharacterProfile, Message } from '../../types';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { trackEvent } from '../../utils/analytics';
import { clipClock, type CompanionArchive } from '../../utils/companion/archive';

interface Outing { charId: string; sessionId: string; name: string; first: Message; count: number }
const order = (a: Message, b: Message) => a.timestamp - b.timestamp || a.id - b.id;
const when = (at: number) => new Date(at).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', year: 'numeric' });

export function CompanionArchiveView({ characters, store, close, onHistoryChanged }: { characters: CharacterProfile[]; store: CompanionArchive; close(): void; onHistoryChanged?(charId: string): void }) {
  const [outing, setOuting] = useState<Outing>();
  const [list, setList] = useState<Outing[]>([]);
  const [rows, setRows] = useState<Message[]>([]);
  const [selected, setSelected] = useState<Set<number>>();
  const [busy, setBusy] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [revision, reload] = useState(0);
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
  const back = () => { if (removing) return; if (selected) setSelected(undefined); else if (outing) setOuting(undefined); else close(); };
  useLocalBackHandler(() => { back(); return true; }, 24);
  useEffect(() => {
    let current = true;
    setBusy(true); setError(''); setRows([]); setSelected(undefined);
    const load = async () => {
      if (outing) {
        const records = await store.list(outing.charId, outing.sessionId);
        if (current) setRows(records.sort(order));
      } else {
        const outings = await Promise.all(characters.map(async char => {
          const sessions = new Map<string, Outing>();
          for (const row of await store.list(char.id)) {
            const sessionId = row.metadata.companionSessionId;
            const item = sessions.get(sessionId);
            if (item) { item.count++; if (order(row, item.first) < 0) item.first = row; }
            else sessions.set(sessionId, { charId: char.id, sessionId, name: char.name, first: row, count: 1 });
          }
          return Array.from(sessions.values());
        }));
        if (current) setList(outings.flat().sort((a, b) => order(b.first, a.first)));
      }
    };
    void load().catch(() => { if (current) setError('同行记录读取失败。'); }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [characters, store, outing, revision]);

  const remove = async (whole: boolean) => {
    if (!outing || removing || busy) return;
    const ids = rows.filter(row => whole || selected?.has(row.id)).map(row => row.id);
    if (!ids.length || !await requestConfirm({ title: whole ? '删除整段同行记录？' : '删除所选记录？',
      message: '将从同行记录和角色聊天原文中移除这 ' + ids.length + ' 条记录。已经整理的长期记忆会保留。', confirmText: '删除', variant: 'danger' })) return;
    setRemoving(true);
    try {
      await store.remove(ids);
      onHistoryChanged?.(outing.charId);
      trackEvent(whole ? '删除整段同行记录' : '删除所选同行记录');
      setSelected(undefined);
      if (ids.length === rows.length) setOuting(undefined);
      else reload(n => n + 1);
    } catch { setError('删除未完成，请重试。'); }
    finally { setRemoving(false); }
  };
  return <section className="companion-app companion-picker companion-archive" aria-label="同行记录">
    <header><button aria-label="返回" disabled={removing} onClick={back}><ArrowLeft size={22}/></button><span>同行记录</span></header>
    <main><h1>{outing ? '与' + outing.name + '的同行' : '同行记录'}</h1>
      {outing && <p>{when(outing.first.timestamp)}</p>}
      {error && <p role="alert">{error} <button onClick={() => reload(n => n + 1)}>重试</button></p>}
      {busy ? <p role="status">正在读取…</p> : outing ? <>
        <div className="companion-archive-tools">
          <button disabled={removing || !rows.length} onClick={() => setSelected(selected ? undefined : new Set())}>{selected ? '取消多选' : '多选'}</button>
          {selected ? <button disabled={removing || !selected.size} onClick={() => void remove(false)}>删除所选（{selected.size}）</button>
            : <button disabled={removing || !rows.length} onClick={() => void remove(true)}>删除整段</button>}
        </div>
        <ul>{rows.map(row => {
          const source = row.metadata?.companionKind === 'video' ? '视频摘要' : row.role === 'user' ? '我' : outing.name;
          const content = <><small>{source}　{clipClock(row.timestamp)}</small><span>{row.content}</span></>;
          return <li key={row.id}>{selected ? <label><input type="checkbox" disabled={removing} checked={selected.has(row.id)} onChange={event => {
            const next = new Set(selected); if (event.target.checked) next.add(row.id); else next.delete(row.id); setSelected(next);
          }}/><div>{content}</div></label> : <div>{content}</div>}</li>;
        })}</ul>
      </> : list.length ? <ul>{list.map(item => <li key={item.first.id}><button className="companion-archive-row" onClick={() => setOuting(item)}>
        <div><strong>{item.name}</strong><small>{when(item.first.timestamp)} · {item.count} 条</small><span>{item.first.content}</span></div><CaretRight size={18}/>
      </button></li>)}</ul> : !error && <p>还没有同行记录</p>}
    </main>{confirmDialog}
  </section>;
}
