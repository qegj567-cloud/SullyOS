import CharacterLinkActions from '../components/character/CharacterLinkActions';
import CharacterApiPanel from '../components/character/CharacterApiPanel';
import CharacterSettingsSection from '../components/character/CharacterSettingsSection';
import ProfileTextField from '../components/character/ProfileTextField';
import CharacterStatsPanel from '../components/character/CharacterStatsPanel';
import { characterRemark } from '../utils/characterRemark';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { loadCharacterContextMessages } from '../utils/chatContextRange';

import { generateAvatar } from '../utils/defaultAvatar';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useOS } from '../context/OSContext';
import { AppID, CharacterProfile, CharacterExportData, MemoryFragment, type Worldbook } from '../types';
import { SlidersHorizontal, SpeakerHigh, Books } from '@phosphor-icons/react';
import Modal, { MODAL_DANGER_BUTTON_CLASS, MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../components/os/Modal';
import Switch from '../components/os/Switch';
import SegmentedControl from '../components/os/SegmentedControl';
import { loadCallPreferences } from '../utils/callPreferences';
import { isProactiveCallAllowed } from '../utils/charInvites';
import { trackInviteSwitch } from '../utils/charInviteAnalytics';
import { FIELD_CLASS, FIELD_LABEL_CLASS, FIELD_HELP_CLASS } from '../components/os/fieldStyles';
import BackButton from '../components/os/BackButton';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { useCropPicker } from '../components/os/ImageCropDialog';
import { DB } from '../utils/db';
import { ContextBuilder } from '../utils/context';
import { buildSARMemoryBoundaryInstruction, formatMessageWithTime, formatMessageForPrompt } from '../utils/messageFormat';
import { DEFAULT_ARCHIVE_PROMPTS } from '../components/chat/ChatConstants';
import ImpressionPanel from '../components/character/ImpressionPanel';
import RoomPlatePanel from '../components/character/RoomPlatePanel';
import MemoryArchivist from '../components/character/MemoryArchivist';
import { replaceForceArchived } from '../utils/memoryArchiveIndex';
import MonthlyRecallSetting, { MemoryEyeHelpButton } from '../components/character/MonthlyRecallSetting';
import { resolveLinkedArchives, useLinkedArchives } from '../utils/memoryPalace/linkedArchive';
import { updateStoredMemoryNode } from '../utils/memoryPalace/vectorStore';
import { MemoryNodeDB } from '../utils/memoryPalace/db';
import ChibiStudio, { ChibiShelfPanel } from '../components/character/ChibiStudio';
import TokenImg from '../components/os/TokenImg';
import OverflowRow from '../components/os/OverflowRow';
import { resolveBlobRefsDeep, putImageBlobDeduped } from '../utils/blobRef';
import { characterLaunch } from '../utils/characterLaunch';
import { safeFetchJson, extractContent } from '../utils/safeApi';
import { isTruncatedCompletionAtOutputLimit, outputLimitIncompleteMessage } from '../utils/outputLimit';
import { fetchMiniMaxVoices, MiniMaxVoiceItem } from '../utils/minimaxVoice';
import { resolveMiniMaxApiKey } from '../utils/minimaxApiKey';
import { normalizeElevenLabsVoiceId, synthesizeSpeechElevenLabsDetailed } from '../utils/elevenLabsTts';
import { isElevenLabsV4Model } from '../utils/elevenLabsModels';
import SpeechModelField from '../components/settings/SpeechModelField';
import { resolveFishModel, supportsFishSpeed } from '../utils/fishAudioTts';
import { normalizeUserImpression } from '../utils/impression';
import { parseGeneratedImpression } from '../utils/impressionGeneration';
import { writeBackToCharacter } from '../utils/characterWriteBack';
import { runGeneration } from '../utils/generationRuns';
import { isProviderConsentDeclined } from '../utils/providerConsent';
import { isStillBusy } from '../utils/requestFailure';
import { failureText, memoryRunKey, partialFailure, recallRunInput, rememberRunInput } from '../utils/memoryRuns';
import { useGeneration } from '../hooks/useGeneration';
import { useRunInputs } from '../hooks/useRunInputs';
import GenerationStatus from '../components/os/GenerationStatus';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { COMMON_TIMEZONES } from '../utils/timezone';
import {
    clearTimeAwarenessOverride,
    disableCharacterAmsg2Schedule,
    shouldPromptDisableAmsg2OnTimeAwarenessOff,
} from '../utils/amsg2TimeAwarenessGate';
import { buildWorldbookCatalog, resolveWorldbookCategoryMeta, toMountedWorldbook, WORLDBOOK_DEFAULT_CATEGORY, type WorldbookPackage } from '../utils/worldbook';
import { adoptCardBackgrounds, CARD_BACKGROUND_KEYS, discardStoredImages, embedCardBackgrounds, stripSensitiveCardFields, usableCardBackgrounds } from '../utils/characterCard';
import { useCardBackgroundsDialog } from '../components/character/CardBackgroundsDialog';
import { shareOrDownloadFile } from '../utils/shareExport';
import { readShareText } from '../utils/pngShare';
import { confirmExportSafety } from '../utils/exportGuard';
import { trackDiaryEvent, trackEvent } from '../utils/analytics';
import SearchField from '../components/os/SearchField';
import { matchesSearch } from '../utils/textSearch';
import { useKeptScroll } from '../hooks/useKeptScroll';
import { sortCharacterGroups, GROUP_FILTER_UNGROUPED } from '../components/character/CharacterGroupFilter';
import { sanitizeWorldbookScenes } from '../utils/worldbookScenes';
import {
    EXTERNAL_MEMORY_MAX_CHARS,
    extractExternalMemoryText,
    getExternalMemoryLengthInfo,
    getExternalMemoryOverLimitMessage,
} from '../utils/memoryPalace/externalMemory';

// ── 神经链接 · 列表页视觉件（主题色留白风）────────────────────
// 之前的「星点 + 玻璃饰带 + 华丽头像框」看久了眼花、低端机也重绘卡。
// 改成留白为主的干净版：主题色淡底、圆角方钮、朴素圆头像、素白卡片。
// 神经链接是系统界面，强调色一律用主题色 token（底色按主题色相调淡），不写死紫色，用户换主题色时整页跟着变。
// 无常驻动画 / 无 filter / 无大模糊阴影，既清爽又省电。仅列表页，编辑页不动。

/** 顶栏圆角方钮（squircle）：白底细紫描边 + 线性图标 + 底部小字标签 */
const ToolButton: React.FC<{ label: string; title?: string; onClick: () => void; children: React.ReactNode }> = ({ label, title, onClick, children }) => (
    <button onClick={onClick} title={title} className="flex flex-col items-center gap-1.5 active:scale-90 transition-transform">
        <span className="w-12 h-12 flex items-center justify-center rounded-2xl bg-white border border-primary/25 text-primary shadow-[0_2px_6px_rgba(15,23,42,0.06)]">
            {children}
        </span>
        <span className="text-[11px] text-primary-text font-medium tracking-wider">{label}</span>
    </button>
);

const CharacterCard: React.FC<{
    char: CharacterProfile;
    /** 当前激活（正在聊）的角色走淡紫高亮 */
    active?: boolean;
    onClick: () => void;
    onDelete: (e: React.MouseEvent) => void;
}> = ({ char, active, onClick, onDelete }) => (
    <div
        data-guide={char.id === 'preset-sully-v2' ? 'sully-card' : undefined}
        onClick={onClick}
        className={`relative px-4 py-3.5 rounded-3xl border bg-white transition-colors cursor-pointer group shrink-0 shadow-[0_2px_10px_rgba(15,23,42,0.05)] ${
            active ? 'border-primary/50' : 'border-slate-100 hover:border-primary/30'
        }`}
    >
        <div className="flex items-center gap-4">
            <div className="w-14 h-14 shrink-0 rounded-full overflow-hidden border border-primary/20 bg-primary/5">
                <TokenImg value={char.avatar || generateAvatar(char.name)} className="w-full h-full object-cover" alt={char.name} />
            </div>
            <div className="flex-1 min-w-0 pr-6">
                <h3 className="text-lg font-bold truncate text-slate-800">
                    {char.name}
                </h3>
                <p className="text-xs truncate mt-0.5 text-primary-text">
                    {char.description || '暂无描述'}
                </p>
            </div>
        </div>
        <button
            onClick={onDelete}
            className="before:absolute before:-inset-1.5 before:content-[''] absolute top-1/2 -translate-y-1/2 right-4 w-7 h-7 flex items-center justify-center rounded-full bg-slate-50 border border-slate-100 text-slate-400 hover:text-primary-text hover:border-primary/30 active:scale-90 transition-colors"
        >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
        </button>
    </div>
);

/** 批量总结里失败或停止时没做完的日期，重试只跑它们 */
interface PendingSummaryDays { dates: string[]; promptId: string }

const Character: React.FC<{ profileCharacterId?: string }> = ({ profileCharacterId }) => {
  const { closeApp, openApp, characters, activeCharacterId, setActiveCharacterId, addCharacter, updateCharacter, deleteCharacter, characterGroups, createCharacterGroup, renameCharacterGroup, deleteCharacterGroup, apiConfig, addToast, userProfile, worldbooks, addWorldbook } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const { pickCardBackgrounds, cardBackgroundsDialog } = useCardBackgroundsDialog();
  const launchIntent = profileCharacterId ? null : characterLaunch.peek();
  const [view, setView] = useState<'list' | 'detail'>(() => profileCharacterId || launchIntent ? 'detail' : 'list');
  const [charPage, setCharPage] = useState(0); // 角色列表分页（每页 6 个，仅未建分组时）
  // 搜索时跨分组、跨分页列出结果，不动页码和分组展开状态，清空后回到原处
  const [charSearch, setCharSearch] = useState('');
  const listScroll = useKeptScroll(view === 'list');
  // 分组展开状态：存"已展开"的分组 id（未记录 = 收起）。跨会话记住，key 见下
  const [expandedGroups, setExpandedGroups] = useState<string[]>(() => {
      try {
          const raw = localStorage.getItem('os_char_groups_expanded');
          if (raw) {
              const arr = JSON.parse(raw);
              if (Array.isArray(arr)) return arr;
          }
      } catch {}
      return [GROUP_FILTER_UNGROUPED]; // 首次进入只展开「未分组」，命名分组默认收起
  });
  const toggleGroupExpanded = (id: string) => {
      setExpandedGroups(prev => {
          const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
          try { localStorage.setItem('os_char_groups_expanded', JSON.stringify(next)); } catch {}
          return next;
      });
  };
  const [detailTab, setDetailTab] = useState<'identity' | 'memory' | 'impression' | 'plates' | 'chibi' | 'stats'>(() => launchIntent?.openChibiStudio ? 'chibi' : 'identity');
  // QQ捏人工坊（手办柜）全屏覆盖层
  const [showChibiStudio, setShowChibiStudio] = useState(() => !!launchIntent?.openChibiStudio);
  const [editingId, setEditingId] = useState<string | null>(() => profileCharacterId || launchIntent?.charId || null);
  const formData = characters.find(character => character.id === editingId);
  const linkedMemoryEnabled = !!formData?.memoryPalaceEnabled;
  const archiveMemories = useLinkedArchives(formData?.id, formData?.memories, !profileCharacterId && linkedMemoryEnabled);
  const { memoryPalaceConfig, remoteVectorConfig } = useOS();
  const [expandedMountedBookIds, setExpandedMountedBookIds] = useState<Set<string>>(new Set());
  // 头像 URL 输入的 draft, 不逐字 commit 到 formData.avatar —— 否则每输入一个字符,
  // 所有引用 char.avatar 的 <img> 都会拿到不完整字符串当相对路径请求根目录,
  // 导致打字时疯狂 GET / 和满屏破图. 失焦 / 回车才校验 + commit.
  const [avatarUrlDraft, setAvatarUrlDraft] = useState('');
  // 生活记录被全局隐藏的模块（档案 App 长按页签隐藏）——对应的小开关行直接不显示
  const [hiddenLifeModules, setHiddenLifeModules] = useState<string[]>([]);
  useEffect(() => {
      DB.getLifeRecordSettings()
          .then(s => setHiddenLifeModules(s?.hiddenModules || []))
          .catch(() => {});
  }, []);
  useEffect(() => {
      if (profileCharacterId) return;
      const apply = () => {
          const intent = characterLaunch.consume();
          if (!intent) return;
          if (!characters.some(character => character.id === intent.charId)) { setView('list'); return; }
          setEditingId(intent.charId); setView('detail');
          setDetailTab(intent.detailTab || (intent.openChibiStudio ? 'chibi' : 'identity'));
          setShowChibiStudio(!!intent.openChibiStudio);
      };
      apply();
      return characterLaunch.subscribe(apply);
  }, [characters, profileCharacterId]);
  const cardImportRef = useRef<HTMLInputElement>(null);
  
  // Race Condition Guards
  const editingIdRef = useRef<string | null>(null);
  
  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false); 
  // 云端 amsg2 任务没清干净、本地删除被拦下的角色 → 弹「重试 / 仍然删除」二次确认。
  const [cloudCleanupFailTarget, setCloudCleanupFailTarget] = useState<string | null>(null);
  // 删除要先 await 云端任务取消（名下有 amsg2 任务时），期间锁住按钮防连点。
  const [isDeleting, setIsDeleting] = useState(false);
  const [showTimeAwareAmsgModal, setShowTimeAwareAmsgModal] = useState(false);
  const [isDisablingAmsgFromTimeAware, setIsDisablingAmsgFromTimeAware] = useState(false);
  const [showWorldbookModal, setShowWorldbookModal] = useState(false); // New Modal
  useLocalBackHandler(() => {
      if (showWorldbookModal) setShowWorldbookModal(false);
      else if (!isDisablingAmsgFromTimeAware) setShowTimeAwareAmsgModal(false);
      return true;
  }, 45, !!profileCharacterId && (showTimeAwareAmsgModal || showWorldbookModal));
  // 挂载世界书弹窗：搜索词 + 当前展开的分组（分组默认折叠，避免全量条目一次性渲染卡爆）
  const [wbModalSearch, setWbModalSearch] = useState('');
  const [wbModalExpandedCategory, setWbModalExpandedCategory] = useState<string | null>(null);
  const [showGroupModal, setShowGroupModal] = useState(false); // 角色分组管理
  const [newGroupName, setNewGroupName] = useState('');
  // 编辑页「新建分组并指派」的内联输入
  const [detailGroupDraft, setDetailGroupDraft] = useState<string | null>(null);

  const [importText, setImportText] = useState('');
  const [exportText, setExportText] = useState('');
  const importRun = useGeneration(memoryRunKey.importText(editingId || ''), {
      onSettled: outcome => { if (outcome === 'done') { setShowImportModal(false); setImportText(''); } },
  });
  const importLengthInfo = useMemo(() => getExternalMemoryLengthInfo(importText), [importText]);

  // Batch Summarize State
  const [batchRange, setBatchRange] = useState({ start: '', end: '' });
  const batchRun = useGeneration(memoryRunKey.summarizeRange(editingId || ''), {
      onSettled: outcome => { if (outcome === 'done') setShowBatchModal(false); },
  });

  // Archive Prompts State (shared with ChatApp)
  const [archivePrompts, setArchivePrompts] = useState<{id: string, name: string, content: string}[]>(DEFAULT_ARCHIVE_PROMPTS);
  const [selectedPromptId, setSelectedPromptId] = useState<string>('preset_rational');
  const [editingPrompt, setEditingPrompt] = useState<{id: string, name: string, content: string} | null>(null);
  const [showPromptEditor, setShowPromptEditor] = useState(false);

  // Impression State
  const impressionRun = useGeneration(memoryRunKey.impression(editingId || ''));
  const [isLoadingVoices, setIsLoadingVoices] = useState(false);
  const [isTestingElevenLabsVoice, setIsTestingElevenLabsVoice] = useState(false);
  const [voiceOptions, setVoiceOptions] = useState<Record<'system' | 'voice_cloning' | 'voice_generation', MiniMaxVoiceItem[]>>({
      system: [],
      voice_cloning: [],
      voice_generation: [],
  });

  const handleLoadMiniMaxVoices = async () => {
      const minimaxApiKey = resolveMiniMaxApiKey(apiConfig);
      if (!minimaxApiKey) {
          addToast('请先在设置中填入 MiniMax API Key（未填写时会回退使用通用 API Key）', 'error');
          return;
      }

      setIsLoadingVoices(true);
      try {
          const result = await fetchMiniMaxVoices(minimaxApiKey);
          setVoiceOptions({
              system: result.system_voice,
              voice_cloning: result.voice_cloning,
              voice_generation: result.voice_generation,
          });
          addToast(`已拉取音色：系统 ${result.system_voice.length} / 复刻 ${result.voice_cloning.length} / 文生 ${result.voice_generation.length}`, 'success');
      } catch (e: any) {
          console.error('[MiniMax Voice] load failed', e);
          addToast(e?.message || '拉取 MiniMax 音色失败', 'error');
      } finally {
          setIsLoadingVoices(false);
      }
  };

  const applyVoiceToCharacter = (voice: MiniMaxVoiceItem, source: 'system' | 'voice_cloning' | 'voice_generation') => {
      if (!formData) return;
      handleChange('voiceProfile', {
          ...(formData.voiceProfile || {}),
          provider: 'minimax',
          voiceId: voice.voice_id,
          voiceName: voice.voice_name || '',
          source,
          model: formData.voiceProfile?.model || 'speech-2.8-hd',
          notes: formData.voiceProfile?.notes || '',
      });
      addToast(`已应用音色：${voice.voice_name || voice.voice_id}`, 'success');
      trackEvent('应用音色到角色', { source });
  };

  const handleTestElevenLabsVoice = async () => {
      if (!formData || isTestingElevenLabsVoice) return;
      const voiceId = normalizeElevenLabsVoiceId(formData.voiceProfile?.elevenLabsVoiceId);
      if (!voiceId) {
          addToast('请先填写 ElevenLabs Voice ID', 'info');
          return;
      }
      if (!apiConfig.elevenLabsApiKey?.trim()) {
          addToast('请先在设置 → 语音与写歌 保存 ElevenLabs Key', 'info');
          return;
      }
      setIsTestingElevenLabsVoice(true);
      let previewUrl = '';
      const releasePreviewUrl = () => {
          if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
          previewUrl = '';
      };
      try {
          const previewChar: CharacterProfile = {
              ...formData,
              voiceProfile: { ...(formData.voiceProfile || {}), elevenLabsVoiceId: voiceId },
          };
          const { url } = await synthesizeSpeechElevenLabsDetailed(
              `你好，我是${formData.name || '你的角色'}。现在能听见我的声音吗？`,
              previewChar,
              apiConfig,
          );
          previewUrl = url;
          const audio = new Audio(url);
          audio.onended = releasePreviewUrl;
          audio.onerror = releasePreviewUrl;
          await audio.play();
          addToast('ElevenLabs 试听已开始', 'success');
      } catch (error: any) {
          releasePreviewUrl();
          addToast(error?.message || 'ElevenLabs 试听失败', 'error');
      } finally {
          setIsTestingElevenLabsVoice(false);
      }
  };

  // Load archive prompts from localStorage (shared with ChatApp)
  useEffect(() => {
      const savedPrompts = localStorage.getItem('chat_archive_prompts');
      if (savedPrompts) {
          try {
              const parsed = JSON.parse(savedPrompts);
              const merged = [...DEFAULT_ARCHIVE_PROMPTS, ...parsed.filter((p: any) => !p.id.startsWith('preset_'))];
              setArchivePrompts(merged);
          } catch(e) {}
      }
      const savedId = localStorage.getItem('chat_active_archive_prompt_id');
      if (savedId) setSelectedPromptId(savedId);
  }, []);

  // Sync Ref with State
  useEffect(() => {
      editingIdRef.current = editingId;
      setShowTimeAwareAmsgModal(false);
      // 上次导入没成功的原文跟着角色留着，回来能直接重试
      const pending = editingId && recallRunInput<string>(memoryRunKey.importText(editingId));
      if (pending) setImportText(pending);
  }, [editingId]);

  // 草稿只跟随已保存的头像，输入中的 URL 等到失焦再提交。
  useEffect(() => {
    const av = formData?.avatar || '';
    setAvatarUrlDraft(/^https?:\/\/.+/i.test(av) ? av : '');
  }, [editingId, formData?.avatar]);

  const handleBack = () => {
      if (view === 'detail') {
          setView('list');
          setEditingId(null);
      } else closeApp();
  };

  const handleAddGroup = async () => {
      const name = newGroupName.trim();
      if (!name) return;
      if (characterGroups.some(g => g.name === name)) {
          addToast('已有同名分组', 'error');
          return;
      }
      await createCharacterGroup(name);
      setNewGroupName('');
  };

  // 新建后直接进入这位角色的「设定」。
  const handleAddCharacter = async () => {
      const created = await addCharacter();
      setEditingId(created.id);
      setDetailTab('identity');
      setView('detail');
  };

  const handleChange = (field: keyof CharacterProfile, value: any) => {
      if (editingId) updateCharacter(editingId, { [field]: value });
  };

  // 关闭「聊天 · 时间感知强化」时：主动消息 2.0 依赖现实时间调度与作息，若当前角色正开着 2.0，
  // 默认引导一并停用并清远端排期；用户必须主动点确认才能保留 2.0。
  const handleToggleChatTimeAwareness = () => {
      if (!formData) return;
      if (formData.timeAwarenessEnabled === false) {
          updateCharacter(formData.id, prev => ({
              timeAwarenessEnabled: true,
              activeMsg2Config: clearTimeAwarenessOverride(prev.activeMsg2Config),
          }));
          return;
      }
      if (shouldPromptDisableAmsg2OnTimeAwarenessOff(formData)) {
          setShowTimeAwareAmsgModal(true);
          return;
      }
      handleChange('timeAwarenessEnabled', false);
  };

  const confirmDisableTimeAwarenessAndAmsg2 = async () => {
      if (!formData || isDisablingAmsgFromTimeAware) return;
      const targetChar = characters.find(c => c.id === formData.id) ?? formData;
      const targetId = targetChar.id;
      setIsDisablingAmsgFromTimeAware(true);
      try {
          const outcome = await disableCharacterAmsg2Schedule(targetChar);
          if (outcome.cleanupFailed) {
              addToast('TA 在云端的聊天上下文清除失败，请稍后前往主动消息 2.0 面板重新关闭。', 'error');
          }
          updateCharacter(targetId, prev => ({
              timeAwarenessEnabled: false,
              activeMsg2Config: outcome.applyToConfig(prev.activeMsg2Config),
          }));
          addToast(`已关闭聊天时间感知。${outcome.toastMessage}`, outcome.toastType);
          setShowTimeAwareAmsgModal(false);
      } finally {
          setIsDisablingAmsgFromTimeAware(false);
      }
  };

  const confirmKeepAmsg2WithoutTimeAwareness = () => {
      if (!formData || isDisablingAmsgFromTimeAware) return;
      updateCharacter(formData.id, prev => ({
          timeAwarenessEnabled: false,
          activeMsg2Config: {
              ...(prev.activeMsg2Config ?? { enabled: true }),
              allowWithoutTimeAwareness: true,
          },
      }));
      setShowTimeAwareAmsgModal(false);
      addToast('已关闭聊天时间感知并保留主动消息 2.0（主动消息仍按现实时间运行）。', 'info');
  };

  // Worldbook Logic
  const mountWorldbook = (bookId: string) => {
      if (!formData) return;
      const book = worldbooks.find(b => b.id === bookId);
      if (!book) return;

      const currentBooks = formData.mountedWorldbooks || [];
      if (currentBooks.some(b => b.id === book.id)) {
          addToast('已挂载该世界书', 'info');
          return;
      }

      // CACHE THE CONTENT, include category
      const newBookEntry = toMountedWorldbook(book);
      handleChange('mountedWorldbooks', [...currentBooks, newBookEntry]);
      setShowWorldbookModal(false);
      addToast(`已挂载: ${book.title}`, 'success');
      trackEvent('给角色挂载世界书');
  };

  // Mount entire worldbook (category)
  const mountCategory = (category: string) => {
      if (!formData) return;
      const booksToMount = worldbooks.filter(b => (b.category || WORLDBOOK_DEFAULT_CATEGORY) === category);
      if (booksToMount.length === 0) return;

      const currentBooks = formData.mountedWorldbooks || [];
      const newEntries = [];
      let addedCount = 0;

      for (const book of booksToMount) {
          if (!currentBooks.some(b => b.id === book.id)) {
              newEntries.push(toMountedWorldbook(book));
              addedCount++;
          }
      }

      if (addedCount > 0) {
          handleChange('mountedWorldbooks', [...currentBooks, ...newEntries]);
          addToast(`已挂载「${category}」共 ${addedCount} 条词条`, 'success');
      } else {
          addToast('该本世界书已全部挂载', 'info');
      }
      setShowWorldbookModal(false);
  };

  // Mount all worldbooks in an outer group
  const mountOuterGroup = (groupName: string) => {
      if (!formData) return;
      const booksToMount = worldbooks.filter(b => (b.group || '').trim() === groupName);
      if (booksToMount.length === 0) return;

      const currentBooks = formData.mountedWorldbooks || [];
      const newEntries = [];
      let addedCount = 0;

      for (const book of booksToMount) {
          if (!currentBooks.some(b => b.id === book.id)) {
              newEntries.push(toMountedWorldbook(book));
              addedCount++;
          }
      }

      if (addedCount > 0) {
          handleChange('mountedWorldbooks', [...currentBooks, ...newEntries]);
          addToast(`已整组挂载「${groupName}」共 ${addedCount} 条词条`, 'success');
      } else {
          addToast('该分组内的世界书已全部挂载', 'info');
      }
      setShowWorldbookModal(false);
  };

  const unmountWorldbook = (bookId: string) => {
      if (!formData) return;
      const currentBooks = formData.mountedWorldbooks || [];
      handleChange('mountedWorldbooks', currentBooks.filter(b => b.id !== bookId));
  };

  // 挂载弹窗的分组与世界书目录。必须 useMemo：弹窗没打开时编辑表单每敲一个字不会重复重算。
  const wbModalCatalog = useMemo(() => buildWorldbookCatalog(worldbooks), [worldbooks]);

  // 搜索态：按标题 / 世界书名 / 外层分组名过滤，最多展示前 60 条避免长列表卡顿。
  const WB_SEARCH_LIMIT = 60;
  const wbModalSearchResults = useMemo(() => {
      if (!wbModalSearch.trim()) return null;
      const matched = worldbooks.filter(wb =>
          matchesSearch(`${wb.title} ${wb.category || WORLDBOOK_DEFAULT_CATEGORY} ${wb.group || ''}`, wbModalSearch)
      );
      return { books: matched.slice(0, WB_SEARCH_LIMIT), total: matched.length };
  }, [worldbooks, wbModalSearch]);

  const openWorldbookModal = () => {
      setWbModalSearch('');
      setWbModalExpandedCategory(null);
      setShowWorldbookModal(true);
      trackEvent('打开挂载世界书弹窗');
  };

  // ... (Other handlers unchanged)
  const handleToggleActiveMonth = (year: string, month: string) => {
      if (!formData) return;
      const key = `${year}-${month}`;
      const current = formData.activeMemoryMonths || [];
      const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
      handleChange('activeMemoryMonths', next);
  };

  // 裁剪期间可能从外部换到别的角色，存给打开选图时的那位
  const avatarTargetRef = useRef<string | null>(null);
  const avatarPicker = useCropPicker('角色头像', async blob => {
      const targetId = avatarTargetRef.current;
      if (!targetId) return;
      // 头像存令牌，二进制单独躺在 blob_assets 里；同一张图之前存过就复用它的令牌
      const { token: avatar } = await putImageBlobDeduped(blob);
      await updateCharacter(targetId, { avatar });
      addToast('头像上传成功', 'success');
  });
  
  const handleRefineMonth = async (year: string, month: string, rawText: string, formattedPrompt?: string) => {
      if (!apiConfig.apiKey) { addToast('请先配置 API Key', 'error'); return; }
      if (!formData) return;

      const targetId = formData.id; // LOCK ID
      const key = `${year}-${month}`;
      const previousSummary = formData.refinedMemories?.[key];
      trackEvent('提炼当月核心记忆');

      // Build lightweight character identity context (no memories - we're generating those)
      let identityContext = `[角色身份]\n名字: ${formData.name}\n`;
      if (formData.systemPrompt) identityContext += `核心性格/指令:\n${formData.systemPrompt}\n`;
      if (formData.worldview?.trim()) identityContext += `世界观设定: ${formData.worldview}\n`;
      identityContext += `互动对象: ${userProfile.name}`;
      if (userProfile.bio) identityContext += ` (${userProfile.bio})`;
      identityContext += '\n\n';

      // Gemini 3.1 preview 对"人设堆 3000+ token → 迟到任务句"的 all-in-one user 消息
      // 会静默拒答（completion_tokens=0，代理回 "Token count: N" stub 污染记忆库）。
      // 两条对抗措施一起上：
      //   (A) 任务声明放最前，明确这是总结不是角色扮演
      //   (B) 拆 system+user：规则/身份/任务走 system，原始日记走 user，
      //       让模型看清哪段是指令、哪段是数据
      const taskPreamble = `### 任务（最优先，请先读此段再读后文）
你正在执行"月度记忆精炼"：把 user 消息里提供的【${year}-${month} 每日记忆碎片】压缩成一份简洁的月度核心记忆。
这是**总结写作任务**，不是角色扮演对话——不要进入聊天模式、不要等待对方发言、不要只输出空白或沉默，直接输出总结正文。`;
      const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(rawText);

      const systemContent = formattedPrompt
          ? `${taskPreamble}${sarMemoryBoundary ? `\n\n${sarMemoryBoundary}` : ''}\n\n### 角色视角（仅供写作口吻参考）\n${identityContext}### 详细规则与输出格式\n${formattedPrompt}`
          : `${taskPreamble}${sarMemoryBoundary ? `\n\n${sarMemoryBoundary}` : ''}\n\n### 角色视角（仅供写作口吻参考）\n${identityContext}### 详细规则\n以该角色的第一人称写作，使用与日记相同的语言（中文），输出一段精简的月度核心记忆。`;
      const userContent = rawText;

      const refineUrl = `${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      await runGeneration(memoryRunKey.refineMonth(targetId, key), '正在提炼本月核心记忆', async gen => {
          const t0 = performance.now();
          const data = await safeFetchJson(refineUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
              body: JSON.stringify({
                  model: apiConfig.model,
                  messages: [
                      { role: 'system', content: systemContent },
                      { role: 'user', content: userContent },
                  ],
                  temperature: 0.3,
              }),
              signal: gen.signal,
          }, 0, 0, { appId: 'character', appName: '神经链接', charId: targetId, charName: formData.name, purpose: '月度核心记忆提炼' });
          const dt = Math.round(performance.now() - t0);
          const summary = extractContent(data);
          if (!summary) {
              // 失败时留一条诊断 warn：Gemini 3.1 preview 在某些 prompt 下会静默拒答
              // （completion_tokens=0，代理回 "Token count: N" stub），这些信息能帮
              // 之后快速确认是不是同一个坑复发
              const msg = data?.choices?.[0]?.message;
              const rawContent = typeof msg?.content === 'string' ? msg.content : '';
              const finishReason = data?.choices?.[0]?.finish_reason;
              console.warn(`🧠 [Refine ${year}-${month}] 模型返回空: dt=${dt}ms finish=${finishReason} content.length=${rawContent.length} preview=${rawContent.slice(0, 120)} usage=`, data?.usage);
              throw new Error('模型返回空内容。请重试，或更换模型。');
          }
          // 当月内容在等待期间被手改或删除过，就以那次改动为准：手写的补不回来，生成的可以再点一次
          let changedMeanwhile = false;
          gen.commit();
          const found = await writeBackToCharacter(updateCharacter, targetId, latest => {
              changedMeanwhile = latest.refinedMemories?.[key] !== previousSummary;
              return changedMeanwhile ? {} : { refinedMemories: { ...latest.refinedMemories, [key]: summary } };
          });
          if (!found) addToast('角色已删除，精炼结果未保存', 'info');
          else if (changedMeanwhile) addToast(`${year}年${month}月核心记忆在生成期间已修改，保留修改后的内容`, 'info');
          else addToast(editingIdRef.current === targetId ? `${year}年${month}月记忆精炼完成` : '后台任务完成：记忆已保存到原角色', 'success');
      });
  };

  const handleDeleteMemories = (ids: string[]) => { if (!formData) return; updateCharacter(formData.id, latest => ({ memories: (latest.memories || []).filter(m => !ids.includes(m.id)) })); addToast(`已删除 ${ids.length} 条记忆`, 'success'); };
  const handleUpdateMemory = async (id: string, newSummary: string) => {
      if (!formData) return;
      const targetId = formData.id;
      const memory = formData.memories?.find(item => item.id === id);
      if (linkedMemoryEnabled && memory?.palaceMemoryId) {
          const source = await MemoryNodeDB.getById(memory.palaceMemoryId);
          if (!source || source.charId !== targetId) throw new Error('关联的宫殿记忆已不存在，档案文本仍保留；关闭宫殿后可按传统档案编辑');
          await updateStoredMemoryNode(memory.palaceMemoryId, { content: newSummary }, memoryPalaceConfig.embedding, remoteVectorConfig);
      }
      // In traditional mode an edit becomes an independent archive; re-enabling must not undo it.
      const update = (memories: MemoryFragment[]) => memories.map(item => item.id === id
          ? { ...item, summary: newSummary, palaceMemoryId: linkedMemoryEnabled ? item.palaceMemoryId : undefined } : item);
      updateCharacter(targetId, previous => ({ memories: update(previous.memories || []) }));
      addToast('记忆已更新', 'success');
  };

  /**
   * 按指定日期强制重新总结：读原始聊天记录（忽略 hideBeforeMessageId），LLM 总结，
   * upsert 同日期的 'archive' MemoryFragment（'palace' 自动归档的不动，保持并存）。
   * 这是自动化的兜底路径：即使 4.5 已经被 palace 处理+隐藏+向量化，用户依然能让 AI
   * 重新阅读 4.5 原始聊天做一版手动总结。
   */
  /**
   * @param overridePromptId 用户在 MemoryArchivist 的重总结弹窗里现场选的模板 id；
   *                        没提供则退回到当前 selectedPromptId
   */
  const handleForceArchiveDate = async (dateStr: string, overridePromptId?: string): Promise<void> => {

      if (!apiConfig.apiKey || !formData) { addToast('请先配置 API Key', 'error'); return; }
      const targetId = formData.id;
      await runGeneration(memoryRunKey.summarizeDay(targetId, dateStr), '正在重新总结当天记忆', async gen => {
          const allMsgs = await DB.getMessagesByCharId(targetId, true);
          // 忽略 hideBeforeMessageId —— 这是强制重总结的关键
          const dayMsgs = allMsgs.filter(m => {
              const d = new Date(m.timestamp);
              const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              return key === dateStr;
          });
          if (dayMsgs.length === 0) throw new Error('当天没有可总结的聊天记录。');

          const timeFmt = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
          const rawLog = dayMsgs
              .map(m => formatMessageWithTime(m, formData.name, userProfile.name, timeFmt))
              .join('\n');

          // 模板优先级：override（弹窗现场选）→ 当前 state → 默认 preset
          const effectivePromptId = overridePromptId || selectedPromptId;
          const templateObj = archivePrompts.find(p => p.id === effectivePromptId) || DEFAULT_ARCHIVE_PROMPTS[0];
          const characterContextInput = { char: formData, user: userProfile };
          let prompt = '' + '\n\n' + templateObj.content;
          const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(rawLog);
          if (sarMemoryBoundary) prompt = `${sarMemoryBoundary}\n\n${prompt}`;
          prompt = prompt.replace(/\$\{dateStr\}/g, dateStr);
          prompt = prompt.replace(/\$\{char\.name\}/g, formData.name);
          prompt = prompt.replace(/\$\{userProfile\.name\}/g, userProfile.name);
          prompt = prompt.replace(/\$\{rawLog.*?\}/g, rawLog.substring(0, 200000));

          const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
              body: JSON.stringify({ model: apiConfig.model, messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'memory.summary' }, [{ role: 'user', content: prompt }])), temperature: 0.5, max_tokens: 8000, stream: false }),
              signal: gen.signal,
              __sullyFixedOutputLimit: true,
          }, 0, 0, { appId: 'character', appName: '神经链接', charId: targetId, charName: formData.name, purpose: '单日记忆强制归档' });
          // 半句摘要不存：存成记忆之后补不回来，原来那条也会被它替换掉
          if (isTruncatedCompletionAtOutputLimit(data)) throw new Error(outputLimitIncompleteMessage(true));
          let summary = extractContent(data).replace(/^["']|["']$/g, '');
          if (!summary) throw new Error('模型返回空内容。请重试，或更换模型。');
          gen.commit();

          const newFrag: MemoryFragment = {
              id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              date: dateStr,
              summary,
              mood: 'archive',
          };
          // upsert：同日期的 mood='archive' 替换；'palace' 自动归档不碰
          if (!await writeBackToCharacter(updateCharacter, targetId, latest => ({
              memories: replaceForceArchived(latest.memories || [], newFrag, formData.memories || []),
          }))) {
              addToast('角色已删除，重新总结的结果未保存', 'info');
              return;
          }
          addToast(`${dateStr} 已强制重新总结`, 'success');
      });
  };

  // NEW: Core Memory Handlers
  const handleUpdateRefinedMemory = (year: string, month: string, newContent: string) => {
      if (!formData) return;
      const key = `${year}-${month}`;
      updateCharacter(formData.id, latest => ({ refinedMemories: { ...latest.refinedMemories, [key]: newContent } }));
      addToast('核心记忆已更新', 'success');
  };

  const handleDeleteRefinedMemory = (year: string, month: string) => {
      if (!formData || !formData.refinedMemories) return;
      const key = `${year}-${month}`;
      updateCharacter(formData.id, latest => {
          const rest = { ...latest.refinedMemories };
          delete rest[key];
          return { refinedMemories: rest };
      });
      addToast('核心记忆已删除', 'success');
  };

  const handleExportPreview = async () => { if (!formData) return; let mems: MemoryFragment[]; try { mems = linkedMemoryEnabled ? await resolveLinkedArchives(formData.id, formData.memories || [], true) : (formData.memories || []); } catch { addToast("读取关联记忆失败，请重试", "error"); return; } if (!mems || mems.length === 0) { addToast('暂无记忆数据可导出', 'info'); return; } const sortedMemories = [...mems].sort((a, b) => a.date.localeCompare(b.date)); let text = `【角色档案】\nName: ${formData.name}\nExported: ${new Date().toLocaleString()}\n\n`; if (formData.refinedMemories) { text += `=== 核心记忆 ===\n`; Object.entries(formData.refinedMemories).sort().forEach(([k, v]) => { text += `[${k}]: ${v}\n`; }); text += `\n=== 详细日志 ===\n`; } let currentYear = '', currentMonth = ''; sortedMemories.forEach(mem => { const match = mem.date.match(/(\d{4})[-/年](\d{1,2})/); if (match) { const y = match[1], m = match[2]; if (y !== currentYear) { text += `\n[ ${y}年 ]\n`; currentYear = y; currentMonth = ''; } if (m !== currentMonth) { text += `\n-- ${parseInt(m)}月 --\n\n`; currentMonth = m; } } text += `${mem.date} ${mem.mood ? `(#${mem.mood})` : ''}\n${mem.summary}\n\n--------------------------\n\n`; }); setExportText(text); setShowExportModal(true); navigator.clipboard.writeText(text).then(() => addToast('内容已自动复制到剪贴板', 'info')).catch(() => {}); };
  const handleExportMemoryFile = async () => {
      if (!exportText) return;
      try {
          const result = await shareOrDownloadFile({
              content: exportText,
              fileName: `${formData?.name || 'character'}_memories.txt`,
              mimeType: 'text/plain;charset=utf-8',
              shareTitle: '记忆档案',
          });
          addToast(result === 'shared' ? '已打开记忆档案分享面板' : '记忆档案已导出', 'success');
      } catch (error) {
          console.error('Memory export failed', error);
          addToast('文件导出失败，请直接复制文本', 'error');
      }
  };
  
  const handleImportMemories = async () => { 
      if (!importText.trim() || !apiConfig.apiKey) { addToast('请检查输入内容或 API 设置', 'error'); return; } 
      if (!formData) return;
      if (importLengthInfo.overLimit) {
          addToast(`内容超过 5 万字，建议分 ${importLengthInfo.suggestedBatches} 批导入`, 'error');
          return;
      }
      
      const targetId = formData.id; // LOCK ID
      const runKey = memoryRunKey.importText(targetId);
      trackEvent('执行记忆导入清洗');
      await importRun.run('正在准备清洗', async gen => {
          rememberRunInput(runKey, importText);
          const result = await extractExternalMemoryText(
              importText,
              targetId,
              formData.name,
              userProfile.name,
              {
                  baseUrl: apiConfig.baseUrl,
                  apiKey: apiConfig.apiKey,
                  model: apiConfig.model,
                  signal: gen.signal,
              },
              gen.progress.bind(gen),
          );
          const failedBatch = result.batches.find(batch => !batch.ok);
          if (failedBatch) {
              throw new Error(`第 ${failedBatch.index} / ${failedBatch.total} 批清洗失败，本次未写入任何记忆。原因：${failureText(failedBatch.cause)}`, { cause: failedBatch.cause });
          }
          if (result.memories.length === 0) {
              throw new Error('未整理出可导入的记忆。请检查文本内容。');
          }

          const pad2 = (value: number) => String(value).padStart(2, '0');
          const newMems: MemoryFragment[] = result.memories.map(memory => {
              const date = new Date(memory.createdAt);
              return {
                  id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
                  // content 是保真清洗后的完整事件，不再二次概括成短 summary。
                  summary: memory.content,
                  mood: memory.mood || '记录',
              };
          });
          gen.commit();
          if (!await writeBackToCharacter(updateCharacter, targetId, latest => ({ memories: [...(latest.memories || []), ...newMems] }))) {
              addToast('角色已删除，导入未保存', 'info');
          } else {
              addToast(`已导入 ${newMems.length} 条记忆`, 'success');
          }
          rememberRunInput(runKey, undefined);
      });
  };
  
  /** pending：只补上次失败或停止时没做完的那几天，沿用当时的模板 */
  const handleBatchSummarize = async (pending?: PendingSummaryDays) => {

        if (!formData) return;
        if (!apiConfig.apiKey) { addToast('请先配置 API Key', 'error'); return; }
        
        const targetId = formData.id; // LOCK ID
        const runKey = memoryRunKey.summarizeRange(targetId);
        const promptId = pending?.promptId ?? selectedPromptId;
        trackEvent('执行批量记忆总结');
        
        await batchRun.run('正在读取聊天记录', async gen => {
            const failedDates: string[] = [];
            const rememberPending = (dates: string[]) => rememberRunInput(runKey, dates.length ? { dates, promptId } satisfies PendingSummaryDays : undefined);
            let okCount = 0;
            let lastError: unknown;
            const msgs = await DB.getMessagesByCharId(targetId, true);
            const msgsByDate: Record<string, any[]> = {};
            
            msgs.forEach(m => {
                const d = new Date(m.timestamp);
                const year = d.getFullYear();
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                const dateStr = `${year}-${month}-${day}`;
                
                if (pending) {
                    if (!pending.dates.includes(dateStr)) return;
                } else if ((batchRange.start && dateStr < batchRange.start) || (batchRange.end && dateStr > batchRange.end)) return;
                
                if (!msgsByDate[dateStr]) msgsByDate[dateStr] = [];
                msgsByDate[dateStr].push(m);
            });

            const dates = Object.keys(msgsByDate).sort();
            if (dates.length === 0) throw new Error('所选日期内没有聊天记录。请调整日期范围。');

            await gen.wait(injectMemoryPalace(formData));
            const characterContextInput = { char: formData, user: userProfile };

            for (let i = 0; i < dates.length; i++) {
                const date = dates[i];
                gen.signal.throwIfAborted();
                gen.progress(`正在总结 ${date}（${i + 1} / ${dates.length}）`);
                // 停在这一天也接得上：已完成的日期不再重跑，免得同一天记两份
                rememberPending([...failedDates, ...dates.slice(i)]);
                
                const dayMsgs = msgsByDate[date];
                const timeFmt = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
                const rawLog = dayMsgs
                    .map(m => formatMessageWithTime(m, formData.name, userProfile.name, timeFmt))
                    .join('\n');

                // Use selected template (same as ChatApp) with variable substitution
                const templateObj = archivePrompts.find(p => p.id === promptId) || DEFAULT_ARCHIVE_PROMPTS[0];
                let prompt = '' + '\n\n' + templateObj.content;
                const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(rawLog);
                if (sarMemoryBoundary) prompt = `${sarMemoryBoundary}\n\n${prompt}`;
                prompt = prompt.replace(/\$\{dateStr\}/g, date);
                prompt = prompt.replace(/\$\{char\.name\}/g, formData.name);
                prompt = prompt.replace(/\$\{userProfile\.name\}/g, userProfile.name);
                prompt = prompt.replace(/\$\{rawLog.*?\}/g, rawLog.substring(0, 200000));

                try {
                    const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                        body: JSON.stringify({
                            model: apiConfig.model,
                            messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'memory.summary' }, [{ role: "user", content: prompt }])),
                            max_tokens: 8000,
                            temperature: 0.5
                        }),
                        signal: gen.signal,
                        __sullyFixedOutputLimit: true,
                    }, 0, 0, { appId: 'character', appName: '神经链接', charId: targetId, charName: formData.name, purpose: '批量记忆总结' });
                    // 半句摘要不存，同样算这天失败
                    if (isTruncatedCompletionAtOutputLimit(data)) throw new Error(outputLimitIncompleteMessage(true));
                    const summary = extractContent(data).replace(/^["']|["']$/g, '').trim();
                    if (!summary) throw new Error('模型返回空内容。请重试，或更换模型。');
                    gen.signal.throwIfAborted();
                    // 每完成一天就写入：几十天要跑很久，中途停止、刷新或后面出错都不影响已完成的
                    const fragment: MemoryFragment = { id: `mem-${Date.now()}-${Math.random()}`, date, summary, mood: 'auto' };
                    if (!await writeBackToCharacter(updateCharacter, targetId, latest => ({ memories: [...(latest.memories || []), fragment] }))) {
                        rememberRunInput(runKey, undefined);
                        addToast('角色已删除，批量总结已停止', 'info');
                        return;
                    }
                    okCount++;
                    // 写入后马上划掉这一天：停止可能落在写入途中或下面的间隔里
                    rememberPending([...failedDates, ...dates.slice(i + 1)]);
                } catch (e) {
                    // 单天失败不影响后面的日期，最后一并说明；停止、未同意向服务商发送则整批结束
                    gen.signal.throwIfAborted();
                    if (isProviderConsentDeclined(e)) throw e;
                    console.warn(`[批量总结] ${date} 未完成`, e);
                    failedDates.push(date);
                    lastError = e;
                    // 服务商一直忙：后面的日期不再试，一起记为未完成，点「重试」接着跑
                    if (isStillBusy(e)) { failedDates.push(...dates.slice(i + 1)); break; }
                }
                await new Promise(r => setTimeout(r, 500));
            }

            rememberPending(failedDates);
            gen.signal.throwIfAborted();
            if (failedDates.length) throw partialFailure({ done: okCount, failed: failedDates.length, unit: '天', error: lastError, which: failedDates });
            addToast(`批量总结完成，已生成 ${okCount} 条记忆`, 'success');
        });
    };
  useRunInputs();
  const pendingSummaryDays = recallRunInput<PendingSummaryDays>(memoryRunKey.summarizeRange(editingId || ''));

  const handleGenerateImpression = async (type: 'initial' | 'update') => {

      if (!formData || !apiConfig.apiKey) {
          addToast('请先配置 API Key', 'error');
          return;
      }
      
      const targetId = formData.id; // LOCK ID
      trackEvent('生成角色印象', { type });
      await impressionRun.run('正在整理印象档案', async gen => {
          rememberRunInput(memoryRunKey.impression(targetId), type);
          const charName = formData.name;
          const boundUser = userProfile;

          // 构建完整角色上下文（包含人设、世界观、用户档案、精炼记忆等宏观信息）
          await injectMemoryPalace(formData);
          const characterContextInput = { char: formData, user: userProfile };

          let messagesToAnalyze = "";

          // 第一层：完整上下文 —— 宏观人格分析的基石
          messagesToAnalyze += `\n【完整角色上下文 (Full Context - 宏观分析的基石)】:\n\n`;

          // 第二层：最近聊天 —— 仅用于检测近期变化
          // 记忆部分已包含在 buildCoreContext 中（精炼月度总结 + 点亮月份的详细记忆），
          // 与聊天时角色能看到的记忆完全一致，不再额外抓取。
          // 重置模式下大幅减少近期聊天的数量，避免近因偏差
          const recentMsgs = await loadCharacterContextMessages(formData).then(messages => messages.slice(-(type === 'initial' ? 15 : 50)));
          const msgText = recentMsgs
              .map(m => formatMessageForPrompt(m, charName, boundUser.name))
              .join('\n');

          if (msgText) messagesToAnalyze += `\n【最近的聊天记录 (Recent Chats - 仅用于检测近期变化)】:\n${msgText}\n`;
          const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(messagesToAnalyze);

          // 重置时不传旧印象，避免模型锚定在旧内容上
          const normalizedCurrentImpression = normalizeUserImpression(formData.impression);
          const currentProfileJSON = (type === 'initial') ? "null" : (normalizedCurrentImpression ? JSON.stringify(normalizedCurrentImpression, null, 2) : "null");
          const isInitialGeneration = type === 'initial' || !normalizedCurrentImpression;
          
          const listInstruction = isInitialGeneration ? `"项目1", "项目2"` : `"保留旧项目", "新项目"`;
          const changesInstruction = isInitialGeneration ? "" : `"描述变化1", "描述变化2"`;

          const prompt = `
当前档案（你过去的观察）
\`\`\`json
${currentProfileJSON}
\`\`\`
${messagesToAnalyze}${sarMemoryBoundary ? `\n${sarMemoryBoundary}\n` : ''}

【重要：语气与视角】
你【就是】"${charName}"。这份档案是你写的【私人笔记】。
因此，所有总结性的字段（如 \`core_values\`, \`summary\`, \`emotion_summary\` 等），【必须】使用你的第一人称（"我"）视角来撰写。

【核心指令：数据层级与权重分配】
1. **完整角色上下文 (Full Context)**: 这是你【最重要的分析基础】。它包含了你的人设、世界观、用户档案、以及你的全部记忆（月度核心总结 + 激活月份的每日详细回忆）。你对TA的核心性格、核心价值观、互动模式、人格特质的判断，必须主要基于这些跨越完整时间线的宏观数据。你必须【平等对待】早期记忆和近期记忆，从整段关系的完整弧线中提炼人格特征。
2. **近期聊天 (Recent Chats)**: 这【仅仅】代表TA当下的状态切片。它的作用【严格限定】在更新 [behavior_profile.emotion_summary] 和 [observed_changes] 两个字段。除非发生了重大事件（如价值观冲突、人生转折），否则【绝对不要】因为最近几次聊天的情绪波动就改变对TA本质人格的判断。
${isInitialGeneration ? `
【重置模式特别指令 - CRITICAL】
这是一次【完全重置】，你需要从零开始，基于所有可用的宏观数据重新构建对TA的完整认知。
- 你的分析必须覆盖从最早记忆到最新记忆的【完整时间跨度】
- 早期记忆和近期记忆拥有【相同的权重】——不要因为某些记忆发生得更近就赋予它们更大的影响
- personality_core、value_map、emotion_schema 必须反映TA在【整段关系中】展现出的稳定特征，而非仅仅是近期状态
- 如果早期记忆和近期记忆中TA的表现有差异，请在 observed_changes 中记录这种演变，但 personality_core 应反映最持久稳定的特质
` : ''}
【反面教材 - 严禁出现】
- ❌ 仅根据最近聊天就总结"TA是一个喜欢讨论XX话题的人" —— 这是把近期话题当成了人格特质
- ❌ personality_core.summary 里出现"最近"、"这几天"等时间限定词 —— summary 应该是跨越所有记忆的宏观总结
- ✅ 正确做法：personality_core 基于完整上下文和长期记忆，observed_changes 基于近期聊天与长期印象的对比

分析指令：五维画像更新 (第一人称视角)
根据【强制对比协议】和你自己的视角，分析新消息，并${isInitialGeneration ? '【生成】' : '【增量更新】'}以下JSON结构。

输出JSON结构v3.0（严格遵守, 不要用markdown代码块包裹，直接返回JSON）
{
  "version": 3.0,
  "lastUpdated": ${Date.now()},
  "value_map": {
    "likes": [${listInstruction}],
    "dislikes": [${listInstruction}],
    "core_values": "..."
  },
  "behavior_profile": {
    "tone_style": "...",
    "emotion_summary": "...",
    "response_patterns": "..."
  },
  "emotion_schema": {
    "triggers": { 
        "positive": [${listInstruction}],
        "negative": [${listInstruction}]
    },
    "comfort_zone": "...",
    "stress_signals": [${listInstruction}]
  },
  "personality_core": {
    "observed_traits": [${listInstruction}],
    "interaction_style": "...",
    "summary": "..."
  },
  "mbti_analysis": {
    "type": "XXXX",
    "reasoning": "...",
    "dimensions": {
        "e_i": 50,
        "s_n": 50,
        "t_f": 50,
        "j_p": 50
    }
  },
  "observed_changes": [
    ${changesInstruction}
  ]
}
注意：observed_changes 的每一项必须是纯字符串（string），例如 ["最近变得更开朗了", "开始主动分享日常"]。严禁使用对象格式如 {"period": "...", "description": "..."}。`;

          const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
              method: 'POST',
              // parseGeneratedImpression 自己认「达到输出上限」并给了专门的提示
              __sullyAllowEmptyOutput: true,
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
              body: JSON.stringify({
                  model: apiConfig.model,
                  messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'memory.impression' }, [{ role: "user", content: prompt }])),
                  max_tokens: 8000,
                  temperature: 0.5,
                  // 与「设置 → API → 流式输出」保持一致，不在印象功能里强制覆盖用户选择。
                  // 流式响应由 safeResponseJson 拼回完整对象，下游 extractContent 无需改动。
                  stream: apiConfig.stream === true
              }),
              signal: gen.signal,
          }, 0, 0, { appId: 'character', appName: '神经链接', charId: targetId, charName, purpose: '生成用户印象档案' });
          const parsed = parseGeneratedImpression(data);
          gen.commit();

          if (!await writeBackToCharacter(updateCharacter, targetId, () => ({ impression: parsed }))) {
              addToast('角色已删除，印象档案未保存', 'info');
          } else if (editingIdRef.current === targetId) {
              addToast(isInitialGeneration ? '印象档案已生成' : '印象档案已更新', 'success');
          } else {
              addToast('后台任务完成：印象已更新到原角色', 'success');
          }

      });
  };

  // 真正执行删除。新版 Worker 先停用云端归属，清理操作受理后才放行本地删除，
  // 清不掉返回 cloud-cleanup-failed 且本地未删 → 转进「重试 / 仍然删除」弹窗；
  // force=true 是用户在那个弹窗里选了「仍然删除」，放行本地删除。
  const runDeleteCharacter = async (targetId: string, force = false) => {
      setIsDeleting(true);
      try {
          const result = await deleteCharacter(targetId, force ? { force: true } : undefined);
          if (result.status === 'cloud-cleanup-failed') {
              setCloudCleanupFailTarget(targetId);
              return;
          }
          setCloudCleanupFailTarget(null);
          addToast(result.cloudUnconfirmed ? '本地角色已删除，云端清理未确认，请前往「设置」中的云端数据管理重试。' : result.cloudPending ? '角色已删除，云端清理已受理，可在「设置」中查看进度。' : '连接已断开', result.cloudUnconfirmed ? 'error' : 'success');
      } finally {
          setIsDeleting(false);
      }
  };

  // 和删消息共用同一个确认框（useConfirmDialog），不再单独手写一套 Modal。
  const requestDeleteCharacter = async (targetId: string) => {
      if (isDeleting) return;
      const confirmed = await requestConfirm({
          title: '断开连接',
          message: '确定要删除与该角色的所有连接吗？该操作不可恢复，记忆将被清空，仅对 TA 可见的专属表情分类也会一并删除。',
          confirmText: '断开连接',
          variant: 'danger',
      });
      if (confirmed) void runDeleteCharacter(targetId);
  };

  const handleExportCard = async () => {
      if (!formData) return;

      // 设置过背景与场景的角色先让作者勾选要带上的项；关掉弹窗就是不导出
      const offered = CARD_BACKGROUND_KEYS.filter(key => formData[key]);
      const picked = offered.length ? await pickCardBackgrounds('export', formData, offered) : [];
      if (!picked) return;

      const {
          id, memories, refinedMemories, activeMemoryMonths, impression, guidebookInsights,
          ...rest
      } = formData;

      // 只导出「角色」本身：凭据 / 美化 / 语言偏好 / 运行时状态一律剥离，
      // 绝不把发卡人的 API 密钥等私密字段打包进卡里。清单见 utils/characterCard.ts。
      const cardProps = stripSensitiveCardFields(rest, picked);

      const exportData: CharacterExportData = {
          ...cardProps,
          version: 1,
          type: 'sully_character_card'
      };

      // 导出前明文密钥体检 + 二次确认：正常为「安全，可分享」；若意外检出密钥则中止并提示上报。
      if (!(await confirmExportSafety(exportData))) return;

      // 角色身上的图（Q 版形象 sprites、见面皮肤 dateSkinSets）存的是令牌，令牌只有本机认得，
      // 原样导出对方只会拿到一串死字符串、图全空。所以先在一份深拷贝上把令牌换回内嵌的 data URL
      // （resolveBlobRefsDeep 是原地改的，绝不能拿 formData 去喂，那等于把用户自己的角色图改没了）。
      const portableData: CharacterExportData = structuredClone(exportData);
      const skipped = await embedCardBackgrounds(portableData, picked);
      try {
          await resolveBlobRefsDeep(portableData);
      } catch {
          addToast('导出失败：无法读取角色的图片', 'error');
          return;
      }

      // 用弹窗而不是提示条：接着打开的分享编辑器是全屏的，会盖住提示条
      if (skipped.length && !(await requestConfirm({
          title: '部分内容无法导出',
          message: `以下内容将不包含在角色卡中：${skipped.join('、')}`,
          confirmText: '继续导出',
          variant: 'info',
      }))) return;

      trackEvent('导出角色卡', { 背景与场景: !offered.length ? '未设置' : picked.length > skipped.length ? '带了' : '没带' });

      const json = JSON.stringify(portableData, null, 2);
      const fileName = `${formData.name || 'Character'}_Card.json`;

      try {
          const result = await shareOrDownloadFile({
              card: { kind: 'character', title: formData.name, previewUrl: /^(data:|blob:|https?:|\/)/.test(portableData.avatar || '') ? portableData.avatar : undefined },
              content: json,
              fileName,
              mimeType: 'application/json;charset=utf-8',
              shareTitle: '导出角色卡',
          });
          if (result === 'cancelled') return;
          addToast(result === 'shared' ? '已打开角色卡分享面板' : '角色卡已生成并导出', 'success');
      } catch (error: any) { addToast(error?.message || '角色卡导出失败', 'error'); }
  };

  const handleImportCard = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const storedImages: string[] = [];
      try {
          let data: CharacterExportData;
          try {
              data = JSON.parse(await readShareText(file, 'character'));
              if (data?.type !== 'sully_character_card') throw new Error();
          } catch {
              throw new Error('糯米机仅支持导入糯米机专用格式角色卡，无法导入酒馆角色卡。');
          }

          // 导入侧同样剥离凭据 / 美化 / 语言 / 运行时状态：即便对方给的是旧版
          // 角色卡（把 API 密钥等私密字段一起打包了），也不会被写进本地角色，
          // 不会用发卡人的 key / 主题 / 语言偏好覆盖你自己的。清单见 utils/characterCard.ts。
          // 卡里带有背景与场景时由用户勾选要采用的项，值不合格的当作没带。
          const offered = usableCardBackgrounds(data);
          const picked = offered.length ? await pickCardBackgrounds('import', data, offered) : [];
          if (!picked) return;
          const safeData = stripSensitiveCardFields(data, picked);
          const skipped = await adoptCardBackgrounds(safeData, picked, storedImages);

          // Sync mounted worldbooks into the global worldbook app so they
          // appear under their original category (or the character's name
          // as a sensible fallback when the card has no category set).
          const library = new Map(worldbooks.map(book => [book.id, book]));
          const incomingMounted: NonNullable<CharacterProfile['mountedWorldbooks']> = [];
          const fallbackCategory = `${data.name || '导入角色'} 的世界书`;
          let importedWbCount = 0;
          for (const wb of safeData.mountedWorldbooks || []) {
              if (!wb?.id) continue;
              const existing = library.get(wb.id);
              if (existing) {
                  incomingMounted.push(toMountedWorldbook(existing));
                  continue;
              }
              const category = wb.category && wb.category.trim() ? wb.category : fallbackCategory;
              const book: Worldbook = {
                  ...wb,
                  ...resolveWorldbookCategoryMeta(worldbooks, category),
                  scenes: sanitizeWorldbookScenes(wb.scenes),
                  id: wb.id,
                  title: wb.title || '未命名设定',
                  content: wb.content || '',
                  category,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
              };
              await addWorldbook(book);
              library.set(book.id, book);
              incomingMounted.push(toMountedWorldbook(book));
              importedWbCount++;
          }

          const newChar: CharacterProfile = {
              ...safeData,
              id: `char-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
              memories: [],
              refinedMemories: {},
              activeMemoryMonths: [],
              mountedWorldbooks: incomingMounted,
          } as CharacterProfile;

          await DB.saveCharacter(newChar);
          trackEvent('导入角色卡', { 背景与场景: !offered.length ? '卡里没有' : picked.length > skipped.length ? '采用了' : '未采用' });
          // 不要调用 addCharacter()——它不是"刷新"，而是真的新建一个空白
          // "New Character" 并写进 DB，reload 后就会多出一张空白卡。
          // 导入的角色已经存进了 DB（上一行），reload 时 OSContext 会从
          // DB 重新读全部角色，导入的角色自然会出现，无需手动刷新 state。
          // 有内容没能采用时，刷新等到提示条显示完，否则来不及看清是哪几项。
          setTimeout(() => window.location.reload(), skipped.length ? 3000 : 500);

          const wbToastSuffix = importedWbCount > 0 ? `，并同步 ${importedWbCount} 本世界书` : '';
          const skippedSuffix = skipped.length ? `，以下内容无法采用：${skipped.join('、')}` : '';
          addToast(`角色 ${newChar.name} 导入成功${wbToastSuffix}${skippedSuffix}`, skipped.length ? 'info' : 'success');

      } catch (err: any) {
          console.error(err);
          addToast(err.message || '导入失败', 'error');
          await discardStoredImages(storedImages);
      } finally {
          if (cardImportRef.current) cardImportRef.current.value = '';
      }
  };

  return (
    <div className={profileCharacterId ? 'w-full relative' : 'h-full w-full bg-slate-50/30 font-light relative'}>
       {view === 'list' ? (
           <div className="sully-side-bleed flex flex-col h-full animate-fade-in relative"
                style={{ background: 'linear-gradient(180deg, hsl(var(--primary-hue), 30%, 97%) 0%, hsl(var(--primary-hue), 22%, 93%) 100%)' }}>
               {/* safe-area: pt 用 max(3.5rem, 刘海高度)，保呼吸感同时更高刘海设备不被挡 */}
               <div className="px-6 pb-4 shrink-0 flex items-start justify-between" style={{ paddingTop: 'max(3.5rem, var(--chrome-top))' }}>
                   <div className="relative">
                       <span className="absolute -top-3 -left-2 text-primary/50 text-xs select-none">✦</span>
                       <span className="absolute -top-1 left-9 text-primary/30 text-[10px] select-none">✦</span>
                       <h1 className="text-[30px] font-serif font-bold tracking-wide leading-tight text-slate-800">神经链接</h1>
                       <p className="text-xs text-primary-text mt-2">已建立 <span className="font-bold text-primary-text">{characters.length}</span> 个角色连接</p>
                   </div>
                   <div className="flex gap-3 pt-1">
                        <ToolButton label="分组" title="角色分组管理" onClick={() => { setShowGroupModal(true); trackEvent('打开角色分组管理弹窗'); }}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
                            </svg>
                        </ToolButton>
                        <ToolButton label="导入" title="导入角色卡" onClick={() => cardImportRef.current?.click()}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                            </svg>
                        </ToolButton>
                        <ToolButton label="关闭" title="关闭" onClick={closeApp}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                        </ToolButton>
                        <input type="file" ref={cardImportRef} className="hidden" accept=".json,.png,application/json,image/png" onChange={handleImportCard} />
                   </div>
               </div>
               {(characters.length > 10 || charSearch) && (
                   <SearchField value={charSearch} onChange={next => { setCharSearch(next); listScroll.scrollToTop(); }}
                       aria-label="搜索角色" placeholder="搜索角色" className="mx-5 mb-3 shrink-0" />
               )}
               <div {...listScroll.listProps} className="flex-1 overflow-y-auto px-5 pb-20 no-scrollbar flex flex-col gap-3">
                   {(() => {
                       if (charSearch.trim()) {
                           const matched = characters.filter(char => matchesSearch(`${char.name} ${characterRemark(char.description)}`, charSearch));
                           if (!matched.length) return <p className="py-10 text-center text-sm text-slate-500">未找到匹配的角色</p>;
                           return matched.map(char => (
                               <CharacterCard
                                   key={char.id}
                                   char={char}
                                   active={char.id === activeCharacterId}
                                   onClick={() => { setEditingId(char.id); setView('detail'); }}
                                   onDelete={(e) => {
                                       e.stopPropagation();
                                       void requestDeleteCharacter(char.id);
                                   }}
                               />
                           ));
                       }
                       // 建过分组 → 按组折叠展开（不再分页，分组本身就把列表变短了）；
                       // 没建过分组 → 维持原来的分页列表，零变化。
                       if (characterGroups.length > 0) {
                           const knownGroupIds = new Set(characterGroups.map(g => g.id));
                           const sections = [
                               ...sortCharacterGroups(characterGroups).map(g => ({
                                   id: g.id,
                                   name: g.name,
                                   chars: characters.filter(c => c.groupId === g.id),
                               })),
                               {
                                   id: GROUP_FILTER_UNGROUPED,
                                   name: '未分组',
                                   // groupId 指向已删分组的角色也归到未分组，不会凭空消失
                                   chars: characters.filter(c => !c.groupId || !knownGroupIds.has(c.groupId)),
                               },
                           ].filter(s => s.id !== GROUP_FILTER_UNGROUPED || s.chars.length > 0);
                           return (
                               <>
                                   {sections.map(section => {
                                       const expanded = expandedGroups.includes(section.id);
                                       return (
                                           <div key={section.id} className="shrink-0">
                                               {/* 分组条：干净的圆角白卡，左折叠箭头 + 组名 + 数量胶囊，右侧 ">" 指示可展开 */}
                                               <button onClick={() => toggleGroupExpanded(section.id)}
                                                   className={`w-full h-14 flex items-center gap-3 px-5 rounded-2xl bg-white border transition-colors active:scale-[0.99] ${expanded ? 'border-primary/30' : 'border-slate-100 hover:border-primary/30'} shadow-[0_2px_10px_rgba(15,23,42,0.05)]`}>
                                                   <svg viewBox="0 0 12 12" className={`w-3 h-3 text-primary/70 transition-transform ${expanded ? '' : '-rotate-90'}`}>
                                                       <path d="M2 4l4 5 4-5z" fill="currentColor" />
                                                   </svg>
                                                   <span className="text-base font-bold text-slate-700 tracking-wide truncate">{section.name}</span>
                                                   <span className="min-w-[26px] px-2 py-0.5 rounded-full bg-primary/5 text-[12px] text-primary-text text-center font-medium tabular-nums">{section.chars.length}</span>
                                                   <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={`w-4 h-4 ml-auto text-slate-300 transition-transform ${expanded ? 'rotate-90' : ''}`}><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                                               </button>
                                               {expanded && (
                                                   <div className="flex flex-col gap-3 mt-3">
                                                       {section.chars.map(char => (
                                                           <CharacterCard
                                                               key={char.id}
                                                               char={char}
                                                               active={char.id === activeCharacterId}
                                                               onClick={() => { setEditingId(char.id); setView('detail'); }}
                                                               onDelete={(e) => {
                                                                   e.stopPropagation();
                                                                   void requestDeleteCharacter(char.id);
                                                               }}
                                                           />
                                                       ))}
                                                       {section.chars.length === 0 && (
                                                           <div className="text-xs text-primary-text px-3 pb-1">分组暂无角色，请在角色「设定」页中指派</div>
                                                       )}
                                                   </div>
                                               )}
                                           </div>
                                       );
                                   })}
                                   <CharacterLinkActions onCreate={handleAddCharacter} />
                               </>
                           );
                       }
                       const PAGE_SIZE = 6;
                       const totalPages = Math.max(1, Math.ceil(characters.length / PAGE_SIZE));
                       const page = Math.min(charPage, totalPages - 1);
                       const pageChars = characters.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
                       return (
                           <>
                               {pageChars.map(char => (
                                   <CharacterCard
                                       key={char.id}
                                       char={char}
                                       active={char.id === activeCharacterId}
                                       onClick={() => { setEditingId(char.id); setView('detail'); }}
                                       onDelete={(e) => {
                                           e.stopPropagation();
                                           void requestDeleteCharacter(char.id);
                                       }}
                                   />
                               ))}
                               <CharacterLinkActions onCreate={handleAddCharacter} />
                               {totalPages > 1 && (
                                   <div className="flex items-center justify-center gap-3 pt-2 shrink-0">
                                       <button onClick={() => setCharPage(Math.max(0, page - 1))} disabled={page === 0}
                                           className="w-9 h-9 rounded-full bg-white/70 border border-primary/20 shadow-sm flex items-center justify-center text-primary-text disabled:opacity-30 active:scale-90 transition-all">
                                           <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                                       </button>
                                       <span className="text-sm text-primary-text font-medium tabular-nums min-w-[40px] text-center">{page + 1}/{totalPages}</span>
                                       <button onClick={() => setCharPage(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1}
                                           className="w-9 h-9 rounded-full bg-white/70 border border-primary/20 shadow-sm flex items-center justify-center text-primary-text disabled:opacity-30 active:scale-90 transition-all">
                                           <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                                       </button>
                                   </div>
                               )}
                           </>
                       );
                   })()}
               </div>
           </div>
       ) : formData && (
           <div className={profileCharacterId ? 'relative' : 'sully-side-bleed flex flex-col h-full animate-fade-in bg-slate-50/50 relative'}>
               {/* safe-area: OUTER 保留渐变背景 + 模糊 + sticky，安全区和 SullyOS 状态栏由 paddingTop 让位；
                   INNER 不再用 h-32 沉底——那是老的「做高栏 + 内容沉底」状态栏预留写法，会和 chrome-top 叠加出一大块空白。
                   改为内容自然高度、直接贴在 chrome-top 下方。 */}
               {/* 顶栏 paddingTop 用 max(2.75rem, chrome-top) 保底：--chrome-top 较小的环境
                   （无刘海/某些 WebView）下也留出状态栏高度，避免「列表/发消息」贴到状态栏。
                   与列表页及全项目 detail 顶栏惯例（max(rem, var(--chrome-top))）一致。 */}
               {!profileCharacterId && <div className="sully-side-bleed short-kb:hidden bg-gradient-to-b from-white/90 to-transparent backdrop-blur-sm shrink-0 z-40 sticky top-0" style={{ paddingTop: 'max(2.75rem, var(--chrome-top))' }}>
                 <div className="flex flex-col px-5 pt-2 pb-2">
                   <div className="flex justify-between items-center mb-3">
                       <BackButton onClick={handleBack} aria-label="返回角色列表" className="text-slate-600" />
                       <button data-guide={formData.id === 'preset-sully-v2' ? 'sully-message' : undefined} onClick={() => { setActiveCharacterId(formData.id); openApp(AppID.Chat); }} className="text-xs px-3 py-1.5 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-full font-bold shadow-sm flex items-center gap-1 active:scale-95 transition-transform"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M3.105 2.288a.75.75 0 0 0-.826.95l1.414 4.926H16.5a.75.75 0 0 1 0 1.5H3.693l-1.414 4.926a.75.75 0 0 0 .826.95 28.897 28.897 0 0 0 15.293-7.155.75.75 0 0 0 0-1.114A28.897 28.897 0 0 0 3.105 2.288Z" /></svg>发消息</button>
                   </div>
                   <OverflowRow className="flex gap-5 overflow-x-auto whitespace-nowrap no-scrollbar [&>button]:shrink-0 text-sm font-medium text-slate-500 pl-1">
                       <button onClick={() => { setDetailTab('identity'); trackEvent('切换角色详情标签页', { tab: 'identity' }); }} className={`pb-2 transition-colors relative ${detailTab === 'identity' ? 'text-slate-800' : ''}`}>设定{detailTab === 'identity' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full"></div>}</button>
                       <button onClick={() => { setDetailTab('memory'); trackEvent('切换角色详情标签页', { tab: 'memory' }); }} className={`pb-2 transition-colors relative ${detailTab === 'memory' ? 'text-slate-800' : ''}`}>记忆 ({(formData.memories || []).length}){detailTab === 'memory' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full"></div>}</button>
                       <button onClick={() => { setDetailTab('impression'); trackEvent('切换角色详情标签页', { tab: 'impression' }); }} className={`pb-2 transition-colors relative ${detailTab === 'impression' ? 'text-slate-800' : ''}`}>印象{detailTab === 'impression' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full"></div>}</button>
                       <button onClick={() => { setDetailTab('plates'); trackEvent('切换角色详情标签页', { tab: 'plates' }); }} className={`pb-2 transition-colors relative ${detailTab === 'plates' ? 'text-slate-800' : ''}`}>门牌{detailTab === 'plates' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full"></div>}</button>
                       <button onClick={() => { setDetailTab('chibi'); trackEvent('切换角色详情标签页', { tab: 'chibi' }); }} className={`pb-2 transition-colors relative ${detailTab === 'chibi' ? 'text-slate-800' : ''}`}>手办{detailTab === 'chibi' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full"></div>}</button>
                       <button onClick={() => setDetailTab('stats')} className={`pb-2 transition-colors relative ${detailTab === 'stats' ? 'text-slate-800' : ''}`}>角色统计{detailTab === 'stats' && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-full" />}</button>
                   </OverflowRow>
                 </div>
               </div>}
               <div className={profileCharacterId ? 'py-3' : 'flex-1 overflow-y-auto p-5 no-scrollbar pb-10'}>
                   {detailTab === 'identity' && (
                       <div className="space-y-6 animate-fade-in">
                           <div className="flex items-center gap-5">
                               <div className="relative group cursor-pointer w-24 h-24 shrink-0" onClick={() => { avatarTargetRef.current = formData.id; avatarPicker.open(); }}>
                                   <div className="w-full h-full rounded-[2rem] shadow-md bg-white border-4 border-white overflow-hidden relative"><TokenImg value={formData.avatar || generateAvatar(formData.name)} className="w-full h-full object-cover" alt="A" /></div>
                               </div>
                               <div className="min-w-0 flex-1 space-y-3">
                                   <input value={formData.name} onChange={(e) => handleChange('name', e.target.value)} className="w-full bg-transparent py-1 text-xl font-medium text-slate-800 border-b border-slate-200" placeholder="名称" />
                                   <div className="flex min-w-0 items-center gap-2 border-b border-slate-200">
                                       <input value={characterRemark(formData.description)} onChange={(e) => handleChange('description', e.target.value)} className="min-w-0 flex-1 bg-transparent py-1 text-sm text-slate-500 outline-none focus-visible:ring-1 focus-visible:ring-primary" placeholder="输入备注" aria-label="输入备注" />
                                       <div className="flex shrink-0 items-center gap-1.5 py-2 text-xs text-slate-500">
                                           <span>聊天显示</span>
                                           <Switch size="sm" aria-label="聊天显示备注" checked={!!formData.chatShowRemark} onChange={next => handleChange('chatShowRemark', next)} />
                                       </div>
                                   </div>
                                   {/* 头像 URL 入口: 与左侧上传文件平级. 走 draft -> 失焦/回车 commit,
                                       避免逐字 commit 导致所有引用 char.avatar 的 <img> 在打字时疯狂
                                       请求不完整 URL. https URL 会作为主动消息的通知图标传到 worker;
                                       本地上传 (data URL) 仅本地显示, 不进 push payload. */}
                                   <input
                                       type="url"
                                       value={avatarUrlDraft}
                                       onChange={(e) => setAvatarUrlDraft(e.target.value)}
                                       onBlur={() => {
                                           const v = avatarUrlDraft.trim();
                                           // 空 draft 分两种情况:
                                           //  - 当前 avatar 是 https URL: 用户清空 = 想移除这个 URL, commit '' 让头像清空
                                           //  - 当前 avatar 是 data URL / emoji / 空: input 本就为空, 不动 (避免误清已上传的图)
                                           if (!v) {
                                               if (/^https?:\/\//i.test(formData.avatar || '')) {
                                                   handleChange('avatar', '');
                                                   addToast('头像 URL 已移除', 'info');
                                               }
                                               return;
                                           }
                                           try {
                                               const u = new URL(v);
                                               if (!/^https?:$/.test(u.protocol)) throw new Error();
                                           } catch {
                                               addToast('请填写有效的 http(s) 图片链接', 'error');
                                               return;
                                           }
                                           if (v !== formData.avatar) {
                                               handleChange('avatar', v);
                                               addToast('头像 URL 已保存', 'success');
                                           }
                                       }}
                                       onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                       placeholder="或粘贴图片 URL（回车确认）"
                                       className="w-full bg-transparent py-1 text-xs text-slate-500 border-b border-slate-200 placeholder:text-slate-400"
                                   />
                               </div>
                           </div>

                           <div>
                               <label className={FIELD_LABEL_CLASS}>分组</label>
                               <div className="flex gap-2 items-center">
                                   <select
                                       value={formData.groupId && characterGroups.some(g => g.id === formData.groupId) ? formData.groupId : ''}
                                       onChange={e => handleChange('groupId', e.target.value || undefined)}
                                       className={`${FIELD_CLASS} flex-1 appearance-none`}
                                   >
                                       <option value="">未分组</option>
                                       {sortCharacterGroups(characterGroups).map(g => (
                                           <option key={g.id} value={g.id}>{g.name}</option>
                                       ))}
                                   </select>
                                   {detailGroupDraft === null ? (
                                       <button onClick={() => setDetailGroupDraft('')} className="min-h-[44px] px-4 rounded-2xl bg-white text-xs font-bold text-primary-text shadow-sm ring-1 ring-slate-200 active:scale-95 transition-transform shrink-0">＋新建</button>
                                   ) : (
                                       <input
                                           autoFocus
                                           value={detailGroupDraft}
                                           onChange={e => setDetailGroupDraft(e.target.value)}
                                           onBlur={async () => {
                                               const name = detailGroupDraft.trim();
                                               setDetailGroupDraft(null);
                                               if (!name) return;
                                               const existing = characterGroups.find(g => g.name === name);
                                               // 同名分组直接指派进去，不重复创建
                                               const group = existing || await createCharacterGroup(name);
                                               if (group) handleChange('groupId', group.id);
                                           }}
                                           onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                           placeholder="分组名，回车确认"
                                           className={`${FIELD_CLASS} max-w-[9rem] shrink-0`}
                                       />
                                   )}
                               </div>
                           </div>

                           <div>
                               <label className={FIELD_LABEL_CLASS}>核心指令 (System Prompt)</label>
                               <ProfileTextField label="核心指令" expandable={!!profileCharacterId} value={formData.systemPrompt} onChange={(e) => handleChange('systemPrompt', e.target.value)} className={`${FIELD_CLASS} h-40 resize-none vr-reader-scroll`} placeholder="设定..." />
                           </div>

                           <div>
                               <label className={FIELD_LABEL_CLASS}>世界观 / 设定补充 (Worldview & Lore)</label>
                               <ProfileTextField label="世界观 / 设定补充" expandable={!!profileCharacterId}
                                    value={formData.worldview || ''}
                                    onChange={(e) => handleChange('worldview', e.target.value)}
                                    className={`${FIELD_CLASS} h-24 resize-none vr-reader-scroll`}
                                    placeholder="在这个世界里，魔法是存在的..."
                                />
                           </div>

                           <CharacterSettingsSection title="时间感知与时区" summary={formData.customTimezoneEnabled ? formData.customTimezone || '自定义时区' : '跟随本机时区'}>
                           {/* 时间感知 & 时区：三个独立开关，可任意组合（聊天时间感知 / 自定义时区 / 线下时间感知） */}
                           <div className="p-4 space-y-4">
                               <div>
                                   <label className="text-xs font-bold text-primary-text uppercase tracking-widest block">时间感知 & 时区</label>
                                   <p className="text-xs text-slate-500 mt-1 leading-relaxed">以下三个开关相互独立，可任意组合。修改后从下一条回复起生效。</p>
                               </div>

                               {/* 1. 聊天 · 时间感知强化 */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-center justify-between gap-3">
                                       <div className="min-w-0">
                                           <p className="text-xs font-bold text-slate-700">聊天 · 时间感知强化</p>
                                           <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">默认开启。开启后，角色可获知现实时间以及距上次聊天的时长；关闭后不再提供现实时间与消息时间戳，更适合架空剧情。</p>
                                       </div>
                                       <Switch
                                           aria-label="聊天 · 时间感知强化"
                                           checked={formData.timeAwarenessEnabled !== false}
                                           onChange={handleToggleChatTimeAwareness}
                                       />
                                   </div>
                                   {formData.timeAwarenessEnabled === false && formData.activeMsg2Config?.enabled === true && (
                                       <p className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs leading-relaxed text-amber-800">
                                           主动消息 2.0 仍处于开启状态：后台定时与角色作息继续按现实时间（或角色时区）运行，可能与架空剧情时段不一致。
                                       </p>
                                   )}
                               </div>

                               {/* 2. 自定义时区（异国恋等） */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-center justify-between gap-3">
                                       <div className="min-w-0">
                                           <p className="text-xs font-bold text-slate-700">自定义时区</p>
                                           <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">默认关闭（跟随本机）。开启后，角色按所选时区作息，并知晓与你的时差，适合异国恋或角色身处异国的设定。</p>
                                       </div>
                                       <Switch
                                           aria-label="自定义时区"
                                           checked={!!formData.customTimezoneEnabled}
                                           onChange={() => handleChange('customTimezoneEnabled', !formData.customTimezoneEnabled)}
                                       />
                                   </div>
                                   {formData.customTimezoneEnabled && (
                                       <select
                                           value={formData.customTimezone || ''}
                                           onChange={(e) => handleChange('customTimezone', e.target.value)}
                                           className={`${FIELD_CLASS} mt-3`}
                                       >
                                           <option value="">请选择角色所在时区…</option>
                                           {COMMON_TIMEZONES.map(tz => (
                                               <option key={tz.id} value={tz.id}>{tz.label}</option>
                                           ))}
                                       </select>
                                   )}
                               </div>

                               {/* 3. 线下时间感知（约会 / 见面 App） */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-center justify-between gap-3">
                                       <div className="min-w-0">
                                           <p className="text-xs font-bold text-slate-700">线下时间感知（约会）</p>
                                           <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">默认开启。见面时剧情跟随现实时间推进。关闭后剧情脱离现实时间线，更适合纯架空设定。</p>
                                       </div>
                                       <Switch
                                           aria-label="线下时间感知（约会）"
                                           checked={formData.dateTimeAwarenessEnabled !== false}
                                           onChange={() => handleChange('dateTimeAwarenessEnabled', formData.dateTimeAwarenessEnabled === false ? undefined : false)}
                                       />
                                   </div>
                               </div>
                           </div>

                           </CharacterSettingsSection>

                           <CharacterSettingsSection title="生活记录注入" summary={formData.lifeRecordEnabled ? '已开启' : '未开启'}>
                           {/* 生活记录注入：总开关 + 4 个模块小开关（数据在档案 App「生活记录」里维护） */}
                           <div className="p-4 space-y-4">
                               <div>
                                   <label className="text-xs font-bold text-primary-text uppercase tracking-widest block">生活记录注入</label>
                                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">将桌面「生活记录」App 中的饮食、饮水、睡眠、锻炼、待办、生理期、药盒与记账作为潜意识背景注入该角色；你明确提及相关事实时，TA 可代为记录（聊天中会显示卡片，可确认 / 否决）。</p>
                               </div>

                               {/* 总开关 */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-center justify-between gap-3">
                                       <div className="min-w-0">
                                           <p className="text-xs font-bold text-slate-700">总开关</p>
                                           <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">默认关闭。关闭时不注入任何生活记录内容，也不向角色提供代记指令的用法。</p>
                                       </div>
                                        <Switch
                                            aria-label="生活记录注入总开关"
                                            checked={!!formData.lifeRecordEnabled}
                                            onChange={() => { handleChange('lifeRecordEnabled', !formData.lifeRecordEnabled); trackDiaryEvent('开启角色生活记录注入', { state: formData.lifeRecordEnabled ? 'off' : 'on' }); }}
                                        />
                                   </div>
                               </div>

                               {/* 模块小开关（总开关关闭时整体置灰） */}
                               <div className={`border-t border-slate-100 pt-3 space-y-3 ${formData.lifeRecordEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
                                   {([
                                       ['lifeRecordDietEnabled', 'diet', '饮食', '今日餐食与你勾选的关注指标 + 代记「吃了什么」'],
                                       ['lifeRecordExerciseEnabled', 'exercise', '锻炼与手环', '今日 / 本周锻炼、手环步数 + 代记「做了 xx 运动」'],
                                       ['lifeRecordWaterEnabled', 'water', '饮水', '今日饮水进度 + 代记「喝了多少水/茶/咖」'],
                                       ['lifeRecordSleepEnabled', 'sleep', '睡眠与早睡', '睡眠时长与早睡目标 + 代记睡眠情况'],
                                       ['lifeRecordTodoEnabled', 'todo', '待办', '可了解用户本地今天的未完成排期与时段'],
                                       ['lifeRecordPeriodEnabled', 'period', '生理期', '经期状态 / 周期预测 + 代记「来了 / 结束了」'],
                                       ['lifeRecordMedEnabled', 'med', '药盒', '今日用药计划与打卡情况 + 代记「吃了 xx 药」'],
                                       ['lifeRecordExpenseEnabled', 'expense', '记账', '今日收支（与银行 App 打通）+ 代记花费与到账收入'],
                                       ['lifeRecordCustomEnabled', 'custom', '自定义日常', '仅注入你在自定义模块里显式勾选「角色可感知」的项目'],
                                   ] as const).filter(([, moduleKey]) => !hiddenLifeModules.includes(moduleKey)).map(([field, , label, desc]) => (
                                       <div key={field} className="flex items-center justify-between gap-3">
                                           <div className="min-w-0">
                                               <p className="text-xs font-bold text-slate-700">{label}</p>
                                               <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{desc}</p>
                                           </div>
                                           <Switch
                                               aria-label={label}
                                               checked={formData[field] !== false}
                                               onChange={() => handleChange(field, formData[field] === false)}
                                           />
                                       </div>
                                   ))}
                               </div>
                           </div>

                           </CharacterSettingsSection>

                           <CharacterSettingsSection title="应用锁" summary={formData.appLockEnabled ? '已开启' : '未开启'}>
                           {/* 应用锁：允许上锁 + 允许主动上锁（docs/app-lock.md）；能锁哪些在设置页的名单里选 */}
                               <div className="px-4 py-3 flex items-center justify-between gap-3">
                                   <div className="min-w-0">
                                       <p className="text-xs font-bold text-slate-700">允许 TA 上锁</p>
                                       <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">可锁范围请在「设置 › 应用锁」中选择。</p>
                                   </div>
                                   <Switch
                                       aria-label="允许 TA 上锁"
                                       checked={!!formData.appLockEnabled}
                                       onChange={() => { handleChange('appLockEnabled', !formData.appLockEnabled); trackEvent('开启角色应用锁', { state: formData.appLockEnabled ? 'off' : 'on' }); }}
                                   />
                               </div>
                               <div className={`px-4 py-3 flex items-center justify-between gap-3 ${formData.appLockEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
                                   <p className="text-xs font-bold text-slate-700">允许 TA 主动上锁</p>
                                   <Switch
                                       aria-label="允许 TA 主动上锁"
                                       checked={!!formData.appLockProactive}
                                       onChange={() => { handleChange('appLockProactive', !formData.appLockProactive); trackEvent('开启角色主动上锁', { state: formData.appLockProactive ? 'off' : 'on' }); }}
                                   />
                               </div>
                           </CharacterSettingsSection>

                           <CharacterSettingsSection title="主动来电与见面邀请" summary={isProactiveCallAllowed(formData) ? (formData.meetInviteEnabled ? '来电、见面已允许' : '来电已允许') : formData.meetInviteEnabled ? '见面已允许' : '未开启'}>
                           {/* 私聊里打来电话、发见面邀请（docs/character-invites.md）；来电的默认值在电话 App 的「通话偏好」里 */}
                               <div className="px-4 py-3 space-y-2.5">
                                   <div>
                                       <p className="text-xs font-bold text-slate-700">允许 TA 主动来电</p>
                                       <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">默认值在「电话 › 通话偏好」中设置，当前为{loadCallPreferences().proactiveCallDefault ? '允许' : '不允许'}。应用未打开时，来电记为未接。</p>
                                   </div>
                                   <SegmentedControl aria-label="允许 TA 主动来电"
                                       options={[{ value: 'follow', label: '跟随默认' }, { value: 'allow', label: '允许' }, { value: 'deny', label: '不允许' }]}
                                       value={formData.proactiveCall ?? 'follow'}
                                       onChange={(value: 'follow' | 'allow' | 'deny') => { handleChange('proactiveCall', value === 'follow' ? undefined : value); trackInviteSwitch('call', value === 'follow' ? 'follow' : value === 'allow' ? 'on' : 'off'); }}
                                   />
                               </div>
                               <div className="border-t border-slate-100 px-4 py-3 flex items-center justify-between gap-3">
                                   <div className="min-w-0">
                                       <p className="text-xs font-bold text-slate-700">允许 TA 邀请见面</p>
                                       <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">邀请以卡片形式发送，选择「赴约」后进入见面。</p>
                                   </div>
                                   <Switch
                                       aria-label="允许 TA 邀请见面"
                                       checked={!!formData.meetInviteEnabled}
                                       onChange={() => { handleChange('meetInviteEnabled', !formData.meetInviteEnabled); trackInviteSwitch('meet', formData.meetInviteEnabled ? 'off' : 'on'); }}
                                   />
                               </div>
                           </CharacterSettingsSection>

                           <CharacterSettingsSection title="角色语音音色" summary={formData.voiceProfile?.voiceName || '音色与合成参数'}>
                           <div className="p-4 space-y-3">
                               <div className="flex items-center justify-between">
                                   <label className="text-xs font-bold text-primary-text uppercase tracking-widest flex items-center gap-1"><SpeakerHigh size={12} /> 角色语音音色</label>
                                   <div className="flex gap-1.5">
                                       <button
                                           onClick={() => { setActiveCharacterId(formData.id); openApp(AppID.VoiceDesigner); }}
                                           className="text-xs bg-primary/5 text-primary-text px-2 py-1 rounded font-bold hover:bg-primary/10 flex items-center gap-0.5"
                                       >
                                           <SlidersHorizontal size={10} weight="bold" /> 捏声音
                                       </button>
                                       <button
                                           onClick={handleLoadMiniMaxVoices}
                                           className="text-xs bg-primary/5 text-primary-text px-2 py-1 rounded font-bold hover:bg-primary/10 disabled:opacity-60"
                                           disabled={isLoadingVoices}
                                       >
                                           {isLoadingVoices ? '拉取中...' : '拉取可用音色'}
                                       </button>
                                   </div>
                               </div>
                               <p className="text-xs text-slate-500">已有 voice_id 可直接填写，无需查询。配置后，语音合成将直接读取。</p>

                               <div className="border-t border-slate-100 pt-3 space-y-2">
                                   <div className="flex items-baseline justify-between gap-2">
                                       <span className={FIELD_LABEL_CLASS}>MiniMax 合成参数</span>
                                       <span className="text-xs text-slate-500">旧角色默认使用经典参数</span>
                                   </div>
                                   <SegmentedControl aria-label="MiniMax 合成参数"
                                       value={formData.voiceProfile?.minimaxParamVersion === 'natural-v2' ? 'natural-v2' : 'legacy'}
                                       onChange={version => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           minimaxParamVersion: version,
                                       })}
                                       options={[{ value: 'legacy', label: '经典参数' }, { value: 'natural-v2', label: '新版自然参数' }]} />
                                   <p className={FIELD_HELP_CLASS}>
                                       {formData.voiceProfile?.minimaxParamVersion === 'natural-v2'
                                           ? '对齐捏声音试听与聊天、见面、电话参数，保留模型原生韵律，不再自动为每个标点插入停顿。'
                                           : '保留现有自动停顿、参数限幅和动态情感优先规则，历史效果不会改变。'}
                                   </p>
                               </div>

                               <div className="space-y-1">
                                   <input
                                       value={formData.voiceProfile?.voiceId || ''}
                                       onChange={(e) => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           provider: 'minimax',
                                           voiceId: e.target.value,
                                           voiceName: formData.voiceProfile?.voiceName || '',
                                           source: formData.voiceProfile?.source || 'custom',
                                           model: formData.voiceProfile?.model || 'speech-2.8-hd',
                                           notes: formData.voiceProfile?.notes || '',
                                       })}
                                       className={FIELD_CLASS}
                                       placeholder="voice_id（可直接贴）"
                                   />
                                   <SpeechModelField provider="minimax" region={apiConfig.minimaxRegion}
                                       value={formData.voiceProfile?.model || 'speech-2.8-hd'}
                                       onChange={model => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           provider: 'minimax',
                                           voiceId: formData.voiceProfile?.voiceId || '',
                                           voiceName: formData.voiceProfile?.voiceName || '',
                                           source: formData.voiceProfile?.source || 'custom',
                                           model,
                                           notes: formData.voiceProfile?.notes || '',
                                       })}
                                   />
                               </div>

                               {/* 鱼声 Fish Audio 音色：仅当全局语音服务商切到鱼声时生效（设置 → 语音与写歌） */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className={FIELD_LABEL_CLASS}>鱼声 Fish 音色</div>
                                   <input
                                       value={formData.voiceProfile?.fishReferenceId || ''}
                                       onChange={(e) => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           fishReferenceId: e.target.value,
                                       })}
                                       className={FIELD_CLASS}
                                       placeholder="粘贴 reference_id 或整条 fish.audio 链接"
                                   />
                                   <p className={FIELD_HELP_CLASS}>在 fish.audio 选择音色后，可直接粘贴该页面的链接（含 ?modelId=…）或 32 位 id，将自动识别。设置中的语音选择「鱼声 Fish」后，该角色将使用此音色合成；与上方的 MiniMax voice_id 分别保存。</p>
                                   <SpeechModelField provider="fishaudio" follow={resolveFishModel(null, apiConfig)}
                                       value={formData.voiceProfile?.fishModel?.trim() ? resolveFishModel(formData, apiConfig) : ''}
                                       onChange={id => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}), fishModel: id || undefined,
                                       })} />
                               </div>

                               {/* ElevenLabs 音色：角色独立保存，设置页只负责 Key / 模型。 */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-baseline justify-between gap-2">
                                       <div className={FIELD_LABEL_CLASS}>ElevenLabs 音色</div>
                                       <button
                                           type="button"
                                           onClick={() => void handleTestElevenLabsVoice()}
                                           disabled={isTestingElevenLabsVoice}
                                           className="text-xs rounded-lg border border-primary/30 bg-white px-2 py-1 font-bold text-primary-text disabled:opacity-50"
                                       >
                                           {isTestingElevenLabsVoice ? '试听中…' : '试听'}
                                       </button>
                                   </div>
                                   <input
                                       value={formData.voiceProfile?.elevenLabsVoiceId || ''}
                                       onChange={(e) => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           elevenLabsVoiceId: e.target.value,
                                       })}
                                       className={FIELD_CLASS}
                                       placeholder="粘贴 Voice ID 或 ElevenLabs 音色页面链接"
                                   />
                                   <p className={FIELD_HELP_CLASS}>从 ElevenLabs Voices / Voice Library 复制 Voice ID；也可直接粘贴含 voiceId 的页面链接。设置中的语音选择 ElevenLabs 后生效，与 MiniMax、鱼声音色分别保存。</p>
                               </div>

                               {/* 语速：三家 TTS 共用 voiceProfile.speed */}
                               <div className="border-t border-slate-100 pt-3">
                                   <div className="flex items-baseline justify-between">
                                       <label className={FIELD_LABEL_CLASS}>语速</label>
                                       <span className="text-[11px] font-mono text-slate-500">{(formData.voiceProfile?.speed ?? 1).toFixed(2)}×</span>
                                   </div>
                                   <input
                                       type="range"
                                       min={0.5}
                                       max={1.5}
                                       step={0.05}
                                       value={formData.voiceProfile?.speed ?? 1}
                                       onChange={(e) => handleChange('voiceProfile', {
                                           ...(formData.voiceProfile || {}),
                                           speed: parseFloat(e.target.value),
                                       })}
                                       className="w-full accent-primary"
                                   />
                                   <p className={FIELD_HELP_CLASS}>
                                       {apiConfig.ttsProvider === 'elevenlabs' && isElevenLabsV4Model(apiConfig.elevenLabsModel)
                                           ? '当前 ElevenLabs v4 不支持数值语速，此值将保留给其他模型。v4 请用 [measured]、[Quick, light, playful pace] 等 Audio Tags 控制节奏。'
                                           : apiConfig.ttsProvider === 'fishaudio' && !supportsFishSpeed(resolveFishModel(formData, apiConfig))
                                           ? '当前鱼声免费模型不支持调整语速，按 1.0 合成。此数值保留给其他模型。'
                                           : '数值越小，语速越慢；1.0 为正常语速。如语速偏快，可调至 0.85–0.95。MiniMax、鱼声与支持语速参数的 ElevenLabs 模型共用该角色的语速。'}
                                   </p>
                               </div>

                               {(voiceOptions.system.length + voiceOptions.voice_cloning.length + voiceOptions.voice_generation.length) > 0 && (
                                   <div className="space-y-2 pt-1">
                                       {([
                                           ['system', '系统音色'],
                                           ['voice_cloning', '复刻音色'],
                                           ['voice_generation', '文生音色'],
                                       ] as const).map(([source, label]) => {
                                           const list = voiceOptions[source];
                                           if (!list.length) return null;
                                           return (
                                               <div key={source}>
                                                   <div className="text-xs text-slate-500 mb-1">{label}</div>
                                                   <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                                                       {list.slice(0, 50).map((v) => (
                                                           <button
                                                               key={`${source}-${v.voice_id}`}
                                                               onClick={() => applyVoiceToCharacter(v, source)}
                                                               className="w-full text-left px-2 py-1 rounded-xl text-xs border border-slate-200 hover:border-primary/30 hover:bg-primary/5"
                                                           >
                                                               <div className="font-medium text-slate-700 truncate">{v.voice_name || '未命名音色'}</div>
                                                               <div className="text-[11px] text-slate-500 truncate">{v.voice_id}</div>
                                                           </button>
                                                       ))}
                                                   </div>
                                               </div>
                                           );
                                       })}
                                   </div>
                               )}
                           </div>

                               <div className="flex items-center justify-between gap-3 px-4 py-3">
                                   <div>
                                       <span className="text-sm font-medium text-slate-700">允许角色主动发语音</span>
                                       <p className="mt-1 text-xs text-slate-500">开启后，角色在私聊回复时可以选择发语音。关闭时仍可手动将消息转为语音。</p>
                                   </div>
                                   <Switch aria-label="允许角色主动发语音" checked={!!formData.chatVoiceEnabled} onChange={next => handleChange('chatVoiceEnabled', next)} />
                               </div>
                           </CharacterSettingsSection>

                           <CharacterApiPanel key={formData.id} character={formData} onChange={api => handleChange('dialogueApi', api)} />

                           {/* Worldbook Section */}
                           <div>
                               <div className="flex justify-between items-center mb-2 px-1">
                                   <label className="text-xs font-bold text-primary-text uppercase tracking-widest block flex items-center gap-1"><Books size={12} /> 扩展设定 (Worldbooks)</label>
                                   <button onClick={openWorldbookModal} className="text-xs bg-primary/5 text-primary-text px-2 py-1 rounded font-bold hover:bg-primary/10">+ 挂载</button>
                                </div>
                                <div className="space-y-2">
                                   {formData.mountedWorldbooks && formData.mountedWorldbooks.length > 0 ? (
                                       buildWorldbookCatalog(formData.mountedWorldbooks).packages.map(({ category, group, bookDisabled, books }) => (
                                           <details key={category} className={`rounded-2xl border overflow-hidden ${bookDisabled ? 'border-slate-200 bg-slate-50/70' : 'border-primary/10 bg-white'}`} data-mounted-worldbook-group={category}>
                                               <summary className="cursor-pointer px-4 py-3 text-xs font-bold text-slate-700 break-words flex items-center gap-1.5 flex-wrap">
                                                   <span className={bookDisabled ? 'text-slate-400' : 'text-slate-700'}>{category}</span>
                                                   {group && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-primary/5 text-primary-text">{group}</span>}
                                                   {bookDisabled && <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">世界书已停用</span>}
                                                   <span className="font-normal text-slate-500">· {books.length} 条</span>
                                                   {/* 只解除本角色的挂载、可再挂回，放在标题行不加二次确认；阻止冒泡以免顺带展开收起 */}
                                                   <button type="button" onClick={event => {
                                                       event.preventDefault(); event.stopPropagation();
                                                       const ids = new Set(books.map(book => book.id));
                                                       updateCharacter(formData.id, prev => ({ mountedWorldbooks: (prev.mountedWorldbooks || []).filter(book => !ids.has(book.id)) }));
                                                   }} className="relative before:absolute before:-inset-y-2 before:-inset-x-1 before:content-[''] ml-auto py-1 text-xs font-normal text-red-600">整组取消挂载</button>
                                               </summary>
                                               <div className="px-4 pb-3">
                                                   {books.map(wb => <div key={wb.id} className="flex items-start gap-2 border-t border-slate-100 py-2.5">
                                                       <details className="min-w-0 flex-1" onToggle={event => {
                                                           const open = event.currentTarget.open;
                                                           setExpandedMountedBookIds(prev => { const next = new Set(prev); if (open) next.add(wb.id); else next.delete(wb.id); return next; });
                                                       }}>
                                                           <summary className={`cursor-pointer text-xs break-words ${wb.disable || bookDisabled ? 'text-slate-400' : 'text-slate-600'}`}>
                                                               {wb.title}
                                                               {wb.disable && <span className="ml-1.5 text-xs text-slate-500">（词条已停用）</span>}
                                                           </summary>
                                                           {expandedMountedBookIds.has(wb.id) && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-500">{wb.content}</p>}
                                                       </details>
                                                       <button type="button" aria-label={'取消挂载 ' + wb.title} onClick={() => unmountWorldbook(wb.id)} className="relative before:absolute before:-inset-y-2.5 before:-inset-x-2 before:content-[''] shrink-0 px-2 text-xs leading-4 text-slate-500">×</button>
                                                   </div>)}
                                               </div>
                                           </details>
                                       ))
                                   ) : (
                                       <div className="text-center py-4 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-500 text-xs">
                                           暂未挂载任何世界书
                                       </div>
                                   )}
                               </div>
                           </div>

                           {/* Export Card Button */}
                           <div className="pt-4">
                               <button
                                   onClick={handleExportCard}
                                   className="w-full py-4 bg-primary-fill text-on-primary rounded-2xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-primary-fill-focus active:scale-95 transition-all"
                               >
                                   <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                                       <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" />
                                   </svg>
                                   分享 / 导出角色卡
                               </button>
                               <p className="text-xs text-slate-500 text-center mt-2">导出内容不包含记忆库和聊天记录</p>
                           </div>
                       </div>
                   )}
                   
                   {detailTab === 'memory' && (
                       <div className="space-y-4 animate-fade-in">
                           <CharacterSettingsSection title="记忆设置">
                               <MonthlyRecallSetting enabled={formData.monthlyRecallEnabled} onChange={enabled => handleChange('monthlyRecallEnabled', enabled)} />
                               <div className="flex items-center justify-between gap-4 px-4 py-3">
                               <span className="min-w-0">
                                   <span className="block text-sm font-semibold text-slate-700">隐藏 RECALL 指令提示</span>
                                   <span className="mt-1 block text-xs leading-relaxed text-slate-500">只隐藏聊天里的指令提示，不禁止调用。要停用按月查阅，请关闭上方开关。</span>
                               </span>
                               <Switch aria-label="隐藏 RECALL 指令提示" checked={formData.hideMonthlyRecallPrompt !== false} onChange={next => handleChange('hideMonthlyRecallPrompt', next)} />
                               </div>
                           </CharacterSettingsSection>
                           <div className="flex justify-end"><MemoryEyeHelpButton /></div>
                           <div className="flex justify-center gap-2 mb-4">
                               <button onClick={() => { setShowBatchModal(true); trackEvent('打开批量记忆总结弹窗'); }} className="px-4 py-2 bg-white rounded-full text-xs font-semibold text-slate-500 shadow-sm border border-slate-100">批量总结（可指定日期）</button>
                               <button onClick={() => setShowImportModal(true)} className="px-4 py-2 bg-white rounded-full text-xs font-semibold text-slate-500 shadow-sm border border-slate-100">导入/清洗</button>
                               <button onClick={handleExportPreview} className="px-4 py-2 bg-white rounded-full text-xs font-semibold text-slate-500 shadow-sm border border-slate-100">备份</button>
                           </div>
                           {!showBatchModal && <GenerationStatus layout="inline" className="mb-4" generation={batchRun} onRetry={() => void handleBatchSummarize(pendingSummaryDays)} />}
                           {!showImportModal && <GenerationStatus layout="inline" className="mb-4" generation={importRun} onRetry={importText.trim() ? () => void handleImportMemories() : undefined} />}
                           <MemoryArchivist
                               charId={formData.id}
                               memories={archiveMemories}
                               linkedMemoryEnabled={linkedMemoryEnabled}
                               refinedMemories={formData.refinedMemories || {}}
                               activeMemoryMonths={formData.activeMemoryMonths || []}
                               charName={formData.name || ''}
                               userName={userProfile.name}
                               onRefine={handleRefineMonth}
                               onDeleteMemories={handleDeleteMemories}
                               onUpdateMemory={handleUpdateMemory}
                               onToggleActiveMonth={handleToggleActiveMonth}
                               onUpdateRefinedMemory={handleUpdateRefinedMemory}
                               onDeleteRefinedMemory={handleDeleteRefinedMemory}
                               onForceArchiveDate={handleForceArchiveDate}
                               forceArchiveTemplates={archivePrompts}
                               forceArchiveDefaultPromptId={selectedPromptId}
                           />
                       </div>
                   )}

                   {detailTab === 'impression' && (
                       <ImpressionPanel
                           impression={formData.impression}
                           generation={impressionRun}
                           onRetry={() => void handleGenerateImpression(recallRunInput(memoryRunKey.impression(formData.id)) ?? 'update')}
                           onGenerate={handleGenerateImpression}
                           onUpdateImpression={(newImp) => handleChange('impression', newImp)}
                           onDelete={() => handleChange('impression', undefined)}
                       />
                   )}

                   {detailTab === 'chibi' && formData.id && (
                       <ChibiShelfPanel charId={formData.id} onOpen={() => { setShowChibiStudio(true); trackEvent('打开QQ捏人工坊'); }} />
                   )}

                   {detailTab === 'stats' && <CharacterStatsPanel character={formData} user={userProfile} onOpenMemory={() => setDetailTab('memory')} />}

                   {detailTab === 'plates' && formData.id && (
                       <RoomPlatePanel charId={formData.id} userName={userProfile.name} />
                   )}
               </div>
           </div>
       )}
       
       {/* QQ捏人工坊：经 updateCharacter 写 sprites / vrState / specialMomentRecords / chibiStudio，
           详情页的 formData 直接取自角色列表，关闭后自然是最新数据 */}
       {showChibiStudio && formData && (
           <ChibiStudio
               charId={formData.id}
               onClose={() => setShowChibiStudio(false)}
           />
       )}

       {/* Modals ... */}
       <Modal isOpen={showImportModal} title="记忆导入/清洗" onClose={() => setShowImportModal(false)} footer={<><button onClick={handleImportMemories} disabled={importRun.running || importLengthInfo.overLimit} className={MODAL_PRIMARY_BUTTON_CLASS}>{importRun.running ? '正在处理' : importLengthInfo.overLimit ? '请先分批' : '开始执行'}</button></>}>
           <div className="space-y-3">
               <div className="text-xs text-slate-500 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                   适用于从其他应用迁移记忆。最多 5 万字，字数仅在本地统计；AI 仅整理时间与事件结构，不摘要、不合并、不省略原有细节。5 万字以内将自动分批，无需手动拆分。
               </div>
               <GenerationStatus generation={importRun} onRetry={importText.trim() ? () => void handleImportMemories() : undefined} />
               <textarea
                   value={importText}
                   onChange={e => setImportText(e.target.value)}
                   placeholder="在此粘贴需要导入的记忆文本…"
                   className={`${FIELD_CLASS} h-40 resize-none`}
               />
               {importLengthInfo.overLimit && (
                   <div className="text-xs leading-relaxed rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-700">
                       {getExternalMemoryOverLimitMessage(importText)}
                   </div>
               )}
               <div className={`text-right text-[11px] ${importLengthInfo.overLimit ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
                   {importLengthInfo.count.toLocaleString()} / {EXTERNAL_MEMORY_MAX_CHARS.toLocaleString()} 字（本地统计）
               </div>
           </div>
       </Modal>

       <Modal isOpen={showBatchModal} title="批量记忆总结" onClose={() => { setShowBatchModal(false); setShowPromptEditor(false); }} footer={
           <button onClick={() => void handleBatchSummarize()} disabled={batchRun.running} className={MODAL_PRIMARY_BUTTON_CLASS}>{batchRun.running ? '正在总结' : '开始生成'}</button>
       }>
           <div className="space-y-3">
               <GenerationStatus generation={batchRun} onRetry={() => void handleBatchSummarize(pendingSummaryDays)} />
               {!batchRun.running && !batchRun.failure && pendingSummaryDays && (
                   <div className="flex items-center gap-2 rounded-2xl bg-slate-50 py-1.5 pl-3 pr-1.5">
                       <p className="min-w-0 flex-1 text-[13px] leading-5 text-slate-600">上次停止时还有 {pendingSummaryDays.dates.length} 天未总结</p>
                       <button onClick={() => void handleBatchSummarize(pendingSummaryDays)} className="min-h-[40px] shrink-0 rounded-xl bg-white px-3.5 text-[13px] font-bold text-slate-700 ring-1 ring-slate-200 active:scale-95 transition-transform">继续</button>
                   </div>
               )}
               <p className="text-xs text-slate-500">将遍历所有聊天记录，按天使用所选提示词模板生成记忆总结。</p>
               {/* Prompt Selection */}
               <div className="bg-primary/5 p-3 rounded-xl border border-primary/20">
                   <label className="text-xs font-bold text-primary-text uppercase mb-2 block">选择提示词模板</label>
                   <div className="flex flex-col gap-2">
                       {archivePrompts.map(p => (
                           <div key={p.id} onClick={() => { setSelectedPromptId(p.id); localStorage.setItem('chat_active_archive_prompt_id', p.id); }} className={`p-2.5 rounded-lg border cursor-pointer flex items-center justify-between ${selectedPromptId === p.id ? 'bg-white border-primary shadow-sm ring-1 ring-primary' : 'bg-white/50 border-primary/30 hover:bg-white'}`}>
                               <span className={`text-xs font-bold ${selectedPromptId === p.id ? 'text-primary-text' : 'text-slate-600'}`}>{p.name}</span>
                               <div className="flex shrink-0 gap-3">
                                   <button onClick={(e) => { e.stopPropagation(); setEditingPrompt(p); setShowPromptEditor(true); }} className="relative before:absolute before:-inset-y-2.5 before:-left-2 before:-right-1 before:content-[''] text-xs text-slate-600 hover:text-primary-text px-2 py-0.5 rounded bg-slate-100 hover:bg-primary/5">查看</button>
                                   {!p.id.startsWith('preset_') && (
                                       <button onClick={async (e) => {
                                           e.stopPropagation();
                                           const ok = await requestConfirm({
                                               title: `删除模板「${p.name}」？`,
                                               message: '删除后该自定义总结提示词无法恢复。',
                                               confirmText: '确认删除',
                                               variant: 'danger',
                                           });
                                           if (!ok) return;
                                           const next = archivePrompts.filter(ap => ap.id !== p.id);
                                           setArchivePrompts(next);
                                           localStorage.setItem('chat_archive_prompts', JSON.stringify(next.filter(ap => !ap.id.startsWith('preset_'))));
                                           if (selectedPromptId === p.id) setSelectedPromptId('preset_rational');
                                       }} className="relative before:absolute before:-inset-y-2.5 before:-left-2 before:-right-2.5 before:content-[''] text-xs text-red-600 hover:text-red-700 px-1.5 py-0.5 rounded hover:bg-red-50">x</button>
                                   )}
                               </div>
                           </div>
                       ))}
                   </div>
                   <button onClick={() => { const newP = { id: `custom_${Date.now()}`, name: '新自定义模板', content: DEFAULT_ARCHIVE_PROMPTS[0].content }; setEditingPrompt(newP); setShowPromptEditor(true); }} className="mt-2 w-full py-1.5 text-xs font-bold text-primary-text border border-dashed border-primary/50 rounded-lg hover:bg-primary/10">+ 新建自定义提示词</button>
               </div>
               {/* Date Range */}
               <div className="flex gap-2">
                   <div className="flex-1 min-w-0"><label className={FIELD_LABEL_CLASS}>开始日期 (可选)</label><input type="date" value={batchRange.start} onChange={e => setBatchRange({...batchRange, start: e.target.value})} className={FIELD_CLASS} /></div>
                   <div className="flex-1 min-w-0"><label className={FIELD_LABEL_CLASS}>结束日期 (可选)</label><input type="date" value={batchRange.end} onChange={e => setBatchRange({...batchRange, end: e.target.value})} className={FIELD_CLASS} /></div>
               </div>
               <div className="text-xs text-slate-500 bg-slate-50 p-2.5 rounded-xl leading-relaxed">
                   支持变量: <code>{'${dateStr}'}</code>, <code>{'${char.name}'}</code>, <code>{'${userProfile.name}'}</code>, <code>{'${rawLog}'}</code>
               </div>
           </div>
       </Modal>

       {/* Prompt Editor Modal */}
       <Modal isOpen={showPromptEditor} title="编辑提示词" onClose={() => setShowPromptEditor(false)} footer={<button onClick={() => {
           if (!editingPrompt) return;
           const isNew = !archivePrompts.some(p => p.id === editingPrompt.id);
           const next = isNew ? [...archivePrompts, editingPrompt] : archivePrompts.map(p => p.id === editingPrompt.id ? editingPrompt : p);
           setArchivePrompts(next);
           setSelectedPromptId(editingPrompt.id);
           localStorage.setItem('chat_archive_prompts', JSON.stringify(next.filter(p => !p.id.startsWith('preset_'))));
           localStorage.setItem('chat_active_archive_prompt_id', editingPrompt.id);
           setShowPromptEditor(false);
           addToast('提示词已保存', 'success');
       }} className={MODAL_PRIMARY_BUTTON_CLASS}>保存</button>}>
           <div className="space-y-3">
               <input
                   value={editingPrompt?.name || ''}
                   onChange={e => setEditingPrompt(prev => prev ? {...prev, name: e.target.value} : null)}
                   placeholder="预设名称"
                   className={`${FIELD_CLASS} font-bold`}
                   readOnly={editingPrompt?.id.startsWith('preset_')}
               />
               <textarea
                   value={editingPrompt?.content || ''}
                   onChange={e => setEditingPrompt(prev => prev ? {...prev, content: e.target.value} : null)}
                   className={`${FIELD_CLASS} h-64 font-mono resize-none leading-relaxed`}
                   placeholder="输入提示词内容..."
                   readOnly={editingPrompt?.id.startsWith('preset_')}
               />
               {editingPrompt?.id.startsWith('preset_') && (
                   <p className="text-xs text-slate-500 text-center">预设模板不可编辑（仅查看）</p>
               )}
           </div>
       </Modal>

       <Modal isOpen={showExportModal} title="导出文本" onClose={() => setShowExportModal(false)} footer={<div className="flex gap-2 w-full"><button onClick={() => { navigator.clipboard.writeText(exportText); addToast('已复制', 'success'); }} className={`${MODAL_SECONDARY_BUTTON_CLASS} flex-1`}>复制全文</button><button onClick={handleExportMemoryFile} className={`${MODAL_PRIMARY_BUTTON_CLASS} flex-1`}><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" /></svg>导出文件</button></div>}>
           <div className="space-y-2"><div className="text-xs text-slate-500">已自动复制到剪贴板。如果分享失败，请直接手动复制。</div><textarea value={exportText} readOnly className={`${FIELD_CLASS} h-40 font-mono resize-none leading-relaxed select-all`} onClick={(e) => e.currentTarget.select()}/></div>
       </Modal>

        {/* Worldbook Select Modal */}
        <Modal 
            isOpen={showWorldbookModal} 
            title="挂载世界书" 
            onClose={() => setShowWorldbookModal(false)} 
        >
            <div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-3 p-1">
                {worldbooks.length === 0 ? (
                    <div className="text-center text-slate-500 text-xs py-8">
                        暂无世界书，请前往桌面【世界书】App 创建。
                    </div>
                ) : (
                    <>
                        <SearchField
                            value={wbModalSearch}
                            onChange={setWbModalSearch}
                            aria-label="搜索世界书"
                            placeholder="搜索词条标题、世界书名或分组"
                        />
                        {wbModalSearchResults ? (
                            // 搜索态：扁平结果列表
                            <div className="space-y-2">
                                {wbModalSearchResults.books.length === 0 ? (
                                    <div className="text-center text-slate-500 text-xs py-6">未找到匹配的世界书。</div>
                                ) : (
                                    wbModalSearchResults.books.map(wb => {
                                        const isMounted = formData?.mountedWorldbooks?.some(m => m.id === wb.id);
                                        return (
                                            <button
                                                key={wb.id}
                                                onClick={() => !isMounted && mountWorldbook(wb.id)}
                                                disabled={isMounted}
                                                className={`w-full p-3 rounded-xl border text-left transition-all ${isMounted ? 'bg-slate-50 border-slate-200 opacity-50 cursor-not-allowed' : 'bg-white border-primary/20 hover:border-primary/50 shadow-sm active:scale-95'}`}
                                            >
                                                <div className="flex justify-between items-center gap-2">
                                                    <span className="font-bold text-slate-700 text-sm truncate">{wb.title}</span>
                                                    {isMounted && <span className="text-[11px] text-slate-500 shrink-0">已挂载</span>}
                                                </div>
                                                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                                    {wb.group ? `${wb.group} · ` : ''}{wb.category || WORLDBOOK_DEFAULT_CATEGORY}{wb.bookDisabled ? '（已停用）' : ''}
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                                {wbModalSearchResults.total > wbModalSearchResults.books.length && (
                                    <div className="text-center text-xs text-slate-500 py-1">
                                        共 {wbModalSearchResults.total} 条匹配，仅显示前 {wbModalSearchResults.books.length} 条，请继续输入缩小范围。
                                    </div>
                                )}
                            </div>
                        ) : (() => {
                            const renderMountPkg = (pkg: WorldbookPackage) => {
                                const { category, books, bookDisabled } = pkg;
                                const isExpanded = wbModalExpandedCategory === category;
                                return (
                                    <div key={category} className="rounded-xl border border-slate-100 bg-slate-50/50 overflow-hidden">
                                        <div
                                            onClick={() => setWbModalExpandedCategory(isExpanded ? null : category)}
                                            className="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none"
                                        >
                                            <span className={`transition-transform duration-200 text-slate-400 ${isExpanded ? 'rotate-90' : ''}`}>
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5"><path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" /></svg>
                                            </span>
                                            <h4 className={`flex-1 min-w-0 text-xs font-bold truncate ${bookDisabled ? 'text-slate-400' : 'text-slate-600'}`}>{category}</h4>
                                            {bookDisabled && <span className="text-xs px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold shrink-0">已停用</span>}
                                            <span className="text-[11px] text-slate-500 shrink-0">{books.length}</span>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); mountCategory(category); }}
                                                className="relative before:absolute before:-inset-y-2 before:-inset-x-1 before:content-[''] text-xs bg-primary/5 text-primary-text px-2 py-0.5 rounded font-bold hover:bg-primary/10 shrink-0"
                                            >
                                                挂载整本
                                            </button>
                                        </div>
                                        {isExpanded && (
                                            <div className="px-2 pb-2 space-y-2">
                                                {books.map(wb => {
                                                    const isMounted = formData?.mountedWorldbooks?.some(m => m.id === wb.id);
                                                    return (
                                                        <button
                                                            key={wb.id}
                                                            onClick={() => !isMounted && mountWorldbook(wb.id)}
                                                            disabled={isMounted}
                                                            className={`w-full p-3 rounded-xl border text-left transition-all ${isMounted ? 'bg-slate-50 border-slate-200 opacity-50 cursor-not-allowed' : 'bg-white border-primary/20 hover:border-primary/50 shadow-sm active:scale-95'}`}
                                                        >
                                                            <div className="flex justify-between items-center gap-2">
                                                                <span className="font-bold text-slate-700 text-sm truncate">{wb.title}</span>
                                                                {isMounted && <span className="text-[11px] text-slate-500 shrink-0">已挂载</span>}
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            };

                            if (!wbModalCatalog.hasNamedGroups) {
                                return wbModalCatalog.packages.map(renderMountPkg);
                            }

                            return wbModalCatalog.groups.map(section => (
                                <div key={section.key} className="rounded-2xl border border-primary/15 bg-white p-2.5 space-y-2">
                                    <div className="flex items-center justify-between gap-2 px-1">
                                        <span className="text-xs font-bold text-primary-text truncate">
                                            {section.name} <span className="font-normal text-slate-500">· {section.packages.length} 本</span>
                                        </span>
                                        {!section.isUngrouped && (
                                            <button
                                                type="button"
                                                onClick={() => mountOuterGroup(section.name)}
                                                className="relative before:absolute before:-inset-y-2 before:-inset-x-1 before:content-[''] text-xs bg-primary-fill text-on-primary px-2.5 py-0.5 rounded-full font-bold hover:bg-primary-fill-focus shrink-0"
                                            >
                                                挂载全组
                                            </button>
                                        )}
                                    </div>
                                    <div className="space-y-2">
                                        {section.packages.map(renderMountPkg)}
                                    </div>
                                </div>
                            ));
                        })()}
                    </>
                )}
            </div>
        </Modal>

        {/* 角色分组管理 */}
        <Modal isOpen={showGroupModal} title="角色分组管理" onClose={() => { setShowGroupModal(false); setNewGroupName(''); }}>
            <div className="space-y-3">
                <div className="flex gap-2">
                    <input
                        value={newGroupName}
                        onChange={e => setNewGroupName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddGroup(); }}
                        placeholder="新分组名称"
                        className={`${FIELD_CLASS} flex-1`}
                    />
                    <button onClick={handleAddGroup} className="px-4 py-2.5 bg-primary-fill text-on-primary hover:bg-primary-fill-focus text-sm font-bold rounded-2xl active:scale-95 transition-transform shrink-0">添加</button>
                </div>
                {characterGroups.length === 0 ? (
                    <div className="text-center text-xs text-slate-500 py-6">暂无分组。新建分组后，角色列表和各处的角色选择均按分组显示。</div>
                ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto no-scrollbar">
                        {sortCharacterGroups(characterGroups).map(g => (
                            <div key={g.id} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                <input
                                    defaultValue={g.name}
                                    onBlur={e => { const v = e.target.value.trim(); if (v && v !== g.name) renameCharacterGroup(g.id, v); else e.target.value = g.name; }}
                                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                    className="flex-1 min-w-0 bg-transparent text-sm text-slate-700 outline-none border-b border-transparent focus:border-slate-300 py-0.5"
                                />
                                <span className="text-xs text-slate-500 tabular-nums shrink-0">{characters.filter(c => c.groupId === g.id).length} 个角色</span>
                                <button
                                    onClick={async () => {
                                        const ok = await requestConfirm({
                                            title: `删除分组「${g.name}」？`,
                                            message: '分组内的角色不会被删除，仅移回「未分组」。',
                                            confirmText: '删除分组',
                                            variant: 'danger',
                                        });
                                        if (!ok) return;
                                        // 失败的提示由 deleteCharacterGroup 自己给
                                        deleteCharacterGroup(g.id).then(() => addToast(`分组「${g.name}」已删除，组内角色回到未分组`, 'info')); // 失败由全局提示「删除分组失败」
                                    }}
                                    className="relative before:absolute before:-inset-[7px] before:content-[''] p-1.5 rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 transition-all shrink-0"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                                </button>
                            </div>
                        ))}
                    </div>
                )}
                <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 p-2.5 rounded-xl">删除分组不会删除角色，组内角色会回到「未分组」。如需为角色指派分组，请进入角色的「设定」页。</p>
            </div>
        </Modal>


        {/* 云端 amsg2 任务没清干净时删除会被拦下（不然已删角色的推送之后还会弹出来），
            在这里给出重试或强行放行的选择。 */}
        <Modal
            isOpen={!!cloudCleanupFailTarget}
            title="云端清理尚未确认"
            onClose={() => setCloudCleanupFailTarget(null)}
            footer={<div className="flex gap-2 w-full">
                <button
                    onClick={() => { if (cloudCleanupFailTarget && !isDeleting) void runDeleteCharacter(cloudCleanupFailTarget); }}
                    disabled={isDeleting}
                    className={`${MODAL_SECONDARY_BUTTON_CLASS} flex-1`}
                >{isDeleting ? '重试中...' : '重试'}</button>
                <button
                    onClick={() => { if (cloudCleanupFailTarget && !isDeleting) void runDeleteCharacter(cloudCleanupFailTarget, true); }}
                    disabled={isDeleting}
                    className={`${MODAL_DANGER_BUTTON_CLASS} flex-1`}
                >仍然删除</button>
            </div>}
        >
            <p className="text-sm text-slate-600 leading-relaxed py-2">
                TA 的云端数据尚未确认清理（可能因断网或 Worker 无响应），本地角色暂未删除。<br/>
                <span className="text-xs text-red-600 font-bold">若选择「仍然删除」，残留的任务之后仍可能按时推送</span>
                <span className="text-xs text-slate-500">。可前往「设置 → 主动消息 2.0 → 云端数据管理」继续检查。</span>
            </p>
        </Modal>

        <Modal
            isOpen={showTimeAwareAmsgModal}
            title="关闭时间感知将停用主动消息 2.0"
            onClose={() => { if (!isDisablingAmsgFromTimeAware) setShowTimeAwareAmsgModal(false); }}
            footer={<div className="flex flex-col gap-2 w-full">
                <button
                    type="button"
                    onClick={() => void confirmDisableTimeAwarenessAndAmsg2()}
                    disabled={isDisablingAmsgFromTimeAware}
                    className={MODAL_PRIMARY_BUTTON_CLASS}
                >{isDisablingAmsgFromTimeAware ? '停用中...' : '关闭时间感知并停用 2.0'}</button>
                <button
                    type="button"
                    onClick={confirmKeepAmsg2WithoutTimeAwareness}
                    disabled={isDisablingAmsgFromTimeAware}
                    className={MODAL_SECONDARY_BUTTON_CLASS}
                >我已了解影响，保留 2.0</button>
            </div>}
        >
            <div className="space-y-2.5 py-2 text-sm text-slate-600 leading-relaxed">
                <p>
                    主动消息 2.0 按现实时间（或角色时区）定时触发、读取当日作息并安排后续联系，无法跟随架空剧情里的虚拟时间推进。
                </p>
                <p className="text-xs text-slate-500">
                    关闭「聊天 · 时间感知强化」后，默认会一并停用该角色的主动消息 2.0 并取消待发排期；强行保留可能出现早晚问候、作息与剧情时段错乱等问题。
                </p>
            </div>
        </Modal>
        {avatarPicker.element}
        {confirmDialog}
        {cardBackgroundsDialog}
    </div>
  );
};
export default Character;
