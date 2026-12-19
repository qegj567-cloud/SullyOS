import React,{lazy,Suspense} from 'react';
import {useOS} from '../../context/OSContext';
import {readActivePets,usePetReader} from '../../utils/desktopPet/petSubscription';
import {syncReleasedAndroidPets,watchAndroidPet} from '../../utils/desktopPet/androidPet';
import {isSelfPet} from '../../utils/desktopPet/self';

const Stage=lazy(()=>import('./DesktopPetStage'));
export default function DesktopPetOverlay(){
    const {characters,errorDialog,sysOperation}=useOS();
    const {state}=usePetReader(readActivePets);
    React.useEffect(watchAndroidPet,[]);
    // Dialogs temporarily cover the stage. Keep the native session and recall checks alive
    // even while the stage is unmounted. A deleted character can still have a roster slot.
    React.useEffect(()=>{
        const ids=state?.active.filter(id=>isSelfPet(id)||characters.some(c=>c.id===id))??[];
        syncReleasedAndroidPets(ids,state??undefined);
    },[characters,state]);
    if (!state || errorDialog || sysOperation.status!=='idle') return null;
    return <Suspense fallback={null}><Stage state={state}/></Suspense>;
}
