import React from 'react';
import BibiIcon from './components/os/BibiIcon';
import SpaceManagerIcon from './components/os/SpaceManagerIcon';
import { AppConfig, AppID } from './types';
import { packageHas, type PackageFeature } from './utils/iosPackage';
import {
  PawPrint,
  UserCircle,
  IdentificationCard,
  ChatTeardrop,
  UsersThree,
  GearSix,
  Images,
  PaintBrush,
  Palette,
  Heart,
  BookOpenText,
  SealCheck,
  House,
  DeviceMobileCamera,
  Fire,
  Books,
  Question,
  GameController,
  Globe,
  PenNib,
  PiggyBank,
  Compass,
  Camera,
  Sparkle,
  GlobeSimple,
  MusicNotes,
  PhoneCall,
  Crosshair,
  Smiley,
  Brain,
  Notebook,
  Plugs,
  Newspaper,
  Planet,
  Wrench,
  HouseLine,
  SquaresFour,
  Leaf,
  Storefront,
} from '@phosphor-icons/react';

// SVG 图标库 - Phosphor Icons
export const Icons: Record<string, React.FC<{ className?: string }>> = {
  Character: ({ className }) => <UserCircle className={className} weight="regular" />,
  User: ({ className }) => <IdentificationCard className={className} weight="regular" />,
  Chat: ({ className }) => <ChatTeardrop className={className} weight="regular" />,
  GroupChat: ({ className }) => <UsersThree className={className} weight="regular" />,
  Settings: ({ className }) => <GearSix className={className} weight="regular" />,
  Gallery: ({ className }) => <Images className={className} weight="regular" />,
  SpaceManager: SpaceManagerIcon,
  ThemeMaker: ({ className }) => <PaintBrush className={className} weight="regular" />,
  Appearance: ({ className }) => <Palette className={className} weight="regular" />,
  Date: ({ className }) => <Heart className={className} weight="regular" />,
  Journal: ({ className }) => <BookOpenText className={className} weight="regular" />,
  Schedule: ({ className }) => <SealCheck className={className} weight="regular" />,
  Room: ({ className }) => <House className={className} weight="regular" />,
  CheckPhone: ({ className }) => <DeviceMobileCamera className={className} weight="regular" />,
  DesktopPet: ({ className }) => <PawPrint className={className} weight="regular" />,
  FriendFeed: ({ className }) => <BibiIcon variant="line" className={className} />,
  Social: ({ className }) => <Fire className={className} weight="regular" />,
  Study: ({ className }) => <Books className={className} weight="regular" />,
  FAQ: ({ className }) => <Question className={className} weight="regular" />,
  Game: ({ className }) => <GameController className={className} weight="regular" />,
  Worldbook: ({ className }) => <Globe className={className} weight="regular" />,
  Novel: ({ className }) => <PenNib className={className} weight="regular" />,
  Bank: ({ className }) => <PiggyBank className={className} weight="regular" />,
  XhsFreeRoam: ({ className }) => <Compass className={className} weight="regular" />,
  XhsStock: ({ className }) => <Camera className={className} weight="regular" />,
  SpecialMoments: ({ className }) => <Sparkle className={className} weight="regular" />,
  Browser: ({ className }) => <GlobeSimple className={className} weight="regular" />,
  Songwriting: ({ className }) => <MusicNotes className={className} weight="regular" />,
  Music: ({ className }) => <MusicNotes className={className} weight="regular" />,
  Call: ({ className }) => <PhoneCall className={className} weight="regular" />,
  Companion: ({ className }) => <Compass className={className} weight="regular" />,
  Guidebook: ({ className }) => <Crosshair className={className} weight="regular" />,
  LifeSim: ({ className }) => <Smiley className={className} weight="regular" />,
  MemoryPalace: ({ className }) => <Brain className={className} weight="regular" />,
  Handbook: ({ className }) => <Notebook className={className} weight="regular" />,
  QQBridge: ({ className }) => <Plugs className={className} weight="regular" />,
  HotNews: ({ className }) => <Newspaper className={className} weight="regular" />,
  VRWorld: ({ className }) => <Planet className={className} weight="regular" />,
  CharCreatorDev: ({ className }) => <Wrench className={className} weight="regular" />,
  WorldHome: ({ className }) => <HouseLine className={className} weight="regular" />,
  AppManager: ({ className }) => <SquaresFour className={className} weight="regular" />,
  AppMarket: ({ className }) => <Storefront className={className} weight="regular" />,
  LifeRecord: ({ className }) => <Leaf className={className} weight="regular" />,
};

/**
 * 只有部分构建带的 App 和它所属的功能，新增这类 App 只登记在这里：桌面清单、能不能打开、
 * 分享来的模板组件怎么处理、世界书场景（utils/worldbookSceneEditing.ts）都由它推出（docs/ios-package.md）。
 */
const APP_FEATURES: Partial<Record<AppID, PackageFeature>> = {
  [AppID.XhsFreeRoam]: 'xiaohongshu',
  [AppID.XhsStock]: 'xiaohongshu',
  [AppID.AppMarket]: 'customApps',
  [AppID.CustomApp]: 'customApps',
};

/** 这份构建能不能进这个 App。不带的 App 不只是桌面上没图标：快捷导航、旧数据或别处直接打开也不进去，OSContext 的 openApp 用它拦。 */
export const isAppInPackage = (appId: AppID): boolean => {
  const feature = APP_FEATURES[appId];
  return !feature || packageHas(feature);
};

/** 所有构建的内置 App。 */
const ALL_APPS: AppConfig[] = [
  { id: AppID.Character, name: '神经链接', icon: 'Character', color: 'indigo' },
  { id: AppID.MemoryPalace, name: '记忆宫殿', icon: 'MemoryPalace', color: 'violet' },
  { id: AppID.Chat, name: 'Message', icon: 'Chat', color: 'green' },
  { id: AppID.Call, name: '电话', icon: 'Call', color: 'emerald' },
  { id: AppID.Companion, name: '同行', icon: 'Companion', color: 'emerald' },
  { id: AppID.GroupChat, name: '群聊', icon: 'GroupChat', color: 'violet' },
  { id: AppID.Room, name: '小小窝', icon: 'Room', color: 'rose' },
  // 家园不再做独立桌面图标，改从「小小窝 · 像素家园」里进入（openApp(AppID.WorldHome) 仍可渲染）
  // { id: AppID.WorldHome, name: '家园', icon: 'WorldHome', color: 'emerald' },
  { id: AppID.CheckPhone, name: '查手机', icon: 'CheckPhone', color: 'slate' },
  { id: AppID.DesktopPet, name: '随行桌宠', icon: 'DesktopPet', color: 'amber' },
  { id: AppID.FriendFeed, name: '哔哔', icon: 'FriendFeed', color: 'emerald' },
  // { id: AppID.Browser, name: '浏览器', icon: 'Browser', color: 'blue' }, // Hidden
  { id: AppID.Date, name: '见面', icon: 'Date', color: 'pink' },
  { id: AppID.User, name: '档案', icon: 'User', color: 'blue' },
  { id: AppID.LifeRecord, name: '生活记录', icon: 'LifeRecord', color: 'emerald' },
  { id: AppID.Bank, name: '存钱罐', icon: 'Bank', color: 'lime' }, // Hidden
  { id: AppID.Journal, name: '交换日记', icon: 'Journal', color: 'amber' },
  // { id: AppID.Handbook, name: '手账', icon: 'Handbook', color: 'fuchsia' }, // Hidden temporarily, pending update
  { id: AppID.Social, name: 'Spark', icon: 'Social', color: 'red' },
  { id: AppID.Study, name: '自习室', icon: 'Study', color: 'emerald' },
  { id: AppID.Game, name: 'TRPG', icon: 'Game', color: 'orange' },
  { id: AppID.Novel, name: '笔友会', icon: 'Novel', color: 'amber' },
  { id: AppID.Songwriting, name: '写歌', icon: 'Songwriting', color: 'fuchsia' },
  { id: AppID.VRWorld, name: '彼方', icon: 'VRWorld', color: 'indigo' },
  { id: AppID.Schedule, name: '时光契约', icon: 'Schedule', color: 'cyan' },
  { id: AppID.Worldbook, name: '世界书', icon: 'Worldbook', color: 'indigo' },
  { id: AppID.HotNews, name: '热点', icon: 'HotNews', color: 'red' },
  { id: AppID.FAQ, name: '使用帮助', icon: 'FAQ', color: 'indigo' },
  { id: AppID.Gallery, name: '相册', icon: 'Gallery', color: 'orange' },
  { id: AppID.XhsFreeRoam, name: '自由活动', icon: 'XhsFreeRoam', color: 'rose' },
  { id: AppID.XhsStock, name: '小红书图库', icon: 'XhsStock', color: 'red' },
  { id: AppID.Appearance, name: '外观', icon: 'Appearance', color: 'slate' },
  { id: AppID.Settings, name: '设置', icon: 'Settings', color: 'slate' },
  { id: AppID.Guidebook, name: '攻略本', icon: 'Guidebook', color: 'slate' },
  { id: AppID.LifeSim, name: '都市人生', icon: 'LifeSim', color: 'purple' },
  { id: AppID.SpecialMoments, name: '特别时光', icon: 'SpecialMoments', color: 'pink' },
  { id: AppID.Music, name: '音乐', icon: 'Music', color: 'rose' },
  // 新 App 接在末尾：没整理过、也没存过图标顺序的桌面按这份顺序排，插在中间会让后面的图标全挪一格
  { id: AppID.AppManager, name: '应用管理', icon: 'AppManager', color: 'slate' },
  { id: AppID.CharCreatorDev, name: '捏脸·开发', icon: 'CharCreatorDev', color: 'amber' }, // 仅开发模式显示（Launcher 过滤）
  { id: AppID.SpaceManager, name: '空间管家', icon: 'SpaceManager', color: 'violet' },
  { id: AppID.AppMarket, name: '应用市场', icon: 'AppMarket', color: 'blue' },
  // { id: AppID.QQBridge, name: 'QQ 桥', icon: 'QQBridge', color: 'sky' }, // Hidden temporarily
];

/** 这份构建带的内置 App。 */
export const INSTALLED_APPS: AppConfig[] = ALL_APPS.filter(app => isAppInPackage(app.id));

/** 只在开发模式显示的 App：桌面（apps/Launcher.tsx）在开发模式外隐藏它们。 */
export const DEV_ONLY_APP_IDS: ReadonlySet<string> = new Set([AppID.CharCreatorDev]);

/**
 * 桌面模板组件的 open 能填的 App：已安装、且不是开发用的。组件库导入、协同安装、制作提示词和渲染时的点击都用这一份。
 * 开发用的 App 不放进来，因为模板会随外观预设分享给别人，那边多半没开开发模式，桌面上也看不到这个 App。
 */
export const LAUNCHER_WIDGET_ALLOWED_APPS: readonly string[] = INSTALLED_APPS
  .filter(app => !DEV_ONLY_APP_IDS.has(app.id))
  .map(app => app.id);

/**
 * 别的构建有、这份构建不带的 App。模板可能是从那边分享来的：open 填了它们时照常收下、原样保留，在这份构建里点击不起作用，
 * 不因为一项 open 让整份模板装不上。
 */
export const LAUNCHER_WIDGET_OMITTED_APPS: readonly string[] = ALL_APPS
  .filter(app => !isAppInPackage(app.id))
  .map(app => app.id);

// 桌面上没有图标、但仍能从别处进去的 App。使用统计要靠这份补上中文名——
// 只查 INSTALLED_APPS 的话这些 App 会被静默漏掉（比如「家园」是从小小窝进的）。
export const HIDDEN_APP_NAMES: Partial<Record<AppID, string>> = {
  [AppID.WorldHome]: '家园',
  [AppID.CustomApp]: '自定义 App',
};

export const DOCK_APPS = [AppID.Chat, AppID.GroupChat, AppID.Social, AppID.Settings];
