import React from 'react';
import type { CharacterProfile, GroupProfile } from '../../types';
import TokenImg from '../os/TokenImg';

/** 群头像：设过就用设的，没设过拼前四位成员的头像。铺满外框，尺寸和圆角由外框定。 */
export default function GroupAvatar({ group, characters }: { group: GroupProfile; characters: CharacterProfile[] }) {
    if (group.avatar) return <TokenImg value={group.avatar} className="w-full h-full object-cover" />;
    return (
        <div className="grid grid-cols-2 gap-0.5 p-0.5 w-full h-full bg-slate-200">
            {group.members.slice(0, 4).map(memberId => (
                <TokenImg key={memberId} value={characters.find(c => c.id === memberId)?.avatar} className="w-full h-full object-cover rounded-sm bg-white" />
            ))}
        </div>
    );
}
