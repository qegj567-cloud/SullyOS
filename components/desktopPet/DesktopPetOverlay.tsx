import React,{lazy,Suspense} from 'react';
import {readActivePets,usePetReader} from '../../utils/desktopPet/petSubscription';

const Stage=lazy(()=>import('./DesktopPetStage'));
export default function DesktopPetOverlay(){
    const {state}=usePetReader(readActivePets);
    return state?<Suspense fallback={null}><Stage state={state}/></Suspense>:null;
}
