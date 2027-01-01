import CollaborationBeautyLibrary from './CollaborationBeautyLibrary';
import { packageHas } from '../../utils/iosPackage';
import type {CollaborationAppearance} from './appearance';
import {COLLABORATION_UI_THEME_CSS} from './themeCss';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowCounterClockwise,
  Briefcase,
  CaretDown,
  CaretLeft,
  CaretRight,
  Check,
  DownloadSimple,
  Eye,
  FileArrowUp,
  FilePdf,
  FileText,
  Folder,
  GearSix,
  ImageSquare,
  List,
  PaperPlaneRight,
  Plus,
  SpinnerGap,
  Stop,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { APIConfig, ApiPreset, CharacterProfile, ChatTheme, CollaborationGlobalStyleBefore, DialogueApiConfig, Emoji, EmojiCategory, GroupProfile, RealtimeConfig, UserProfile } from '../../types';
import { OSPreviewProvider, useOS } from '../../context/OSContext';
import ApiSlotEditor from '../../components/settings/ApiSlotEditor';
import { describeDialogueApi } from '../../utils/characterApi';
import { normalizeApiPreset } from '../../utils/apiConfigNormalize';
import { COLLABORATION_UI_THEMES, THEME_AVATAR_MODE, resolveCollaborationAppearance, validateCollaborationCss, COLLABORATION_CSS_EXAMPLE } from './appearance';
import collaborationAppearanceCss from './appearance.css?inline';
import CssCodeEditor from '../../components/chat/CssCodeEditor';
import BlobRefStyle from '../../components/chat/BlobRefStyle';
import TokenImg from '../../components/os/TokenImg';
import ImageViewer from '../../components/os/ImageViewer';
import OverflowRow from '../../components/os/OverflowRow';
import SearchField from '../../components/os/SearchField';
import { matchesSearch } from '../../utils/textSearch';
import { collaborationOutputLimit } from '../../utils/outputLimit';
import { isAnthropicEndpoint } from '../../utils/llmEndpoint';
import { bucketFewCount, trackEvent } from '../../utils/analytics';
import { processImageToBlob } from '../../utils/file';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { describeImageWithVisionApi } from '../../utils/visionApi';
import { canTransferMessage, loadCollaborationChatHistory, selectCollaborationTransfer } from './chatBridge';
import {
  collaborationProfileFromSlot,
  collaborationProfileToSlot,
  hydrateCollaborationApiSettings,
} from './api';
import { collaborationThinkingPrompt, buildCollaborationContextSnapshot, buildCollaborationTurnMemoryContext, buildLiveCollaborationChatContext } from './context';
import { runCollaborationTurn, isCollaborationApiConfigured, summarizeCollaborationForMemory } from './engine';
import { collaborationBlobToDataUrl, extractSourceFile, isCollaborationImageFile, readCollaborationSource } from './files';
import CollaborationOutcomeCard from './CollaborationOutcomeCard';
import OutputLimitField from './OutputLimitField';
import { readCollaborationDraft, writeCollaborationDraft } from './draft';
import { OUTCOME_LABELS, retryExport, settleReply, trackOutcomes } from './outcomes';
import { streamingReplyText } from './replyWorks';
import { loadGlobalStyleBefore, styleBeforeState, styleScopeOf } from './styleBefore';
import { normalizeCollaborationVisibleText, parseCollaborationMarkdown } from './markdown';
import type { CollaborationInlineSpan } from './markdown';
import { parseCollaborationRichOutput, resolveCollaborationEmoji, sanitizeCollaborationRichOutputSource } from './richOutput';
import { canSynthesizeSpeech, providerUsesRawVoiceMarkup, synthesizeSpeechDetailed } from '../../utils/ttsRouter';
import { CollaborationStore } from './store';
import { lastTurnUserMessage, setLiveTurn, useLiveTurns } from './liveTurns';
import GenerationStatus from '../../components/os/GenerationStatus';
import { generationText, useGeneration } from '../../hooks/useGeneration';
import { getGenerationState, runGeneration, stopGeneration } from '../../utils/generationRuns';
import { changeMakerSelection } from './makerSelection';
import { COLLABORATION_LIBRARY_GROUP_LABELS, collaborationLibraryGroupOf, type CollaborationLibraryGroup } from './chatLibrary';
import {
  buildInstallablePreviewDocument,
  installableToChatTheme,
  installableToCustomAppPackage,
  COLLABORATION_MAKERS,
  COLLABORATION_MAKER_MAP,
  validateInstallableArtifact,
} from './makers';
import BeautyPresetPreview from '../../components/share/BeautyPresetPreview';
import BeautyConfirmDialog from '../../components/share/BeautyConfirmDialog';
import CustomAppSubmitEntry from '../../components/customApps/CustomAppSubmitEntry';
import { CustomWidgetPreview } from '../../components/launcher/CustomWidgetManager';
import { validateCustomWidget } from '../../utils/launcherWidgetTemplate';
import type {
  CollaborationApiProfile,
  CollaborationArtifactFormat,
  CollaborationAvatarMode,
  CollaborationAvatarStyle,
  CollaborationAttachment,
  CollaborationCategory,
  CollaborationChatContextChoice,
  CollaborationContextMessage,
  CollaborationMessage,
  CollaborationInstallableArtifact,
  CollaborationLibraryFile,
  CollaborationMakerKind,
  CollaborationMode,
  CollaborationOutcome,
  CollaborationSession,
  CollaborationSettings,
  CollaborationTransferMessage,
  CollaborationUiTheme,
} from './types';
import {
  DEFAULT_COLLABORATION_SETTINGS,
  collaborationId,
} from './types';

interface CollaborationWindowProps {
  open: boolean;
  character: CharacterProfile;
  user: UserProfile;
  theme: ChatTheme;
  backgroundUrl?: string;
  chatApi: APIConfig;
  apiPresets: ApiPreset[];
  availableModels: string[];
  characters: CharacterProfile[];
  groups: GroupProfile[];
  emojis: Emoji[];
  emojiCategories: EmojiCategory[];
  realtimeConfig?: RealtimeConfig;
  chatCollaborationEnabled: boolean;
  requestedPreviewAssetId?: string | null;
  onRequestedPreviewHandled?: () => void;
  onClose: () => void;
  onSendToChat: (title: string, messages: CollaborationTransferMessage[]) => Promise<void>;
  onInstallArtifact: (artifact: CollaborationInstallableArtifact, targetCharacterId?: string) => Promise<string>;
  /** 换回使用作品之前的样式；没有留底时抛出。 */
  onRestoreStyle: (kind: CollaborationMakerKind, targetCharacterId?: string) => Promise<void>;
  onArchiveToMemory: (summary: string, occurredAt: number, sourceId: string) => Promise<string>;
  onToggleChatCollaboration: (enabled: boolean) => void;
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type SessionFilter = 'active' | 'archived';

const OUTPUT_FORMAT_OPTIONS: Array<{ value: '' | CollaborationArtifactFormat; label: string }> = [
  { value: '', label: '格式：自动' },
  { value: 'docx', label: 'Word (.docx)' },
  { value: 'pdf', label: 'PDF (.pdf)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'txt', label: '纯文本 (.txt)' },
  { value: 'html', label: '网页 (.html)' },
  { value: 'json', label: 'JSON (.json)' },
];

const OUTPUT_FORMAT_LABELS = Object.fromEntries(
  OUTPUT_FORMAT_OPTIONS.filter(option => option.value).map(option => [option.value, option.label]),
) as Record<CollaborationArtifactFormat, string>;

const MODE_LABELS: Record<CollaborationMode, string> = {
  immersive: '沉浸式协同',
  focused: '中度协同',
};

const MODE_DESCRIPTIONS: Record<CollaborationMode, string> = {
  immersive: '与日常聊天使用同一套角色上下文；最近聊天按设置逐轮实时读取。',
  focused: '保留核心人设、5 条相关记忆；也可仅附带 10～20 条最近聊天。',
};

const CHAT_CONTEXT_OPTIONS: Array<{ value: CollaborationChatContextChoice; label: string; hint: string }> = [
  { value: 0, label: '不读取', hint: '仅使用协同窗口' },
  { value: 10, label: '最近 10 条', hint: '更省上下文' },
  { value: 20, label: '最近 20 条', hint: '衔接更完整' },
  { value: 'configured', label: '用户设定范围', hint: '跟随 ChatApp' },
];

const ANALYTICS_UI_THEMES: readonly CollaborationUiTheme[] = ['sully', 'gpt', 'claude', 'gemini', 'kimi', 'deepseek'];
const ANALYTICS_AVATAR_MODES: readonly CollaborationAvatarMode[] = ['theme', 'both', 'character', 'user', 'none'];
const ANALYTICS_AVATAR_STYLES: readonly CollaborationAvatarStyle[] = ['circle', 'rounded', 'portrait'];

const analyticsEnum = (value: string | undefined, allowed: readonly string[], fallback: string): string => (
  value && allowed.includes(value) ? value : fallback
);

const analyticsMakerKind = (value: string | undefined): string => (
  value && Object.prototype.hasOwnProperty.call(COLLABORATION_MAKER_MAP, value) ? value : 'unknown'
);

const shortPreview = (value: string, max = 52): string => {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
};

const readableSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const monthDay = (timestamp: number): string => {
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
};

const collaborationDateRange = (startAt: number, endAt: number): string => {
  const start = monthDay(startAt);
  const end = monthDay(endAt);
  return start === end ? start : `${start}～${end}`;
};

const withAlpha = (color: string | undefined, alpha: number, fallback: string): string => {
  if (!color) return fallback;
  const hex = color.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return color;
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0.18, Math.min(1, alpha))})`;
};

const cloneDefaultSettings = (): CollaborationSettings => ({
  ...DEFAULT_COLLABORATION_SETTINGS,
  immersive: { ...DEFAULT_COLLABORATION_SETTINGS.immersive },
  focused: { ...DEFAULT_COLLABORATION_SETTINGS.focused },
});

const turnKey = (sessionId: string) => `collaboration:${sessionId}`;
const archiveKey = (sessionId: string) => `collaboration:archive:${sessionId}`;

const collaborationMessageTaskText = (message: CollaborationMessage): string => [
  message.content,
  ...(message.attachments || []).map(attachment => attachment.extractedText || ''),
].join('\n').slice(0, 80_000);

const collaborationMessagePreview = (message?: CollaborationMessage): string | undefined => {
  if (!message) return undefined;
  if (message.role === 'assistant') {
    const rich = parseCollaborationRichOutput(message.content);
    const label = rich.text
      || (rich.voice ? '[语音]' : '')
      || (rich.emojiNames.length > 0 ? `[表情包：${rich.emojiNames[0]}]` : '');
    const unresolved = message.outcomes?.find(outcome => outcome.status !== 'done')?.status;
    return shortPreview(label || message.attachments?.[0]?.name || (unresolved && OUTCOME_LABELS[unresolved]) || '已完成');
  }
  return shortPreview(message.content || message.attachments?.[0]?.name || (message.role === 'system' ? '系统提示' : '上传了文件'));
};

const copyCollaborationText = async (text: string): Promise<boolean> => {
  if (!text.trim()) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Older iOS PWAs may expose clipboard but reject it. Fall through.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
};

type CollaborationDialogResult = 'confirm' | 'secondary' | 'destructive' | 'cancel';
type CollaborationDialogTone = 'default' | 'danger' | 'warning';

interface CollaborationDialogRequest {
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  destructiveLabel?: string;
  cancelLabel?: string;
  tone?: CollaborationDialogTone;
}

interface CollaborationDialogState extends CollaborationDialogRequest {
  resolve: (result: CollaborationDialogResult) => void;
}

const CollaborationActionDialog: React.FC<{
  dialog: CollaborationDialogState | null;
  onResolve: (result: CollaborationDialogResult) => void;
}> = ({ dialog, onResolve }) => {
  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onResolve('cancel');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, onResolve]);
  if (!dialog) return null;
  const danger = dialog.tone === 'danger';
  const warning = dialog.tone === 'warning';
  return (
    <div className="absolute inset-0 z-[140] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="collaboration-dialog-title">
      <button type="button" aria-label="关闭确认弹窗" onClick={() => onResolve('cancel')} className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px] animate-[collabFade_.16s_ease-out]" />
      <section className="collab-action-dialog relative mx-3 mb-[max(.75rem,env(safe-area-inset-bottom))] w-[calc(100%-1.5rem)] max-w-[430px] overflow-hidden rounded-[26px] border border-white/65 bg-white/96 shadow-[0_28px_90px_rgba(15,23,42,.28)] backdrop-blur-2xl animate-[collabSheetIn_.22s_cubic-bezier(.2,.8,.2,1)] sm:mb-0 short:flex short:max-h-[calc(100%-1.5rem)] short:flex-col">
        <div className="px-6 pb-5 pt-6 text-left short:min-h-0 short:overflow-y-auto">
          <span className={`grid short:hidden h-11 w-11 place-items-center rounded-[15px] ${danger ? 'bg-rose-50 text-rose-600' : warning ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-700'}`}>
            {danger ? <Trash size={21} weight="fill" /> : <Archive size={21} weight="duotone" />}
          </span>
          <h2 id="collaboration-dialog-title" className="mt-4 short:mt-0 text-[18px] font-semibold tracking-tight text-slate-900">{dialog.title}</h2>
          <p className="mt-2 text-[12px] leading-5 text-slate-500">{dialog.description}</p>
          {dialog.detail && <p className={`mt-3 rounded-[14px] px-3.5 py-3 text-xs leading-[1.65] ${danger ? 'bg-rose-50/80 text-rose-700' : warning ? 'bg-amber-50/80 text-amber-800' : 'bg-slate-50 text-slate-500'}`}>{dialog.detail}</p>}
        </div>
        <div className="shrink-0 border-t border-slate-100 px-3 pb-3 pt-2.5">
          {dialog.confirmLabel && (
            <button type="button" onClick={() => onResolve('confirm')} className={`w-full rounded-[16px] px-4 py-3.5 text-[13px] font-semibold text-white transition active:scale-[.985] ${danger ? 'bg-rose-600 active:bg-rose-700' : warning ? 'bg-amber-600 active:bg-amber-700' : 'bg-slate-900 active:bg-slate-800'}`}>
              {dialog.confirmLabel}
            </button>
          )}
          {dialog.secondaryLabel && (
            <button type="button" onClick={() => onResolve('secondary')} className="mt-1.5 w-full rounded-[16px] px-4 py-3 text-[12px] font-semibold text-slate-600 active:bg-slate-50">
              {dialog.secondaryLabel}
            </button>
          )}
          {dialog.destructiveLabel && (
            <button type="button" onClick={() => onResolve('destructive')} className="mt-1 w-full rounded-[16px] px-4 py-3 text-[12px] font-semibold text-rose-600 active:bg-rose-50">
              {dialog.destructiveLabel}
            </button>
          )}
          <button type="button" onClick={() => onResolve('cancel')} className="mt-0.5 w-full rounded-[16px] bg-slate-50 px-4 py-3 text-[12px] font-semibold text-slate-700 active:bg-slate-100">
            {dialog.cancelLabel || '取消'}
          </button>
        </div>
      </section>
    </div>
  );
};

const CollaborationMessageEditor: React.FC<{
  message: CollaborationMessage | null;
  value: string;
  saving: boolean;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}> = ({ message, value, saving, onChange, onCancel, onSave }) => {
  if (!message) return null;
  const regenerates = message.role === 'user';
  return (
    <div className="absolute inset-0 z-[140] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="collaboration-message-editor-title">
      <button type="button" aria-label="关闭消息编辑" onClick={onCancel} className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]" />
      <section className="relative mx-3 mb-[max(.75rem,env(safe-area-inset-bottom))] w-[calc(100%-1.5rem)] max-w-[520px] rounded-[26px] border border-white/70 bg-white p-5 shadow-[0_28px_90px_rgba(15,23,42,.28)] sm:mb-0 short:flex short:max-h-[calc(100%-1.5rem)] short:flex-col short-kb:block short-kb:overflow-y-auto">
        <h2 id="collaboration-message-editor-title" className="text-[17px] font-semibold text-slate-900">编辑{regenerates ? '自己的消息' : '此回复'}</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
          {regenerates ? '保存后会从此处重新生成，之后的旧回复与后续分支会被移除。' : '仅修改显示内容，不会重新调用模型。'}
        </p>
        <textarea
          autoFocus
          value={value}
          onChange={event => onChange(event.target.value)}
          className="mt-4 min-h-40 short:min-h-16 short:h-40 short-kb:h-16 w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-800 outline-none focus:border-slate-400"
        />
        <div className="mt-4 flex shrink-0 gap-2.5">
          <button type="button" onClick={onCancel} disabled={saving} className="flex-1 rounded-2xl bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-700 disabled:opacity-45">取消</button>
          <button type="button" onClick={onSave} disabled={saving || !value.trim()} className="flex-[1.5] rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white disabled:opacity-45">
            {saving ? '保存中…' : regenerates ? '保存并重新生成' : '保存修改'}
          </button>
        </div>
      </section>
    </div>
  );
};

const CollaborationEntryChooser: React.FC<{
  character: CharacterProfile;
  sessions: CollaborationSession[];
  onNew: () => void;
  onHistory: () => void;
}> = ({ character, sessions, onNew, onHistory }) => {
  const activeCount = sessions.filter(session => !session.archivedAt).length;
  const archivedCount = sessions.length - activeCount;
  return (
    <div className="collab-entry-chooser flex flex-1 flex-col overflow-y-auto px-6 pb-10 pt-12 sm:px-10 short:pb-5 short:pt-4">
      <div className="mx-auto flex min-h-full short:shrink-0 w-full max-w-xl flex-col justify-center">
        <div className="collab-entry-hero flex items-center gap-4 animate-[collabRise_.28s_ease-out]">
          <TokenImg value={character.avatar} alt={character.name} className="collab-mode-avatar h-16 w-16 rounded-[22px] object-cover shadow-sm ring-1 ring-black/5" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Collaboration</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-800">开始协同</h2>
            <p className="mt-1 text-sm text-slate-500">新任务不会继承旧窗口的上下文。</p>
          </div>
        </div>

        <div className="mt-12 short:mt-4 border-y border-slate-200/80 animate-[collabRise_.34s_ease-out]">
          <button type="button" onClick={onNew} className="group flex w-full items-center gap-4 border-b border-slate-200/80 py-6 short:py-3 text-left transition-colors hover:bg-white/55 active:bg-white/80">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-indigo-600 text-white shadow-[0_10px_28px_rgba(79,70,229,.22)]"><Plus size={22} weight="bold" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-slate-800">新建协同</span>
              <span className="mt-1 block text-sm text-slate-500">从空白窗口开始，再选择沉浸式或中度协同。</span>
            </span>
            <span className="text-xl text-slate-300 transition-transform group-hover:translate-x-1">→</span>
          </button>
          <button type="button" onClick={onHistory} className="group flex w-full items-center gap-4 py-6 short:py-3 text-left transition-colors hover:bg-white/55 active:bg-white/80">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-200 text-slate-600"><List size={22} weight="bold" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-slate-800">选择旧记录</span>
              <span className="mt-1 block text-sm text-slate-500">{activeCount} 个进行中{archivedCount > 0 ? ` · ${archivedCount} 个已归档` : ''}</span>
            </span>
            <span className="text-xl text-slate-300 transition-transform group-hover:translate-x-1">→</span>
          </button>
        </div>
        <p className="mt-6 text-xs leading-relaxed text-slate-500">仅在手动选择旧记录后，才会重新进入对应窗口。</p>
      </div>
    </div>
  );
};

const ModePicker: React.FC<{
  character: CharacterProfile;
  onChoose: (mode: CollaborationMode) => void;
  onBack?: () => void;
}> = ({ character, onChoose, onBack }) => (
    <div className="collab-mode-picker flex flex-1 flex-col overflow-y-auto px-6 pb-8 pt-10 sm:px-10">
    <div className="mx-auto w-full max-w-xl">
       {onBack && <button type="button" onClick={onBack} className="relative before:absolute before:-inset-y-3 before:-inset-x-2 before:content-[''] mb-6 flex items-center gap-1 text-xs font-semibold text-slate-500 active:text-slate-700"><CaretLeft size={14} />返回新建 / 旧记录</button>}
       <div className="collab-mode-hero flex items-center gap-4">
        <TokenImg value={character.avatar} alt={character.name} className="collab-mode-avatar h-16 w-16 rounded-[22px] object-cover shadow-sm ring-1 ring-black/5" />
        <div className="min-w-0">
          <p className="collab-mode-kicker text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Collaboration</p>
          <h2 className="collab-mode-role-title mt-1 text-2xl font-semibold tracking-tight text-slate-800">和 {character.name} 一起做</h2>
          <p className="collab-mode-subtitle mt-1 text-sm text-slate-500">选择此窗口携带的陪伴上下文范围。</p>
        </div>
       </div>

       <section className="collab-mode-explanation mt-8 border-l-2 border-indigo-200 pl-4 text-left">
         <p className="text-[13px] font-medium leading-6 text-slate-700">“你好。这里是我和你单独办正事的地方，先把规则说直白一点。”</p>
         <dl className="mt-4 space-y-3 text-xs leading-5 text-slate-500">
           <div><dt className="font-semibold text-slate-700">这是什么？</dt><dd>独立在 ChatApp 外围的工作窗口。我仍然是 {character.name}，但会把更多注意力放在拆解、制作、检查和交付上。</dd></div>
           <div><dt className="font-semibold text-slate-700">两个模式差在哪？</dt><dd><b>沉浸式</b>会带日常聊天同款完整上下文和最近聊天，最像刚从聊天里一起过来；<b>中度</b>只记得我们是谁和最多 5 条相关记忆，更轻、更专心办事。</dd></div>
           <div><dt className="font-semibold text-slate-700">会进入角色记忆吗？</dt><dd>默认不会。你可以手动把内容发回聊天，让它走日常聊天自己的记忆流程；也可以在归档窗口时选择只写入一条总结。</dd></div>
           <div><dt className="font-semibold text-slate-700">“让角色在日常聊天中知道协同功能”有什么用？</dt><dd>开启后，{character.name} 会知道你们另有一个独立工作区，也能读取并发送文件柜里已有的文件。普通聊天不会变成工作模式，不能在那里新建、修改或整理文件；真正干活仍要进入这里。</dd></div>
         </dl>
       </section>

       <div className="collab-mode-options mt-12 border-y border-slate-200/80">
        {(['immersive', 'focused'] as CollaborationMode[]).map((mode, index) => (
          <button
            key={mode}
            type="button"
            onClick={() => onChoose(mode)}
            className={`collab-mode-option group flex w-full items-center gap-4 py-6 text-left transition-colors hover:bg-white/55 active:bg-white/80 ${index === 0 ? 'border-b border-slate-200/80' : ''}`}
          >
            <span className={`collab-mode-option-icon grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${mode === 'immersive' ? 'bg-indigo-100 text-indigo-600' : 'bg-slate-200 text-slate-600'}`}>
              {mode === 'immersive' ? <Briefcase size={23} weight="fill" /> : <FileText size={23} weight="bold" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="collab-mode-option-title block text-[17px] font-semibold text-slate-800">{MODE_LABELS[mode]}</span>
              <span className="collab-mode-option-description mt-1 block text-sm leading-relaxed text-slate-500">{MODE_DESCRIPTIONS[mode]}</span>
            </span>
            <span className="text-xl text-slate-300 transition-transform group-hover:translate-x-1">→</span>
          </button>
        ))}
      </div>

      <p className="collab-mode-footnote mt-6 text-xs leading-relaxed text-slate-500">
        每个窗口都有独立上下文，不会读取其他协同窗口，也不会自动写回日常聊天。
      </p>
    </div>
  </div>
);

const useOptionalOS = () => {
  try {
    return useOS();
  } catch {
    return null;
  }
};

const OptionalOSFallback: React.FC<{
  chatApi: APIConfig;
  apiPresets: ApiPreset[];
  availableModels: string[];
  characters: CharacterProfile[];
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
  children: React.ReactNode;
}> = ({ chatApi, apiPresets, availableModels, characters, notify, children }) => {
  const existingOS = useOptionalOS();
  const [localPresets, setLocalPresets] = useState<ApiPreset[]>(apiPresets);
  useEffect(() => { setLocalPresets(apiPresets); }, [apiPresets]);
  const fallbackContext = useMemo(() => ({
    apiConfig: chatApi,
    apiPresets: localPresets,
    availableModels,
    characters,
    memoryPalaceConfig: { lightLLM: { baseUrl: '', apiKey: '', model: '' } },
    saveModels: () => {},
    addToast: (msg: string, type?: 'success' | 'error' | 'info') => notify(msg, type),
    addApiPreset: (name: string, config: APIConfig, group?: string) => {
      const created = normalizeApiPreset({ id: collaborationId('preset'), name, config, group: group?.trim() });
      setLocalPresets(prev => [...prev, created]);
      return created;
    },
    updateApiPreset: (id: string, name: string, config: APIConfig, group?: string) => {
      setLocalPresets(prev => prev.map(p => (p.id === id ? normalizeApiPreset({ ...p, name, config, group }) : p)));
    },
    removeApiPreset: (id: string) => {
      setLocalPresets(prev => prev.filter(p => p.id !== id));
    },
  }), [availableModels, characters, chatApi, localPresets, notify]);

  if (existingOS) return <>{children}</>;
  return <OSPreviewProvider value={fallbackContext as any}>{children}</OSPreviewProvider>;
};

const ApiSettingsPanel: React.FC<{
  settings: CollaborationSettings;
  initialMode: CollaborationMode;
  character: CharacterProfile;
  characters: CharacterProfile[];
  user: UserProfile;
  chatCollaborationEnabled: boolean;
  chatApi: APIConfig;
  apiPresets: ApiPreset[];
  availableModels: string[];
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
  onToggleChatCollaboration: (enabled: boolean) => void;
  onPreviewTheme: (theme: CollaborationUiTheme) => void;
  onAppearanceApplied: (appearance: CollaborationAppearance) => void;
  onSave: (settings: CollaborationSettings) => Promise<void>;
  onClose: () => void;
}> = ({
  settings,
  initialMode,
  character,
  characters,
  user,
  chatCollaborationEnabled,
  chatApi,
  apiPresets,
  availableModels,
  notify,
  onToggleChatCollaboration,
  onPreviewTheme,
  onAppearanceApplied,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<CollaborationSettings>(() => ({
    ...settings,
    immersive: { ...settings.immersive },
    focused: { ...settings.focused },
  }));
  const [beautyOpen, setBeautyOpen] = useState(false);
  const [mode, setMode] = useState<CollaborationMode>(initialMode);
  const [autoSaveNote, setAutoSaveNote] = useState('');
  const latestDraftRef = useRef<CollaborationSettings>(draft);
  latestDraftRef.current = draft;
  const latestOnSaveRef = useRef(onSave);
  latestOnSaveRef.current = onSave;
  const cssDirtyRef = useRef(false);
  const cssSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 外部预设或全局连接刷新时，同步已关联模式的最新快照（不打断正在输入的自定义 CSS）
  useEffect(() => {
    setDraft(prev => {
      const next: CollaborationSettings = {
        ...prev,
        immersive: settings.immersive,
        focused: settings.focused,
      };
      latestDraftRef.current = next;
      return next;
    });
  }, [settings.immersive, settings.focused]);

  const cssValidation = useMemo(() => validateCollaborationCss(draft.customCss || ''), [draft.customCss]);
  const profile = draft[mode];
  const previewAvatar = user.perCharAvatars?.[character.id] || user.avatar || character.avatar;

  const persistSnapshot = useCallback((nextDraft: CollaborationSettings, note = '已自动保存') => {
    const stamped: CollaborationSettings = { ...nextDraft, id: 'main', updatedAt: Date.now() };
    latestDraftRef.current = stamped;
    setAutoSaveNote(note);
    void latestOnSaveRef.current(stamped);
  }, []);

  const commitDraftChange = useCallback(
    (updater: (previous: CollaborationSettings) => CollaborationSettings, note = '已自动保存') => {
      const next = updater(latestDraftRef.current);
      const stamped: CollaborationSettings = { ...next, id: 'main', updatedAt: Date.now() };
      latestDraftRef.current = stamped;
      setDraft(stamped);
      setAutoSaveNote(note);
      void latestOnSaveRef.current(stamped);
    },
    [],
  );

  const flushCssIfValid = useCallback((cssText: string) => {
    if (cssSaveTimerRef.current) {
      clearTimeout(cssSaveTimerRef.current);
      cssSaveTimerRef.current = null;
    }
    if (!cssDirtyRef.current) return;
    const check = validateCollaborationCss(cssText);
    if (!check.isValid) return;
    cssDirtyRef.current = false;
    persistSnapshot({ ...latestDraftRef.current, customCss: cssText });
  }, [persistSnapshot]);

  useEffect(() => () => {
    if (cssSaveTimerRef.current) {
      clearTimeout(cssSaveTimerRef.current);
      cssSaveTimerRef.current = null;
    }
    if (cssDirtyRef.current) {
      const cssText = latestDraftRef.current.customCss || '';
      if (validateCollaborationCss(cssText).isValid) {
        cssDirtyRef.current = false;
        const stamped: CollaborationSettings = { ...latestDraftRef.current, id: 'main', updatedAt: Date.now() };
        void latestOnSaveRef.current(stamped);
      }
    }
  }, []);

  const handleClose = () => {
    flushCssIfValid(latestDraftRef.current.customCss || '');
    onClose();
  };

  const handleCssChange = (customCss: string) => {
    cssDirtyRef.current = true;
    setDraft(previous => {
      const next = { ...previous, customCss };
      latestDraftRef.current = next;
      return next;
    });
    if (cssSaveTimerRef.current) clearTimeout(cssSaveTimerRef.current);
    cssSaveTimerRef.current = setTimeout(() => {
      cssSaveTimerRef.current = null;
      flushCssIfValid(customCss);
    }, 500);
  };

  const handleCommitSlot = (targetMode: CollaborationMode, nextSlot: DialogueApiConfig | undefined) => {
    commitDraftChange(previous => ({
      ...previous,
      [targetMode]: collaborationProfileFromSlot(nextSlot, previous[targetMode], chatApi, apiPresets),
    }));
  };

  const patchProfileImmediate = (patch: Partial<CollaborationApiProfile>) => {
    commitDraftChange(previous => ({
      ...previous,
      [mode]: {
        ...previous[mode],
        ...patch,
      },
    }));
  };

  const copyModeToPeer = () => {
    const peerMode: CollaborationMode = mode === 'immersive' ? 'focused' : 'immersive';
    commitDraftChange(
      previous => ({
        ...previous,
        [peerMode]: { ...previous[mode] },
      }),
      `已复制到${MODE_LABELS[peerMode]}`,
    );
    notify(`已将当前连接配置复制到${MODE_LABELS[peerMode]}`, 'success');
  };

  return (
    <div className="sully-side-inset collab-settings-panel absolute inset-0 z-50 flex flex-col bg-[#f7f8fb] animate-[collabFade_.18s_ease-out]">
      {beautyOpen && (
        <CollaborationBeautyLibrary
          draft={draft}
          onClose={() => setBeautyOpen(false)}
          onApplied={appearance => {
            cssDirtyRef.current = false;
            commitDraftChange(previous => ({ ...previous, ...appearance }));
            onAppearanceApplied(appearance);
            onPreviewTheme(appearance.uiTheme);
          }}
        />
      )}
      <header className="collab-safe-header sully-side-bleed flex short-kb:hidden h-16 shrink-0 items-center border-b border-slate-200/80 bg-white/90 px-3 backdrop-blur-xl">
        <button type="button" onClick={handleClose} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100" aria-label="返回">
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0 flex-1 px-2">
          <h2 className="text-[15px] font-semibold text-slate-800">协同设置</h2>
          <p className="text-xs text-slate-500">界面与聊天感知全局生效；API 按协同模式独立配置 · 自动保存</p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-500">
          {autoSaveNote || '自动保存'}
        </span>
      </header>

      <div className="sully-side-bleed short-kb:hidden border-b border-slate-200/70 bg-white px-5 pt-3">
        <div className="flex gap-6">
          {(['immersive', 'focused'] as CollaborationMode[]).map(value => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={`border-b-2 pb-3 text-sm font-medium transition-colors ${mode === value ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'}`}
            >
              {MODE_LABELS[value]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-xl space-y-6">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">{MODE_LABELS[mode]} · API 连接</h3>
                <p className="mt-0.5 text-xs text-slate-500">每个模式仅保存各自的选择，不会修改 ChatApp、见面或通用 API 预设</p>
              </div>
              <span className="max-w-[45%] shrink-0 truncate text-xs font-medium text-indigo-600">
                {profile.source === 'chat' ? '跟随当前聊天 API' : (profile.sourceName || '协同专用配置')}
              </span>
            </div>

            <OptionalOSFallback
              chatApi={chatApi}
              apiPresets={apiPresets}
              availableModels={availableModels}
              characters={characters}
              notify={notify}
            >
              <ApiSlotEditor
                key={mode}
                slotName="协同工作"
                hideOutputLimit
                testOutputLimit={target => collaborationOutputLimit(draft.maxOutputTokens, { native: isAnthropicEndpoint(target.baseUrl), model: target.model, stream: target.stream ?? false })}
                value={collaborationProfileToSlot(profile)}
                onCommit={(nextSlot) => handleCommitSlot(mode, nextSlot)}
                followButtonLabel="跟随当前聊天 API"
                followSummary={describeDialogueApi(chatApi, apiPresets)}
                helperText={`${MODE_LABELS[mode]}独立记录连接选择；未单独设置时自动跟随当前 ChatApp 使用的对话 API。`}
                meta={{
                  appId: 'collaboration',
                  appName: '协同工作',
                  charId: character.id,
                  charName: character.name,
                  outputLimitOwner: 'collaboration',
                }}
              />
            </OptionalOSFallback>

            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold text-slate-500">协同回复温度</span>
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.05"
                    value={profile.temperature}
                    onChange={event => {
                      const parsed = Number(event.target.value);
                      if (Number.isFinite(parsed)) {
                        patchProfileImmediate({ temperature: Math.max(0, Math.min(2, parsed)) });
                      }
                    }}
                    className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:border-slate-400"
                  />
                </label>
                <label className="flex items-end">
                  <button
                    type="button"
                    onClick={() => patchProfileImmediate({ stream: !profile.stream })}
                    className="flex h-[46px] w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-600"
                  >
                    流式输出
                    <span className={`grid h-5 w-5 place-items-center rounded-md ${profile.stream ? 'bg-slate-900 text-white' : 'bg-slate-100 text-transparent'}`}>
                      <Check size={13} weight="bold" />
                    </span>
                  </button>
                </label>
              </div>
              <button
                type="button"
                onClick={copyModeToPeer}
                className="text-xs font-medium text-indigo-600 active:opacity-75"
              >
                将此配置复制到{mode === 'immersive' ? '中度协同' : '沉浸式协同'}
              </button>
            </div>
          </section>

          <section>
            <div className="mb-3">
              <h3 className="text-xs font-semibold text-slate-600">协同界面</h3>
              <p className="mt-0.5 text-xs text-slate-500">仅作用于此工作窗口，不影响 ChatApp 和角色数据</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {COLLABORATION_UI_THEMES.map(item => {
                const active = draft.uiTheme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      commitDraftChange(previous => ({ ...previous, uiTheme: item.id }));
                      onPreviewTheme(item.id);
                    }}
                    className={`rounded-2xl border px-3 py-3 text-left transition-all active:scale-[.98] ${active ? 'collab-theme-selected border-slate-800 bg-white shadow-sm' : 'border-slate-200 bg-white/65'}`}
                  >
                    <span className="mb-2.5 flex gap-1">
                      {item.swatches.map(color => <span key={color} className="h-4 flex-1 rounded-full border border-black/5" style={{ background: color }} />)}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span>
                        <span className="block text-xs font-semibold text-slate-700">{item.label}</span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">{item.caption}</span>
                        <span className="mt-1 block text-[11px] text-slate-500">{item.presence}</span>
                      </span>
                      {active && <Check size={14} weight="bold" className="text-slate-800" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-600">自定义 CSS</h3>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">叠加在所选风格之上，校验通过后自动保存并应用。设置页保留官方样式，便于修改和恢复。</p>
              </div>
              <button
                type="button"
                disabled={!draft.customCss}
                onClick={() => {
                  cssDirtyRef.current = false;
                  if (cssSaveTimerRef.current) {
                    clearTimeout(cssSaveTimerRef.current);
                    cssSaveTimerRef.current = null;
                  }
                  commitDraftChange(previous => ({ ...previous, customCss: '' }));
                }}
                className="relative before:absolute before:-inset-y-3 before:-inset-x-2 before:content-[''] shrink-0 text-xs text-slate-500 disabled:opacity-35"
              >
                清空 CSS
              </button>
            </div>
            <button type="button" onClick={() => setBeautyOpen(true)} className="mb-3 w-full rounded-2xl border border-slate-200 bg-white p-3 text-left text-sm text-slate-700">装扮收藏与分享 <span className="float-right">›</span><small className="mt-1 block text-xs text-slate-500">{packageHas('beautySubmission') ? '保存多套样式、切换、投稿或用分享码领取' : '保存多套样式、切换或用分享码领取'}</small></button>
            <CssCodeEditor
              aria-label="协同自定义 CSS"
              aria-invalid={!cssValidation.isValid}
              aria-describedby="collab-css-help"
              spellCheck={false}
              value={draft.customCss || ''}
              onChange={handleCssChange}
              placeholder={COLLABORATION_CSS_EXAMPLE}
              className="collab-css-editor min-h-48 w-full resize-y rounded-2xl border border-slate-200 bg-white p-3 font-mono text-xs leading-6 text-slate-700 outline-none"
            />
            <p id="collab-css-help" className="mt-2 text-xs leading-5 text-slate-500">选择器以 .collab-ui-root 开头，仅作用于协同窗口。可覆盖 --collab-bg、--collab-ink、--collab-accent 等颜色变量。</p>
            {!cssValidation.isValid && <p role="alert" className="mt-2 text-xs leading-5 text-rose-600">{cssValidation.errors.join('；')}</p>}
            <details className="mt-2 text-xs leading-5 text-slate-500">
              <summary className="cursor-pointer">查看示例和常用选择器</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-xl bg-slate-100 p-3">{COLLABORATION_CSS_EXAMPLE}</pre>
              <p className="mt-2">顶栏 .collab-ui-header · 输入区 .collab-ui-composer · 用户气泡 .collab-message-bubble-user · 角色气泡 .collab-message-bubble-assistant</p>
            </details>
          </section>

          <section>
            <div className="mb-3">
              <h3 className="text-xs font-semibold text-slate-600">头像显示</h3>
              <p className="mt-0.5 text-xs text-slate-500">独立于界面风格；可保留角色感，也可显示为纯 AI 对话</p>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="grid grid-cols-5 border-b border-slate-100">
                {([
                  ['theme', '跟随风格'],
                  ['both', '双方'],
                  ['character', '仅角色'],
                  ['user', '仅自己'],
                  ['none', '不显示'],
                ] as Array<[CollaborationAvatarMode, string]>).map(([value, label]) => {
                  const active = (draft.avatarMode || 'theme') === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => commitDraftChange(previous => ({ ...previous, avatarMode: value }))}
                      className={`min-w-0 px-1 py-3 text-xs font-semibold transition-colors ${active ? 'bg-slate-900 text-white' : 'text-slate-500 active:bg-slate-50'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-3 gap-px bg-slate-100">
                {([
                  ['circle', '圆形', 'rounded-full', 'h-8 w-8'],
                  ['rounded', '圆角', 'rounded-[9px]', 'h-8 w-8'],
                  ['portrait', '半身卡面', 'rounded-[9px]', 'h-10 w-8'],
                ] as Array<[CollaborationAvatarStyle, string, string, string]>).map(([value, label, radius, size]) => {
                  const active = (draft.avatarStyle || 'circle') === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={(draft.avatarMode || 'theme') === 'none'}
                      onClick={() => commitDraftChange(previous => ({ ...previous, avatarStyle: value }))}
                      className={`flex min-h-[76px] flex-col items-center justify-center gap-1.5 bg-white py-2 transition-colors disabled:opacity-35 ${active ? 'text-slate-900' : 'text-slate-500 active:bg-slate-50'}`}
                    >
                      <span className={`overflow-hidden ring-2 ${size} ${radius} ${active ? 'ring-slate-800' : 'ring-slate-200'}`}>
                        <TokenImg value={value === 'portrait' ? character.avatar : previewAvatar} alt="" className="h-full w-full object-cover" />
                      </span>
                      <span className="text-xs font-semibold">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">“跟随风格”仅决定默认显示哪一方的头像；头像形状仍可自行选择。界面内不会显示第三方品牌 Logo。</p>
          </section>

          <section>
            <OutputLimitField value={draft.maxOutputTokens} onCommit={maxOutputTokens => commitDraftChange(previous => ({ ...previous, maxOutputTokens }))} />
          </section>

          <section>
            <div className="mb-3">
              <h3 className="text-xs font-semibold text-slate-700">ChatApp 最近聊天</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">每次生成前会重新读取当前角色的最新私聊，不会停留在进入协同工作时的内容。仅读取所选数量，避免无关闲聊长期占用上下文。</p>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2">
              {CHAT_CONTEXT_OPTIONS.map(option => {
                const active = (draft.recentChatContextCount ?? 'configured') === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => commitDraftChange(previous => ({ ...previous, recentChatContextCount: option.value }))}
                    className={`rounded-xl px-2 py-3 text-center transition-colors ${active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 active:bg-slate-50'}`}
                  >
                    <span className="block text-xs font-semibold">{option.label}</span>
                    <span className={`mt-1 block text-[11px] ${active ? 'opacity-80' : 'text-slate-500'}`}>{option.hint}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">“用户设定范围”会直接读取 ChatApp 当前实际使用的上下文范围（含自适应范围和手动断点）。最近 10／20 条也仅在此范围内选取，不会越过手动断点或记忆水位。沉浸式会沿用 ChatApp 的完整角色上下文；中度协同仅附加这些最新对话。修改后会从下一次生成开始生效，包括已有窗口。</p>
          </section>

          <section>
            <div className="mb-3">
              <h3 className="text-xs font-semibold text-slate-600">日常聊天感知</h3>
              <p className="mt-0.5 text-xs text-slate-500">决定角色在普通聊天里是否知道协同入口和文件柜</p>
            </div>
            <button
              type="button"
              onClick={() => onToggleChatCollaboration(!chatCollaborationEnabled)}
              className="flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 text-left active:bg-slate-50"
            >
              <span>
                <span className="block text-sm font-semibold text-slate-700">让角色知道自己有协同功能</span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500">开启后，角色会知道可以引导你从 ChatApp 加号页进入协同工作，也能读取、发送文件柜中已有的文件。不会向普通聊天注入制作规则，普通聊天中也无法处理协同任务。</span>
              </span>
              <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${chatCollaborationEnabled ? 'bg-indigo-600' : 'bg-slate-200'}`}>
                <span className={`collab-switch-thumb absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${chatCollaborationEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
              </span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};

/** 能当图片直接看的附件；SVG 等其余格式仍走分享或下载。 */
const isPicture = (attachment: CollaborationAttachment): boolean => attachment.kind !== 'installable'
  && isCollaborationImageFile({ name: '', type: attachment.mimeType });

const PendingPicture: React.FC<{ assetId: string; onOpen: (blob: Blob) => void }> = ({ assetId, onOpen }) => {
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    let url = '';
    CollaborationStore.getAsset(assetId).then(blob => {
      if (!live || !blob) return;
      url = URL.createObjectURL(blob);
      setPicture({ blob, url });
    }).catch(error => console.warn('[协同工作] 待发图片读取失败', error));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [assetId]);
  return <button type="button" aria-label="查看大图" disabled={!picture} onClick={() => picture && onOpen(picture.blob)} className="h-9 w-9 shrink-0 cursor-zoom-in overflow-hidden rounded-lg bg-slate-200"><img src={picture?.url} alt="" className="h-full w-full object-cover" /></button>;
};

/** 旧记录里的大小可能是 0，显示时改读文件本身的大小，不改聊天记录。 */
const useAttachmentSize = ({ assetId, size }: Pick<CollaborationAttachment, 'assetId' | 'size'>): number => {
  const [actual, setActual] = useState(size);
  useEffect(() => {
    setActual(size);
    if (size) return;
    let live = true;
    CollaborationStore.getAsset(assetId)
      .then(blob => { if (live && blob) setActual(blob.size); })
      .catch(error => console.warn('[协同工作] 附件大小读取失败', error));
    return () => { live = false; };
  }, [assetId, size]);
  return actual;
};

const AttachmentButton: React.FC<{
  attachment: CollaborationAttachment;
  /** 这件作品通过了生成时的检查。 */
  checked: boolean;
  onOpen: () => void;
}> = ({ attachment, checked, onOpen }) => {
  const size = useAttachmentSize(attachment);
  const isImage = /^image\//i.test(attachment.mimeType);
  const isPdf = attachment.format === 'pdf' || /pdf/i.test(attachment.mimeType);
  return (
  <button type="button" onClick={onOpen} className="mt-2 flex w-full min-w-[210px] items-center gap-3 rounded-2xl border border-black/8 bg-white/72 px-3 py-2.5 text-left text-slate-700 shadow-sm backdrop-blur-sm active:scale-[.99]">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${isImage ? 'bg-sky-100 text-sky-600' : isPdf ? 'bg-rose-100 text-rose-600' : 'bg-indigo-100 text-indigo-600'}`}>
      {attachment.kind === 'installable' ? <Briefcase size={21} weight="fill" /> : isImage ? <ImageSquare size={21} weight="fill" /> : isPdf ? <FilePdf size={21} weight="fill" /> : <FileText size={21} weight="fill" />}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-xs font-semibold">{attachment.name}</span>
      <span className="mt-0.5 block text-[11px] text-slate-500">{attachment.kind === 'installable' ? `${attachment.installableKind ? COLLABORATION_MAKER_MAP[attachment.installableKind].label : '可安装作品'}${checked ? ' · 检查通过' : ''} · 点击预览` : `${isImage ? '参考图 · ' : ''}${readableSize(size)}${attachment.pageCount ? ` · ${attachment.pageCount} 页` : ''}`}</span>
    </span>
    {attachment.kind === 'installable' || isPicture(attachment) ? <Eye size={17} className="shrink-0 text-slate-400" /> : <DownloadSimple size={17} className="shrink-0 text-slate-400" />}
  </button>
  );
};

const MakerStudio: React.FC<{
  activeKind?: CollaborationMakerKind;
  onChoose: (kind?: CollaborationMakerKind) => void;
  onClose: () => void;
}> = ({ activeKind, onChoose, onClose }) => (
  <div className="sully-side-inset absolute inset-0 z-[70] flex flex-col bg-[#f7f8fb] animate-[collabFade_.18s_ease-out]">
    <header className="collab-safe-header sully-side-bleed flex h-16 shrink-0 items-center border-b border-slate-200/80 bg-white/90 px-3 backdrop-blur-xl">
      <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100" aria-label="返回"><ArrowLeft size={22} /></button>
      <div className="min-w-0 flex-1 px-2"><h2 className="text-[15px] font-semibold text-slate-800">和角色一起制作</h2><p className="text-xs text-slate-500">选择后仅向当前协同窗口注入对应制作规范</p></div>
    </header>
    <div className="flex-1 overflow-y-auto px-5 pb-10 pt-7">
      <div className="mx-auto max-w-xl">
        <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-slate-400">Beautification & Assets</p>
        {activeKind && <button type="button" onClick={() => onChoose(undefined)} className="relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] mt-3 flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs text-slate-600"><X size={14} />取消制作，返回普通协同</button>}
        <div className="mt-4 border-y border-slate-200/80">
          {COLLABORATION_MAKERS.map((maker, index) => (
            <button key={maker.kind} type="button" aria-pressed={activeKind === maker.kind} onClick={() => onChoose(maker.kind)} className={`group flex w-full items-center gap-4 py-4 text-left transition-colors active:bg-white ${index < COLLABORATION_MAKERS.length - 1 ? 'border-b border-slate-200/70' : ''}`}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-sm font-bold text-white shadow-sm" style={{ background: maker.accent }}>{maker.shortLabel.slice(0, 1)}</span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-sm font-semibold text-slate-800">{maker.label}{activeKind === maker.kind && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-600">当前</span>}</span><span className="mt-1 block text-xs leading-relaxed text-slate-500">{maker.description}</span></span>
              <span className="text-slate-300 transition-transform group-hover:translate-x-1">→</span>
            </button>
          ))}
        </div>
        <p className="mt-5 text-xs leading-relaxed text-slate-500">作品会先保留在协同窗口中，仅在点击「预览」并确认「使用该作品」后，才会写入角色或对应的原生预设。</p>
      </div>
    </div>
  </div>
);

const CHARACTER_PICKER_PAGE_SIZE = 5;

const CharacterTargetPicker: React.FC<{
  open: boolean;
  characters: CharacterProfile[];
  selectedId: string;
  allowEmpty: boolean;
  onChoose: (id: string) => void;
  onClose: () => void;
}> = ({ open, characters, selectedId, allowEmpty, onChoose, onClose }) => {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const filteredCharacters = useMemo(
    () => characters.filter(item => matchesSearch(`${item.name} ${item.description || ''}`, query)),
    [characters, query],
  );
  const pageCount = Math.max(1, Math.ceil(filteredCharacters.length / CHARACTER_PICKER_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const shownCharacters = filteredCharacters.slice(
    safePage * CHARACTER_PICKER_PAGE_SIZE,
    (safePage + 1) * CHARACTER_PICKER_PAGE_SIZE,
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setPage(0);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="absolute inset-0 z-[100] flex items-end justify-center bg-slate-950/55 px-3 pt-10 short-kb:pt-2 backdrop-blur-[2px] animate-[collabFade_.16s_ease-out]" role="dialog" aria-modal="true" aria-label="选择角色">
      <button type="button" className="absolute inset-0" onClick={onClose} aria-label="关闭角色选择" />
      <section className="relative z-10 flex max-h-[88%] w-full max-w-[520px] flex-col overflow-hidden short-kb:block short-kb:max-h-full short-kb:overflow-y-auto rounded-t-[28px] bg-[#f8f9fc] text-slate-800 shadow-2xl animate-[collabEnter_.2s_ease-out]">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200/80 px-4 py-3.5">
          <div className="min-w-0 flex-1"><h3 className="text-[16px] font-semibold">选择角色</h3><p className="mt-0.5 text-xs text-slate-500">每页显示 5 位，可按名字或简介搜索</p></div>
          <button type="button" onClick={onClose} className="relative before:absolute before:-inset-0.5 before:content-[''] grid h-9 w-9 place-items-center rounded-full text-slate-500 active:bg-slate-200/70" aria-label="关闭"><X size={19} /></button>
        </header>

        <div className="shrink-0 px-4 pb-2 pt-3">
          <SearchField value={query} onChange={value => { setQuery(value); setPage(0); }} aria-label="搜索角色" placeholder="搜索角色"
            className="rounded-2xl bg-slate-100 text-slate-700 ring-1 ring-transparent focus-within:bg-white focus-within:ring-slate-300"
            inputClassName="h-11 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />
          {allowEmpty && (
            <button type="button" onClick={() => onChoose('')} className={`mt-2 flex h-10 w-full items-center justify-between rounded-xl px-3 text-left text-xs transition-colors ${!selectedId ? 'bg-emerald-50 font-semibold text-emerald-700' : 'text-slate-500 active:bg-slate-100'}`}>
              <span>仅保存至作品库，不挂载角色</span>{!selectedId && <Check size={16} weight="bold" />}
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-1">
          {shownCharacters.map(item => {
            const selected = item.id === selectedId;
            return (
              <button key={item.id} type="button" onClick={() => onChoose(item.id)} className={`flex h-[62px] w-full items-center gap-3 rounded-2xl px-3 text-left transition-colors ${selected ? 'bg-white shadow-sm ring-1 ring-slate-200/80' : 'active:bg-slate-100'}`} aria-current={selected ? 'true' : undefined}>
                <TokenImg value={item.avatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-black/5" />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-700">{item.name}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{item.description || '暂无角色简介'}</span></span>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${selected ? 'bg-slate-900 text-white' : 'border border-slate-200 text-transparent'}`}><Check size={13} weight="bold" /></span>
              </button>
            );
          })}
          {shownCharacters.length === 0 && <div className="grid h-[180px] place-items-center text-xs text-slate-500">未找到匹配的角色</div>}
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-slate-200/80 bg-white/80 px-4 pb-[max(.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl">
          <span className="text-[11px] tabular-nums text-slate-500">{filteredCharacters.length} 位角色 · 第 {safePage + 1}/{pageCount} 页</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={safePage === 0} className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-600 disabled:opacity-30" aria-label="上一页"><CaretLeft size={17} /></button>
            <button type="button" onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} disabled={safePage >= pageCount - 1} className="grid h-9 w-9 place-items-center rounded-full bg-slate-900 text-white disabled:opacity-30" aria-label="下一页"><CaretRight size={17} /></button>
          </div>
        </footer>
      </section>
    </div>
  );
};

const InstallablePreview: React.FC<{
  artifact: CollaborationInstallableArtifact;
  characters: CharacterProfile[];
  currentCharacterId: string;
  onInstall: (targetCharacterId?: string) => Promise<void>;
  onRestoreStyle: (targetCharacterId?: string) => Promise<void>;
  onClose: () => void;
}> = ({ artifact, characters, currentCharacterId, onInstall, onRestoreStyle, onClose }) => {
  const definition = COLLABORATION_MAKER_MAP[artifact.kind];
  // 这几类用真实组件的样例预览，类名和层级与装上之后看到的一致
  const chatPreview = useMemo(() => {
    const customCss = String(artifact.payload.css || '');
    const parts = (() => {
      switch (artifact.kind) {
        case 'bubble-theme': return { bubbles: installableToChatTheme(artifact) };
        case 'psyche-css': return { psyche: { styleId: 'echo', customCss } };
        case 'whitebox-css': return { css: customCss };
        case 'journal-css': return { journal: { preset: 'original', customCss } };
        case 'schedule-css': return { schedule: { preset: 'original', customCss } };
        default: return null;
      }
    })();
    return parts && { format: 'sullyos-chat-decoration', version: 1, name: artifact.title, parts };
  },[artifact]);
  const errors = useMemo(() => validateInstallableArtifact(artifact), [artifact]);
  // 桌面组件模板不能进下面那个 sandbox="" 的预览文档（文档的 CSP 禁止再嵌 iframe），改走和桌面同一套隔离的 TemplateWidgetFrame
  const launcherWidget = useMemo(() => {
    if (artifact.kind !== 'launcher-widget') return null;
    const result = validateCustomWidget(artifact.payload);
    return result.ok ? result.widget : null;
  }, [artifact]);
  // 会覆盖桌面上已有内容的两种作品，安装前先确认
  const os = useOptionalOS();
  const replaceNotice = useMemo(() => {
    const theme = os?.theme;
    if (artifact.kind === 'launcher-widget') {
      const id = artifact.payload.id;
      return Array.isArray(theme?.launcherCustomWidgets) && theme.launcherCustomWidgets.some(item => item?.id === id)
        ? `组件库中已有 ID 为「${String(id)}」的模板。替换后，桌面上已放置的该组件会同步变为新模板。`
        : '';
    }
    if (artifact.kind === 'launcher-widget-css') {
      return typeof theme?.launcherWidgetCss === 'string' && theme.launcherWidgetCss.trim() ? '当前的桌面组件样式会被此作品整段替换。' : '';
    }
    return '';
  }, [artifact, os?.theme]);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [targetId, setTargetId] = useState(definition.target === 'optional-character' ? '' : currentCharacterId);
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  const [confirmRestore, setConfirmRestore] = useState(false);
  const styleScope = styleScopeOf(artifact.kind);
  const [globalStyleBefore, setGlobalStyleBefore] = useState<CollaborationGlobalStyleBefore>({});
  useEffect(() => {
    if (styleScope !== 'global') return;
    let live = true;
    loadGlobalStyleBefore()
      .then(value => { if (live) setGlobalStyleBefore(value); })
      .catch(error => console.warn('[协同工作] 使用前的样式读取失败', error));
    return () => { live = false; };
  }, [styleScope]);
  const selectedCharacter = characters.find(item => item.id === targetId);
  const closeTargetPicker = useCallback(() => setTargetPickerOpen(false), []);
  const install = async () => {
    setInstalling(true);
    setInstallError('');
    try { await onInstall(targetId || undefined); } catch (error) {
      setInstallError(`使用失败：${(error as Error)?.message || '请重试'}`);
    } finally { setInstalling(false); }
  };
  const styleBefore = useMemo(
    () => styleBeforeState(artifact.kind, { character: selectedCharacter, theme: os?.theme, globalBefore: globalStyleBefore }),
    [artifact.kind, globalStyleBefore, os?.theme, selectedCharacter],
  );
  return (
    <div className="sully-side-inset absolute inset-0 z-[80] flex flex-col bg-[#11131a] text-white animate-[collabFade_.18s_ease-out]">
      <header className="collab-safe-header sully-side-bleed flex h-16 shrink-0 items-center border-b border-white/10 px-3">
        <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-white/75 active:bg-white/10" aria-label="关闭预览"><X size={21} /></button>
        <div className="min-w-0 flex-1 px-2"><p className="text-[11px] uppercase tracking-[.18em] text-white/60">{definition.label} · Preview</p><h2 className="truncate text-sm font-semibold">{artifact.title}</h2></div>
      </header>
      <div className="sully-side-bleed min-h-0 flex-1 overflow-y-auto bg-[#1a1d26] p-3 sm:p-5">
        {artifact.kind === 'launcher-widget'
          ? (launcherWidget ? <div className="mx-auto max-w-sm"><CustomWidgetPreview widget={launcherWidget} cell={64} /></div> : null)
          : chatPreview ? <div className="mx-auto max-w-sm rounded-2xl bg-white p-3 text-slate-700"><BeautyPresetPreview data={chatPreview}/></div> : <iframe title={`${artifact.title}预览`} sandbox="" srcDoc={buildInstallablePreviewDocument(artifact)} className="h-full w-full rounded-[24px] border-0 bg-white shadow-2xl" />}
      </div>
      <div className="shrink-0 border-t border-white/10 bg-[#11131a] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 short:flex short:flex-wrap short:items-end short:gap-x-3 short:pt-2">
        {(errors.length > 0 || installError) && <ul role="alert" className="mb-3 max-h-36 short:max-h-16 short:basis-full space-y-1 overflow-y-auto rounded-xl bg-rose-500/12 px-3 py-2 text-xs leading-relaxed text-rose-200">
          {[...errors, ...(installError ? [installError] : [])].map((error, index) => <li key={index} className="whitespace-pre-line break-words [overflow-wrap:anywhere]">{error}</li>)}
        </ul>}
        {(definition.target === 'character' || definition.target === 'optional-character') && (
          <div className="mb-3 short:mb-0 short:min-w-0 short:flex-1">
            <span className="mb-1.5 block text-xs text-white/70">{definition.target === 'optional-character' ? '挂载给角色（可选）' : '使用此作品的角色'}</span>
            <button type="button" onClick={() => setTargetPickerOpen(true)} className="flex h-12 w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/8 px-3 text-left transition-colors active:bg-white/12">
              {selectedCharacter ? <TokenImg value={selectedCharacter.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/15" /> : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/8 text-xs text-white/35">＋</span>}
              <span className={`min-w-0 flex-1 truncate text-sm ${selectedCharacter ? 'text-white' : 'text-white/50'}`}>{selectedCharacter?.name || (definition.target === 'optional-character' ? '点击选择角色，或仅保存至作品库' : '点击选择角色')}</span>
              <CaretRight size={16} className="shrink-0 text-white/35" />
            </button>
          </div>
        )}
        {styleBefore && <button type="button" onClick={() => setConfirmRestore(true)} disabled={installing} className="mb-3 short:mb-0 flex h-12 w-full short:w-auto items-center justify-center rounded-2xl border border-white/15 px-4 text-sm font-semibold text-white disabled:opacity-35 active:scale-[.99]">恢复使用前的样式</button>}
        <div className="flex gap-3 short:flex-1">
          <button type="button" onClick={() => { if (replaceNotice) setConfirmReplace(true); else void install(); }} disabled={errors.length > 0 || installing || (definition.target === 'character' && !targetId)} className="flex h-12 w-full items-center justify-center rounded-2xl bg-white text-sm font-semibold text-slate-950 disabled:opacity-35 active:scale-[.99]">{installing ? '正在保存…' : definition.target === 'new-character' ? '创建此角色' : '使用该作品'}</button>
          {/* iOS 包、自部署的站点不画（docs/custom-apps.md「在应用里送审」） */}
          {artifact.kind === 'custom-app' && errors.length === 0 && (
            <CustomAppSubmitEntry from="maker" getPackage={() => installableToCustomAppPackage(artifact)}>
              {openSubmit => <button type="button" onClick={openSubmit} className="flex h-12 w-full items-center justify-center rounded-2xl border border-white/15 text-sm font-semibold text-white active:scale-[.99]">送审</button>}
            </CustomAppSubmitEntry>
          )}
        </div>
      </div>
      <CharacterTargetPicker
        open={targetPickerOpen}
        characters={characters}
        selectedId={targetId}
        allowEmpty={definition.target === 'optional-character'}
        onChoose={id => { setTargetId(id); setTargetPickerOpen(false); }}
        onClose={closeTargetPicker}
      />
      {confirmReplace && (
        <BeautyConfirmDialog title="替换现有内容？" confirm="替换" onClose={() => setConfirmReplace(false)} onConfirm={() => onInstall(targetId || undefined)}>
          <p>{replaceNotice}</p>
        </BeautyConfirmDialog>
      )}
      {confirmRestore && (
        <BeautyConfirmDialog title="恢复使用前的样式？" confirm="恢复" onClose={() => setConfirmRestore(false)} onConfirm={async () => {
          await onRestoreStyle(styleScope === 'character' ? targetId : undefined);
          setGlobalStyleBefore(({ [artifact.kind]: _restored, ...rest }) => rest);
        }}>
          <p>{styleScope === 'character' ? `${selectedCharacter?.name}的气泡、白框和心象卡将一起恢复为使用协同作品之前的样式。` : `${definition.shortLabel}将恢复为使用协同作品之前的样式。`}</p>
          {styleBefore?.edited && <p className="mt-2">{styleScope === 'character' ? '使用作品之后，这三项中另外修改过的内容也会一并替换。' : '使用作品之后另外修改过的内容也会一并替换。'}</p>}
        </BeautyConfirmDialog>
      )}
    </div>
  );
};

const CollaborationInline: React.FC<{ spans: CollaborationInlineSpan[] }> = ({ spans }) => (
  <>
    {spans.map((span, index) => {
      const key = `${span.kind}-${index}`;
      if (span.kind === 'bold') return <strong key={key} className="font-semibold">{span.text}</strong>;
      if (span.kind === 'italic') return <em key={key}>{span.text}</em>;
      if (span.kind === 'code') return <code key={key} className="rounded bg-black/7 px-1.5 py-0.5 font-mono text-[.88em]">{span.text}</code>;
      if (span.kind === 'link' && span.href && /^(https?:|mailto:)/i.test(span.href)) {
        return <a key={key} href={span.href} target="_blank" rel="noreferrer" className="font-medium underline decoration-current/35 underline-offset-2">{span.text}</a>;
      }
      return <React.Fragment key={key}>{span.text}</React.Fragment>;
    })}
  </>
);

const CollaborationMarkdownView: React.FC<{ content: string }> = ({ content }) => (
  <div className="min-w-0 max-w-full overflow-hidden break-words [overflow-wrap:anywhere]">
    {parseCollaborationMarkdown(normalizeCollaborationVisibleText(content)).map((block, index) => {
      const key = `${block.type}-${index}`;
      if (block.type === 'blank') return <div key={key} className="h-3" aria-hidden="true" />;
      if (block.type === 'divider') return <hr key={key} className="my-4 border-current/15" />;
      if (block.type === 'code') {
        return (
          <pre key={key} className="my-2 max-w-full overflow-x-auto rounded-xl bg-black/7 px-3 py-2 font-mono text-[12px] leading-5">
            <code>{block.text}</code>
          </pre>
        );
      }
      if (block.type === 'heading') {
        const headingClass = block.level === 1
          ? 'mb-2 mt-1 text-[1.24em] font-bold leading-snug'
          : block.level === 2
            ? 'mb-1.5 mt-1 text-[1.12em] font-bold leading-snug'
            : 'mb-1 mt-0.5 font-semibold leading-snug';
        return <div key={key} role="heading" aria-level={block.level} className={headingClass}><CollaborationInline spans={block.spans} /></div>;
      }
      if (block.type === 'bullet') {
        return <div key={key} className="flex gap-2 pl-1"><span aria-hidden="true">•</span><span className="min-w-0"><CollaborationInline spans={block.spans} /></span></div>;
      }
      if (block.type === 'ordered') {
        return <div key={key} className="flex gap-2 pl-1"><span className="tabular-nums opacity-65">{block.ordinal}.</span><span className="min-w-0"><CollaborationInline spans={block.spans} /></span></div>;
      }
      if (block.type === 'check') {
        return <div key={key} className="flex gap-2 pl-1"><span aria-hidden="true" className="font-semibold opacity-75">{block.checked ? '☒' : '☐'}</span><span className="min-w-0"><CollaborationInline spans={block.spans} /></span></div>;
      }
      if (block.type === 'quote') {
        return <blockquote key={key} className="my-1 border-l-2 border-current/20 pl-3 italic opacity-80"><CollaborationInline spans={block.spans} /></blockquote>;
      }
      return <p key={key} className="whitespace-pre-wrap"><CollaborationInline spans={block.spans} /></p>;
    })}
  </div>
);

const CollaborationThinkingBlock: React.FC<{ chain: string }> = ({ chain }) => {
  const [expanded, setExpanded] = useState(false);
  const text = chain.trim();
  if (!text) return null;
  const preview = text.replace(/\s+/g, ' ').slice(0, 44);
  return (
    <div className="collab-thinking mb-2.5 overflow-hidden rounded-[15px] border border-slate-200/80 bg-slate-50/80 text-slate-600">
      <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} className="flex w-full items-center gap-2 px-3 py-2.5 text-left active:bg-slate-100/80">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white text-[12px] shadow-sm">💭</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold tracking-[.08em] text-slate-500">思考过程</span>
          {!expanded && <span className="mt-0.5 block truncate text-[11px] text-slate-500">{preview}{text.length > 44 ? '…' : ''}</span>}
        </span>
        <CaretDown size={14} className={`shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && <div className="max-h-72 overflow-y-auto border-t border-slate-200/70 px-3.5 py-3 text-xs leading-[1.75] whitespace-pre-wrap break-words">{text}</div>}
    </div>
  );
};

interface CollaborationVoiceUiState {
  loading?: boolean;
  playing?: boolean;
}

const CollaborationVoiceBar: React.FC<{
  speech: string;
  subtitle?: string;
  state?: CollaborationVoiceUiState;
  onPlay: () => void;
}> = ({ speech, subtitle, state, onPlay }) => {
  const [showText, setShowText] = useState(false);
  return (
    <div className="collab-voice mt-2.5 max-w-[280px] overflow-hidden rounded-[17px] border border-black/5 bg-black/[.035]">
      <div className="flex w-full items-center gap-2 px-2.5 py-2">
        <button type="button" onClick={onPlay} disabled={state?.loading} aria-label={state?.playing ? '暂停语音' : '播放语音'} className="relative before:absolute before:-inset-1 before:content-[''] grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/85 text-[12px] text-slate-600 shadow-sm active:scale-95 disabled:opacity-70">
          {state?.loading ? <SpinnerGap size={15} className="animate-spin" /> : state?.playing ? 'Ⅱ' : '▶'}
        </button>
        <button type="button" onClick={onPlay} disabled={state?.loading} aria-label={state?.playing ? '暂停语音' : '播放语音'} className="relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] flex h-8 min-w-0 flex-1 items-center gap-[3px] disabled:opacity-70">
          {[5, 11, 7, 16, 9, 13, 6, 15, 8, 12, 5, 10, 7, 14, 6, 9].map((height, index) => (
            <span key={index} className={`w-[2.5px] rounded-full bg-current opacity-35 ${state?.playing ? 'animate-pulse' : ''}`} style={{ height, animationDelay: `${index * 55}ms` }} />
          ))}
        </button>
        <button type="button" onClick={() => setShowText(value => !value)} className="relative before:absolute before:-inset-y-2 before:-right-2.5 before:-left-1 before:content-[''] shrink-0 rounded-lg bg-black/[.045] px-2 py-1 text-xs font-medium text-slate-600">{showText ? '收起' : '转文字'}</button>
      </div>
      {showText && (
        <div className="border-t border-black/5 px-3.5 py-3 text-xs leading-relaxed text-slate-600">
          <div className="whitespace-pre-wrap">{speech}</div>
          {subtitle && <div className="mt-1.5 border-t border-current/10 pt-1.5 opacity-65">{subtitle}</div>}
        </div>
      )}
    </div>
  );
};

const CollaborationEmojiCard: React.FC<{ name: string; emoji?: Emoji }> = ({ name, emoji }) => (
  emoji
    ? <TokenImg value={emoji.url} alt={emoji.name} title={emoji.name} className="collab-emoji mt-2 max-h-36 max-w-36 object-contain" />
    : <div className="mt-2 rounded-xl border border-dashed border-current/15 px-3 py-2 text-xs opacity-80">表情包未找到：{name}</div>
);

const useCollaborationLongPress = (onLongPress: () => void) => {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    originRef.current = null;
  }, []);
  useEffect(() => clearTimer, [clearTimer]);
  const isInteractiveTarget = (target: EventTarget | null) => (
    target instanceof Element && !!target.closest('button, a, input, textarea, select, label, [data-collab-selectable]')
  );
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || isInteractiveTarget(event.target)) return;
      clearTimer();
      longPressedRef.current = false;
      originRef.current = { x: event.clientX, y: event.clientY };
      timerRef.current = setTimeout(() => {
        longPressedRef.current = true;
        originRef.current = null;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(12);
        onLongPress();
      }, 520);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const origin = originRef.current;
      if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) clearTimer();
    },
    onPointerUp: clearTimer,
    onPointerCancel: clearTimer,
    onPointerLeave: clearTimer,
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
      if (isInteractiveTarget(event.target)) return;
      event.preventDefault();
      clearTimer();
      if (longPressedRef.current) return;
      onLongPress();
    },
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
      if (!longPressedRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      longPressedRef.current = false;
    },
  };
};

const MessageBubble: React.FC<{
  message: CollaborationMessage;
  character: CharacterProfile;
  user: UserProfile;
  theme: ChatTheme;
  uiTheme: CollaborationUiTheme;
  emojis: Emoji[];
  emojiCategories: EmojiCategory[];
  voiceState?: CollaborationVoiceUiState;
  busy: boolean;
  onRetryExport: (message: CollaborationMessage, outcome: CollaborationOutcome) => Promise<void>;
  onCopySource: (source: string) => void;
  onPlayVoice: (message: CollaborationMessage) => void;
  onOpenAttachment: (attachment: CollaborationAttachment) => void;
  onLongPress: (message: CollaborationMessage) => void;
}> = ({ message, character, user, theme, uiTheme, emojis, emojiCategories, voiceState, busy, onRetryExport, onCopySource, onPlayVoice, onOpenAttachment, onLongPress }) => {
  const longPressHandlers = useCollaborationLongPress(() => onLongPress(message));
  if (message.role === 'system') {
    return <div {...longPressHandlers} className="collab-message-system mx-auto my-3 max-w-[82%] rounded-full bg-slate-900/6 px-4 py-2 text-center text-xs leading-relaxed text-slate-500">{message.content}</div>;
  }
  const isUser = message.role === 'user';
  const richOutput = isUser ? null : parseCollaborationRichOutput(message.content);
  const style = isUser ? theme.user : theme.ai;
  const avatar = isUser ? (user.perCharAvatars?.[character.id] || user.avatar) : character.avatar;
  return (
    <div {...longPressHandlers} className={`collab-message-row ${isUser ? 'collab-message-row-user flex-row-reverse' : 'collab-message-row-assistant'} flex items-end gap-2.5 px-4 py-2`}>
      <TokenImg value={avatar} alt={isUser ? user.name : character.name} className={`collab-message-avatar ${isUser ? 'collab-message-avatar-user' : 'collab-message-avatar-assistant'} h-8 w-8 shrink-0 rounded-full object-cover shadow-sm ring-1 ring-black/5`} />
      <div className={`collab-message-stack min-w-0 max-w-[78%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`} data-ui-theme={uiTheme}>
        <div
          className={`collab-message-bubble min-w-0 max-w-full ${isUser ? 'collab-message-bubble-user' : 'collab-message-bubble-assistant'} px-4 py-3 text-[15px] leading-7 shadow-sm`}
          style={{
            color: style.textColor || (isUser ? '#fff' : '#1e293b'),
            backgroundColor: withAlpha(style.backgroundColor, style.opacity ?? 1, isUser ? '#6366f1' : '#fff'),
            borderRadius: style.borderRadius ?? 20,
          }}
        >
          {!isUser && message.thinkingChain && <CollaborationThinkingBlock chain={message.thinkingChain} />}
          {isUser && message.requestedFormat && <div className="mb-1.5 text-[11px] font-semibold opacity-85">交付格式 · {OUTPUT_FORMAT_LABELS[message.requestedFormat]}</div>}
          {isUser && message.content && <CollaborationMarkdownView content={message.content} />}
          {!isUser && richOutput?.text && <CollaborationMarkdownView content={richOutput.text} />}
          {!isUser && richOutput?.voice && (
            <CollaborationVoiceBar
              speech={richOutput.voice.speech || richOutput.voice.rawSpeech}
              subtitle={richOutput.voice.subtitle}
              state={voiceState}
              onPlay={() => onPlayVoice(message)}
            />
          )}
          {!isUser && richOutput?.emojiNames.map((name, index) => (
            <CollaborationEmojiCard key={`${name}-${index}`} name={name} emoji={resolveCollaborationEmoji(name, emojis, emojiCategories)} />
          ))}
          {(message.attachments || []).map(attachment => (
            <AttachmentButton key={attachment.id} attachment={attachment} checked={!!message.outcomes?.some(outcome => outcome.attachmentId === attachment.id && outcome.status === 'done')} onOpen={() => onOpenAttachment(attachment)} />
          ))}
          {message.outcomes?.filter(outcome => outcome.status !== 'done' && (!outcome.attachmentId || message.attachments?.some(item => item.id === outcome.attachmentId))).map(outcome => (
            <CollaborationOutcomeCard key={outcome.id} outcome={outcome} retryDisabled={busy} onRetryExport={() => onRetryExport(message, outcome)} onCopySource={onCopySource} />
          ))}
        </div>
        <span className="collab-message-time mt-1 px-1 text-[11px] text-slate-500">{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
};

const collaborationFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
};

const CollaborationLibraryRow: React.FC<{
  file: CollaborationLibraryFile;
  onOpen: () => void;
  onLongPress: () => void;
}> = ({ file, onOpen, onLongPress }) => {
  const size = useAttachmentSize(file);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  const startPress = () => {
    clearTimer();
    longPressedRef.current = false;
    timerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onLongPress();
    }, 520);
  };
  useEffect(() => clearTimer, []);
  return (
    <button
      type="button"
      onPointerDown={startPress}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onPointerLeave={clearTimer}
      onContextMenu={event => { event.preventDefault(); clearTimer(); onLongPress(); }}
      onClick={event => {
        if (longPressedRef.current) {
          event.preventDefault();
          longPressedRef.current = false;
          return;
        }
        onOpen();
      }}
      className="collab-library-row flex w-full items-center gap-3 border-b border-slate-200/65 px-4 py-3.5 text-left transition-colors active:bg-slate-100"
    >
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[14px] ${file.kind === 'installable' ? 'bg-violet-50 text-violet-500' : /^image\//i.test(file.mimeType) ? 'bg-sky-50 text-sky-500' : file.format === 'pdf' ? 'bg-rose-50 text-rose-500' : 'bg-indigo-50 text-indigo-500'}`}>
        {file.kind === 'installable' ? <Briefcase size={22} weight="duotone" /> : /^image\//i.test(file.mimeType) ? <ImageSquare size={22} weight="duotone" /> : file.format === 'pdf' ? <FilePdf size={22} weight="duotone" /> : <FileText size={22} weight="duotone" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-slate-700">{file.name}</span>
        <span className="mt-1 block truncate text-[11px] text-slate-500">{file.kind === 'installable' && file.installableKind ? COLLABORATION_MAKER_MAP[file.installableKind]?.label || '可安装作品' : file.sessionTitle} · {collaborationFileSize(size)} · {new Date(file.createdAt).toLocaleDateString()}</span>
      </span>
      {file.kind === 'installable' || isPicture(file) ? <Eye size={18} className="shrink-0 text-slate-300" /> : <DownloadSimple size={18} className="shrink-0 text-slate-300" />}
    </button>
  );
};

const CollaborationFileLibrary: React.FC<{
  open: boolean;
  files: CollaborationLibraryFile[];
  loading: boolean;
  onClose: () => void;
  onOpen: (file: CollaborationLibraryFile) => void;
  onDelete: (file: CollaborationLibraryFile) => void;
}> = ({ open, files, loading, onClose, onOpen, onDelete }) => {
  const [query, setQuery] = useState('');
  const [actionFile, setActionFile] = useState<CollaborationLibraryFile | null>(null);
  useEffect(() => {
    if (!open) {
      setQuery('');
      setActionFile(null);
    }
  }, [open]);
  if (!open) return null;
  const shown = files.filter(file => matchesSearch(`${file.name} ${file.sessionTitle} ${file.format || ''} ${file.installableKind || ''} ${COLLABORATION_LIBRARY_GROUP_LABELS[collaborationLibraryGroupOf(file)]}`, query));
  const grouped = (['beautification', 'character', 'app', 'document'] as CollaborationLibraryGroup[])
    .map(group => ({ group, files: shown.filter(file => collaborationLibraryGroupOf(file) === group) }))
    .filter(section => section.files.length > 0);
  return (
    <div className="sully-side-inset collab-file-library absolute inset-0 z-[70] flex flex-col bg-[#f8f9fc]">
      <header className="collab-safe-header sully-side-bleed flex h-16 shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white/92 px-3 backdrop-blur-xl">
        <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100" aria-label="关闭文件库"><ArrowLeft size={21} /></button>
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold text-slate-800">协同文件与作品</h2>
          <p className="text-[11px] text-slate-500">{files.length} 份 · 来自全部协同窗口</p>
        </div>
      </header>

      <div className="sully-side-bleed border-b border-slate-200/70 bg-white px-4 py-3">
        <SearchField value={query} onChange={setQuery} aria-label="搜索文件名或协同窗口" placeholder="搜索文件名或协同窗口"
          className="rounded-[14px] bg-slate-100 text-slate-700" inputClassName="h-10 bg-transparent text-[13px] text-slate-700 outline-none placeholder:text-slate-400" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-20 text-xs text-slate-500"><SpinnerGap size={17} className="animate-spin" />正在读取文件库</div>
        ) : shown.length > 0 ? (
          <div>
            {grouped.map(section => (
              <section key={section.group}>
                <h3 className="border-y border-slate-200/70 bg-slate-50 px-4 py-2 text-[11px] font-semibold tracking-[.12em] text-slate-500">{COLLABORATION_LIBRARY_GROUP_LABELS[section.group]} · {section.files.length}</h3>
                <div className="bg-white">
                  {section.files.map(file => <CollaborationLibraryRow key={file.assetId} file={file} onOpen={() => onOpen(file)} onLongPress={() => setActionFile(file)} />)}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="px-8 py-20 text-center">
            <Folder size={38} weight="duotone" className="mx-auto text-slate-300" />
            <p className="mt-4 text-sm font-semibold text-slate-500">{files.length ? '未找到匹配的文件或作品' : '暂无协同文件或作品'}</p>
            {!files.length && <p className="mt-1 text-xs leading-5 text-slate-500">制作或上传并发送后的文档、美化和角色资料会显示在此处。</p>}
          </div>
        )}
        {!loading && files.length > 0 && <p className="px-5 py-4 text-center text-xs text-slate-500">点击预览 / 分享 / 导出 · 长按管理文件或作品</p>}
      </div>

      {actionFile && (
        <>
          <button type="button" aria-label="关闭文件操作" onClick={() => setActionFile(null)} className="absolute inset-0 z-10 bg-slate-950/25" />
          <div className="absolute left-[max(.75rem,var(--safe-left,0px))] right-[max(.75rem,var(--safe-right,0px))] bottom-[max(.75rem,env(safe-area-inset-bottom))] z-20 overflow-hidden rounded-[22px] bg-white shadow-[0_20px_60px_rgba(15,23,42,.22)]">
            <div className="border-b border-slate-100 px-5 py-4">
              <p className="truncate text-[12px] font-semibold text-slate-700">{actionFile.name}</p>
              <p className="mt-1 text-xs text-slate-500">删除后，聊天中已发送的同一文件或作品也将无法再次打开。</p>
            </div>
            <button type="button" onClick={() => { const file = actionFile; setActionFile(null); onDelete(file); }} className="flex w-full items-center justify-center gap-2 px-4 py-4 text-[13px] font-semibold text-rose-600 active:bg-rose-50"><Trash size={17} />删除此内容</button>
            <button type="button" onClick={() => setActionFile(null)} className="w-full border-t border-slate-100 px-4 py-3.5 text-[12px] font-semibold text-slate-500 active:bg-slate-50">取消</button>
          </div>
        </>
      )}
    </div>
  );
};

const SessionDrawer: React.FC<{
  open: boolean;
  sessions: CollaborationSession[];
  categories: CollaborationCategory[];
  activeSessionId: string | null;
  filter: SessionFilter;
  categoryFilter: string;
  onFilter: (filter: SessionFilter) => void;
  onCategoryFilter: (id: string) => void;
  onChoose: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
  onArchive: (session: CollaborationSession, archived: boolean) => void;
  onDelete: (session: CollaborationSession) => void;
  onMove: (session: CollaborationSession, categoryId?: string) => void;
  onCreateCategory: (name: string) => void;
  onDeleteCategory: (category: CollaborationCategory) => void;
  onRetryArchive: (session: CollaborationSession) => void;
  onArchiveSettled: () => void;
  dark: boolean;
}> = ({
  open, sessions, categories, activeSessionId, filter, categoryFilter,
  onFilter, onCategoryFilter, onChoose, onNew, onClose, onArchive, onDelete,
  onMove, onCreateCategory, onDeleteCategory, onRetryArchive, onArchiveSettled, dark,
}) => {
  const [categoryName, setCategoryName] = useState('');
  const shown = sessions.filter(session => {
    if (filter === 'active' && session.archivedAt) return false;
    if (filter === 'archived' && !session.archivedAt) return false;
    return categoryFilter === 'all' || session.categoryId === categoryFilter;
  });
  return (
    <>
      <button type="button" aria-label="关闭会话列表" onClick={onClose} className={`absolute inset-0 z-40 bg-slate-950/25 transition-opacity ${open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`} />
      <aside className={`absolute inset-y-0 left-0 z-50 flex w-[88%] max-w-[calc(340px+var(--safe-left,0px))] flex-col pl-[var(--safe-left,0px)] bg-[#f8f9fc] transition-transform duration-300 ease-out ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <header className="collab-safe-header flex short-kb:hidden h-16 shrink-0 items-center border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-xl">
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold text-slate-800">协同窗口</h2>
            <p className="text-xs text-slate-500">每个窗口的上下文彼此独立</p>
          </div>
          <button type="button" onClick={onNew} className="grid h-9 w-9 place-items-center rounded-full bg-slate-900 text-white active:scale-95" aria-label="新建窗口"><Plus size={18} weight="bold" /></button>
        </header>

        <div className="flex short-kb:hidden gap-5 border-b border-slate-200/70 bg-white px-4 pt-3">
          {(['active', 'archived'] as SessionFilter[]).map(value => (
            <button key={value} type="button" onClick={() => onFilter(value)} className={`border-b-2 pb-2.5 text-xs font-semibold ${filter === value ? 'border-slate-900 text-slate-800' : 'border-transparent text-slate-500'}`}>
              {value === 'active' ? '进行中' : '已归档'}
            </button>
          ))}
        </div>

        <div className="flex short-kb:hidden gap-2 overflow-x-auto border-b border-slate-200/60 px-4 py-3 no-scrollbar">
          <button type="button" onClick={() => onCategoryFilter('all')} className={`shrink-0 rounded-full px-3 py-1.5 text-xs ${categoryFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'}`}>全部</button>
          {categories.map(category => (
            <button key={category.id} type="button" onClick={() => onCategoryFilter(category.id)} onContextMenu={event => { event.preventDefault(); onDeleteCategory(category); }} className={`shrink-0 rounded-full px-3 py-1.5 text-xs ${categoryFilter === category.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'}`}>{category.name}</button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          {shown.map(session => (
            <div key={session.id} className={`group border-b border-slate-200/60 px-4 py-3 ${activeSessionId === session.id ? 'bg-white' : ''}`}>
              <button type="button" onClick={() => onChoose(session.id)} className="w-full text-left">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${session.mode === 'immersive' ? 'bg-indigo-500' : 'bg-slate-400'}`} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700">{session.title}</span>
                  <span className="text-[11px] text-slate-500">{new Date(session.updatedAt).toLocaleDateString([], { month: 'numeric', day: 'numeric' })}</span>
                </div>
                <SessionPreview session={session} />
              </button>
              <div className="mt-3 flex items-center gap-5 pl-4">
                <select value={session.categoryId || ''} onChange={event => onMove(session, event.target.value || undefined)} className="max-w-[120px] bg-transparent text-xs text-slate-500 outline-none">
                  <option value="">未分类</option>
                  {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
                <span className="flex-1" />
                <button type="button" onClick={() => onArchive(session, !session.archivedAt)} className="relative before:absolute before:-inset-y-3 before:-inset-x-2.5 before:content-[''] text-xs text-slate-500 hover:text-slate-700">{session.archivedAt ? '撤销归档' : '归档'}</button>
                <button type="button" onClick={() => onDelete(session)} className="relative before:absolute before:-inset-y-3 before:-inset-x-2.5 before:content-[''] text-xs text-rose-600 hover:text-rose-600">删除</button>
              </div>
              <SessionArchiveStatus sessionId={session.id} onRetry={() => onRetryArchive(session)} onSettled={onArchiveSettled} dark={dark} />
            </div>
          ))}
          {shown.length === 0 && <div className="px-6 py-16 text-center text-xs text-slate-500">暂无窗口</div>}
        </div>

        <form onSubmit={event => { event.preventDefault(); const value = categoryName.trim(); if (!value) return; onCreateCategory(value); setCategoryName(''); }} className="flex shrink-0 gap-2 border-t border-slate-200 bg-white p-3">
          <input value={categoryName} onChange={event => setCategoryName(event.target.value)} placeholder="新分类" className="min-w-0 flex-1 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 outline-none" />
          <button type="submit" className="rounded-xl px-3 text-xs font-semibold text-slate-600">添加</button>
        </form>
      </aside>
    </>
  );
};

/** 窗口列表那一行的第二行：这个窗口的回复正在生成、没生成出来，或最后一条消息的预览。 */
const SessionPreview: React.FC<{ session: CollaborationSession }> = ({ session }) => {
  const { running, failure } = useGeneration(turnKey(session.id));
  return (
    <p className={`mt-1 truncate pl-4 text-xs ${failure ? 'text-rose-600' : 'text-slate-500'}`}>
      {running ? '正在生成' : failure ? '生成失败' : session.lastMessagePreview || MODE_LABELS[session.mode]}
    </p>
  );
};

/** 「总结并归档」在窗口列表那一行的进行中、失败与重试。 */
const SessionArchiveStatus: React.FC<{ sessionId: string; onRetry: () => void; onSettled: () => void; dark: boolean }> = ({ sessionId, onRetry, onSettled, dark }) => (
  <GenerationStatus generation={useGeneration(archiveKey(sessionId), { onSettled })} onRetry={onRetry} layout="inline" tone={dark ? 'dark' : 'light'} className="mt-2" />
);

const CollaborationWindow: React.FC<CollaborationWindowProps> = ({
  open,
  character,
  user,
  theme,
  backgroundUrl,
  chatApi,
  apiPresets,
  availableModels,
  characters,
  groups,
  emojis,
  emojiCategories,
  realtimeConfig,
  chatCollaborationEnabled,
  requestedPreviewAssetId,
  onRequestedPreviewHandled,
  onClose,
  onSendToChat,
  onInstallArtifact,
  onRestoreStyle,
  onArchiveToMemory,
  onToggleChatCollaboration,
  notify,
}) => {
  const [sessions, setSessions] = useState<CollaborationSession[]>([]);
  const [categories, setCategories] = useState<CollaborationCategory[]>([]);
  const [savedSettings, setSettings] = useState<CollaborationSettings>(() => cloneDefaultSettings());
  // The sidecar stays mounted while closed. Resolve linked sources from current
  // props so changing the shared API also updates the next collaboration turn.
  // Explicit mode overrides are detached (`custom`) and remain untouched.
  const settings = useMemo(
    () => hydrateCollaborationApiSettings(savedSettings, chatApi, apiPresets),
    [savedSettings, chatApi, apiPresets],
  );
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const characterIdRef = useRef(character.id);
  characterIdRef.current = character.id;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const [messageRows, setMessageRows] = useState<CollaborationMessage[]>([]);
  // 每个窗口的生成各自独立：换窗口、关闭协同工作或切换角色后，后台那一轮继续跑，结果只写回自己的窗口。
  const liveTurns = useLiveTurns();
  const generation = useGeneration(turnKey(activeSessionId ?? ''), {
    // 发起这一轮的页面可能已经卸载，刷新由当前挂着的页面做
    onSettled: () => {
      if (!activeSessionId) return;
      void reloadMessages(activeSessionId);
      void reloadSessions();
      if (libraryOpen) void refreshLibrary();
    },
  });
  const liveTurn = activeSessionId ? liveTurns[activeSessionId] : undefined;
  const isGenerating = generation.running;
  const streamingText = liveTurn?.text || '';
  // 换窗口后、新窗口的消息读出来之前，messageRows 里还是上一个窗口的，按窗口过滤后才能显示和操作。
  const messages = useMemo(
    () => messageRows.filter(message => message.sessionId === activeSessionId && !liveTurn?.replacedIds.has(message.id)),
    [messageRows, activeSessionId, liveTurn?.replacedIds],
  );
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferIds, setTransferIds] = useState<Set<string>>(new Set());
  const [transferring, setTransferring] = useState(false);
  const [chatReadReceipt, setChatReadReceipt] = useState<{ sessionId: string; count: number } | null>(null);
  useEffect(() => { setTransferOpen(false); setTransferIds(new Set()); setChatReadReceipt(null); }, [activeSessionId, character.id]);
  const [showModePicker, setShowModePicker] = useState(false);
  const [showEntryChooser, setShowEntryChooser] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFiles, setLibraryFiles] = useState<CollaborationLibraryFile[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewTheme, setPreviewTheme] = useState<CollaborationUiTheme | null>(null);
  const [makerOpen, setMakerOpen] = useState(false);
  const [previewArtifact, setPreviewArtifact] = useState<CollaborationInstallableArtifact | null>(null);
  const [viewingPicture, setViewingPicture] = useState<{ url: string; name: string } | null>(null);
  useEffect(() => () => { if (viewingPicture) URL.revokeObjectURL(viewingPicture.url); }, [viewingPicture]);
  const viewPicture = (blob: Blob, name: string) => setViewingPicture({ url: URL.createObjectURL(blob), name });
  const [sessionFilter, setSessionFilter] = useState<SessionFilter>('active');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [draft, setDraft] = useState('');
  const [makerSaving, setMakerSaving] = useState(false);
  const makerSavingRef = useRef(false);
  const [requestedOutputFormat, setRequestedOutputFormat] = useState<CollaborationArtifactFormat | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [actionDialog, setActionDialog] = useState<CollaborationDialogState | null>(null);
  const [editingMessage, setEditingMessage] = useState<CollaborationMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [voiceAudioUrls, setVoiceAudioUrls] = useState<Record<string, string>>({});
  const [voiceLoadingIds, setVoiceLoadingIds] = useState<Set<string>>(() => new Set());
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const notifyRef = useRef(notify);
  const actionDialogRef = useRef<CollaborationDialogState | null>(null);
  const collaborationAudioRef = useRef<HTMLAudioElement | null>(null);
  const collaborationVoiceBlobUrlsRef = useRef<Set<string>>(new Set());
  const previousOpenRef = useRef(false);

  const requestActionDialog = useCallback((request: CollaborationDialogRequest): Promise<CollaborationDialogResult> => (
    new Promise(resolve => {
      actionDialogRef.current?.resolve('cancel');
      const next = { ...request, resolve };
      actionDialogRef.current = next;
      setActionDialog(next);
    })
  ), []);

  const resolveActionDialog = useCallback((result: CollaborationDialogResult) => {
    const current = actionDialogRef.current;
    actionDialogRef.current = null;
    setActionDialog(null);
    current?.resolve(result);
  }, []);

  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);

  // The sidecar stays mounted (and preloaded) while ChatApp is open. Reset the
  // route before paint on every re-entry so the previous thread never flashes
  // for one frame before the new/old-session chooser appears.
  useLayoutEffect(() => {
    const justOpened = open && !previousOpenRef.current;
    previousOpenRef.current = open;
    if (!justOpened || !loaded) return;
    setActiveSessionId(null);
    setMessageRows([]);
    setDrawerOpen(false);
    setLibraryOpen(false);
    setSettingsOpen(false);
    setMakerOpen(false);
    setPreviewArtifact(null);
    setViewingPicture(null);
    setEditingMessage(null);
    setEditDraft('');
    setShowEntryChooser(sessions.length > 0);
    setShowModePicker(sessions.length === 0);
  }, [loaded, open, sessions.length]);

  // A work delivered in ordinary ChatApp opens the same full-screen preview
  // used by the collaboration cabinet. The asset remains canonical in the
  // sidecar DB; this bridge passes only its id.
  useEffect(() => {
    if (!open || !loaded || !requestedPreviewAssetId) return;
    let cancelled = false;
    const openRequestedWork = async () => {
      try {
        const blob = await CollaborationStore.getAsset(requestedPreviewAssetId);
        if (!blob) throw new Error('原始作品已不存在');
        const parsed = JSON.parse(await blob.text()) as CollaborationInstallableArtifact;
        if (!COLLABORATION_MAKER_MAP[parsed.kind]) throw new Error('未知作品类型');
        if (!cancelled) {
          setPreviewArtifact(parsed);
          trackEvent('预览协同作品', { 类型: analyticsMakerKind(parsed.kind), 来源: '普通聊天' });
        }
      } catch (error: any) {
        if (!cancelled) notifyRef.current(`作品无法预览：${error?.message || '数据损坏'}`, 'error');
      } finally {
        if (!cancelled) onRequestedPreviewHandled?.();
      }
    };
    void openRequestedWork();
    return () => { cancelled = true; };
  }, [loaded, onRequestedPreviewHandled, open, requestedPreviewAssetId]);

  useEffect(() => {
    if (open) return;
    collaborationAudioRef.current?.pause();
    setPlayingVoiceId(null);
    actionDialogRef.current?.resolve('cancel');
    actionDialogRef.current = null;
    setActionDialog(null);
  }, [open]);

  useEffect(() => () => {
    actionDialogRef.current?.resolve('cancel');
    actionDialogRef.current = null;
  }, [character.id]);

  useEffect(() => () => {
    collaborationAudioRef.current?.pause();
    collaborationVoiceBlobUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    collaborationVoiceBlobUrlsRef.current.clear();
  }, []);

  const activeSession = useMemo(
    () => sessions.find(session => session.id === activeSessionId) || null,
    [sessions, activeSessionId],
  );

  const pendingAttachments = activeSession?.draftAttachments ?? [];

  const visibleEmojiLibrary = useMemo(() => {
    const visibleCategories = emojiCategories.filter(category => (
      !category.personalOnly && (!category.allowedCharacterIds?.length || category.allowedCharacterIds.includes(character.id))
    ));
    const visibleIds = new Set(visibleCategories.map(category => category.id));
    const hasDefaultGroup = emojiCategories.some(category => category.id === 'default');
    return {
      categories: visibleCategories,
      emojis: emojis.filter(emoji => visibleIds.has(emoji.categoryId || 'default') || (!emoji.categoryId && !hasDefaultGroup)),
    };
  }, [character.id, emojiCategories, emojis]);

  const playCollaborationVoice = async (message: CollaborationMessage) => {
    const parsed = parseCollaborationRichOutput(message.content).voice;
    if (!parsed?.hasVoiceTag) return;
    if (!collaborationAudioRef.current) collaborationAudioRef.current = new Audio();
    const audio = collaborationAudioRef.current;
    const existingUrl = voiceAudioUrls[message.id];
    if (existingUrl) {
      if (playingVoiceId === message.id) {
        audio.pause();
        setPlayingVoiceId(null);
        return;
      }
      audio.src = existingUrl;
      audio.onended = () => setPlayingVoiceId(null);
      try {
        await audio.play();
        setPlayingVoiceId(message.id);
      } catch {
        notify('语音播放被阻止，请再次点击', 'info');
      }
      return;
    }
    if (voiceLoadingIds.has(message.id)) return;
    if (!canSynthesizeSpeech(character, chatApi)) {
      notify('该角色尚未配置当前语音服务的音色或 API Key，可点击“转文字”查看台词', 'info');
      return;
    }
    setVoiceLoadingIds(previous => new Set(previous).add(message.id));
    try {
      const spokenText = providerUsesRawVoiceMarkup(chatApi) ? parsed.rawSpeech : parsed.speech;
      const result = await synthesizeSpeechDetailed(spokenText, character, chatApi, {
        languageBoost: character.chatVoiceLang || undefined,
        groupId: chatApi.minimaxGroupId || undefined,
        emotion: parsed.emotion,
      });
      if (result.url.startsWith('blob:')) collaborationVoiceBlobUrlsRef.current.add(result.url);
      setVoiceAudioUrls(previous => ({ ...previous, [message.id]: result.url }));
      audio.src = result.url;
      audio.onended = () => setPlayingVoiceId(null);
      await audio.play();
      setPlayingVoiceId(message.id);
      trackEvent('播放协同语音条');
    } catch (error: any) {
      notify(`语音生成失败：${error?.message || '请检查语音设置'}`, 'error');
    } finally {
      setVoiceLoadingIds(previous => {
        const next = new Set(previous);
        next.delete(message.id);
        return next;
      });
    }
  };

  const refreshLibrary = useCallback(async () => {
    setLibraryLoading(true);
    try {
      setLibraryFiles(await CollaborationStore.listLibraryFiles(character.id));
    } catch (error) {
      console.error('[Collaboration] file library load failed', error);
      notifyRef.current('协同文件库读取失败', 'error');
    } finally {
      setLibraryLoading(false);
    }
  }, [character.id]);

  useEffect(() => {
    if (libraryOpen) void refreshLibrary();
  }, [libraryOpen, refreshLibrary]);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    Promise.all([
      CollaborationStore.listSessions(character.id),
      CollaborationStore.listCategories(),
      CollaborationStore.loadSettings(),
    ]).then(([sessionRows, categoryRows, savedSettings]) => {
      if (cancelled) return;
      const hydratedSettings = hydrateCollaborationApiSettings(savedSettings, chatApi, apiPresets);
      setSessions(sessionRows);
      setCategories(categoryRows);
      setSettings(hydratedSettings);
      if (JSON.stringify(hydratedSettings) !== JSON.stringify(savedSettings)) {
        void CollaborationStore.saveSettings({ ...hydratedSettings, updatedAt: Date.now() }).catch(error => {
          console.warn('[Collaboration] default API migration failed', error);
        });
      }
      setActiveSessionId(null);
      setShowEntryChooser(sessionRows.length > 0);
      setShowModePicker(sessionRows.length === 0);
      setLoaded(true);
    }).catch(error => {
      console.error('[Collaboration] load failed', error);
      notifyRef.current('协同工作数据加载失败', 'error');
      setLoaded(true);
      setShowEntryChooser(false);
      setShowModePicker(true);
    });
    return () => { cancelled = true; };
    // Load stored data once per character; linked API sources are resolved above
    // on every prop change without resetting the active session or its messages.
  }, [character.id]);

  useEffect(() => {
    setEditingMessage(null);
    setEditDraft('');
    setDraft(activeSessionId ? readCollaborationDraft(activeSessionId) : '');
    if (!activeSessionId) {
      setMessageRows([]);
      return;
    }
    let cancelled = false;
    CollaborationStore.listMessages(activeSessionId).then(rows => {
      if (!cancelled) setMessageRows(rows);
    }).catch(error => {
      console.error('[Collaboration] messages load failed', error);
      notifyRef.current('此协同窗口暂时无法读取', 'error');
    });
    return () => { cancelled = true; };
  }, [activeSessionId]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    requestAnimationFrame(() => node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' }));
  }, [messages.length, streamingText, activeSessionId, generation.failure]);

  const createSession = async (mode: CollaborationMode) => {
    const now = Date.now();
    const session: CollaborationSession = {
      id: collaborationId('session'),
      charId: character.id,
      title: '新的协同',
      mode,
      createdAt: now,
      updatedAt: now,
    };
    await CollaborationStore.saveSession(session);
    setSessions(previous => [session, ...previous]);
    setActiveSessionId(session.id);
    setMessageRows([]);
    setShowModePicker(false);
    setShowEntryChooser(false);
    setDrawerOpen(false);
    trackEvent('新建协同窗口', { 模式: mode });
  };

  const showSession = (session: CollaborationSession) => {
    setSessions(previous => previous.map(item => item.id === session.id ? session : item).sort((a, b) => b.updatedAt - a.updatedAt));
  };

  /** 草稿按窗口存：等待期间换了窗口时只写进原来那个，不动眼前的输入框。 */
  const writeDraft = (sessionId: string, text: string) => {
    writeCollaborationDraft(sessionId, text);
    if (activeSessionIdRef.current === sessionId) setDraft(text);
  };

  /** 按库里最新的窗口资料合并；窗口已删除时返回 undefined，不会写回来。 */
  const updateSession = async (...args: Parameters<typeof CollaborationStore.updateSession>) => {
    const updated = await CollaborationStore.updateSession(...args);
    if (updated) showSession(updated);
    return updated;
  };

  const reloadSessions = async () => {
    try {
      const rows = await CollaborationStore.listSessions(character.id);
      if (characterIdRef.current === character.id) setSessions(rows);
    } catch (error) {
      console.warn('[Collaboration] sessions reload failed', error);
    }
  };

  /** 重读一个窗口的消息；用户此刻不在这个窗口里就不动界面。 */
  const reloadMessages = async (sessionId: string) => {
    if (activeSessionIdRef.current !== sessionId) return;
    try {
      const rows = await CollaborationStore.listMessages(sessionId);
      if (activeSessionIdRef.current === sessionId) setMessageRows(rows);
    } catch (error) {
      console.error('[Collaboration] messages load failed', error);
      notifyRef.current('此协同窗口暂时无法读取', 'error');
    }
  };

  const archiveSession = async (session: CollaborationSession, archived: boolean) => {
    if (getGenerationState(archiveKey(session.id)).status === 'running') return;
    if (archived && !session.memoryArchivedAt) {
      const sessionMessages = await CollaborationStore.listMessages(session.id);
      if (sessionMessages.some(message => message.role === 'user' || message.role === 'assistant')) {
        const archiveChoice = await requestActionDialog({
          title: '归档本次协同？',
          description: `“${session.title}”归档后仍可在旧记录里找到。是否将本次协同内容整理至 ${character.name} 的记忆？`,
          detail: `总结会生成 1 条日期范围记忆，写入神经链接${character.memoryPalaceEnabled ? '，并同时存入记忆宫殿' : ''}。协同原文不会整段写入记忆。`,
          confirmLabel: '总结并归档',
          secondaryLabel: '仅归档，不写记忆',
          cancelLabel: '暂不归档',
          tone: 'warning',
        });
        if (archiveChoice === 'cancel') return;
        if (archiveChoice === 'confirm') {
          await summarizeAndArchive(session);
          return;
        }
      }
    }
    try {
      await finishArchive(session, archived, archived ? (session.memoryArchivedAt ? '已有' : '跳过') : '不适用');
    } catch (error: any) {
      console.error('[Collaboration] archive failed', error);
      notify(`归档失败：${error?.message || '数据写入失败'}`, 'error');
    }
  };

  /** 总结成记忆并归档。在窗口列表的那一行显示进行中、失败与重试；离开后照常跑完。 */
  const summarizeAndArchive = async (session: CollaborationSession) => {
    const memoryResult = await runGeneration(archiveKey(session.id), '正在将本次协同整理为记忆', async gen => {
      const semanticMessages = (await CollaborationStore.listMessages(session.id)).filter(message => message.role === 'user' || message.role === 'assistant');
      const rawSummary = await summarizeCollaborationForMemory({
        profile: settings[session.mode],
        characterId: character.id,
        characterName: character.name,
        userName: user.name,
        sessionTitle: session.title,
        messages: semanticMessages,
        signal: gen.signal,
      });
      const firstAt = semanticMessages[0].createdAt;
      const lastAt = semanticMessages[semanticMessages.length - 1].createdAt;
      const memorySummary = `【${collaborationDateRange(firstAt, lastAt)}，${rawSummary}】`;
      const stillExists = (await CollaborationStore.listSessions(session.charId)).some(item => item.id === session.id);
      if (!stillExists) throw new Error('该协同窗口已删除。记忆总结未写入。');
      gen.commit();
      gen.progress('正在写入记忆');
      const result = await onArchiveToMemory(memorySummary, lastAt, session.id);
      await finishArchive(session, true, '写入', { memoryArchivedAt: Date.now(), memoryArchiveSummary: memorySummary });
      return result;
    });
    if (memoryResult) notify(memoryResult, 'success');
  };

  const finishArchive = async (
    session: CollaborationSession,
    archived: boolean,
    memoryAction: string,
    memoryArchivePatch: Pick<CollaborationSession, 'memoryArchivedAt' | 'memoryArchiveSummary'> = {},
  ) => {
    const updated = await updateSession(session.id, { ...memoryArchivePatch, archivedAt: archived ? Date.now() : undefined, updatedAt: Date.now() });
    if (!updated) return;
    trackEvent('归档协同窗口', { 动作: archived ? '归档' : '撤销', 记忆: memoryAction });
    if (archived && session.id === activeSessionIdRef.current) {
      setActiveSessionId(null);
      setMessageRows([]);
      setShowModePicker(false);
      setShowEntryChooser(true);
    }
    notify(archived ? '窗口已归档' : '已撤销归档', 'success');
  };

  const deleteSession = async (session: CollaborationSession) => {
    const choice = await requestActionDialog({
      title: '删除此协同窗口？',
      description: `“${session.title}”的窗口和消息会被永久删除。`,
      detail: '窗口中的文件会从协同文件柜列表移除；已发送至 ChatApp 的文件附件仍可打开。此操作不可撤销。',
      confirmLabel: '永久删除窗口',
      cancelLabel: '保留窗口',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    stopGeneration(turnKey(session.id));
    stopGeneration(archiveKey(session.id));
    await CollaborationStore.deleteSession(session.id);
    writeCollaborationDraft(session.id, '');
    trackEvent('删除协同窗口');
    const next = sessions.filter(item => item.id !== session.id);
    setSessions(previous => previous.filter(item => item.id !== session.id));
    if (activeSessionIdRef.current === session.id) {
      setActiveSessionId(null);
      setMessageRows([]);
      setShowEntryChooser(next.length > 0);
      setShowModePicker(next.length === 0);
    }
    notify('协同窗口已删除', 'success');
  };

  const moveSession = async (session: CollaborationSession, categoryId?: string) => {
    await updateSession(session.id, { categoryId, updatedAt: Date.now() });
  };

  const createCategory = async (name: string) => {
    const category: CollaborationCategory = { id: collaborationId('category'), name: name.slice(0, 24), createdAt: Date.now() };
    await CollaborationStore.saveCategory(category);
    setCategories(previous => [...previous, category]);
  };

  const deleteCategory = async (category: CollaborationCategory) => {
    const choice = await requestActionDialog({
      title: '删除此分类？',
      description: `分类“${category.name}”会被删除，其中的协同窗口均会保留。`,
      detail: '这些窗口会移至“未分类”，不会删除消息、文件或记忆。',
      confirmLabel: '删除分类',
      cancelLabel: '保留分类',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    await CollaborationStore.deleteCategory(category.id);
    setCategories(previous => previous.filter(item => item.id !== category.id));
    setSessions(previous => previous.map(session => session.categoryId === category.id ? { ...session, categoryId: undefined } : session));
    if (categoryFilter === category.id) setCategoryFilter('all');
  };

  const saveSettings = async (next: CollaborationSettings) => {
    await CollaborationStore.saveSettings(next);
    trackEvent('保存协同设置', {
      沉浸线路: analyticsEnum(next.immersive.source, ['chat', 'preset', 'custom'], 'custom'),
      中度线路: analyticsEnum(next.focused.source, ['chat', 'preset', 'custom'], 'custom'),
    });
    if (
      next.uiTheme !== settings.uiTheme
      || next.avatarMode !== settings.avatarMode
      || next.avatarStyle !== settings.avatarStyle
    ) {
      trackEvent('设置协同界面', {
        主题: analyticsEnum(next.uiTheme, ANALYTICS_UI_THEMES, 'custom'),
        头像: analyticsEnum(next.avatarMode, ANALYTICS_AVATAR_MODES, 'custom'),
        形状: analyticsEnum(next.avatarStyle, ANALYTICS_AVATAR_STYLES, 'custom'),
      });
    }
    setSettings(next);
  };

  const handleFiles = async (files: FileList | null) => {
    const sessionId = activeSession?.id;
    if (!files?.length || !sessionId) return;
    let acceptedCount = 0;
    for (const file of Array.from(files)) {
      try {
        setUploadStatus(`正在读取 ${file.name}`);
        const isImage = isCollaborationImageFile(file);
        const source = await readCollaborationSource(file);
        const blob = isImage
          ? await processImageToBlob(source, { maxWidth: 2048, quality: 0.88 })
          : source.slice(0, source.size, source.type); // 存库的是读好的内容，不带文件名
        let extractedText: string | undefined;
        let pageCount: number | undefined;
        if (isImage) {
          if (chatApi.visionApi?.enabled) {
            try {
              setUploadStatus(`正在识别 ${file.name}`);
              const description = await describeImageWithVisionApi(
                await collaborationBlobToDataUrl(blob),
                chatApi.visionApi,
                { appId: 'collaboration', appName: '协同工作', charId: character.id, charName: character.name, purpose: '识图' },
              );
              extractedText = `[参考图片视觉描述]\n${description}`;
            } catch (error: any) {
              notify(`${file.name} 的独立识图暂不可用，将由当前协同模型直接识图：${error?.message || '识别失败'}`, 'info');
            }
          }
        } else {
          const extracted = await extractSourceFile(source, setUploadStatus);
          extractedText = extracted.text;
          pageCount = extracted.pageCount;
        }
        const attachment: CollaborationAttachment = {
          id: collaborationId('attachment'),
          assetId: collaborationId('asset'),
          kind: 'source',
          name: file.name,
          mimeType: blob.type || file.type || 'application/octet-stream',
          size: blob.size,
          createdAt: Date.now(),
          extractedText,
          pageCount,
        };
        const updated = await CollaborationStore.addDraftAttachment(sessionId, attachment, blob);
        if (!updated) break; // 读取期间窗口被删除
        showSession(updated);
        acceptedCount += 1;
      } catch (error: any) {
        console.warn('[协同工作] 选择的文件未能读取', error);
        notify(`${file.name}：${error?.message || '读取失败'}`, 'error');
      } finally {
        setUploadStatus('');
      }
    }
    if (acceptedCount > 0) trackEvent('协同上传文件', { 数量: bucketFewCount(acceptedCount) });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openAttachment = async (attachment: CollaborationAttachment) => {
    const blob = await CollaborationStore.getAsset(attachment.assetId);
    if (!blob) {
      notify('文件已不存在', 'error');
      return;
    }
    if (attachment.kind === 'installable') {
      try {
        const parsed = JSON.parse(await blob.text()) as CollaborationInstallableArtifact;
        if (!COLLABORATION_MAKER_MAP[parsed.kind]) throw new Error('未知作品类型');
        setPreviewArtifact(parsed);
        trackEvent('预览协同作品', { 类型: analyticsMakerKind(parsed.kind) });
      } catch (error: any) {
        notify(`作品无法预览：${error?.message || '数据损坏'}`, 'error');
      }
      return;
    }
    if (isPicture(attachment)) {
      viewPicture(blob, attachment.name);
      trackEvent('打开协同文件', { 方式: '查看' });
      return;
    }
    try {
      const result = await shareOrDownloadBlob({
        blob,
        fileName: attachment.name,
        shareTitle: attachment.name,
      });
      if (result === 'shared') notify('已打开系统分享面板', 'success');
      else if (result === 'downloaded') notify('文件已下载', 'success');
      if (result !== 'cancelled') trackEvent('打开协同文件', { 方式: result === 'shared' ? '分享' : '下载' });
    } catch (error: any) {
      notify(error?.message || '无法分享或导出此文件', 'error');
    }
  };

  const deleteLibraryFile = async (file: CollaborationLibraryFile) => {
    const choice = await requestActionDialog({
      title: '永久删除此文件？',
      description: `“${file.name}”的文件本体会被删除。`,
      detail: '协同窗口和 ChatApp 中引用它的附件都将无法再次打开。此操作不可撤销。',
      confirmLabel: '永久删除文件',
      cancelLabel: '保留文件',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    try {
      await CollaborationStore.deleteLibraryFile(file.assetId);
      setLibraryFiles(previous => previous.filter(item => item.assetId !== file.assetId));
      setMessageRows(previous => previous.map(message => ({
        ...message,
        attachments: message.attachments?.filter(attachment => attachment.assetId !== file.assetId),
      })));
      trackEvent('删除协同文件');
      notify('文件已删除', 'success');
    } catch (error: any) {
      notify(error?.message || '文件删除失败', 'error');
    }
  };

  const chooseMaker = async (kind?: CollaborationMakerKind, sourceDraft = draft) => {
    if (!activeSession || isGenerating || makerSavingRef.current) return;
    const next = changeMakerSelection(activeSession.makerKind, kind, sourceDraft);
    makerSavingRef.current = true;
    setMakerSaving(true);
    setMakerOpen(false);
    try {
      await updateSession(activeSession.id, { makerKind: next.makerKind, updatedAt: Date.now() });
      writeDraft(activeSession.id, next.draft);
      if (next.makerKind) trackEvent('选择协同制作类型', { 类型: analyticsMakerKind(next.makerKind) });
      else notify('已取消制作，后续不再附加制作要求', 'info');
    } catch {
      notify('制作类型保存失败，请重试', 'error');
    } finally {
      makerSavingRef.current = false;
      setMakerSaving(false);
    }
  };

  const changeComposerDraft = (value: string) => {
    if (activeSession) writeDraft(activeSession.id, value);
    if (!value.trim() && activeSession?.makerKind && !isGenerating) void chooseMaker(undefined, value);
  };

  const toggleChatCollaboration = async (enabled: boolean) => {
    if (!enabled) {
      onToggleChatCollaboration(false);
      trackEvent('切换日常聊天协同', { 状态: '关' });
      return;
    }
    const choice = await requestActionDialog({
      title: `让 ${character.name} 在日常聊天中知道协同功能？`,
      description: `${character.name} 会知道你们另有一个独立工作区，也能读取并发送文件柜中已有的文件。`,
      detail: '普通聊天不会因此切换为工作模式：无法在其中新建、修改、整理或重新导出 Word、PDF、美化和可安装作品。处理此类任务仍需进入「协同工作」。',
      confirmLabel: '仍然开启',
      cancelLabel: '暂不开启',
      tone: 'warning',
    });
    if (choice !== 'confirm') return;
    onToggleChatCollaboration(true);
    trackEvent('切换日常聊天协同', { 状态: '开' });
  };

  const removePendingAttachment = async (assetId: string) => {
    if (!activeSession) return;
    try {
      const updated = await CollaborationStore.removeDraftAttachment(activeSession.id, assetId);
      if (updated) showSession(updated);
    } catch (error) {
      console.error('[协同工作] 待发附件移除失败', error);
      notify('附件移除失败，请重试', 'error');
    }
  };

  const generateCollaborationReply = async (
    sessionAtStart: CollaborationSession,
    requestMessages: CollaborationMessage[],
    latestUserMessage: CollaborationMessage,
    replacedMessages: CollaborationMessage[] = [],
  ) => {
    const sessionId = sessionAtStart.id;
    const profile = settings[sessionAtStart.mode];
    if (!isCollaborationApiConfigured(profile)) {
      setSettingsOpen(true);
      notify(`请先配置${MODE_LABELS[sessionAtStart.mode]}使用的 API`, 'info');
      return;
    }

    if (getGenerationState(turnKey(sessionId)).status === 'running') return;
    const replacedIds = new Set(replacedMessages.map(message => message.id));
    lastTurnUserMessage.set(sessionId, latestUserMessage.id);
    setLiveTurn(sessionId, { text: '', replacedIds });
    const taskText = collaborationMessageTaskText(latestUserMessage);
    const waitingLabel = `${character.name} 正在处理`;
    await runGeneration(turnKey(sessionId), waitingLabel, async gen => {
      let contextSnapshot = sessionAtStart.contextSnapshot || '';
      let liveChatContext: CollaborationContextMessage[] = [];
      const chatContextChoice = settings.recentChatContextCount ?? 'configured';
      const liveHistory = await loadCollaborationChatHistory(character, chatContextChoice);
      const liveRecentChatMessages = liveHistory.messages;
      const chatContextLimit = liveRecentChatMessages.length;
      setChatReadReceipt({ sessionId: sessionAtStart.id, count: chatContextLimit });
      if (sessionAtStart.mode === 'immersive') {
        const immersiveContext = await buildLiveCollaborationChatContext({
          char: liveHistory.character,
          user,
          // 选「不读取」时只用协同窗口的内容，角色所在群的近期原文也不带
          groups: chatContextChoice === 0 ? [] : groups,
          emojis,
          categories: emojiCategories,
          recentChatMessages: liveRecentChatMessages,
          mode: 'immersive',
          realtimeConfig,
        });
        contextSnapshot = immersiveContext.contextSnapshot;
        liveChatContext = immersiveContext.chatContextSnapshot;
      } else {
        if (chatContextLimit > 0) {
          const focusedChatContext = await buildLiveCollaborationChatContext({
            char: liveHistory.character,
            user,
            groups,
            emojis,
            categories: emojiCategories,
            recentChatMessages: liveRecentChatMessages,
            mode: 'focused',
            realtimeConfig,
          });
          liveChatContext = [
            { role: 'system', content: `### ChatApp 实时聊天衔接\n以下是每次生成前重新读取的 ${chatContextChoice === 'configured' ? `ChatApp 用户设定范围（本次 ${chatContextLimit} 条）` : `最近 ${chatContextLimit} 条私聊`}；它们只用于理解当前工作来龙去脉，不属于本协同窗口的对话。` },
            ...focusedChatContext.chatContextSnapshot,
          ];
        }
        if (!contextSnapshot || !sessionAtStart.focusedSnapshotWithoutThinking) {
          contextSnapshot = await buildCollaborationContextSnapshot({
            char: liveHistory.character,
            user,
            emojis,
            categories: emojiCategories,
          });
        }
      }
      const turnMemoryContext = await buildCollaborationTurnMemoryContext({
        char: character,
        user,
        mode: sessionAtStart.mode,
        messages: requestMessages,
        taskText,
      });
      const startedSession = await updateSession(sessionId, latest => ({
        title: latest.title === '新的协同'
          ? shortPreview(latestUserMessage.content || latestUserMessage.attachments?.[0]?.name || '新的协同', 28)
          : latest.title,
        contextSnapshot,
        focusedSnapshotWithoutThinking: sessionAtStart.mode === 'focused' ? true : undefined,
        // Pre-upgrade sessions may contain a frozen transcript. Clear it once
        // touched; the current request uses liveChatContext directly instead.
        chatContextSnapshot: undefined,
        updatedAt: Date.now(),
        // 重新生成没成时旧回复还在，预览照旧
        ...(replacedMessages.length ? {} : { lastMessagePreview: collaborationMessagePreview(latestUserMessage) }),
      }));
      if (!startedSession) return;

      const reply = await runCollaborationTurn({
        profile,
        maxOutputTokens: settings.maxOutputTokens,
        contextSnapshot: sessionAtStart.mode === 'focused'
          ? contextSnapshot + collaborationThinkingPrompt(liveHistory.character, user)
          : contextSnapshot,
        messages: requestMessages,
        signal: gen.signal,
        onDelta: text => { if (!gen.signal.aborted) setLiveTurn(sessionId, { text, replacedIds }); },
        characterId: character.id,
        characterName: character.name,
        userName: user.name,
        onStatus: status => gen.progress(status || waitingLabel),
        makerKind: startedSession.makerKind,
        chatContextSnapshot: liveChatContext,
        thinkingEnabled: !!character.showThinkingChain,
        turnContext: turnMemoryContext,
      });
      const settled = await settleReply(reply);
      const visibleReply = sanitizeCollaborationRichOutputSource(normalizeCollaborationVisibleText(settled.text));
      const assistantMessage: CollaborationMessage = {
        id: collaborationId('message'),
        sessionId: sessionAtStart.id,
        role: 'assistant',
        // 角色只交了作品、一句话没说时替它补一句；没做成的不补，状态卡片已经说明
        content: visibleReply || (settled.outcomes.some(outcome => outcome.status === 'done') ? '我做好了，作品放在这里。' : ''),
        thinkingChain: reply.thinkingChain,
        createdAt: Date.now(),
        attachments: settled.attachments,
        outcomes: settled.outcomes,
      };
      gen.commit();
      // 新回复完整到手，这时才删被它替换的旧消息。
      const committed = await CollaborationStore.commitTurn({
        sessionId,
        message: assistantMessage,
        assets: settled.assets,
        replacedIds: replacedMessages.map(message => message.id),
        patch: { updatedAt: assistantMessage.createdAt, lastMessagePreview: collaborationMessagePreview(assistantMessage) },
      });
      if (!committed) return;
      showSession(committed);
      trackOutcomes(settled);
      if (settled.attachments.length > 0) {
        const hasInstallable = settled.attachments.some(attachment => attachment.kind === 'installable');
        const hasFile = settled.attachments.some(attachment => attachment.kind !== 'installable');
        trackEvent('协同生成文件', {
          结果: hasInstallable && hasFile ? '文件和作品' : hasInstallable ? '可安装作品' : '文件',
          数量: bucketFewCount(settled.attachments.length),
        });
      }
    });
    setLiveTurn(sessionId, null);
  };

  /** 导出失败的文件用留下的正文重新排版，不再请求模型。失败时抛出，卡片显示。 */
  const retryOutcomeExport = async (message: CollaborationMessage, outcome: CollaborationOutcome) => {
    const retried = await retryExport(outcome);
    const latest = (await CollaborationStore.listMessages(message.sessionId)).find(row => row.id === message.id);
    if (!latest) return;
    const next: CollaborationMessage = {
      ...latest,
      attachments: [...(latest.attachments ?? []), retried.attachment],
      outcomes: latest.outcomes?.map(item => item.id === outcome.id ? retried.outcome : item),
    };
    if (!await CollaborationStore.commitTurn({ sessionId: message.sessionId, message: next, assets: [retried.asset], patch: {} })) return;
    setMessageRows(previous => previous.map(row => row.id === next.id ? next : row));
  };

  /** 失败处的重试：从原来那条用户消息重新生成，不重复写入，也不再确认。 */
  const retryTurn = async () => {
    if (!activeSession) return;
    const rows = await CollaborationStore.listMessages(activeSession.id);
    const index = rows.findIndex(message => message.id === lastTurnUserMessage.get(activeSession.id));
    if (index < 0) {
      generation.dismiss();
      return;
    }
    await generateCollaborationReply(activeSession, rows.slice(0, index + 1), rows[index], rows.slice(index + 1));
  };

  const send = async () => {
    if (!activeSession || isGenerating || uploadStatus || makerSavingRef.current) return;
    const content = draft.trim();
    if (!content && pendingAttachments.length === 0) return;
    const profile = settings[activeSession.mode];
    if (!isCollaborationApiConfigured(profile)) {
      setSettingsOpen(true);
      notify(`请先配置${MODE_LABELS[activeSession.mode]}使用的 API`, 'info');
      return;
    }

    const now = Date.now();
    const userMessage: CollaborationMessage = {
      id: collaborationId('message'),
      sessionId: activeSession.id,
      role: 'user',
      content,
      ...(requestedOutputFormat ? { requestedFormat: requestedOutputFormat } : {}),
      createdAt: now,
      attachments: pendingAttachments,
    };
    const sentAssetIds = new Set(pendingAttachments.map(attachment => attachment.assetId));
    let sentSession: CollaborationSession | undefined;
    try {
      // 消息写进去和待发附件清掉在同一个事务里：没发成功时草稿和附件都还在
      sentSession = await CollaborationStore.commitTurn({
        sessionId: activeSession.id,
        message: userMessage,
        patch: latest => ({ draftAttachments: latest.draftAttachments?.filter(attachment => !sentAssetIds.has(attachment.assetId)) }),
      });
      if (!sentSession) throw new Error('该协同窗口已不存在');
    } catch (error) {
      console.error('[协同工作] 消息未能保存', error);
      notify('发送失败，请重试', 'error');
      return;
    }
    writeDraft(activeSession.id, '');
    showSession(sentSession);
    // 刚换过来的窗口可能还没读完消息，上文以库里的为准。
    const nextMessages = await CollaborationStore.listMessages(activeSession.id);
    if (activeSessionIdRef.current === activeSession.id) setMessageRows(nextMessages);
    setRequestedOutputFormat(null);

    await generateCollaborationReply(sentSession, nextMessages, userMessage);
  };

  const rerollLatestReply = async () => {
    if (!activeSession || isGenerating || uploadStatus || makerSavingRef.current) return;
    let lastUserIndex = -1;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'user') {
        lastUserIndex = index;
        break;
      }
    }
    if (lastUserIndex < 0) {
      notify('暂无可重新生成的用户消息', 'info');
      return;
    }
    const profile = settings[activeSession.mode];
    if (!isCollaborationApiConfigured(profile)) {
      setSettingsOpen(true);
      notify(`请先配置${MODE_LABELS[activeSession.mode]}使用的 API`, 'info');
      return;
    }
    const requestMessages = messages.slice(0, lastUserIndex + 1);
    const latestUserMessage = requestMessages[lastUserIndex];
    const replacedMessages = messages.slice(lastUserIndex + 1);
    const hasReplyAttachments = replacedMessages.some(m => (m.attachments?.length ?? 0) > 0);
    const choice = await requestActionDialog({
      title: '重新生成上一轮回复？',
      description: hasReplyAttachments
        ? `新回复生成后，将替换上一轮的 ${replacedMessages.length} 条回复，其中生成的文件与作品会从「协同文件与作品」移除。中途停止或生成失败时保留原回复。`
        : replacedMessages.length > 0
          ? `新回复生成后，将替换上一轮的 ${replacedMessages.length} 条回复。中途停止或生成失败时保留原回复。`
          : '将基于最后一条用户消息重新发起一次回复生成。',
      detail: hasReplyAttachments
        ? '已发送至 ChatApp 的附件仍可打开；此操作不可撤销。'
        : undefined,
      confirmLabel: '重新生成',
      cancelLabel: '取消',
      tone: hasReplyAttachments ? 'danger' : 'warning',
    });
    if (choice !== 'confirm') return;
    trackEvent('重新生成协同回复', {
      上次结果: replacedMessages.some(message => message.role === 'assistant') ? '已完成' : generation.failure || replacedMessages.length > 0 ? '失败或停止' : '无回复',
    });
    await generateCollaborationReply(activeSession, requestMessages, latestUserMessage, replacedMessages);
  };

  const copyMessage = async (message: CollaborationMessage) => {
    const copied = await copyCollaborationText(message.content);
    trackEvent('复制协同消息', { 结果: copied ? '成功' : '失败', 角色: message.role });
    notify(copied ? '内容已复制' : '复制失败，请稍后重试', copied ? 'success' : 'error');
  };

  const copySource = async (source: string) => {
    const copied = await copyCollaborationText(source);
    notify(copied ? '原文已复制' : '复制失败，请稍后重试', copied ? 'success' : 'error');
  };

  const beginMessageEdit = (message: CollaborationMessage) => {
    if (message.role === 'system' || !message.content.trim()) {
      notify('此内容不支持编辑', 'info');
      return;
    }
    setEditingMessage(message);
    setEditDraft(message.content);
  };

  const saveMessageEdit = async () => {
    if (!activeSession || !editingMessage || editSaving || isGenerating) return;
    const content = editDraft.trim();
    if (!content) return;
    const messageIndex = messages.findIndex(message => message.id === editingMessage.id);
    if (messageIndex < 0) {
      setEditingMessage(null);
      setEditDraft('');
      notify('该消息已不存在', 'error');
      return;
    }
    const droppedMessages = editingMessage.role === 'user' ? messages.slice(messageIndex + 1) : [];
    if (droppedMessages.length > 0) {
      const choice = await requestActionDialog({
        title: '保存修改并重新生成？',
        description: `新回复生成后，此条之后的 ${droppedMessages.length} 条对话及相关生成文件将被永久移除。中途停止或生成失败时保留原对话。`,
        detail: droppedMessages.some(m => (m.attachments?.length ?? 0) > 0)
          ? '其中生成的文件与作品会从「协同文件与作品」移除；已发送至 ChatApp 的附件仍可打开。此操作不可撤销。'
          : '此操作不可撤销。',
        confirmLabel: '确认重新生成',
        cancelLabel: '继续编辑',
        tone: 'danger',
      });
      if (choice !== 'confirm') return;
    }
    setEditSaving(true);
    try {
      const updatedMessage: CollaborationMessage = { ...editingMessage, content };
      const latestMessage = updatedMessage.role === 'user' || messageIndex === messages.length - 1 ? updatedMessage : messages[messages.length - 1];
      // 先存下改过的文字；此条之后的旧对话等新回复到手才删。
      const updatedSession = await CollaborationStore.commitTurn({
        sessionId: activeSession.id,
        message: updatedMessage,
        patch: { updatedAt: Date.now(), lastMessagePreview: collaborationMessagePreview(latestMessage) },
      });
      if (!updatedSession) throw new Error('该协同窗口已不存在');
      showSession(updatedSession);
      setMessageRows(previous => previous.map(message => message.id === updatedMessage.id ? updatedMessage : message));
      if (updatedMessage.role === 'user') {
        const requestMessages = [...messages.slice(0, messageIndex), updatedMessage];
        setEditingMessage(null);
        setEditDraft('');
        trackEvent('编辑协同消息', { 角色: 'user', 后续移除: bucketFewCount(droppedMessages.length) });
        notify('消息已修改，正在重新生成', 'success');
        await generateCollaborationReply(updatedSession, requestMessages, updatedMessage, droppedMessages);
        return;
      }

      setEditingMessage(null);
      setEditDraft('');
      trackEvent('编辑协同消息', { 角色: updatedMessage.role });
      notify('内容已修改', 'success');
    } catch (error: any) {
      notify(error?.message || '消息修改失败', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const deleteMessage = async (message: CollaborationMessage) => {
    if (!activeSession || isGenerating) {
      if (isGenerating) notify('请先停止本次生成，再删除消息', 'info');
      return;
    }
    const messageIndex = messages.findIndex(item => item.id === message.id);
    if (messageIndex < 0) return;
    let deleteEnd = messageIndex + 1;
    if (message.role === 'user') {
      while (deleteEnd < messages.length && messages[deleteEnd].role !== 'user') deleteEnd += 1;
    }
    const rowsToDelete = messages.slice(messageIndex, deleteEnd);
    const choice = await requestActionDialog({
      title: message.role === 'user' ? '删除本轮协同？' : message.role === 'assistant' ? '删除此回复？' : '删除此提示？',
      description: message.role === 'user'
        ? `此用户消息与 ${character.name} 紧随其后的回复会一并删除。`
        : '仅删除长按选中的此条内容。',
      detail: rowsToDelete.some(row => (row.attachments || []).length > 0)
        ? '消息中的文件会从协同文件柜列表移除；已发送至 ChatApp 的附件仍可打开。此操作不可撤销。'
        : '删除后不会影响其他协同窗口，也不会改动普通聊天与角色记忆。此操作不可撤销。',
      confirmLabel: message.role === 'user' ? '永久删除本轮' : '永久删除此内容',
      cancelLabel: '保留内容',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    await CollaborationStore.deleteMessages(rowsToDelete.map(row => row.id));
    const deletedIds = new Set(rowsToDelete.map(row => row.id));
    const remainingMessages = messages.filter(row => !deletedIds.has(row.id));
    setMessageRows(previous => previous.filter(row => !deletedIds.has(row.id)));
    const lastMessage = remainingMessages[remainingMessages.length - 1];
    await updateSession(activeSession.id, {
      updatedAt: Date.now(),
      lastMessagePreview: collaborationMessagePreview(lastMessage),
    });
    if (libraryOpen) void refreshLibrary();
    trackEvent('删除协同消息', { 范围: message.role === 'user' ? '整轮' : '单条' });
    notify(message.role === 'user' ? '本轮协同已删除' : '该内容已删除', 'success');
  };

  const openMessageActions = async (message: CollaborationMessage) => {
    if (isGenerating) {
      notify('请先停止本次生成，再处理消息', 'info');
      return;
    }
    const canEdit = message.role !== 'system' && !!message.content.trim();
    const canCopy = !!message.content.trim();
    const choice = await requestActionDialog({
      title: message.role === 'user' ? '处理自己的消息' : message.role === 'assistant' ? `处理 ${character.name} 的回复` : '处理此提示',
      description: canEdit && message.role === 'user'
        ? '可修改后从此条重新生成，也可复制或删除。'
        : '请选择要对此内容执行的操作。',
      detail: (message.attachments || []).length > 0 ? '编辑正文不会移除此消息中已有的附件。' : undefined,
      confirmLabel: canEdit ? (message.role === 'user' ? '编辑并重新生成' : '编辑内容') : canCopy ? '复制内容' : undefined,
      secondaryLabel: canEdit && canCopy ? '复制内容' : undefined,
      destructiveLabel: message.role === 'user' ? '删除本轮' : '删除此内容',
      cancelLabel: '取消',
    });
    if (choice === 'confirm') {
      if (canEdit) beginMessageEdit(message);
      else if (canCopy) await copyMessage(message);
      return;
    }
    if (choice === 'secondary') {
      await copyMessage(message);
      return;
    }
    if (choice === 'destructive') await deleteMessage(message);
  };

  const transferToChat = async () => {
    if (!activeSession) return;
    if (transferring) return;
    const transferable = selectCollaborationTransfer(messages, activeSession.id, transferIds);
    if (transferable.length === 0) {
      notify('此窗口暂无可发送的上下文', 'info');
      return;
    }
    setTransferring(true);
    try {
      await onSendToChat(activeSession.title, transferable);
      setTransferOpen(false);
      setTransferIds(new Set());
    } catch (error: any) {
      notify(error?.message || '发送失败，请重试', 'error');
      return;
    } finally { setTransferring(false); }
    trackEvent('发送协同上下文到聊天', {
      模式: analyticsEnum(activeSession.mode, ['immersive', 'focused'], 'custom'),
    });
    notify('已将选中的 ' + transferable.length + ' 条消息发送至 ChatApp', 'success');
  };

  const backgroundStyle: React.CSSProperties = backgroundUrl
    ? { backgroundImage: `linear-gradient(rgba(248,250,252,.78), rgba(248,250,252,.78)), url("${backgroundUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { backgroundColor: '#f4f6fa', backgroundImage: 'radial-gradient(circle at 20% 0%, rgba(99,102,241,.09), transparent 28%), radial-gradient(circle at 90% 80%, rgba(148,163,184,.12), transparent 30%)' };
  const appearance = useMemo(() => resolveCollaborationAppearance(settings), [settings.uiTheme, settings.customCss]);
  const uiTheme = settingsOpen && previewTheme ? previewTheme : appearance.uiTheme;
  const dark = !!COLLABORATION_UI_THEMES.find(item => item.id === uiTheme)?.dark;
  const uiThemeSpec = COLLABORATION_UI_THEMES.find(item => item.id === uiTheme) || COLLABORATION_UI_THEMES[0];
  const requestedAvatarMode = settings.avatarMode || 'theme';
  const avatarMode = requestedAvatarMode === 'theme' ? THEME_AVATAR_MODE[uiTheme] : requestedAvatarMode;
  const avatarStyle = settings.avatarStyle || 'circle';
  const chatContextChoice = settings.recentChatContextCount ?? 'configured';
  const chatContextLabel = chatContextChoice === 'configured'
    ? 'Chat 实时 · 用户设定范围'
    : chatContextChoice > 0
      ? `Chat 实时 ${chatContextChoice} 条`
      : '不读取 Chat';
  // 正在写的作品块不在正文里显示，另外写一句进行中
  const { visibleText: streamingVisible, working: streamingWork } = streamingReplyText(streamingText);
  const streamingRichOutput = parseCollaborationRichOutput(streamingVisible);
  const streamingRichLabel = streamingRichOutput.voice
    ? '正在准备语音…'
    : streamingRichOutput.emojiNames.length > 0
      ? '正在发送表情包…'
      : '正在制作作品…';

  if (!open) return null;

  if (!loaded) {
    return <div className="absolute inset-0 z-[120] grid place-items-center bg-[#f7f8fb]"><SpinnerGap size={28} className="animate-spin text-slate-400" /></div>;
  }

  return (
    <div data-sully-own-chrome={appearance.customCss ? '' : undefined} className={`collab-ui-root sully-side-inset collab-ui-${uiTheme} ${dark ? 'collab-ui-dark' : ''} collab-avatar-${avatarMode} collab-avatar-style-${avatarStyle} absolute inset-0 z-[120] flex flex-col overflow-hidden bg-[#f4f6fa] font-sans animate-[collabEnter_.28s_cubic-bezier(.2,.8,.2,1)]`} style={uiTheme === 'sully' ? backgroundStyle : undefined}>
      <style>{`
        @keyframes collabEnter { from { opacity: 0; transform: translateY(14px) scale(.992); } to { opacity: 1; transform: none; } }
        @keyframes collabFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes collabRise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        @keyframes collabSheetIn { from { opacity: 0; transform: translateY(22px) scale(.985); } to { opacity: 1; transform: none; } }
        ${COLLABORATION_UI_THEME_CSS}
        ${collaborationAppearanceCss}
      `}</style>

      {!settingsOpen && appearance.customCss && <BlobRefStyle css={appearance.customCss} />}

      <header className="collab-safe-header sully-side-bleed collab-ui-header relative z-20 flex short-kb:hidden h-16 shrink-0 items-center border-b border-white/60 bg-white/78 px-2 shadow-[0_1px_0_rgba(15,23,42,.04)] backdrop-blur-xl">
        <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100/80" aria-label="返回 ChatApp"><ArrowLeft size={22} /></button>
        <button type="button" onClick={() => setDrawerOpen(true)} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100/80" aria-label="协同窗口列表"><List size={21} /></button>
        <div className="collab-header-identity flex min-w-0 flex-1 items-center justify-center gap-2 px-1">
          <TokenImg value={character.avatar} alt={character.name} className="collab-header-avatar h-9 w-9 rounded-full object-cover shadow-sm ring-1 ring-black/5" />
          <div className="collab-header-copy min-w-0 text-left">
            <div className="flex items-center gap-1.5">
              <span className="collab-session-title truncate text-[13px] font-semibold text-slate-800">{activeSession?.title || (showEntryChooser ? '协同工作' : '新的协同')}</span>
              {activeSession && <span className={`collab-session-dot h-1.5 w-1.5 shrink-0 rounded-full ${activeSession.mode === 'immersive' ? 'bg-indigo-500' : 'bg-slate-400'}`} />}
            </div>
            <p className="collab-header-meta truncate text-[10px] text-slate-500">{activeSession ? `${character.name} · ${MODE_LABELS[activeSession.mode]} · ${chatContextLabel}${chatReadReceipt?.sessionId === activeSession.id ? ` · 本次读取 ${chatReadReceipt.count} 条` : ''}${activeSession.makerKind ? ` · ${COLLABORATION_MAKER_MAP[activeSession.makerKind].shortLabel}` : ''}` : showEntryChooser ? '新建或继续一项协同' : '选择协同模式'}</p>
          </div>
        </div>
        <button type="button" onClick={() => void rerollLatestReply()} disabled={!activeSession || isGenerating || !messages.some(message => message.role === 'user')} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 disabled:opacity-25 active:bg-slate-100/80" aria-label="重新生成上一条回复" title="重新生成上一条回复"><ArrowCounterClockwise size={20} /></button>
        <button type="button" onClick={() => { setTransferIds(new Set()); setTransferOpen(true); }} disabled={!activeSession || messages.length === 0} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 disabled:opacity-25 active:bg-slate-100/80" aria-label="选择消息发送到 ChatApp" title="选择消息发送到 ChatApp"><PaperPlaneRight size={20} /></button>
        <button type="button" onClick={() => { setLibraryOpen(true); trackEvent('打开协同文件库'); }} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100/80" aria-label="协同文件库"><Folder size={20} /></button>
        <button type="button" onClick={() => setSettingsOpen(true)} className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100/80" aria-label="协同设置"><GearSix size={20} /></button>
      </header>

      {showEntryChooser ? (
        <CollaborationEntryChooser
          character={character}
          sessions={sessions}
          onNew={() => { setShowEntryChooser(false); setShowModePicker(true); setActiveSessionId(null); }}
          onHistory={() => {
            setSessionFilter(sessions.some(session => !session.archivedAt) ? 'active' : 'archived');
            setCategoryFilter('all');
            setDrawerOpen(true);
          }}
        />
      ) : showModePicker || !activeSession ? (
        <ModePicker character={character} onChoose={createSession} onBack={sessions.length > 0 ? () => { setShowModePicker(false); setShowEntryChooser(true); } : undefined} />
      ) : (
        <>
          <div ref={scrollRef} className="collab-ui-thread flex-1 short-kb:mt-[var(--chrome-top)] overflow-y-auto overflow-x-hidden pb-5 pt-4 no-scrollbar">
            {messages.length === 0 && !isGenerating && (
              <div className="collab-empty-state mx-auto flex min-h-full max-w-md flex-col items-center justify-center px-8 pb-20 text-center">
                <div className="collab-empty-brand-wrap relative">
                  <TokenImg value={character.avatar} alt={character.name} className="collab-empty-avatar h-20 w-20 rounded-[26px] object-cover shadow-lg ring-4 ring-white/70" />
                </div>
                <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-800">{uiThemeSpec.emptyTitle}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">{uiThemeSpec.emptyDescription.replace('角色', character.name)}</p>
                <div className="collab-empty-starters mt-8 flex flex-wrap justify-center gap-2">
                  {['帮我整理这份文件', '制作一份 PDF'].map(starter => (
                    <button key={starter} type="button" onClick={() => changeComposerDraft(starter)} className="collab-empty-starter rounded-full border border-white/80 bg-white/70 px-3.5 py-2 text-xs text-slate-600 shadow-sm backdrop-blur-sm active:scale-95">{starter}</button>
                  ))}
                  <button type="button" onClick={() => setMakerOpen(true)} className="collab-empty-starter collab-accent-chip rounded-full border border-indigo-200 bg-indigo-50/90 px-3.5 py-2 text-xs font-semibold text-indigo-600 shadow-sm active:scale-95">制作可安装作品</button>
                </div>
              </div>
            )}
            {messages.map(message => (
              <MessageBubble
                key={message.id}
                message={message}
                character={character}
                user={user}
                theme={theme}
                uiTheme={uiTheme}
                emojis={visibleEmojiLibrary.emojis}
                emojiCategories={visibleEmojiLibrary.categories}
                voiceState={{
                  loading: voiceLoadingIds.has(message.id),
                  playing: playingVoiceId === message.id,
                }}
                busy={isGenerating}
                onRetryExport={retryOutcomeExport}
                onCopySource={source => void copySource(source)}
                onPlayVoice={playCollaborationVoice}
                onOpenAttachment={openAttachment}
                onLongPress={openMessageActions}
              />
            ))}
            {isGenerating && (
              <div className="collab-message-row collab-message-row-assistant flex items-end gap-2.5 px-4 py-2">
                <TokenImg value={character.avatar} alt={character.name} className="collab-message-avatar collab-message-avatar-assistant h-8 w-8 rounded-full object-cover shadow-sm ring-1 ring-black/5" />
                <div className="collab-message-stack collab-message-bubble collab-message-bubble-assistant min-w-0 max-w-[78%] rounded-[20px] bg-white px-4 py-3 text-[15px] leading-7 text-slate-700 shadow-sm">
                  {streamingText
                    ? streamingRichOutput.text
                      ? <>
                          <CollaborationMarkdownView content={streamingRichOutput.text} />
                          {streamingWork && <span className="mt-2 flex items-center gap-2 text-sm text-slate-500"><SpinnerGap size={16} className="animate-spin" />正在制作作品…</span>}
                        </>
                      : <span className="flex items-center gap-2 text-sm text-slate-500"><SpinnerGap size={16} className="animate-spin" />{streamingRichLabel}</span>
                    : <span className="flex items-center gap-2 text-sm text-slate-500"><SpinnerGap size={16} className="animate-spin" />{generationText(generation)}</span>}
                </div>
              </div>
            )}
            {generation.failure && <GenerationStatus generation={generation} onRetry={() => void retryTurn()} tone={dark ? 'dark' : 'light'} className="mx-4 my-2" />}
          </div>

          <div className="collab-ui-composer sully-side-bleed relative z-20 shrink-0 border-t border-white/70 bg-white/82 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl">
            {/* collab-composer-tools 放在外壳上：主题 CSS 给它限宽居中，箭头要贴着限宽后的边 */}
            <OverflowRow wrapperClassName="collab-composer-tools mb-2 short-kb:hidden" className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              <button type="button" onClick={() => setMakerOpen(true)} disabled={isGenerating} className="collab-primary-action flex shrink-0 items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"><Plus size={12} weight="bold" />制作</button>
              <select
                value={requestedOutputFormat || ''}
                onChange={event => setRequestedOutputFormat((event.target.value || null) as CollaborationArtifactFormat | null)}
                disabled={isGenerating}
                aria-label="选择文件交付格式"
                title="支持 Word、PDF、Markdown、纯文本、HTML 和 JSON"
                className="h-7 shrink-0 rounded-full border-0 bg-slate-100 px-3 text-xs font-medium text-slate-600 outline-none disabled:opacity-40"
              >
                {OUTPUT_FORMAT_OPTIONS.map(option => <option key={option.value || 'auto'} value={option.value}>{option.label}</option>)}
              </select>
              {COLLABORATION_MAKERS.slice(0, 5).map(maker => (
                <button key={maker.kind} type="button" aria-pressed={activeSession.makerKind === maker.kind} title={activeSession.makerKind === maker.kind ? '再次点击取消制作' : maker.label} onClick={() => void chooseMaker(maker.kind)} disabled={isGenerating || makerSaving} className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${activeSession.makerKind === maker.kind ? 'collab-accent-chip bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{maker.shortLabel}{activeSession.makerKind === maker.kind && <X size={12} />}</button>
              ))}
            </OverflowRow>
            {activeSession.makerKind && <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-slate-500"><span>正在制作：{COLLABORATION_MAKER_MAP[activeSession.makerKind].shortLabel}</span><button type="button" disabled={isGenerating || makerSaving} onClick={() => void chooseMaker()} className="relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] flex min-h-8 items-center gap-1 rounded-full px-3 text-slate-600 disabled:opacity-40"><X size={13} />取消制作</button></div>}
            {(pendingAttachments.length > 0 || uploadStatus) && (
              <div className="mb-2 flex gap-2 overflow-x-auto no-scrollbar">
                {pendingAttachments.map(item => (
                  <div key={item.id} className="flex max-w-[220px] shrink-0 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2">
                    {isPicture(item) ? <PendingPicture assetId={item.assetId} onOpen={blob => viewPicture(blob, item.name)} /> : <FileText size={16} className="shrink-0 text-indigo-500" />}
                    <span className="truncate text-[11px] text-slate-600">{item.name}</span>
                    <button type="button" onClick={() => void removePendingAttachment(item.assetId)} aria-label={`移除 ${item.name}`} className="-my-2 -ml-2 -mr-3 grid h-10 w-10 shrink-0 place-items-center text-slate-500"><X size={13} /></button>
                  </div>
                ))}
                {uploadStatus && <div className="flex shrink-0 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-500"><SpinnerGap size={14} className="animate-spin" />{uploadStatus}</div>}
              </div>
            )}
            <div className="collab-composer-field flex items-end gap-2 rounded-[24px] border border-slate-200/90 bg-white px-2 py-2 shadow-[0_8px_30px_rgba(15,23,42,.08)]">
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isGenerating || !!uploadStatus} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 active:bg-slate-100 disabled:opacity-40" aria-label="上传文件或参考图片" title="支持图片、PDF、Word 与文本资料"><FileArrowUp size={21} /></button>
              <input ref={fileInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.docx,.doc,.txt,.md,.markdown,.json,.csv,.tsv,.html,.htm,.xml,.yaml,.yml" className="hidden" onChange={event => void handleFiles(event.target.files)} />
              <textarea
                value={draft}
                disabled={makerSaving}
                onChange={event => changeComposerDraft(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder={`告诉 ${character.name} 要完成什么…`}
                rows={1}
                className="max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] leading-5 text-slate-800 outline-none placeholder:text-slate-400"
              />
              {isGenerating ? (
                <button type="button" onClick={generation.stop} disabled={!generation.canStop} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-white active:scale-95" aria-label="停止生成"><Stop size={15} weight="fill" /></button>
              ) : (
                <button type="button" onClick={() => void send()} disabled={makerSaving || (!draft.trim() && pendingAttachments.length === 0) || !!uploadStatus} className="collab-primary-action grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-white disabled:bg-slate-200 disabled:text-slate-400 active:scale-95" aria-label="发送"><PaperPlaneRight size={18} weight="fill" /></button>
              )}
            </div>
          </div>
        </>
      )}

      {transferOpen && activeSession && <div className="sully-side-inset absolute inset-0 z-[180] flex flex-col bg-slate-50 pt-[var(--safe-top)] text-slate-800 short:pt-[var(--chrome-top)]" role="dialog" aria-modal="true" aria-label="选择发送到 ChatApp 的消息" style={{ paddingBottom: 'var(--safe-bottom)' }}>
        <header className="flex items-center justify-between gap-2 border-b border-slate-200 p-4">
          <button disabled={transferring} onClick={() => setTransferOpen(false)} className="relative before:absolute before:-inset-2.5 before:content-[''] text-sm text-slate-500">取消</button>
          <h2 className="text-sm font-semibold">选择消息</h2>
          <button onClick={() => setTransferIds(new Set(messages.filter(canTransferMessage).map(message => message.id)))} className="relative before:absolute before:-inset-2.5 before:content-[''] text-sm text-indigo-600">全选</button>
        </header>
        <p className="px-4 py-3 text-xs text-slate-500">仅发送勾选的正文和附件文字，不包含思考过程。</p>
        <div className="min-h-0 flex-1 overflow-y-auto px-4">
          {messages.filter(canTransferMessage).map(message => <label key={message.id} className="mb-3 flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <input type="checkbox" className="mt-1" checked={transferIds.has(message.id)} onChange={() => setTransferIds(prev => { const next = new Set(prev); if (next.has(message.id)) next.delete(message.id); else next.add(message.id); return next; })}/>
            <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold text-slate-500">{message.role === 'user' ? user.name : character.name}</span><span className="mt-1 block whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700">{message.content || '附件消息'}</span>{message.attachments?.map(attachment => <span key={attachment.id} className="mt-2 block break-all text-[11px] text-indigo-600">文件：{attachment.name}</span>)}</span>
          </label>)}
        </div>
        <footer className="flex items-center gap-3 border-t border-slate-200 p-4"><button onClick={() => setTransferIds(new Set())} className="relative before:absolute before:-inset-y-3 before:-inset-x-2 before:content-[''] text-xs text-slate-500">清空选择</button><button onClick={() => void transferToChat()} disabled={!transferIds.size || transferring} className="flex-1 rounded-xl bg-slate-900 py-3 text-sm text-white disabled:opacity-40">{transferring ? '发送中…' : '发送 ' + transferIds.size + ' 条至 ChatApp'}</button></footer>
      </div>}

      <SessionDrawer
        open={drawerOpen}
        sessions={sessions}
        categories={categories}
        activeSessionId={activeSessionId}
        filter={sessionFilter}
        categoryFilter={categoryFilter}
        onFilter={setSessionFilter}
        onCategoryFilter={setCategoryFilter}
        onChoose={id => { setActiveSessionId(id); setShowModePicker(false); setShowEntryChooser(false); setDrawerOpen(false); }}
        onNew={() => { setShowEntryChooser(false); setShowModePicker(true); setActiveSessionId(null); setDrawerOpen(false); }}
        onClose={() => setDrawerOpen(false)}
        onArchive={(session, archived) => void archiveSession(session, archived)}
        onDelete={session => void deleteSession(session)}
        onRetryArchive={session => void summarizeAndArchive(session)}
        onArchiveSettled={() => void reloadSessions()}
        dark={dark}
        onMove={(session, categoryId) => void moveSession(session, categoryId)}
        onCreateCategory={name => void createCategory(name)}
        onDeleteCategory={category => void deleteCategory(category)}
      />

      <CollaborationFileLibrary
        open={libraryOpen}
        files={libraryFiles}
        loading={libraryLoading}
        onClose={() => setLibraryOpen(false)}
        onOpen={file => void openAttachment(file)}
        onDelete={file => void deleteLibraryFile(file)}
      />

      {settingsOpen && (
        <ApiSettingsPanel
          settings={settings}
          initialMode={activeSession?.mode || 'immersive'}
          character={character}
          characters={characters}
          user={user}
          chatCollaborationEnabled={chatCollaborationEnabled}
          chatApi={chatApi}
          apiPresets={apiPresets}
          availableModels={availableModels}
          notify={notify}
          onToggleChatCollaboration={enabled => void toggleChatCollaboration(enabled)}
          onPreviewTheme={setPreviewTheme}
          onAppearanceApplied={appearance => setSettings(previous => ({ ...previous, ...appearance }))}
          onSave={saveSettings}
          onClose={() => { setSettingsOpen(false); setPreviewTheme(null); }}
        />
      )}

      {makerOpen && activeSession && (
        <MakerStudio activeKind={activeSession.makerKind} onChoose={kind => void chooseMaker(kind)} onClose={() => setMakerOpen(false)} />
      )}

      {previewArtifact && (
        <InstallablePreview
          artifact={previewArtifact}
          characters={characters}
          currentCharacterId={character.id}
          onClose={() => setPreviewArtifact(null)}
          onRestoreStyle={async targetCharacterId => {
            try { await onRestoreStyle(previewArtifact.kind, targetCharacterId); } catch (error) {
              console.error('[协同工作] 恢复使用前的样式失败', { kind: previewArtifact.kind }, error);
              throw error;
            }
            trackEvent('恢复使用前样式', { 类型: analyticsMakerKind(previewArtifact.kind) });
            notify('已恢复使用前的样式', 'success');
          }}
          onInstall={async targetCharacterId => {
            let message: string;
            try { message = await onInstallArtifact(previewArtifact, targetCharacterId); }
            catch (error) {
              // 询问外部样式时点了取消：留在预览页，不当成出错
              if ((error as Error)?.name !== 'AbortError') {
                console.error('[协同工作] 使用作品失败', { kind: previewArtifact.kind }, error);
                trackEvent('使用协同作品失败', { 类型: analyticsMakerKind(previewArtifact.kind) });
                throw error;
              }
              notify((error as Error).message, 'info');
              return;
            }
            trackEvent('使用协同作品', {
              类型: analyticsMakerKind(previewArtifact.kind),
              目标: targetCharacterId ? '角色' : '全局',
            });
            // 空消息：作品只是交给了别处（App 转到应用管理的安装页），还没装上，不报「已完成」
            if (message) notify(message, 'success');
            setPreviewArtifact(null);
          }}
        />
      )}

      <CollaborationMessageEditor
        message={editingMessage}
        value={editDraft}
        saving={editSaving}
        onChange={setEditDraft}
        onCancel={() => {
          if (editSaving) return;
          setEditingMessage(null);
          setEditDraft('');
        }}
        onSave={() => void saveMessageEdit()}
      />

      <CollaborationActionDialog dialog={actionDialog} onResolve={resolveActionDialog} />
      {viewingPicture && <ImageViewer images={[{ sources: [viewingPicture.url], name: viewingPicture.name }]} onClose={() => setViewingPicture(null)} />}
    </div>
  );
};

export default CollaborationWindow;
