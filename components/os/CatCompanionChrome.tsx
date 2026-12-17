import React from 'react';
import { Cat, HandTap, PawPrint, TShirt } from '@phosphor-icons/react';
import { Icons } from '../../constants';
import { AppID, type CharacterProfile, type ScheduleSlot } from '../../types';
import './CatCompanionChrome.css';
import type { FrameShortcut } from './CompanionHome';

type CatCompanionChromeProps = {
  shortcut: FrameShortcut;
  character: CharacterProfile;
  currentScheduleSlot: ScheduleSlot | null;
  dayProgress: number;
  openApp: (id: AppID) => void;
  openCharacterSchedule: () => void;
  openWardrobe: () => void;
  openTouchSettings: () => void;
  openAllApps: () => void;
  onHome: () => void;
};

const CatCompanionChrome: React.FC<CatCompanionChromeProps> = ({
  shortcut,
  character,
  currentScheduleSlot,
  dayProgress,
  openApp,
  openCharacterSchedule,
  openWardrobe,
  openTouchSettings,
  openAllApps,
  onHome,
}) => {
  const appearance = shortcut('rail', AppID.Appearance, '外观', <Icons.Appearance />);
  const quickActions = [
    { id: AppID.Date, label: '见面', Icon: Icons.Date },
    { id: 'wardrobe' as const, label: '衣橱', Icon: TShirt, action: openWardrobe },
    { id: AppID.Call, label: '通话', Icon: Icons.Call },
  ];
  const dockActions = [
    { key: 'home' as const, label: '归巢', Icon: Icons.Room },
    { key: AppID.Chat, label: '对话', Icon: Icons.Chat },
    { key: AppID.SpecialMoments, label: '时光', Icon: Icons.SpecialMoments },
    { key: AppID.Settings, label: '设置', Icon: Icons.Settings },
  ].map(({ key, label, Icon }) => {
    const item = shortcut('dock', key === 'home' ? onHome : key, label, <Icon />);
    return <button key={key} {...item.props}>{item.icon}<span className="max-w-full truncate">{item.label}</span></button>;
  });

  return (
    <div className="companion-cat-chrome pointer-events-none absolute inset-0 z-30" data-testid="companion-cat-chrome">
      <header className="cat-night-header pointer-events-auto">
        <button type="button" className="cat-identity" onClick={() => openApp(AppID.Character)}>
          <span className="cat-identity-mark" aria-hidden><Cat weight="fill" /></span>
          <span className="cat-identity-copy"><small>NIGHT COMPANION</small><strong>{character.name}</strong></span>
        </button>
        <div className="cat-event-flow" aria-label={`今天事件已流逝 ${dayProgress}%`}>
          <span><b>今天的事件</b><em>{dayProgress}%</em></span>
          <i aria-hidden><b style={{ width: `${dayProgress}%` }} /></i>
        </div>
      </header>

      <div className="cat-ear-tools pointer-events-auto" aria-label="舞台工具">
        <button {...appearance.props}>{appearance.icon}<span className="truncate">{appearance.label}</span></button>
        <button type="button" onClick={openTouchSettings}><HandTap weight="bold" /><span>触摸</span></button>
      </div>

      <aside className="cat-paw-rail pointer-events-auto" aria-label="夜巡快捷入口">
        {quickActions.map(({ id, label, Icon, action }, index) => {
          const item = shortcut('rail', id === 'wardrobe' ? action : id, label, <Icon />);
          return <button key={id} {...item.props} data-companion-wardrobe-trigger={id === 'wardrobe' ? 'true' : undefined}>
            <span className="cat-paw-number">0{index + 1}</span>
            {item.icon}
            <strong>{item.label}</strong>
          </button>;
        })}
      </aside>

      <button type="button" className="cat-current-route pointer-events-auto" onClick={openCharacterSchedule} data-testid="companion-cat-current-trip">
        <span className="cat-route-paw" aria-hidden><PawPrint weight="fill" /></span>
        <span className="cat-route-copy">
          <small>CURRENT ROUTE · 当前行程</small>
          <strong>{currentScheduleSlot?.activity || '尚未安排行程'}</strong>
          <em>{currentScheduleSlot ? `${currentScheduleSlot.startTime}${currentScheduleSlot.location ? ` · ${currentScheduleSlot.location}` : ''}` : '查看今天的事件流'}</em>
        </span>
        <span className="cat-route-arrow" aria-hidden>›</span>
      </button>

      <nav data-pet-ledge="" className="cat-paw-dock pointer-events-auto" aria-label="夜巡小猫导航">
        <div className="cat-dock-side cat-dock-side--left">
          {dockActions.slice(0, 2)}
        </div>
        <button type="button" className="cat-menu-paw" onClick={openAllApps} aria-label="打开全部功能">
          <span aria-hidden><PawPrint weight="fill" /></span>
          <strong>全部</strong>
        </button>
        <div className="cat-dock-side cat-dock-side--right">
          {dockActions.slice(2)}
        </div>
      </nav>
    </div>
  );
};

export default CatCompanionChrome;
