import React from 'react';

/** Keep the signature and the next date within reach, including for multiline replies. */
export default function ContractNote({ text }: { text: string }) {
    const excerpt = Array.from(text.split(/\r?\n/).slice(0, 2).join('\n')).slice(0, 64).join('').trimEnd();
    if (excerpt === text) return <blockquote>{text}</blockquote>;
    return <details className="tc-long-note">
        <summary><span className="tc-excerpt">{excerpt}…</span>
            <span className="tc-read-note">读完整留言</span><span className="tc-fold-note">收起留言</span>
        </summary>
        <blockquote>{text}</blockquote>
    </details>;
}
