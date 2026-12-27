import React from 'react';
import { BookOpen, CaretDoubleRight, Feather, HeartStraight, PaperPlaneTilt, SpinnerGap, Stop } from '@phosphor-icons/react';

interface StoryComposerProps {
    game: boolean;
    speaker: string;
    value: string;
    emptyAction?: 'continue' | 'retry' | 'opening';
    busy?: boolean;
    sending?: boolean;
    canStart: boolean;
    onChange: (text: string) => void;
    onSubmit: (continueTurn: boolean) => void;
    onStop?: () => void;
    onPreset: () => void;
    note?: { open: boolean; count: number; toggle: () => void };
}

const actions = {
    continue: { text: '继续', label: '继续当前剧情', title: '继续当前剧情' },
    send: { text: '发送', label: '发送', title: '推进' },
    retry: { text: '重试', label: '继续上次中断', title: '继续上次中断' },
    opening: { text: '开场', label: '让故事先开场', title: '让故事先开场' },
    stop: { text: '停止', label: '停止生成', title: '停止生成' },
};

export function StoryComposer({
    game, speaker, value, emptyAction = 'continue', busy, sending, canStart,
    onChange, onSubmit, onStop, onPreset, note,
}: StoryComposerProps) {
    const action = onStop ? 'stop' : value.trim() ? 'send' : emptyAction;
    const { text, title, label } = actions[action];
    const submit = () => {
        if (!busy && canStart && !onStop) onSubmit(action === 'continue');
    };
    const field = <textarea className={game ? 'meeting-story-input'
        : 'meeting-story-input min-w-0 min-h-12 max-h-36 flex-1 px-2 py-2 bg-transparent text-sm leading-6 resize-none outline-none disabled:opacity-50'}
        aria-label="剧情输入" placeholder={emptyAction === 'retry' ? '留空重试，或写下新的内容…'
            : emptyAction === 'opening' ? '写下开场，或留空让故事开始…' : '写下动作或对白…'}
        value={value} rows={2} disabled={busy} aria-keyshortcuts="Control+Enter Meta+Enter"
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            if (!event.repeat) submit();
        }} />;
    const button = <button type="button" title={title} aria-label={label} data-action={action}
        onClick={onStop ?? submit} disabled={!onStop && (!canStart || busy)}
        className={game ? 'story-send-button'
            : 'story-send-button self-end w-11 h-11 shrink-0 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center gap-1 active:scale-95 disabled:opacity-30'}>
        {game && text}
        {onStop ? game ? <Stop aria-hidden size={15} weight="fill" /> :
            <><span className="w-3 h-3 rounded-sm bg-current" aria-hidden="true" /><span className="text-[10px] leading-none">停止</span></>
            : sending ? <SpinnerGap aria-hidden size={18} className="animate-spin" />
            : action === 'send' ? <PaperPlaneTilt aria-hidden size={17} weight="fill" />
            : game ? <CaretDoubleRight aria-hidden size={16} weight="bold" /> : <span className="text-xs">{text}</span>}
    </button>;
    if (!game) return <div className="meeting-story-composer flex items-end gap-2 p-2 short:min-w-0 short:flex-1 short:p-1 short-kb:[.meeting-story-note:focus-within~&]:hidden rounded-2xl bg-white border border-slate-200 shadow-sm">
        {/* Preserve the input and send button positions used by older child selectors. */}
        <span hidden aria-hidden="true" />
        {field}
        {button}
    </div>;

    return <div className="meeting-story-composer story-composer short-kb:[.meeting-story-note:focus-within~&]:hidden">
        <div className="story-speaker" title={speaker}>
            <Feather aria-hidden size={16} weight="duotone" /><span>{speaker || '你'}</span>
        </div>
        {field}
        <div className="story-compose-actions">
            {note && <button type="button" aria-label={note.count ? '关系备注，已填 ' + note.count + ' 位' : '关系备注'}
                title="本轮关系备注" aria-expanded={note.open} onClick={note.toggle} className="story-note-toggle">
                <HeartStraight aria-hidden size={19} weight={note.count ? 'fill' : 'regular'} />
                <span>关系</span>
                {note.count > 0 && <b>{note.count}</b>}
            </button>}
            <button type="button" onClick={onPreset} title="本剧情快速预设" aria-label="本剧情快速预设" className="story-preset">
                <BookOpen aria-hidden size={19} weight="duotone" /><span>预设</span>
            </button>
            {button}
        </div>
    </div>;
}
