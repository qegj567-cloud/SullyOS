import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DesktopPetUpdatePopup } from '../../components/os/DesktopPetUpdatePopup';

function Preview() {
    const [open, setOpen] = useState(true);
    return open ? <DesktopPetUpdatePopup preview onDone={() => setOpen(false)} onVisit={() => setOpen(false)} />
        : <button onClick={() => setOpen(true)}>再看一次</button>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
