// Isolated wardrobe preview at the original chibi scale, no player storage.
import React from 'react';
import { createRoot } from 'react-dom/client';
import aiven from '../../assets/sar/aiven-chibi.png';
import caian from '../../assets/sar/caian-chibi.png';
import { CHRISTMAS_COSTUMES } from '../../utils/vrWorld/kanataChristmas';
import { ChristmasOutfit } from '../../apps/vrWorld/KanataOutfits';

createRoot(document.getElementById('root')!).render(<>
    <header><h1>彼方 · 圣诞试衣间</h1><small>SAR　 /　 12.20 — 12.25</small></header>
    <section>{CHRISTMAS_COSTUMES.map(costume => <figure key={costume.id}>
        {[aiven, caian].map(src => <span className="kanata-holiday-chibi" key={src} style={{ width: 194 }}>
            <img src={src} alt="" style={{ clipPath: costume.clip }}/>
            <ChristmasOutfit costume={costume}/>
        </span>)}
        <figcaption>{costume.name}</figcaption>
    </figure>)}</section>
</>);
