// Full Kanata + real providers, fresh browser storage; never part of the production entry.
import React from 'react';
import DevDebugPanel from '../../components/DevDebugPanel';
import { createRoot } from 'react-dom/client';
import { OSProvider } from '../../context/OSContext';
import { MusicProvider } from '../../context/MusicContext';
import VRWorldApp from '../../apps/VRWorldApp';
import { VRScheduler } from '../../utils/vrWorld/scheduler';
import { mutateFishingMarket, readFishingMarketView } from '../../utils/vrWorld/fishingMarket';
import { unlockFishingClimate } from '../../utils/vrWorld/fishingClimate';
import { initializeMarketStore } from '../../utils/vrWorld/marketStore';
import { patchSARClubState, readSARClubState, SAR_CLUB_UPDATE_VERSION } from '../../utils/vrWorld/sarClub';
(window as any).kanataQA = { scheduler: VRScheduler };
if (!localStorage.getItem('vr_sar_club_state_v1')) localStorage.setItem('vr_sar_club_state_v1',JSON.stringify({version:1,updateSeenVersion:1,npcPreference:new URLSearchParams(location.search).get('npcs')==='show'?'show':'hide',caianMet:false}));
localStorage.setItem('vr_help_seen','1');
async function mount() {
    const params = new URLSearchParams(location.search);
    // Only the update fixture starts with the previous release's acknowledgement.
    if (params.get('notice') !== 'renovation' && readSARClubState().updateSeenVersion < SAR_CLUB_UPDATE_VERSION) {
        patchSARClubState({ updateSeenVersion: SAR_CLUB_UPDATE_VERSION });
    }
    await initializeMarketStore();
    if (params.get('climate') !== 'intro' && params.get('npcs') === 'show' && !readFishingMarketView().fishingClimate) {
        // Other dialogue fixtures start as returning players, with no active weather override.
        await mutateFishingMarket(state => unlockFishingClimate(state, new Date(2000, 0, 1).getTime()));
    }
    const root = createRoot(document.getElementById('root')!);
    let visit = 0;
    const open = () => root.render(<OSProvider><MusicProvider><VRWorldApp key={++visit}/><DevDebugPanel/></MusicProvider></OSProvider>);
    (window as any).kanataQA.reopen = open;
    open();
}
void mount();
