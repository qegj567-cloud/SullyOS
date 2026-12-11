import React from 'react';

export function MessageReplyQuote({ name, text }: { name: string; text: string }) {
    return (
        <div className="sully-chat-reply relative z-10 mb-1 text-[10px] bg-black/5 p-1.5 rounded-md border-l-2 border-current opacity-60 flex flex-col gap-0.5 max-w-full overflow-hidden">
            <span className="sully-chat-reply-name font-bold opacity-90 truncate">{name}</span>
            <span className="sully-chat-reply-text truncate italic">"{text}"</span>
        </div>
    );
}
