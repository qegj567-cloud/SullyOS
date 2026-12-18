import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import ChatInputArea from '../../components/chat/ChatInputArea';
import type { APIConfig } from '../../types';
import BlobRefStyle from '../../components/chat/BlobRefStyle';
import '../../components/chat/chatPreview.generated.css';

const noop = () => {};
function Fixture() {
    const [input, setInput] = useState('');
    const [panel, setPanel] = useState<'none' | 'voice' | 'actions' | 'emojis' | 'chars'>('none');
    const [voice, setVoice] = useState(true);
    const [menuOnly, setMenuOnly] = useState(false);
    const [css, setCss] = useState('');
    const [sent, setSent] = useState(0);
    Object.assign(window, { voiceBeautyQA: { setVoice, setMenuOnly, setCss, setPanel, panel, sent } });
    return <div className="sully-chat-root" style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
        {voice ? <BlobRefStyle css={css} hasInlineVoice={!menuOnly}/> : <style>{css}</style>}
        <div style={{ flex: 1 }} />
        <ChatInputArea input={input} setInput={setInput} isTyping={false} selectionMode={false}
            showPanel={panel} setShowPanel={setPanel} onToggleVoice={voice ? () => setPanel('voice') : undefined}
            voiceInMenuOnly={menuOnly} voiceConfig={{} as APIConfig} onSendVoice={async () => { setPanel('none'); }}
            onSend={() => setSent(v => v + 1)} onDeleteSelected={noop} selectedCount={0} emojis={[]} onPanelAction={noop}
            onImageSelect={noop} isSummarizing={false} onReroll={noop} canReroll={false}/>
    </div>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
