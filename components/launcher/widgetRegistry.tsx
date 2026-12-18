/**
 * 桌面组件注册表：种类 kind → 渲染它的组件。种类的名字、尺寸等纯数据在 utils/launcherWidgetKinds.ts，两边的 kind 要一致。
 * 桌面格子（apps/Launcher.tsx 的 LauncherGridCell）按条目 id 里的 kind 从这里取组件。
 */
import React, { useMemo } from 'react';
import { useOS } from '../../context/OSContext';
import { launcherWidgetKinds, widgetKindDef } from '../../utils/launcherWidgetKinds';
import { useLauncherLook, type LauncherWidgetComponent, type LauncherWidgetProps } from './widgetTypes';
import { ClockWidget } from './builtin/ClockWidget';
import { CharacterCardWidget } from './builtin/CharacterCardWidget';
import { ScheduleWidget } from './builtin/ScheduleWidget';
import { MusicWidget } from './builtin/MusicWidget';
import { decorImageWidget } from './builtin/ImageWidgets';
import { CalendarWidget } from './builtin/CalendarWidget';
import ChatShortcutWidget from './widgets/ChatShortcutWidget';
import ChatPreviewWidget from './widgets/ChatPreviewWidget';
import CharStatusWidget from './widgets/CharStatusWidget';
import BankMonthWidget from './widgets/BankMonthWidget';
import AnniversaryWidget from './widgets/AnniversaryWidget';
import TemplateWidget from './widgets/TemplateWidget';
import CustomAppWidget from './widgets/CustomAppWidget';
import PhotoWidget from './widgets/PhotoWidget';
import BankTodayWidget from './widgets/BankTodayWidget';
import BankGoalsWidget from './widgets/BankGoalsWidget';
import JournalLatestWidget from './widgets/JournalLatestWidget';
import TaskListWidget from './widgets/TaskListWidget';
import HotNewsWidget from './widgets/HotNewsWidget';
import CharListeningWidget from './widgets/CharListeningWidget';
import RoomTodoWidget from './widgets/RoomTodoWidget';
import RoomNoteWidget from './widgets/RoomNoteWidget';
import CharGalleryWidget from './widgets/CharGalleryWidget';
import CharImpressionWidget from './widgets/CharImpressionWidget';
import PalaceAnticipationWidget from './widgets/PalaceAnticipationWidget';
import ChatDaysWidget from './widgets/ChatDaysWidget';
import UnreadSummaryWidget from './widgets/UnreadSummaryWidget';
import LastCallWidget from './widgets/LastCallWidget';
import GroupLatestWidget from './widgets/GroupLatestWidget';
import PhoneSnoopWidget from './widgets/PhoneSnoopWidget';
import DateResumeWidget from './widgets/DateResumeWidget';
import UserCardWidget from './widgets/UserCardWidget';
import NovelLatestWidget from './widgets/NovelLatestWidget';
import SongLatestWidget from './widgets/SongLatestWidget';
import VRRecentWidget from './widgets/VRRecentWidget';
import VRMusicRoomWidget from './widgets/VRMusicRoomWidget';
import VRGuestbookWidget from './widgets/VRGuestbookWidget';
import AskSullyWidget from './widgets/AskSullyWidget';
import StorageWidget from './widgets/StorageWidget';
import BatteryWidget from './widgets/BatteryWidget';
import TodaySpecialWidget from './widgets/TodaySpecialWidget';
import WeatherWidget from './widgets/WeatherWidget';
import SparkHotWidget from './widgets/SparkHotWidget';
import MemoryNoteWidget from './widgets/MemoryNoteWidget';
import FriendFeedLatestWidget from './widgets/FriendFeedLatestWidget';
import StudyProgressWidget from './widgets/StudyProgressWidget';
import TrpgProgressWidget from './widgets/TrpgProgressWidget';
import GuidebookProgressWidget from './widgets/GuidebookProgressWidget';
import ApiUsageWidget from './widgets/ApiUsageWidget';

const LAUNCHER_WIDGET_COMPONENTS: Readonly<Record<string, LauncherWidgetComponent>> = {
    clock: ClockWidget,
    character: CharacterCardWidget,
    schedule: ScheduleWidget,
    music: MusicWidget,
    imageTL: decorImageWidget('tl', true),
    imageTR: decorImageWidget('tr', true),
    imageWide: decorImageWidget('wide', false),
    calendar: CalendarWidget,
    chatShortcut: ChatShortcutWidget,
    chatPreview: ChatPreviewWidget,
    charStatus: CharStatusWidget,
    bankMonth: BankMonthWidget,
    anniversary: AnniversaryWidget,
    photo: PhotoWidget,
    bankToday: BankTodayWidget,
    bankGoals: BankGoalsWidget,
    journalLatest: JournalLatestWidget,
    taskList: TaskListWidget,
    hotNews: HotNewsWidget,
    charListening: CharListeningWidget,
    roomTodo: RoomTodoWidget,
    roomNote: RoomNoteWidget,
    charGallery: CharGalleryWidget,
    charImpression: CharImpressionWidget,
    palaceAnticipation: PalaceAnticipationWidget,
    chatDays: ChatDaysWidget,
    unreadSummary: UnreadSummaryWidget,
    lastCall: LastCallWidget,
    groupLatest: GroupLatestWidget,
    phoneSnoop: PhoneSnoopWidget,
    dateResume: DateResumeWidget,
    userCard: UserCardWidget,
    novelLatest: NovelLatestWidget,
    songLatest: SongLatestWidget,
    vrRecent: VRRecentWidget,
    vrMusicRoom: VRMusicRoomWidget,
    vrGuestbook: VRGuestbookWidget,
    askSully: AskSullyWidget,
    storage: StorageWidget,
    battery: BatteryWidget,
    todaySpecial: TodaySpecialWidget,
    weather: WeatherWidget,
    sparkHot: SparkHotWidget,
    memoryNote: MemoryNoteWidget,
    friendFeedLatest: FriendFeedLatestWidget,
    studyProgress: StudyProgressWidget,
    trpgProgress: TrpgProgressWidget,
    guidebookProgress: GuidebookProgressWidget,
    apiUsage: ApiUsageWidget,
    // 新的内置组件在这里登记，写成 `kind: 组件`
};

/** 没有登记组件的种类：平时什么都不画，整理模式下画一个带组件名字的虚线占位，方便拖动和删除。 */
const MissingWidget = ({ id, editing }: LauncherWidgetProps) => {
    const { theme } = useOS();
    const { contentColor } = useLauncherLook();
    const kinds = useMemo(() => launcherWidgetKinds(theme), [theme.launcherCustomWidgets]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!editing) return null;
    return <div className="launcher-widget-placeholder" style={{ color: contentColor }}>{widgetKindDef(kinds, id)?.name || '组件'}</div>;
};

/** 按种类取组件；没登记的种类返回占位组件。 */
export function launcherWidgetComponent(kind: string): LauncherWidgetComponent {
    if (Object.prototype.hasOwnProperty.call(LAUNCHER_WIDGET_COMPONENTS, kind)) return LAUNCHER_WIDGET_COMPONENTS[kind];
    if (kind.startsWith('custom:')) return TemplateWidget;
    // 自定义 App 自带的组件，种类是 capp:<App 标识>:<组件 id>（docs/custom-apps.md「桌面组件」）
    if (kind.startsWith('capp:')) return CustomAppWidget;
    return MissingWidget;
}
