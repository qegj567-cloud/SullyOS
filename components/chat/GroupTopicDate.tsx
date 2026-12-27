import React, { useEffect, useState } from 'react';
import type { GroupTopicBox } from '../../types';
import { DB } from '../../utils/db';
import { groupTopicDateRange } from '../../utils/groupChat/topicBoxes';

/** Older archives reference the first and last original message but store no dates. */
export default function GroupTopicDate({ box }: { box: Partial<GroupTopicBox> }) {
    const { groupId, sourceStartMessageId: start, sourceEndMessageId: end, sourceDateRange } = box;
    const [legacy, setLegacy] = useState<{ groupId: string; start: number; end: number; range?: string }>();
    useEffect(() => {
        if (sourceDateRange || !groupId || start == null || end == null) return;
        let active = true;
        const ids = start === end ? [start] : [start, end];
        void Promise.all(ids.map(id => DB.getMessageById(id))).then(messages => {
            if (!active || !messages.every(m => m !== null && m.groupId === groupId)) return;
            setLegacy({ groupId, start, end, range: groupTopicDateRange(messages.map(m => m!.timestamp)) });
        }).catch(() => {});
        return () => { active = false; };
    }, [groupId, start, end, sourceDateRange]);
    const matchesBox = legacy && legacy.groupId === groupId && legacy.start === start && legacy.end === end;
    const range = sourceDateRange || (matchesBox ? legacy.range : undefined);
    return range ? <div className="text-[10px] text-slate-500 sully-chat-card-time">聊天日期 · {range}</div> : null;
}
