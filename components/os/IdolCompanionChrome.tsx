import React from 'react';
import {
  Broadcast,
  ChatCircleDots,
  HandTap,
  Heart,
  Sparkle,
  TShirt,
  VideoCamera,
} from '@phosphor-icons/react';
import { Icons } from '../../constants';
import TokenImg from './TokenImg';
import { AppID, type CharacterProfile, type ScheduleSlot } from '../../types';
import './IdolCompanionChrome.css';
import type { FrameShortcut } from './CompanionHome';

type IdolCompanionChromeProps = {
  shortcut: FrameShortcut;
  character: CharacterProfile;
  currentScheduleSlot: ScheduleSlot | null;
  dayProgress: number;
  hours: number;
  minutes: number;
  openApp: (id: AppID) => void;
  openCharacterSchedule: () => void;
  openWardrobe: () => void;
  openTouchSettings: () => void;
  openAllApps: () => void;
};

const IdolCompanionChrome: React.FC<IdolCompanionChromeProps> = ({
  shortcut,
  character,
  currentScheduleSlot,
  dayProgress,
  hours,
  minutes,
  openApp,
  openCharacterSchedule,
  openWardrobe,
  openTouchSettings,
  openAllApps,
}) => {
  const time = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const stageTools = [
    { id: 'touch', label: '互动', eyebrow: 'TOUCH', Icon: HandTap, action: openTouchSettings },
    { id: 'wardrobe', label: '换装', eyebrow: 'STYLE', Icon: TShirt, action: openWardrobe, testId: 'companion-idol-wardrobe-button' },
    { id: 'appearance', label: '舞美', eyebrow: 'SCENE', Icon: Sparkle, action: AppID.Appearance },
  ];
  const dock = [
    { id: AppID.Chat, label: '对话', Icon: ChatCircleDots },
    { id: AppID.Call, label: '通话', Icon: VideoCamera },
    { id: 'live' as const, label: '舞台', Icon: Broadcast, primary: true },
    { id: AppID.SpecialMoments, label: '时光', Icon: Heart },
    { id: AppID.Music, label: '音乐', Icon: Icons.Music },
  ];

  return (
    <div className="companion-idol-chrome pointer-events-none absolute inset-0 z-30" data-testid="companion-idol-chrome">
      <header className="idol-live-header pointer-events-auto">
        <button type="button" className="idol-live-identity" onClick={() => openApp(AppID.Character)}>
          <span className="idol-live-avatar"><TokenImg value={character.avatar} alt="" /></span>
          <span className="idol-live-copy"><small>NOW ON STAGE</small><strong>{character.name}</strong></span>
        </button>
        <div className="idol-live-status" aria-label="正在直播">
          <i aria-hidden /><strong>LIVE</strong><span>{time}</span>
        </div>
      </header>

      <div className="idol-stage-title" aria-hidden>
        <span>PRIVATE LIVE SESSION</span>
        <strong>{character.name}</strong>
        <small>STAGE · 08</small>
      </div>

      <aside className="idol-stage-tools pointer-events-auto" aria-label="直播舞台工具">
        {stageTools.map(({ id, label, eyebrow, Icon, action, testId }, index) => {
          const item = shortcut('rail', action, label, <Icon weight="bold" />, eyebrow);
          return <button key={id} {...item.props} data-testid={testId} data-companion-wardrobe-trigger={id === 'wardrobe' ? 'true' : undefined}>
            <span>0{index + 1}</span>{item.icon}
            <small>{item.detail}</small><strong>{item.label}</strong>
          </button>;
        })}
      </aside>

      <button type="button" className="idol-live-route pointer-events-auto" onClick={openCharacterSchedule}>
        <span><i aria-hidden /> CURRENT SET</span>
        <strong>{currentScheduleSlot?.activity || '自由互动时间'}</strong>
        <small>{currentScheduleSlot ? `${currentScheduleSlot.startTime}${currentScheduleSlot.location ? ` · ${currentScheduleSlot.location}` : ''}` : '打开今天的舞台行程'}</small>
        <em>{dayProgress}%</em>
      </button>

      <div className="idol-live-caption" aria-hidden><span>YOUR FRONT ROW</span><i /><small>映像与心跳同频</small></div>

      <nav data-pet-ledge="" className="idol-live-dock pointer-events-auto" aria-label="偶像直播导航">
        {dock.map(({ id, label, Icon, primary }) => {
          const item = shortcut('dock', id === 'live' ? openAllApps : id, label, <Icon weight={primary ? 'fill' : 'regular'} />);
          return <button key={id} {...item.props} className={primary ? 'is-live' : ''} aria-label={primary ? '打开全部功能' : item.label}>
            <span>{item.icon}</span><small>{item.label}</small>
          </button>;
        })}
      </nav>
    </div>
  );
};

export default IdolCompanionChrome;
