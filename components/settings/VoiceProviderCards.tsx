import React, { useId, useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import type { TtsProvider } from '../../types';
import { SECTION_HEADING_CLASS } from '../os/fieldStyles';
import ChoiceMark from './ChoiceMark';

const providers = [
  { id: 'fishaudio', name: '鱼声 Fish Audio' },
  { id: 'minimax', name: 'MiniMax' },
  { id: 'elevenlabs', name: 'ElevenLabs' },
] as const;

/** 角色语音引擎：一行一家，细线隔开；左边圆点选用，右边「配置」展开这一家的设置。 */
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
    <fieldset className="min-w-0">
      <legend className={`mb-1 ${SECTION_HEADING_CLASS}`}>角色语音引擎</legend>
      <div className="divide-y divide-slate-100">
        {providers.map(({ id, name }) => {
          const checked = selected === id;
          const open = expanded === id;
          const panelId = `${groupId}-${id}`;
          return (
            <div key={id} data-voice-provider={id}>
              <div className="flex items-center gap-2">
                <label className="relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input type="radio" name={groupId} value={id} checked={checked}
                    onChange={() => onSelect(id)} className="peer sr-only left-2.5 top-1/2" />
                  <ChoiceMark checked={checked} className="peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
                  <span className="text-sm font-semibold text-slate-800">{name}</span>
                </label>
                <button type="button" aria-label={`${open ? '收起' : '配置'} ${name}`} aria-expanded={open}
                  aria-controls={panelId} onClick={() => setExpanded(open ? null : id)}
                  className="flex min-h-11 shrink-0 items-center gap-1 pl-2 text-xs font-medium text-slate-600">
                  {open ? '收起' : '配置'}
                  <CaretDown aria-hidden="true" size={13} className={open ? 'rotate-180' : ''} />
                </button>
              </div>
              <div id={panelId} hidden={!open} className="space-y-3 pb-4 pl-[30px]">
                {open && panels[id]}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
