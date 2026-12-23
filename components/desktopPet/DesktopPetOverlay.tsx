import {useOSStatus} from '../../context/osStatus';
import React,{lazy,Suspense} from 'react';
import {useOS} from '../../context/OSContext';
import {readActivePets,usePetReader} from '../../utils/desktopPet/petSubscription';
import {syncReleasedAndroidPets,watchAndroidPet} from '../../utils/desktopPet/androidPet';
import {AppID} from '../../types';
import {useDisabledApps} from '../../utils/disabledApps';
import {isSelfPet} from '../../utils/desktopPet/self';

const Stage=lazy(()=>import('./DesktopPetStage'));
export default function DesktopPetOverlay(){
    const {characters}=useOS();
    const blocked=useOSStatus(s=>!!s.errorDialog || s.sysOperation.status!=='idle');
    const saved=usePetReader(readActivePets).state;
    // 停用时当作没有桌宠，不改用户自己的出勤设置。本层仍挂着，由下面的同步收回安卓悬浮窗。
    const state=useDisabledApps().has(AppID.DesktopPet)?null:saved;
    React.useEffect(watchAndroidPet,[]);
    // Dialogs temporarily cover the stage. Keep the native session and recall checks alive
    // even while the stage is unmounted. A deleted character can still have a roster slot.
    React.useEffect(()=>{
        const ids=state?.active.filter(id=>isSelfPet(id)||characters.some(c=>c.id===id))??[];
        syncReleasedAndroidPets(ids,state??undefined);
    },[characters,state]);
    if (!state || blocked) return null;
    return <Suspense fallback={null}><Stage state={state}/></Suspense>;
}
