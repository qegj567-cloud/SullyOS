import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Live2DActionSettings from '../../components/call/Live2DActionSettings';
import { createBuiltinSullyLive2DConfig } from '../../utils/builtinSullyLive2D';
import { saveCompanionParameterAction } from '../../utils/companionWardrobe';
import type { APIConfig, CharacterProfile } from '../../types';
import type { Live2DAvatarConfig } from '../../utils/live2dModelStore';

function CalibrationFixture() {
  const [config, setConfig] = useState<Live2DAvatarConfig>(() => createBuiltinSullyLive2DConfig());
  const [open, setOpen] = useState(true);
  const apiConfig = { baseUrl: location.origin + '/fixture-api', apiKey: 'fixture', model: 'fixture' } as APIConfig;
  return <>
    {open ? <Live2DActionSettings config={config} apiConfig={apiConfig} characterId="fixture" characterName="Sully" accentColor="#846ab8"
      onClose={() => setOpen(false)} onSave={next => { setConfig(next); setOpen(false); }}
      onSaveAction={action => setConfig(previous => saveCompanionParameterAction(
        { videoAvatar: previous } as CharacterProfile, previous.assetId, action,
      ).videoAvatar as Live2DAvatarConfig)} /> :
      <button onClick={() => setOpen(true)}>重新打开编辑器</button>}
    <output hidden data-testid="saved-config">{JSON.stringify(config)}</output>
  </>;
}

createRoot(document.getElementById('root')!).render(<CalibrationFixture />);
