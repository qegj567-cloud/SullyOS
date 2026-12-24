import React from 'react';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Modal from '../components/os/Modal';
import Switch from '../components/os/Switch';

/**
 * 回归守卫：小字和点按区域的规矩见 docs/ui-conventions.md 第二节第 5 条、第三节第 10 条。
 * 已知局限：正则认不出写成变量或算式的字号（如彼方阅读器批注的 `fontSize - 3`），也分不清装饰和正文，
 * 所以小于 10px 的按文件登记上限，新增装饰小字时到下面的表里加数。
 */
const ROOT = join(__dirname, '..');

/** 每个文件里小于 10px 的字号最多几处，按留着的理由分组。没登记的文件上限为 0。 */
const TINY_TEXT_LIMITS: Record<string, Record<string, number>> = {
    // 美化契约：登记过的聊天卡片、日程卡、系统界面部件，字号变了会挤坏已有的作品
    美化契约: {
        'apps/JournalApp.tsx': 8,
        'apps/Launcher.tsx': 1,
        'components/chat/BubbleMaker.tsx': 16,
        'components/chat/ChatAvatarTimestamp.tsx': 1,
        'components/chat/ChatHeaderShell.tsx': 9,
        'components/chat/ChatInputArea.tsx': 2,
        'components/chat/ChristmasEventCard.css': 2,
        'components/chat/ContractCardMessage.css': 1,
        'components/chat/GroupMessageBody.tsx': 1,
        'components/chat/HtmlCard.tsx': 1,
        'components/chat/LuckinCard.tsx': 12,
        'components/chat/LuckinCheckoutCard.tsx': 4,
        'components/chat/McdCard.tsx': 11,
        'components/chat/MessageItem.tsx': 109,
        'components/chat/PsycheAppearanceEditor.tsx': 6,
        'components/chat/QixiEventCard.css': 5,
        'components/chat/ScheduleChangeNotice.tsx': 1,
        'components/launcher/builtin/CharacterCardWidget.tsx': 3,
        'components/launcher/builtin/ClockWidget.tsx': 4,
        'components/launcher/widgets/AnniversaryWidget.css': 1,
        'components/launcher/widgets/BankTodayWidget.tsx': 1,
        'components/launcher/widgets/HotNewsWidget.tsx': 1,
        'components/launcher/widgets/JournalLatestWidget.tsx': 1,
        'components/launcher/widgets/NovelLatestWidget.tsx': 1,
        'components/launcher/widgets/RoomNoteWidget.tsx': 1,
        'components/launcher/widgets/SongLatestWidget.tsx': 1,
        'components/launcher/widgets/TrpgProgressWidget.tsx': 1,
        'components/os/AppIcon.tsx': 2,
        'components/os/GlobalMiniPlayer.tsx': 1,
        'components/schedule/ScheduleCard.tsx': 3,
        'components/schedule/ScheduleHomeWidget.tsx': 11,
    },
    // 节日活动的成品画面，按整张构图定的字号
    节日活动: {
        'apps/vrWorld/SARClubEvent.tsx': 2,
        'components/Like520Event.tsx': 9,
        'components/WhiteDayEvent.tsx': 1,
        'components/events/qixi/QixiDemoEvent.css': 27,
        'components/events/qixi/QixiDemoEvent.tsx': 1,
        'components/events/qixi/QixiDemoRound2.css': 56,
        'components/sar/sar-module-monitor.css': 1,
    },
    // 装饰：英文眉题、编号、邮戳、仿真界面，去掉也不缺信息
    装饰: {
        'apps/BrowserApp.tsx': 2,
        'apps/CallApp.tsx': 27,
        'apps/Chat.tsx': 1,
        'apps/CheckPhone.tsx': 28,
        'apps/DateApp.tsx': 4,
        'apps/GameApp.tsx': 15,
        'apps/GroupChat.tsx': 15,
        'apps/GuidebookApp.tsx': 15,
        'apps/HandbookApp.tsx': 2,
        'apps/LifeSimApp.tsx': 6,
        'apps/MemoryPalaceApp.tsx': 15,
        'apps/MusicApp.tsx': 10,
        'apps/PersonaSim.tsx': 9,
        'apps/RoomApp.tsx': 20,
        'apps/ScheduleApp.css': 4,
        'apps/SocialApp.tsx': 4,
        'apps/SongwritingApp.tsx': 39,
        'apps/VoiceDesignerApp.tsx': 2,
        'apps/WorldHomeApp.tsx': 48,
        'apps/WorldbookApp.tsx': 4,
        'apps/XhsFreeRoamApp.tsx': 4,
        'apps/XhsStockApp.tsx': 3,
        'apps/friendFeedImageCards.css': 1,
        'apps/lifesim/ActionPanel.tsx': 2,
        'apps/lifesim/LifeSimSettingsPanel.tsx': 1,
        'apps/lifesim/NPCEditorPanel.tsx': 2,
        'apps/lifesim/ResetCityDialog.tsx': 1,
        'apps/lifesim/WorldMap.tsx': 6,
        'apps/music/MusicUI.tsx': 8,
        'apps/music/NeteaseProfilePage.tsx': 1,
        'apps/pixelHome/MemoryDiveChoices.tsx': 1,
        'apps/pixelHome/MemoryDiveMode.tsx': 1,
        'apps/pixelHome/PixelCharEditor.tsx': 1,
        'apps/room3d/homePhone.css': 1,
        'apps/room3d/homePhoto.css': 1,
        'apps/room3d/islandTheme.css': 1,
        'apps/theater/TheaterPanel.tsx': 17,
        'apps/vrWorld/FishingMarketOverlay.tsx': 1,
        'apps/vrWorld/SARFamiliarityEffects.css': 14,
        'apps/vrWorld/SARModuleShop.tsx': 8,
        'apps/vrWorld/dinosaur/garden.css': 6,
        'apps/vrWorld/fishing.css': 2,
        'apps/vrWorld/sar-artifacts.css': 30,
        'apps/vrWorld/sar-facility-guide.css': 1,
        'apps/vrWorld/sar-familiarity-dialog.css': 1,
        'apps/vrWorld/sar-familiarity-roster.css': 1,
        'apps/vrWorld/sar-gacha.css': 44,
        'apps/vrWorld/sar-hub.css': 3,
        'apps/vrWorld/vr-activity-picker.css': 1,
        'apps/vrWorld/vr-library.css': 1,
        'components/BuildBadge.tsx': 3,
        'components/FeedbackInvitation.css': 3,
        'components/bank/cafePoster.css': 3,
        'components/bank/cakeGame.css': 1,
        'components/call/CallPreferencesSheet.tsx': 2,
        'components/call/CallSetupGuide.tsx': 4,
        'components/call/CallUpdateAnnouncement.tsx': 1,
        'components/call/UserCameraModePicker.tsx': 2,
        'components/call/VRMVideoCallStage.tsx': 11,
        'components/chat/ChatDecorationPanel.css': 1,
        'components/chat/ChatDecorationSample.tsx': 1,
        'components/chat/DecorationDraftEditor.css': 1,
        'components/date/ObserveHUD.tsx': 5,
        'components/date/story/StoryMaskBox.tsx': 3,
        'components/date/story/StoryPresetMaker.tsx': 5,
        'components/date/story/StoryQuickPresetPanel.tsx': 3,
        'components/date/story/StoryTheater.tsx': 6,
        'components/date/story/StoryTheaterEditor.tsx': 7,
        'components/date/story/StoryTheaterSession.tsx': 57,
        'components/date/story/StoryTheaterTheme.tsx': 2,
        'components/date/story/StoryVectorMemoryPanel.tsx': 5,
        'components/handbook/HandbookCharPicker.tsx': 1,
        'components/handbook/HandbookCover.tsx': 3,
        'components/handbook/JournalPageEditor.tsx': 3,
        'components/lifeRecord/OrnatePrimitives.tsx': 1,
        'components/lifeRecord/PersonalTodoModule.tsx': 1,
        'components/lifeRecord/RoutineIntervalPlayer.tsx': 1,
        'components/lifeRecord/UnifiedLifeCalendar.tsx': 2,
        'components/luckin/LuckinMiniApp.tsx': 3,
        'components/novel/NovelWriter.tsx': 5,
        'components/os/CardbookCompanionChrome.css': 7,
        'components/os/CatCompanionChrome.css': 1,
        'components/os/CompanionHome.tsx': 13,
        'components/os/CompanionLockChrome.css': 3,
        'components/os/CompanionStageLoadingCurtain.tsx': 1,
        'components/os/CompanionWardrobeDrawer.css': 1,
        'components/os/IdolCompanionChrome.css': 1,
        'components/os/MagazineCompanionChrome.css': 3,
        'components/os/MobileGameHome.tsx': 8,
        'components/os/NavigationBall.css': 1,
        'components/os/NowPlayingSquareWidget.tsx': 4,
        'components/os/OtomeCompanionChrome.css': 7,
        'components/os/TamagotchiHome.tsx': 17,
        'components/os/home-update.css': 1,
        'components/os/october-update.css': 2,
        'components/os/sar-update.css': 9,
        'components/schedule/ScheduleAppearanceButton.tsx': 1,
        'components/schedule/TheaterPlayer.tsx': 5,
        'components/settings/AmsgIntroDemo.tsx': 3,
        'components/settings/SullySupport.css': 4,
        'components/settings/receipts/ReceiptPaper.tsx': 14,
        'components/share/shareCard.css': 2,
        'features/collaboration/CollaborationWindow.tsx': 11,
    },
    // 以角标、计数一类辅助信息为主，随各自界面整理时再放大
    辅助信息: {
        'apps/DreamTheater.tsx': 16,
        'apps/VRWorldApp.tsx': 89,
        'apps/friendFeedClassicThemes.css': 3,
        'apps/room3d/editor.css': 3,
        'apps/vrWorld/sar-assembly-cabinet.css': 55,
        'apps/vrWorld/sar-club-room.css': 6,
        'apps/vrWorld/sar-expression-review.css': 5,
        'components/QixiLaunchPopup.css': 3,
        'components/lifeRecord/WorkoutRoutineStudio.tsx': 2,
        'components/os/ChristmasUpdatePopup.css': 1,
        'components/os/homelyHome.css': 2,
        'components/song/ArrangementPanel.tsx': 23,
    },
};

const TINY_PATTERNS = [
    /\btext-\[(\d*\.?\d+)px\]/g,
    /\bfontSize['"]?\s*:\s*['"]?(\d*\.?\d+)(?:px)?\b(?!\s*(?:[*/+%]|r?em\b|c?q?[vhwi]+\b))/g,
    /\bfont-size\s*:\s*(\d*\.?\d+)px/g,
    /\bfont\s*:[^;{}\n]*?\b(\d*\.?\d+)px/g,
];

const walk = (path: string, out: string[] = []): string[] => {
    if (!statSync(path).isDirectory()) out.push(path);
    else for (const name of readdirSync(path)) walk(join(path, name), out);
    return out;
};
const sources = (paths: string[], exts: RegExp) => paths.flatMap(path => walk(join(ROOT, path)))
    .filter(file => exts.test(file) && !/\.(?:test|generated)\.\w+$/.test(file))
    .map(file => ({ rel: relative(ROOT, file).split(sep).join('/'), src: readFileSync(file, 'utf8') }));
// 用空白盖住注释，行号不变
const blankComments = (src: string) => src
    .replace(/\/\*[\s\S]*?\*\//g, text => text.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (text, head) => head + ' '.repeat(text.length - head.length));
const lineOf = (src: string, index: number) => src.slice(0, index).split('\n').length;

describe('小字', () => {
    it('小于 10px 的字号只减不增', () => {
        const limits = Object.assign({}, ...Object.values(TINY_TEXT_LIMITS)) as Record<string, number>;
        const offenders: string[] = [];
        for (const { rel, src: raw } of sources(['apps', 'components', 'features'], /\.(?:tsx|css)$/)) {
            const src = blankComments(raw);
            const hits = TINY_PATTERNS.flatMap(pattern => [...src.matchAll(pattern)])
                .filter(match => Number(match[1]) > 0 && Number(match[1]) < 10)
                .sort((a, b) => a.index - b.index);
            const limit = limits[rel] ?? 0;
            if (hits.length > limit) {
                offenders.push(`${rel}：上限 ${limit} 处，现有 ${hits.length} 处\n${hits.map(hit => `  ${lineOf(src, hit.index)}: ${hit[0]}`).join('\n')}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('系统页的小字不用 slate-300 / 400', () => {
        // 只管已经清理过的系统页；打赏小票、主动消息演示和调试面板是成品画面或排障工具，不在内
        const PAGES = ['apps/Settings.tsx', 'apps/AppManagerApp.tsx', 'apps/Character.tsx', 'apps/UserApp.tsx', 'components/settings', 'components/customApps'];
        const SKIP = /^components\/settings\/(?:receipts\/|AmsgIntroDemo|Amsg2DebugPanel)/;
        const offenders: string[] = [];
        for (const { rel, src: raw } of sources(PAGES, /\.tsx$/)) {
            if (SKIP.test(rel)) continue;
            const src = blankComments(raw);
            for (const match of src.matchAll(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g)) {
                const classes = match[0].slice(1, -1).split(/\s+/);
                const small = classes.some(name => Number(/^text-\[(\d*\.?\d+)px\]$/.exec(name)?.[1] ?? 99) <= 11);
                if (small && classes.some(name => /^text-slate-[34]00$/.test(name))) offenders.push(`${rel}:${lineOf(src, match.index)}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});

describe('公共件的点按区域', () => {
    it('弹窗关闭键和开关带着扩大点按区域的伪元素', () => {
        const close = renderToStaticMarkup(React.createElement(Modal, { isOpen: true, title: '标题', onClose: () => {}, children: null }))
            .match(/<button[^>]*>/)?.[0];
        expect(close).toContain('before:-inset-1.5');
        const track = renderToStaticMarkup(React.createElement(Switch, { checked: false, onChange: () => {} }));
        expect(track).toContain('before:absolute');
        expect(track).toContain('before:-inset-y-2');
    });
});
