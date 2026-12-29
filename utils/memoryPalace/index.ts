/**
 * Memory Palace (记忆宫殿) — 统一导出
 */

// 类型
export type {
    MemoryRoom, MemoryNode,
    Anticipation,
    PersonalityStyle,
    EventBox,
    DigestReport,
} from './types';

export { ROOM_CONFIGS, ROOM_COLORS, ROOM_TEXT_COLORS, getRoomLabel, PLATE_TITLES } from './types';

// 数据库
export { MemoryNodeDB, MemoryLinkDB, AnticipationDB, EventBoxDB, DigestReportDB } from './db';

// 输入管线
export { updateStoredMemoryNode } from './vectorStore';

// 输出管线
export {
    EMPTY_PARTIAL_DATE_DRAFT,
    parsePartialDateDraft,
    applyPartialDatePatchToNode,
    getSharedDatePlaceholders,
    syncLinkedArchiveFragmentDates,
    batchUpdateMemoryDates,
} from './memoryDateEdit';
export type { PartialDateDraft } from './memoryDateEdit';

// 集成
export {
    analyzeLocalContext,
    evaluateLocalRecallGate,
    renderLocalContextGuidance,
    normalizeRecallPlan,
    runLightRecallRouter,
} from './recallRouter';
export {
    DEFAULT_CHARACTER_ACCOMMODATION,
} from './interactionAdaptation';
export type {
    ContextSignals,
    LocalContextAnalysis,
    LocalRecallGateResult,
    RecallGateFeatures,
    RecallPlan,
    RecallQuery,
    RecallQueryScope,
    RecallQuerySource,
    RecallRouterExecutionResult,
    RecallRouterExecutionStatus,
    RecallRouterTrace,
} from './recallRouter';

// 认知消化
export { AUTO_DIGEST_ROUNDS, runCognitiveDigestion, countDigestChanges, MEMORY_DIGEST_FINISHED_EVENT, incrementDigestRound, getDigestRoundCount, detectPersonalityStyle, savePersonalityMemory } from './digestion';
export type { DigestResult } from './digestion';

// 迁移
export { migrateOldMemories, getAvailableMonths, getAvailableChunks } from './migration';
export type { MigrationProgress } from './migration';

// EventBox（事件盒：替代旧的 boxId 批次盒）
export {
    manuallyBindMemories,
    removeMemoryFromBox, reviveArchivedMemory,
    unbindAllLiveMemories,
} from './eventBox';
export {
    regenerateEventBoxSummary,
} from './eventBoxCompression';

// 房间门牌（情景→语义固化层）
export {
    bootstrapPlatesFromHistory,
    getBootstrapResume, setBootstrapResume, clearBootstrapResume,
} from './roomPlates';

// 一键清空（本地 + 云端）
export { wipeAllMemoryPalace } from './wipe';

// 导出 / 导入（接入外置记忆库、跨设备迁移用）
export { exportMemoryPalace, importMemoryPalace, isMemoryPalaceExportFile } from './export';
