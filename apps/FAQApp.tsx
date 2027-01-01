import { MEMORY_GUIDE_SECTIONS } from '../utils/memoryGuide';
import { twemojiUrl } from '../utils/twemoji';
import { SAR_CHANGELOG } from '../utils/sarUpdate';
import { HOME_CHANGELOG } from '../utils/homeUpdate';
import { WINTER_CHANGELOG } from '../utils/novemberNotices';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useOS } from '../context/OSContext';
import { AppID } from '../types';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { SULLY_HELP_DESK_ID } from '../utils/sullyIdentity';
import { buildHelpDeskKnowledge } from '../utils/sullyHelpDesk';
import { SullyHelpDesk } from '../components/SullyHelpDesk';
import { canUseFeedback } from '../utils/community/forum';
import { FEEDBACK_ENTRY_ID, useFeedbackUnread } from '../utils/community/seen';
import type { FeedbackIntent } from '../components/community/FeedbackForum';
import { Sparkle } from '@phosphor-icons/react';
import {
    FAQ_TARGET_SECTION_KEY,
    CHANGELOG_2026_04,
    CHANGELOG_2026_05,
    CHANGELOG_2026_05_10,
    CHANGELOG_2026_05_17,
    CHANGELOG_2026_05_27,
    CHANGELOG_2026_06_05,
    CHANGELOG_2026_06_14,
    CHANGELOG_2026_06_21,
    CHANGELOG_2026_06_26,
    CHANGELOG_2026_07_10,
    CHANGELOG_2026_08_03,
    CHANGELOG_2026_08_10,
    CHANGELOG_2026_08_30,
} from '../components/UpdateNotificationEvent';
import { RELEASE_V325, RELEASE_V325_HIGHLIGHTS } from '../utils/releaseV325';
import { trackEvent } from '../utils/analytics';
import { IS_PACKAGED_APP, packageHas, type PackageFeature } from '../utils/iosPackage';

const FeedbackForum = React.lazy(() => import('../components/community/FeedbackForum'));

const BUG_QUESTION = '7. 遇到奇怪的 Bug 怎么办？';

const FAQ_DATA = [
    {
        q: '「记忆链接」在哪里？私聊中出现标签、排程提示或错位的译文时如何处理？',
        reason: '原来的「记忆链接」已改名为「对话校准」。记忆修补、格式修复和本轮重写都在这里。',
        solution: '在私聊中点击「＋ → 对话校准」，或长按任意气泡选择「对话校准」。打开「修复格式」，填写有误的句子，也可留空直接点击「检查并修复本轮」。模型仅校对最近一轮的待修回复。对照原版后点击「采用新版」。若角色记错了事实，请选择「记忆修补」。',
        icon: twemojiUrl('1f4ac'),
        color: 'bg-violet-50 text-violet-700',
    },
    {
        q: '重新生成本轮回复后，角色还会记得旧版吗？',
        reason: '生成的候选先显示在预览中，确认前聊天记录仍为原版。',
        solution: '在私聊中点击「＋ → 重新生成」可直接重写整轮，确认时可勾选「不再提示」。如需先查看候选，请进入「对话校准 → 重新生成」，选择整轮或其中一个或多个气泡，可填写重写方向和原因，再点击「生成候选回复」。展开「查看原版」进行对照。「保留原版」或退出会丢弃候选；点击「采用新版」后才替换气泡，之后的聊天上下文使用定稿。如预览期间收到新消息、原文有改动或本轮已归档，需重新核对。',
        icon: twemojiUrl('1f4ac'),
        color: 'bg-blue-50 text-blue-700',
    },
    {
        q: 'iPhone 上怎么退出见面的浅色阅读和头像设置？',
        reason: '「当前美化」「浅色阅读模式」「阅读模式显示头像」都在见面的「场景布置」页。',
        solution: IS_PACKAGED_APP ? '点状态栏下方左上角的返回箭头。' : '点状态栏下方左上角的返回箭头。若旧页面的箭头仍贴着系统状态栏，重新打开糯米机或刷新网页，载入更新后再进入场景布置。',
        icon: twemojiUrl('1f4f1'),
        color: 'bg-teal-50 text-teal-700',
    },
    {
        q: '角色的记忆如何互通？自动与手动整理怎么选？',
        reason: '聊天、通话、见面与其他 App 的记忆说明。',
        solution: MEMORY_GUIDE_SECTIONS.map(([title, text]) => '**' + title + '**\n' + text).join('\n\n'),
        icon: twemojiUrl('1f9e0'),
        color: 'bg-violet-50 text-violet-700',
    },
    {
        q: IS_PACKAGED_APP ? "1. 白屏 / 点击无响应" : "1. 无法打开网页 / 白屏 / 点击无响应",
        supportAnswer: "先问整台小手机还是单个页面白屏、在哪个操作后发生；只凭白屏无法确认是网络还是界面加载问题。",
        reason: IS_PACKAGED_APP ? "可能是某个页面加载出错，或当前网络无法连接对应的服务。" : "通常是网络连接不畅。",
        solution: IS_PACKAGED_APP ? "1. 完全退出 App 后重新打开。\n2. 若仅角色回复或图片无法加载，请检查网络连接后重试。\n3. 仍可复现时，请记录所在页面和操作步骤，按第 7 条反馈。" : "需借助网络代理工具（俗称“梯子/魔法”）才能连接外网。\n如不了解相关概念，请自行搜索。\n此问题由网络不通引起，并非软件故障。",
        icon: twemojiUrl('1fa84'),
        color: "bg-blue-50 text-blue-700"
    },
    {
        q: "2. 发送消息后，角色没有回复？",
        reason: "为节省额度，角色默认不会自动回复，需手动触发。",
        solution: "发送消息后，点击顶部标题栏右侧的 **闪电按钮**，角色即会思考并回复。\n也可在聊天设置中开启“发送按钮代替生成按钮”或“自动回复”，对所有私聊统一生效。",
        icon: twemojiUrl('1f4a4'),
        color: "bg-yellow-50 text-yellow-700"
    },
    {
        q: "3. 为什么无法获取模型列表？",
        supportAnswer: "核对服务商给的接口地址、接口类型和模型列表支持情况。不同接口的路径约定不同，不能统一追加 /v1。",
        reason: "通常是填写的地址（URL）有误。",
        solution: "请仔细检查链接：\n1. 末尾是否缺少 `/v1`。\n2. 复制时是否混入空格。\n3. 地址有误时无法连接。",
        icon: twemojiUrl('1f50d'),
        color: "bg-red-50 text-red-700"
    },
    {
        q: "4. 出现红色弹窗 (API 报错)",
        supportAnswer: "看报错状态、调用用途和去掉隐私的错误短句，按接口排查手册判断；仅在提示上下文过长时检查原文范围。",
        reason: "情况A：近期发送了较多高清图，或聊天记录过长。\n情况B：未发送图片仍报错，可能是接口提供方欠费或服务波动。",
        solution: "**情况A**：进入【设置】，调低“上下文条数”（例如 20-50）。\n**情况B**：请直接联系接口提供方，此类问题与模拟器无关。",
        icon: twemojiUrl('26a0'),
        color: "bg-orange-50 text-orange-700"
    },
    {
        q: "5. 气泡主题 / 导入角色",
        reason: "更换气泡样式与导入角色的方法。",
        solution: "**更换气泡**：\n点击顶部的名字 → 下滑至“气泡样式”。\n\n**导入角色**：\n支持本模拟器导出的原格式文件与 PNG 分享卡原图。PNG 请上传原文件，截图或压缩图无法恢复其中的数据；不兼容其他小手机角色卡。",
        icon: twemojiUrl('1f3a8'),
        color: "bg-purple-50 text-purple-700"
    },
    {
        q: "6. 碎碎念：关于 API（接口）",
        reason: "接口不稳定或频繁报错。",
        solution: "公益的不稳定是常态。\n接口本身的问题请找提供接口的那一方。\n作者和群友也是为爱发电，但是大家并不是专业的。",
        icon: twemojiUrl('1f4ac'),
        color: "bg-slate-50 text-slate-700"
    },
    {
        q: BUG_QUESTION,
        supportAnswer: "先记录所在页面、复现步骤和去掉私密信息的错误原文。客服窗口只能协助排查，无法接收备份或代为报修。",
        reason: "可在群内咨询；正式报修需提供备份文件，便于排查。",
        solution: "请前往桌面【设置】→【数据备份】，导出 JSON 文件并发送给作者。\n问题需先复现才能修复。",
        icon: twemojiUrl('1f691'),
        color: "bg-rose-50 text-rose-700"
    },
    {
        q: "8. 关于提问礼仪",
        reason: "拒绝低气压。",
        solution: "遇到问题深呼吸，直接发截图 + 描述发生了什么。\n欢迎大家积极讨论，但是避免通篇抱怨，散发负面情绪解决不了问题，还会劝退想帮你的人。",
        icon: twemojiUrl('2764'),
        color: "bg-pink-50 text-pink-700"
    },
    {
        q: "9. 小屋里角色立绘怎么更换？",
        reason: "更换角色的造型或服装。",
        solution: "1. 进入小屋，点击顶部的「装修」按钮进入编辑模式。\n2. **直接点击**画面中央的角色小人。\n3. 选择一张透明背景的图片上传即可。\n（注意：此处更换的是小屋专属的 Q 版/Chibi 立绘，而非聊天头像）",
        icon: twemojiUrl('1f3e0'),
        color: "bg-indigo-50 text-indigo-700"
    },
    {
        q: "10. 导入的表情包不显示 / 导入无响应？",
        reason: "通常是格式有误，或链接无效。",
        solution: "在私聊中点击笑脸，选择分类 → 图片格的「＋」，每行填写一个 `名字--图片直链`，点击「添加至当前分类」。直链打开后应直接显示图片，可不带文件后缀。\n已导入但图片无法显示时，点击分类栏最右侧的铅笔 →「刷新排查」，可查看失效名单，确认后清除。显示「待重试」的表情会保留。",
        icon: twemojiUrl('1f5bc'),
        color: "bg-cyan-50 text-cyan-700"
    },
    {
        q: "11. 点击聊天输入框无响应 / 无法唤起键盘？",
        supportAnswer: "询问是否在导入美化后发生。先试默认气泡和关闭该角色聊天背景。若考虑「设置 → 外观恢复 → 一键还原全部聊天白框美化」，先说明它会重置全局和所有角色的白框 CSS，让用户决定是否保留自己的搭配。",
        reason: "通常由随备份导入的美化引起：白框自定义 CSS、气泡主题或聊天背景遮挡或禁用了输入框。此类数据随备份保存，因此重启或重新导入备份均无效，而未导入数据的全新页面显示正常。",
        solution: "按顺序排查：\n1. 【设置】→【外观恢复】→ **一键还原全部聊天白框美化**（清除全局和所有角色的白框 CSS）。\n2. 点击顶部角色名 → 将「气泡样式」恢复为默认。\n3. 关闭该角色的聊天背景图。\n4. " + (IS_PACKAGED_APP ? "若仍可复现，请按第 7 条将备份 JSON 发送给作者。" : "若仍未解决，请更换浏览器（如 Safari）打开同一链接并导入备份；仍可复现时，请按第 7 条将备份 JSON 发送给作者。"),
        icon: twemojiUrl('2328'),
        color: "bg-teal-50 text-teal-700"
    }
];

/** 能在应用里直接提交反馈时，第 7 条改写成新的做法；其余来源和构建保持原文。 */
const FAQ_WITH_FEEDBACK = FAQ_DATA.map(item => item.q !== BUG_QUESTION ? item : {
    ...item,
    reason: "提交时请写明操作步骤、预期结果和实际结果，问题需先复现才能修复。",
    solution: "打开【使用帮助】→【问题反馈】，先搜索是否已有相同的反馈，没有再点击「新建反馈」提交。\n内容会同步到官方 Discord 社区，社区成员均可查看，请勿包含私密信息。\n作者需要备份文件时，请前往桌面【设置】→【数据备份】导出 JSON 文件，单独发送给作者。",
});

interface ChangelogEntry {
    id: string;
    title: string;
    subtitle: string;
    date: string;
    accent: string;
    /** 说明页：各构建共用的静态文件。 */
    src?: string;
    /** 按构建取舍的条目，直接画在使用帮助里，不用静态文件。 */
    highlights?: readonly { title: string; text: string }[];
    /** 说明页里提到的、只有部分构建带的功能。说明页是各构建共用的静态文件，没法只删其中几句，这份构建少一项就整条不列。 */
    mentions?: PackageFeature[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
    {
        id: RELEASE_V325.id,
        title: `${RELEASE_V325.dateText} · ${RELEASE_V325.version}`,
        subtitle: RELEASE_V325_HIGHLIGHTS.map(item => item.title).join(' · '),
        date: RELEASE_V325.date,
        highlights: RELEASE_V325_HIGHLIGHTS,
        accent: 'from-sky-100 to-indigo-100 border-sky-200',
    },
    {
        id: WINTER_CHANGELOG,
        title: '雪落，故事未完',
        subtitle: '虚构剧场的长篇记忆 · 黑猫织雪白框 · 彼方新景与十枚模块 · 梦的失物招领',
        date: '2026-12-27',
        src: 'changelogs/2026-12-27-winter.html',
        accent: 'from-teal-50 to-amber-50 border-teal-200',
    },
    {
        id: 'changelog-2026-11-24',
        title: '2026 年 11 月 24 日 · 主动消息 2.0 · 同一个人',
        subtitle: '云端消息的温度、回复长度、心象跟随 API 设置 · 云端看到的聊天记录更准（译文、表情识图、世界书）· 定时消息后心情跟着更新 · 离开后消息与见面离开提醒分清你怎么走开 · 隔着手机也知道你那边几点 · MCP 破坏性工具的云端开关 · 换 API 云端马上跟上',
        date: '2026-11-24',
        src: 'changelogs/2026-11-24.html',
        mentions: ['xiaohongshu'],
        accent: 'from-sky-100 to-violet-100 border-sky-200',
    },
    {
        id: HOME_CHANGELOG,
        title: '3D 家园测试版 · 住进同一个日常',
        subtitle: '当面聊天接入上下文 · 小手机线上私聊 · 说话邀请与自动开口图解',
        date: '2026-10-07',
        src: 'changelogs/2026-10-home3d-beta.html',
        accent: 'from-orange-50 to-amber-50 border-orange-200',
    },
    {
        id: SAR_CHANGELOG,
        title: '2026 年 9 月 11 日 · 彼方来信 · SAR',
        subtitle: 'SAR 活动室与星级故事 · 钓鱼和恐龙花园 · 芯片、推演与模块 · 私聊发送习惯 · PNG 图片分享',
        date: '2026-09-11',
        src: 'changelogs/2026-9-11.html',
        accent: 'from-emerald-50 to-amber-50 border-emerald-200',
    },
    {
        id: CHANGELOG_2026_08_30,
        title: '2026 年 8 月 30 日 · 协同工作台',
        subtitle: '角色协同工作双模式 · Word / PDF 与文件交付 · 可安装美化、角色卡和世界书 · 独立文件库与归档记忆 · 协同数据随系统备份导入导出',
        date: '2026-08-30',
        src: 'changelogs/2026-8-30.html',
        accent: 'from-indigo-100 to-stone-100 border-indigo-200',
    },
    {
        id: CHANGELOG_2026_08_10,
        title: '2026 年 8 月 10 日 · Live2D 陪伴升级',
        subtitle: '新增 VRM / Live2D 视频通话 · 新增面向 Live2D 的「触感陪伴」桌面主题',
        date: '2026-08-10',
        src: 'changelogs/2026-8-10.html',
        accent: 'from-emerald-100 to-sky-100 border-emerald-200',
    },
    {
        id: CHANGELOG_2026_08_03,
        title: '2026 年 8 月 3 日 · 主动消息 2.0',
        subtitle: '角色到点自己发消息，App 关着也收得到 · 三种排任务的方式（面板 / 聊天里说一句 / 角色给自己排）· 到点现取时间天气节日热搜与当天作息 · 连发不重样、只做事时不推空消息 · 后台照样能用 MCP 与搜索 · 想找话说的那类会让路，闹钟和承诺照发 · 需自部署 Cloudflare Worker + D1',
        date: '2026-08-03',
        src: 'changelogs/2026-8-3.html',
        mentions: ['xiaohongshu'],
        accent: 'from-violet-100 to-sky-100 border-violet-200',
    },
    {
        id: CHANGELOG_2026_07_10,
        title: '2026 年 7 月 10 日 · 生活统计',
        subtitle: '档案「生活统计」四模块 + 角色注入代记 · 彼方全服写诗 · 捏人换画风 + PSD 批量导入 + 手办区 · 神经链接角色分组 · 小屋装修大升级 + 家园「凌晨」段 · 记忆宫殿门牌（测试中）· 专属提示铃声 · 壁纸/小屋图改存 Blob · 一大批 iOS 适配与散修',
        date: '2026-07-10',
        src: 'changelogs/2026-7-10.html',
        mentions: ['signalPoetry'],
        accent: 'from-rose-100 to-violet-100 border-rose-200',
    },
    {
        id: CHANGELOG_2026_06_26,
        title: '2026 年 6 月 26 日 · 梦境盲盒',
        subtitle: '小屋梦境系统（进屋刷新 · 集齐 13 款梦境盲盒）· 查手机联系人模式 + 智能体（char 的小手机）· 见面状态栏与设置前移 · 日程窥得更细 · 时间感知归位神经链接 · TTS 新增鱼声 API',
        date: '2026-06-26',
        src: 'changelogs/2026-6-26.html',
        accent: 'from-indigo-100 to-violet-100 border-indigo-200',
    },
    {
        id: CHANGELOG_2026_06_21,
        title: '2026 年 6 月 21 日 · 查手机翻新',
        subtitle: '查手机 UI 翻新 + 新增「人格模拟」（可指定一场 Screenlife 演出，设置里可选是否发送给角色）· 外观新增手游风 · 小红书 Lite 可直接分享帖子给角色',
        date: '2026-06-21',
        src: 'changelogs/2026-6-21.html',
        mentions: ['xiaohongshu'],
        accent: 'from-violet-100 to-fuchsia-100 border-violet-200',
    },
    {
        id: CHANGELOG_2026_06_14,
        title: '2026 年 6 月 14 日 · 家园上线',
        subtitle: '小屋翻新 · 「家园」多角色大世界（真实时间 / 模拟时间二选一）· 瑞幸咖啡点单',
        date: '2026-06-14',
        src: 'changelogs/2026-6-14.html',
        accent: 'from-violet-100 to-purple-100 border-violet-200',
    },
    {
        id: CHANGELOG_2026_06_05,
        title: '2026 年 6 月 5 日 · 彼方上线',
        subtitle: '角色自主登入的 VR 小世界 · 邮局漂流信 · 留言簿原话上墙 · 隐藏小人',
        date: '2026-06-05',
        src: 'changelogs/2026-6-5.html',
        mentions: ['postOffice'],
        accent: 'from-indigo-100 to-purple-100 border-indigo-200',
    },
    {
        id: CHANGELOG_2026_05_27,
        title: '2026 年 5 月 27 日 · 小更新',
        subtitle: '情绪 buff 也接入 Instant Push · 发完即走，聊天和情绪都不用一直开着 App（附配置视频）',
        date: '2026-05-27',
        src: 'changelogs/2026-5-27.html',
        mentions: ['xiaohongshu'],
        accent: 'from-rose-100 to-amber-100 border-rose-200',
    },
    {
        id: CHANGELOG_2026_05_17,
        title: '2026 年 5 月 17 日 · 小更新',
        subtitle: 'Instant Push 上线 · 发完文本就能锁屏走人，AI 回复自己回来',
        date: '2026-05-17',
        src: 'changelogs/2026-5-17.html',
        mentions: ['xiaohongshu'],
        accent: 'from-teal-100 to-sky-100 border-teal-200',
    },
    {
        id: CHANGELOG_2026_05_10,
        title: '2026 年 5 月 10 日 · 小更新',
        subtitle: '「心象」上线 · 模型思考链可视化 + 约会（见面模式）bug 修复',
        date: '2026-05-10',
        src: 'changelogs/2026-5-10.html',
        accent: 'from-purple-100 to-indigo-100 border-purple-200',
    },
    {
        id: CHANGELOG_2026_05,
        title: '2026 年 5 月更新',
        subtitle: 'GitHub 备份 · 音乐 App 网络优化 · 麦当劳 MCP · SULLY 默认皮肤 等',
        date: '2026-05',
        src: 'changelogs/2026-5.html',
        accent: 'from-amber-100 to-orange-100 border-amber-200',
    },
    {
        id: CHANGELOG_2026_04,
        title: '2026 年 4 月更新',
        subtitle: '向量记忆 · 更新说明与配置指南',
        date: '2026-04',
        src: 'changelogs/2026-4.html',
        mentions: ['xiaohongshu', 'neteaseMusic'],
        accent: 'from-indigo-100 to-purple-100 border-indigo-200',
    },
];

export const VISIBLE_CHANGELOG_ENTRIES = CHANGELOG_ENTRIES.filter(entry => !entry.mentions?.some(feature => !packageHas(feature)));

type Tab = 'faq' | 'changelog' | 'support' | 'feedback';
const TAB_TITLE: Record<Tab, string> = { faq: '常见问题', changelog: '更新日志', support: '使用帮助', feedback: '问题反馈' };

const FAQApp: React.FC = () => {
    const { handleBack: systemBack } = useOS();
    const [tab, setTab] = useState<Tab>('faq');
    const [activeChangelog, setActiveChangelog] = useState<ChangelogEntry | null>(null);
    /** 此构建和来源有没有「问题反馈」。没有就不画标签，文字也不提。 */
    const [hasFeedback, setHasFeedback] = useState(false);
    const [feedbackIntent, setFeedbackIntent] = useState<FeedbackIntent | null>(null);
    // 打开过就一直挂着，切到别的标签时填到一半的反馈还在
    const [feedbackOpened, setFeedbackOpened] = useState(false);
    const feedbackUnread = useFeedbackUnread();
    const faq = hasFeedback ? FAQ_WITH_FEEDBACK : FAQ_DATA;
    const helpDeskKnowledge = useMemo(() => buildHelpDeskKnowledge(faq, VISIBLE_CHANGELOG_ENTRIES, hasFeedback), [faq, hasFeedback]);

    useEffect(() => {
        let alive = true;
        void canUseFeedback().then(ok => { if (alive) setHasFeedback(ok); });
        return () => { alive = false; };
    }, []);
    useEffect(() => { if (tab === 'feedback') setFeedbackOpened(true); }, [tab]);

    useEffect(() => {
        try {
            const target = sessionStorage.getItem(FAQ_TARGET_SECTION_KEY);
            if (target) {
                sessionStorage.removeItem(FAQ_TARGET_SECTION_KEY);
                const entry = VISIBLE_CHANGELOG_ENTRIES.find(e => e.id === target);
                if (entry) {
                    setTab('changelog');
                    setActiveChangelog(entry);
                }
            }
        } catch { /* ignore */ }
    }, []);

    useAppShortcut(AppID.FAQ, intent => {
        if (intent.entryId === SULLY_HELP_DESK_ID) {
            setActiveChangelog(null);
            setTab('support');
        } else if (intent.entryId === FEEDBACK_ENTRY_ID) {
            setActiveChangelog(null);
            setFeedbackIntent({ postId: intent.resourceId });
            setTab('feedback');
        }
    });

    const handleBack = () => {
        if (activeChangelog) {
            setActiveChangelog(null);
            return;
        }
        // 和系统返回键走同一条：问题反馈里有没发出的内容时先问
        systemBack();
    };

    const selectTab = (next: Tab) => {
        setTab(next);
        if (next === 'faq' || next === 'changelog') trackEvent('切换常见问题标签页', { tab: next });
        else if (next === 'support' && tab !== 'support') trackEvent('打开 Sully-11', { 入口: '使用帮助' });
    };
    const tabs: { id: Tab; label: string }[] = [
        { id: 'faq', label: '常见问题' }, { id: 'changelog', label: '更新日志' }, { id: 'support', label: '问 Sully-11' },
        ...(hasFeedback ? [{ id: 'feedback' as const, label: '问题反馈' }] : []),
    ];
    const headerTitle = activeChangelog ? activeChangelog.title : TAB_TITLE[tab];

    return (
        <div className="relative h-full w-full bg-slate-50 flex flex-col font-light">
            {/* Header */}
            <div className="sully-side-bleed bg-white/70 backdrop-blur-md border-b border-white/40 shrink-0 sticky top-0 z-10 short-kb:hidden" style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="flex items-center px-4 py-3 short:py-0">
                    <div className="flex items-center gap-2 w-full">
                        <button onClick={handleBack} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                            </svg>
                        </button>
                        <h1 className="text-xl font-medium text-slate-700 tracking-wide">{headerTitle}</h1>
                    </div>
                </div>
            </div>

            {/* Tab switcher (hidden when viewing a specific changelog) */}
            {!activeChangelog && (
                // 横屏时叠进标题行右侧，省出一行；41px 是标题行的高度
                <div className="sully-side-bleed shrink-0 bg-white/60 backdrop-blur-md border-b border-slate-200/60 px-4 py-2 short:relative short:z-20 short:-mt-[41px] short:flex short:h-[41px] short:items-center short:justify-end short:bg-transparent short:backdrop-blur-none short:pointer-events-none short-kb:hidden">
                    {/* 竖屏铺满一行、四个标签分着占：320px 宽也放得下 */}
                    <div className="short:pointer-events-auto flex bg-slate-100 rounded-full p-1 gap-1 sm:inline-flex short:inline-flex">
                        {tabs.map(({ id, label }) => (
                            <button key={id} type="button" onClick={() => selectTab(id)} aria-pressed={tab === id}
                                className={`relative flex-auto whitespace-nowrap px-1 sm:px-4 short:px-3 py-1.5 rounded-full text-xs font-bold transition-all ${tab === id ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 active:scale-95'}`}>
                                {label}
                                {id === 'feedback' && feedbackUnread > 0 && <span aria-label={`${feedbackUnread} 条新回复`} className="absolute right-1 top-0.5 h-2 w-2 rounded-full bg-red-600" />}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Content area */}
            <div className={tab === 'support' && !activeChangelog ? 'flex min-h-0 flex-1' : 'hidden'}>
                <SullyHelpDesk knowledge={helpDeskKnowledge} />
            </div>
            {hasFeedback && (feedbackOpened || tab === 'feedback') && (
                <Suspense fallback={tab === 'feedback' ? <div className="grid flex-1 place-items-center text-sm text-slate-500">正在加载…</div> : null}>
                    <FeedbackForum active={tab === 'feedback' && !activeChangelog} intent={feedbackIntent} />
                </Suspense>
            )}
            {activeChangelog?.highlights ? (
                <article className="flex-1 overflow-y-auto bg-[#faf7f2] px-6 py-8 text-slate-700">
                    <div className="mx-auto max-w-2xl space-y-7 pb-16">
                        {activeChangelog.highlights.map(item => <section key={item.title}>
                            <h2 className="text-lg font-bold text-slate-800">{item.title}</h2>
                            <p className="mt-2 text-sm leading-7">{item.text}</p>
                        </section>)}
                    </div>
                </article>
            ) : activeChangelog ? (
                <div className="flex-1 bg-[#faf7f2] overflow-hidden">
                    <iframe
                        key={activeChangelog.id}
                        src={activeChangelog.src}
                        title={activeChangelog.title}
                        className="w-full h-full border-0"
                    />
                </div>
            ) : tab === 'support' || tab === 'feedback' ? null : tab === 'faq' ? (
                <div className="flex-1 overflow-y-auto p-5 pb-20 no-scrollbar">
                    {/* Intro Banner */}
                    <div className="bg-gradient-to-r from-pink-100 to-indigo-100 p-5 rounded-3xl mb-6 shadow-sm">
                        <h2 className="text-lg font-bold text-slate-700 mb-2 flex items-center gap-2">
                            <img src={twemojiUrl('1f338')} className="w-5 h-5 inline" alt="" /> 新手必读小贴士 <img src={twemojiUrl('1f338')} className="w-5 h-5 inline" alt="" />
                        </h2>
                        <p className="text-xs text-slate-600 leading-relaxed opacity-90">
                            欢迎使用！遇到问题时，请先查看下方是否已有解答。
                            <br/>
                            （提问前请先阅读公告，便于群友了解情况并提供帮助）
                        </p>
                    </div>

                    {/* FAQ Cards */}
                    <div className="space-y-4">
                        {faq.map((item, index) => (
                            <div key={index} className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 animate-slide-up" style={{ animationDelay: `${index * 50}ms` }}>
                                <div className="flex items-start gap-4">
                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 ${item.color.split(' ')[0]}`}>
                                        <img src={item.icon} className="w-5 h-5 inline" alt="" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h3 className={`text-sm font-bold mb-2 ${item.color.split(' ')[1]}`}>{item.q}</h3>

                                        <div className="space-y-2">
                                            <div className="flex gap-2 items-start">
                                                <span className="text-xs font-bold text-slate-500 shrink-0 mt-0.5">原因:</span>
                                                <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{item.reason}</p>
                                            </div>
                                            <div className="flex gap-2 items-start bg-slate-50 p-2 rounded-lg">
                                                <span className="text-xs font-bold text-green-700 shrink-0 mt-0.5 flex items-center gap-0.5"><Sparkle size={12} weight="fill" /> 解决:</span>
                                                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap font-medium">{item.solution}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="mt-8 text-center text-[11px] text-slate-500">
                        SullyOS·糯米机 Help Center • v1.1
                    </div>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto p-5 pb-20 no-scrollbar">
                    <div className="bg-gradient-to-r from-indigo-100 to-purple-100 p-5 rounded-3xl mb-6 shadow-sm">
                        <h2 className="text-lg font-bold text-slate-700 mb-2 flex items-center gap-2">
                            <img src={twemojiUrl('2728')} className="w-5 h-5 inline" alt="" /> 版本更新记录
                        </h2>
                        <p className="text-xs text-slate-600 leading-relaxed opacity-90">
                            这里存放每一次重要更新的详细说明。点击卡片查看完整内容。
                        </p>
                    </div>

                    <div className="space-y-3">
                        {VISIBLE_CHANGELOG_ENTRIES.map((entry) => (
                            <button
                                key={entry.id}
                                onClick={() => setActiveChangelog(entry)}
                                className={`w-full text-left bg-gradient-to-br ${entry.accent} border rounded-2xl p-4 shadow-sm active:scale-[0.98] transition-transform`}
                            >
                                <div className="flex items-start gap-3">
                                    <div className="w-12 h-12 rounded-2xl bg-white/70 flex items-center justify-center shrink-0 shadow-sm">
                                        <img src={twemojiUrl('1f4d6')} className="w-6 h-6" alt="" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-baseline justify-between gap-1">
                                            <h3 className="text-sm font-bold text-slate-800">{entry.title}</h3>
                                            <span className="text-[11px] text-slate-500 font-mono tracking-tight shrink-0">{entry.date}</span>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">{entry.subtitle}</p>
                                        <div className="mt-2 text-xs font-bold text-indigo-600 flex items-center gap-1">
                                            查看完整更新说明
                                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3"><path d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
                                        </div>
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>

                    <div className="mt-8 text-center text-xs text-slate-500">
                        SullyOS·糯米机 Changelog • 更多版本将在这里陆续归档
                    </div>
                </div>
            )}
        </div>
    );
};

export default FAQApp;
