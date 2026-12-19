import React, { useId, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import type { TtsProvider } from '../../types';

const providers = [
  { id: 'fishaudio', name: '鱼声 Fish Audio' },
  { id: 'minimax', name: 'MiniMax' },
  { id: 'elevenlabs', name: 'ElevenLabs' },
] as const;

export default function VoiceProviderCards({ selected, onSelect, panels, requested }: {
  requested?: {provider?: TtsProvider};
  selected: TtsProvider;
  onSelect: (provider: TtsProvider) => void;
  panels: Record<TtsProvider, React.ReactNode>;
}) {
  const groupId = useId();
  const [expanded, setExpanded] = useState<TtsProvider | null>(null);

  React.useEffect(() => { if (requested?.provider) setExpanded(requested.provider); }, [requested]);

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-700">角色语音引擎</legend>
      {providers.map(({ id, name }) => {
        const checked = selected === id;
        const open = expanded === id;
        const panelId = `${groupId}-${id}`;
        return (
          <div key={id} data-voice-provider={id} className={`rounded-2xl border bg-white ${checked ? 'border-primary/60' : 'border-slate-200'}`}>
            <div className="flex items-center gap-2 px-3 py-1">
              <label className="relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                <input type="radio" name={groupId} value={id} checked={checked}
                  onChange={() => onSelect(id)} className="peer sr-only left-2.5 top-1/2" />
                <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 ${checked ? 'border-primary-fill bg-primary-fill text-on-primary' : 'border-slate-300'}`}>
                  {checked && <Check size={13} weight="bold" />}
                </span>
                <span className="text-sm font-semibold text-slate-800">{name}</span>
              </label>
              <button type="button" aria-label={`${open ? '收起' : '配置'} ${name}`} aria-expanded={open}
                aria-controls={panelId} onClick={() => setExpanded(open ? null : id)}
                className="flex min-h-11 shrink-0 items-center gap-1 px-2 text-xs font-medium text-slate-600">
                {open ? '收起' : '配置'}
                <CaretDown aria-hidden="true" size={13} className={open ? 'rotate-180' : ''} />
              </button>
            </div>
            <div id={panelId} hidden={!open} className="space-y-3 border-t border-slate-100 p-3">
              {open && panels[id]}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
