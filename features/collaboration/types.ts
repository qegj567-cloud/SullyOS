export type CollaborationMode = 'immersive' | 'focused';

export type CollaborationUiTheme = 'sully' | 'gpt' | 'claude' | 'gemini' | 'kimi' | 'deepseek' | 'charcoal' | 'warm-night' | 'midnight';

/** Avatar visibility is independent from the workspace skin. */
export type CollaborationAvatarMode = 'theme' | 'both' | 'character' | 'user' | 'none';

export type CollaborationAvatarStyle = 'circle' | 'rounded' | 'portrait';

/**
 * `configured` follows the same effective transcript range as ChatApp,
 * including its manual breakpoint / Memory Palace high-water mark.
 */
export type CollaborationChatContextChoice = 'configured' | 0 | 10 | 20;

export type CollaborationMessageRole = 'user' | 'assistant' | 'system';

export type CollaborationAttachmentKind = 'source' | 'artifact' | 'installable';

export type CollaborationMakerKind =
  | 'bubble-theme'
  | 'whitebox-css'
  | 'appearance-preset'
  | 'journal-css'
  | 'schedule-css'
  | 'psyche-css'
  | 'launcher-widget'
  | 'launcher-widget-css'
  | 'character-card'
  | 'worldbook'
  | 'custom-app';

export type CollaborationArtifactFormat = 'txt' | 'md' | 'html' | 'json' | 'docx' | 'pdf';

export interface CollaborationAttachment {
  id: string;
  assetId: string;
  kind: CollaborationAttachmentKind;
  name: string;
  mimeType: string;
  size: number;
  createdAt: number;
  /**
   * 文件的文字内容，会进协同历史、转发到私聊、归档总结和记忆召回。
   * 可安装作品不写这里：它的当前内容由 currentWork.ts 在发请求时从附件本体读出（旧的 App 附件上还留着）。
   */
  extractedText?: string;
  pageCount?: number;
  format?: CollaborationArtifactFormat;
  installableKind?: CollaborationMakerKind;
}

/**
 * A lightweight view over an attachment that already lives in a collaboration
 * message. It deliberately carries no Blob: ChatApp messages only keep the
 * assetId and always reopen the one canonical asset from this library.
 */
export interface CollaborationLibraryFile extends CollaborationAttachment {
  sessionId: string;
  sessionTitle: string;
  messageId: string;
}

/**
 * 一件作品这一轮的结局。一轮里每件作品一条；旧消息没有这个字段，按完成显示。
 * - done：完成，可安装作品通过了检查
 * - unfinished：没写完（作品块没有收尾，或接口报达到输出上限）
 * - malformed：作品块格式有误；带 attachmentId 时文件照常生成，但内容可能不完整
 * - invalid：作品生成了，没通过检查
 * - export-failed：正文完整，没能排成 Word 或 PDF
 */
export type CollaborationOutcomeStatus = 'done' | 'unfinished' | 'malformed' | 'invalid' | 'export-failed';

export interface CollaborationOutcome {
  id: string;
  status: CollaborationOutcomeStatus;
  title?: string;
  kind?: CollaborationMakerKind;
  format?: CollaborationArtifactFormat;
  /** 已经生成的附件；没有这一项就是没能生成。 */
  attachmentId?: string;
  /** 给用户看的全部问题。 */
  problems?: string[];
  /** 没能生成完整作品时留下的原文。导出失败时是文件正文，其余是作品块原文。 */
  source?: string;
}

export interface CollaborationMessage {
  id: string;
  sessionId: string;
  role: CollaborationMessageRole;
  content: string;
  /** 用户为这一轮显式选择的文件交付格式；不混进可见气泡正文。 */
  requestedFormat?: CollaborationArtifactFormat;
  /** Native reasoning_content / inline <think>, kept separate from the deliverable. */
  thinkingChain?: string;
  createdAt: number;
  attachments?: CollaborationAttachment[];
  outcomes?: CollaborationOutcome[];
}

/** Keeping the original ChatApp roles avoids changing who said what. */
export interface CollaborationContextMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CollaborationSession {
  id: string;
  charId: string;
  title: string;
  mode: CollaborationMode;
  categoryId?: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  lastMessagePreview?: string;
  /** Focused-mode baseline; live ChatApp rows and task memory are rebuilt per send. */
  contextSnapshot?: string;
  /** Old focused snapshots contain the thinking rules that applied when the window was created. */
  focusedSnapshotWithoutThinking?: true;
  /** 旧版本冻结的 ChatApp 上下文，仅为备份兼容保留；新请求会实时重建。 */
  chatContextSnapshot?: CollaborationContextMessage[];
  /** 当前窗口选择的制作类型；只向这个窗口注入对应制作规范。 */
  makerKind?: CollaborationMakerKind;
  /** 已选好、还没发出的附件，文件本体在 assets 表。草稿文字另存，见 draft.ts。 */
  draftAttachments?: CollaborationAttachment[];
  /** 只有用户在归档确认中选“写入记忆”后才存在，用于防止重复总结。 */
  memoryArchivedAt?: number;
  memoryArchiveSummary?: string;
}

export interface CollaborationInstallableArtifact {
  kind: CollaborationMakerKind;
  title: string;
  payload: Record<string, unknown>;
}

export interface CollaborationCategory {
  id: string;
  name: string;
  createdAt: number;
}

export interface CollaborationApiProfile {
  apiType?: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort?: import('../../utils/reasoningEffort').ReasoningEffort;
  presetId?: string;
  presetFp?: string;
  stream: boolean;
  temperature: number;
  /**
   * `chat` / `preset` keep the credentials discoverable from the shared API
   * library. `custom` is an intentionally detached collaboration-only copy.
   */
  source?: 'chat' | 'preset' | 'custom';
  sourceId?: string;
  sourceName?: string;
}

export interface CollaborationSettings {
  id: 'main';
  /** Optional for backups created before collaboration skins existed. */
  uiTheme?: CollaborationUiTheme;
  /** Scoped overrides layered over the selected collaboration skin. */
  customCss?: string;
  /** `theme` follows each skin's layout; every other value is an explicit user override. */
  avatarMode?: CollaborationAvatarMode;
  avatarStyle?: CollaborationAvatarStyle;
  /** 每次生成时从当前角色私聊实时读取的范围；字段名为备份兼容保留。 */
  recentChatContextCount?: CollaborationChatContextChoice;
  /** 单次最大输出，两种模式共用；没有这一项就是用默认。不读聊天 API 和预设里的上限，取值见 utils/outputLimit.ts 的 collaborationOutputLimit。 */
  maxOutputTokens?: number;
  immersive: CollaborationApiProfile;
  focused: CollaborationApiProfile;
  updatedAt: number;
}

export interface CollaborationAssetRecord {
  id: string;
  blob: Blob;
  createdAt: number;
}

export interface CollaborationBackupSnapshot {
  sessions?: CollaborationSession[];
  messages?: CollaborationMessage[];
  categories?: CollaborationCategory[];
  settings?: CollaborationSettings;
  assets?: CollaborationAssetRecord[];
}

export interface CollaborationTransferMessage {
  role: 'user' | 'assistant';
  type: 'text';
  content: string;
  timestamp: number;
}

export const EMPTY_COLLABORATION_API_PROFILE: CollaborationApiProfile = {
  baseUrl: '',
  apiKey: '',
  model: '',
  stream: true,
  temperature: 0.7,
};

export const DEFAULT_COLLABORATION_SETTINGS: CollaborationSettings = {
  id: 'main',
  uiTheme: 'sully',
  customCss: '',
  avatarMode: 'theme',
  avatarStyle: 'circle',
  recentChatContextCount: 'configured',
  immersive: { ...EMPTY_COLLABORATION_API_PROFILE },
  focused: { ...EMPTY_COLLABORATION_API_PROFILE },
  updatedAt: 0,
};

export const collaborationId = (prefix: string): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};
