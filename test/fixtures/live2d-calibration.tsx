import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Live2DActionSettings from '../../components/call/Live2DActionSettings';
import { createBuiltinSullyLive2DConfig } from '../../utils/builtinSullyLive2D';
import { saveCompanionCustomAction } from '../../utils/companionWardrobe';
import type { APIConfig, CharacterProfile } from '../../types';
import type { Live2DAvatarConfig } from '../../utils/live2dModelStore';
import { DB } from '../../utils/db';

const persist = new URLSearchParams(location.search).has('persist');
const fixtureId = 'live2d-editor-fixture';

function CalibrationFixture() {
  const [config, setConfig] = useState<Live2DAvatarConfig>(() => createBuiltinSullyLive2DConfig());
  const [open, setOpen] = useState(true);
  const [ready, setReady] = useState(!persist);
  useEffect(() => {
    if (!persist) return;
    void (async () => {
      const existing = await DB.getCharacter(fixtureId);
      if (existing?.videoAvatar?.format === 'live2d') setConfig(existing.videoAvatar);
      else await DB.saveCharacter({ id: fixtureId, name: 'Sully', videoAvatar: createBuiltinSullyLive2DConfig() } as CharacterProfile);
      setReady(true);
    })();
  }, []);
  if (!ready) return null;
  const apiConfig = { baseUrl: location.origin + '/fixture-api', apiKey: 'fixture', model: 'fixture' } as APIConfig;
  return <>
    {open ? <Live2DActionSettings config={config} apiConfig={apiConfig} characterId="fixture" characterName="Sully" accentColor="#846ab8"
      onClose={() => setOpen(false)} onSave={async next => {
        if (persist) await DB.saveCharacter({ ...(await DB.getCharacter(fixtureId))!, videoAvatar: next });
        setConfig(next); setOpen(false);
      }}
      onSaveAction={async action => {
        if (persist) await DB.saveLive2DAction(fixtureId, config.assetId, action);
        setConfig(previous => saveCompanionCustomAction(
        { videoAvatar: previous } as CharacterProfile, previous.assetId, action,
        ).videoAvatar as Live2DAvatarConfig);
      }} /> :
      <button onClick={() => setOpen(true)}>重新打开编辑器</button>}
    <output hidden data-testid="saved-config">{JSON.stringify(config)}</output>
  </>;
}

createRoot(document.getElementById('root')!).render(<CalibrationFixture />);
