import React, { useState } from 'react';
import { ArrowLeft, CaretRight, ClockCounterClockwise, UserPlus } from '@phosphor-icons/react';
import { CompanionArchiveView } from './CompanionArchiveView';
import { companionArchive, type CompanionArchive } from '../../utils/companion/archive';
import { trackEvent } from '../../utils/analytics';
import type { CharacterGroup, CharacterProfile } from '../../types';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL, GROUP_FILTER_UNGROUPED } from '../character/CharacterGroupFilter';
import TokenImg from '../os/TokenImg';

interface Props {
  archive?: CompanionArchive;
  onHistoryChanged?(charId: string): void;
  characters: CharacterProfile[];
  groups: CharacterGroup[];
  onChoose(id: string): void;
  onBack(): void;
  onAdd?(): void;
}

export function CompanionPartnerPicker({ archive = companionArchive, onHistoryChanged, characters, groups, onChoose, onBack, onAdd }: Props) {
  const [group, setGroup] = useState(GROUP_FILTER_ALL);
  const [past, setPast] = useState(false);
  if (past) return <CompanionArchiveView characters={characters} store={archive} onHistoryChanged={onHistoryChanged} close={() => setPast(false)}/>;
  const activeGroup = group === GROUP_FILTER_UNGROUPED || groups.some(item => item.id === group) ? group : GROUP_FILTER_ALL;
  const visible = filterCharactersByGroup(characters, groups, activeGroup);
  return <section className="companion-app companion-picker" aria-labelledby="companion-choose-title">
    <header><button type="button" aria-label="返回桌面" onClick={onBack}><ArrowLeft size={22}/></button><span>同行</span>
      <button className="companion-archive-entry" onClick={() => { setPast(true); trackEvent('查看同行记录'); }}><ClockCounterClockwise size={18}/>同行记录</button>
    </header>
    <main>
      <h1 id="companion-choose-title">选择同行伙伴</h1>
      <CharacterGroupFilterBar characters={characters} groups={groups} value={activeGroup} onChange={setGroup}/>
      {visible.length > 0 ? <ul>{visible.map(char => <li key={char.id}>
        <button type="button" className="companion-partner" onClick={() => onChoose(char.id)}>
          <span className="companion-partner-avatar" aria-hidden="true">{char.avatar
            ? <TokenImg value={char.avatar} alt="" loading="lazy"/> : Array.from(char.name)[0]}</span>
          <span className="companion-partner-name">{char.name}</span>
          <CaretRight size={18} aria-hidden="true"/>
        </button>
      </li>)}</ul> : <div className="companion-picker-empty">
        <p>{characters.length ? '这个分组还没有角色' : '还没有可以同行的角色'}</p>
        {!characters.length && onAdd && <button type="button" onClick={onAdd}><UserPlus size={18}/>去神经链接添加角色</button>}
      </div>}
    </main>
  </section>;
}
