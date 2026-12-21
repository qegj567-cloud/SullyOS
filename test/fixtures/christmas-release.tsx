import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChristmasUpdatePopup } from '../../components/os/ChristmasUpdatePopup';

function Preview() {
    const [view, setView] = useState<'open' | 'closed' | 'sar'>('open');
    if (view === 'open') return <ChristmasUpdatePopup preview onDone={() => setView('closed')} onVisit={() => setView('sar')} />;
    return <main>
        <p>{view === 'sar' ? '正式版会打开「彼方 → SAR」。' : '公告已关闭。'}</p>
        <button type="button" onClick={() => setView('open')}>再看一次</button>
    </main>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
