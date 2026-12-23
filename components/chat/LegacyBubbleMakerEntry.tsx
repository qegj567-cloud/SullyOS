import React, {useState} from 'react';
import {useOS} from '../../context/OSContext';
import {AppID} from '../../types';
import BeautyShareChannel from '../appearance/BeautyShareChannel';
import {ElementPickOrigin,usePickReopen} from '../../utils/elementPickSession';

/** Compatibility for old shortcuts/backups. No separate workshop app or storage. */
export default function LegacyBubbleMakerEntry() {
  const os = useOS();
  const [,setBusy] = useState(false);
  const character = os.characters.find(item=>item.id===os.activeCharacterId)||os.characters[0];
  const pickRound = usePickReopen(AppID.ThemeMaker,origin=>origin.characterId===character?.id,()=>{});
  if (!character) return <div className="p-6"><p>气泡制作已移至聊天装扮，请先创建聊天角色。</p><button onClick={()=>os.openApp(AppID.Character)}>创建角色</button><button onClick={os.closeApp}>返回桌面</button></div>;
  // The app shell clips overflow; the wardrobe pages need their own scroller here.
  return <ElementPickOrigin.Provider key={`pick:${pickRound}`} value={{appId:AppID.ThemeMaker,characterId:character.id,close:os.closeApp,onError:message=>os.addToast(message,'error')}}>
  <div className="h-full overflow-y-auto overscroll-contain bg-[#f5f5f5]">
    <BeautyShareChannel targetCharacterId={character.id} initialMaker="bubbles"
      presets={os.appearancePresets} onImport={os.importAppearancePreset} onExport={os.exportAppearancePreset}
      onBusyChange={setBusy} onBack={os.closeApp}/>
  </div>
  </ElementPickOrigin.Provider>;
}
