import React, { useEffect, useState } from 'react';
import type { CharacterGroup, CharacterProfile } from '../../types';
import Modal from '../os/Modal';
import SearchField from '../os/SearchField';
import { FIELD_CLASS } from '../os/fieldStyles';
import TokenImg from '../os/TokenImg';
import { characterRemark } from '../../utils/characterRemark';
import { matchesSearch } from '../../utils/textSearch';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../character/CharacterGroupFilter';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    /** 可转发给的角色（私聊排除当前角色，群聊是全部角色）。 */
    candidates: CharacterProfile[];
    characterGroups: CharacterGroup[];
    selectedCount: number;
    onPick: (charId: string) => void;
}

/** 私聊和群聊共用的「转发聊天记录」选角色弹窗。 */
export default function ForwardTargetModal({ isOpen, onClose, candidates, characterGroups, selectedCount, onPick }: Props) {
    const [groupId, setGroupId] = useState(GROUP_FILTER_ALL);
    const [query, setQuery] = useState('');
    useEffect(() => { if (!isOpen) setQuery(''); }, [isOpen]);
    const forwardChars = filterCharactersByGroup(candidates, characterGroups, groupId)
        .filter(c => matchesSearch(`${c.name} ${characterRemark(c.description)}`, query));
    return (
        <Modal chatDialog="forward" isOpen={isOpen} title="转发聊天记录" onClose={onClose}>
            <div className="space-y-2 max-h-64 overflow-y-auto">
                <p className="text-xs text-slate-500 mb-3 sully-chat-dialog-note">选择要转发给的角色 (已选 {selectedCount} 条消息)</p>
                {(candidates.length > 10 || query) && <SearchField inputClassName={`${FIELD_CLASS} sully-chat-dialog-input`} value={query} onChange={setQuery} aria-label="搜索会话" placeholder="搜索会话" />}
                <CharacterGroupFilterBar characters={candidates} groups={characterGroups} value={groupId} onChange={setGroupId} className="mb-2 -mx-1 px-1" />
                {forwardChars.map(c => (
                    <button
                        key={c.id}
                        onClick={() => onPick(c.id)}
                        className="w-full flex items-center gap-3 p-3 rounded-2xl bg-slate-50 hover:bg-slate-100 active:scale-[0.98] transition-all border border-slate-100 sully-chat-dialog-item"
                    >
                        <TokenImg value={c.avatar} className="w-10 h-10 rounded-xl object-cover sully-chat-dialog-avatar" />
                        <div className="flex-1 text-left">
                            <div className="font-bold text-sm text-slate-700 sully-chat-dialog-item-title">{c.name}</div>
                            <div className="text-[11px] text-slate-500 truncate sully-chat-dialog-item-desc">{c.description}</div>
                        </div>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-300 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                    </button>
                ))}
                {forwardChars.length === 0 && (
                    <div className="text-center text-xs text-slate-500 py-8 sully-chat-dialog-note">
                        {candidates.length === 0 ? '暂无其他可转发的角色' : query.trim() ? '未找到匹配的会话' : '该分组下暂无角色'}
                        {query.trim() && groupId !== GROUP_FILTER_ALL && <button type="button" onClick={() => setGroupId(GROUP_FILTER_ALL)} className="block mx-auto mt-2 px-3 py-2 font-medium text-primary-text sully-chat-dialog-action">显示全部</button>}
                    </div>
                )}
            </div>
        </Modal>
    );
}
