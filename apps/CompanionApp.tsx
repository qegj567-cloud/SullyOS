import { observeCompanionReply } from '../utils/companion/replyStats';
import { readStoredPresets, slotFromPreset } from '../utils/apiSlots';
import { CallChoice } from '../components/call/CallChoice';
import { resolveDialogueApi } from '../utils/characterApi';
import { startStt, isAudioRecordingSupported, getSttProviderLabel, isSttProviderConfigured } from '../utils/speechToText';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, CaretRight, Camera, CameraSlash, Microphone, MicrophoneSlash, PhoneDisconnect, SpeakerHigh, SpeakerSlash, Stop, Timer, Wrench, ClockCounterClockwise, Waveform, Translate, VideoCamera, PlugsConnected, SlidersHorizontal, SunHorizon, User, Question } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { outingWriter, type CompanionArchive } from '../utils/companion/archive';
import { ArrowsClockwise } from '@phosphor-icons/react';
import type { APIConfig, CharacterGroup, CharacterProfile, RealtimeConfig, UserProfile } from '../types';
import { CompanionSession, type CompanionLine, type CompanionPorts, type IdleConversationSeconds } from '../utils/companion/session';
import { createCompanionRequests } from '../utils/companion/requests';
import { outputLimitTruncatedNote } from '../utils/outputLimit';
import { CompanionVoice } from '../utils/companion/voice';
import { BROWSER_STT_LABEL, canListenContinuously, startCompanionListening, type ListeningCallbacks } from '../utils/companion/listening';
import { CompanionMicLevels, LiveCompanionMicMeter } from '../components/companion/CompanionMicMeter';
import { canUseDoubaoListening, startDoubaoListening } from '../utils/companion/doubaoListening';
import type { SpeechTone } from '../utils/companion/doubaoProtocol';
import { observeCompanionVideo, observationText, companionVideoReady, type CompanionImageMode, type CompanionObservation } from '../utils/companion/vision';
import { createCompanionClipRecorder, startCompanionVideoLoop } from '../utils/companion/capture';
import { selectedVideoProvider, videoProfile, COMPANION_VIDEO_PROVIDERS, domesticMiniMaxVideoKey, resolveCompanionVideoApi, videoNeedsOwnEndpoint } from '../utils/companion/videoProviders';
import { canSynthesizeSpeech, stripTtsMarkupForDisplay } from '../utils/ttsRouter';
import { resolveContextRangeMode, clampManualContextLimit } from '../utils/chatContextRange';
import { CompanionDebugStore } from '../utils/companion/debug';
import { holdCompanionPresence } from '../utils/companion/presence';
import { useCompanionWakeLock } from '../utils/companion/useCompanionWakeLock';
import { companionCameraConstraints, companionCameraError, type CameraSourceHint } from '../utils/companion/cameraSource';
import { CompanionCameraSource } from '../components/companion/CompanionCameraSource';
import { CompanionCharacterView } from '../components/companion/CompanionCharacterView';
import { CompanionDebugPanel } from '../components/companion/CompanionDebugPanel';
import { RoleCameraSelect, useRoleCamera } from '../components/call/RoleCameraSelect';
import { companionPerformanceFormat } from '../utils/roleCamera';
import { useBlobRefUrl } from '../utils/blobRef';
import { RolePlacementLayer, ResetRolePlacement } from '../components/call/RolePlacement';
import { normalizePlacement, patchCallPlacement } from '../utils/callRolePlacement';
import type { CallRolePlacement } from '../types';
import { CompanionHistory } from '../components/companion/CompanionHistory';
import { CompanionSubtitles } from '../components/companion/CompanionSubtitles';
import { CompanionSubtitleClock } from '../utils/companion/subtitles';
import { CompanionPartnerPicker } from '../components/companion/CompanionPartnerPicker';
import { resolveTtsProvider } from '../utils/ttsProvider';
import { VOICE_LANGUAGE_OPTIONS, voiceLanguageAnalyticsValue } from '../utils/voiceLanguage';
import { trackEvent } from '../utils/analytics';
import { CompanionDialog, type CompanionToolPage } from '../components/companion/CompanionDialog';
import { CompanionReplyProgress } from '../components/companion/CompanionReplyProgress';
import { CompanionVideoStatus } from '../components/companion/CompanionVideoStatus';
import { CompanionSetupGuide, serviceTitles, type CompanionService } from '../components/companion/CompanionSetupGuide';
import { companionSpeechProvider, companionDialogueReady, openCompanionSetupTarget, type CompanionSetupTarget } from '../utils/companion/setup';
import './companion.css';
import { useCallComposerViewport } from '../components/call/useCallComposerViewport';
import { IS_PACKAGED_APP } from '../utils/iosPackage';
import { markAmsgStateDirty } from '../utils/amsgStateSync';
import { runCallMemoryPalacePostFlow } from '../utils/memoryPalace/callPostFlow';

const AvatarSettings = React.lazy(() => import('../components/companion/CompanionAvatarSettings'));
const MIC_OPENING = '正在打开麦克风';
const layouts = { overlay: '同屏叠放', rows: '上下分屏', columns: '左右分屏', pip: '大小窗' } as const;

type Requests = ReturnType<typeof createCompanionRequests>;
type RequestFactory = (context: Parameters<typeof createCompanionRequests>[0]) => Omit<Requests, 'saveLine'> & Partial<Pick<Requests, 'saveLine'>>;
export interface CompanionSurfaceProps {
  archive?: CompanionArchive;
  characters: CharacterProfile[]; user: UserProfile; api: APIConfig; realtimeConfig?: RealtimeConfig;
  characterGroups?: CharacterGroup[];
  savePlacement?(id: string, value: CallRolePlacement): void;
  onArchived?(charId: string, role: CompanionLine['role'] | 'system', phase?: CompanionLine['phase']): void;
  close(): void;
  foreground?: boolean;
  onRetentionChange?(retain: boolean): void;
  navigateSetup?(target: CompanionSetupTarget, charId?: string, provider?: string): void;
  saveServiceConfig?(patch: Partial<APIConfig>): void;
  saveQuickReply?(enabled: boolean): void;
  saveBargeIn?(enabled: boolean): void;
  saveLanguage?(charId: string, language: string): void;
  introKey?: string;
  /** Deep links for isolated previews. The app always opens at the partner list. */
  initialView?: 'call' | 'tools';
  editAvatar?: boolean;
  /** Fixture injection only; production always uses the shared request pipeline. */
  previewLines?: CompanionLine[];
  playSample?: CompanionPorts<unknown>['play'];
  requestFactory?: RequestFactory;
  videoObserver?: typeof observeCompanionVideo;
}

export function CompanionSurface(props: CompanionSurfaceProps) {
  const [partnerId, setPartnerId] = useState<string | undefined>(() => props.initialView ? props.characters[0]?.id : undefined);
  const char = props.characters.find(item => item.id === partnerId);
  if (!char) return <CompanionPartnerPicker archive={props.archive} onHistoryChanged={id => props.onArchived?.(id, 'system')} characters={props.characters} groups={props.characterGroups ?? []}
    onBack={props.close} onAdd={props.navigateSetup && (() => props.navigateSetup?.('character'))}
    onChoose={id => { setPartnerId(id); trackEvent('选择同行伙伴'); }}/>;
  return <CompanionCall key={char.id} {...props} char={char} returnToPartners={() => setPartnerId(undefined)}/>;
}

function CompanionCall({ archive, char, returnToPartners, user, api: storedApi, saveServiceConfig, realtimeConfig, close, foreground = true, onRetentionChange, navigateSetup, saveQuickReply, saveBargeIn, saveLanguage, savePlacement, onArchived, editAvatar, playSample, previewLines, initialView = 'call', introKey = 'sully_companion_intro_v1', requestFactory = createCompanionRequests, videoObserver = observeCompanionVideo }: CompanionSurfaceProps & { char: CharacterProfile; returnToPartners(): void }) {
  const [previewConfig, setPreviewConfig] = useState<Partial<APIConfig>>({});
  const config = saveServiceConfig ? storedApi : { ...storedApi, ...previewConfig };
  const api = config.companionTtsProvider ? { ...config, ttsProvider: config.companionTtsProvider } : config;
  const charId = char.id;
  const [sessionId] = useState(() => crypto.randomUUID());
  const writer = useMemo(() => outingWriter(charId, sessionId, archive), [charId, sessionId, archive]);
  const savedLineIds = useRef(new Map<number, number>());
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
  const rerollNoticeSeen = useRef(false);
  const [confirmingReroll, setConfirmingReroll] = useState(false);
  const speechAt = useRef<number>();
  const draftSpeechAt = useRef<number>();
  const recentClips = useRef<CompanionObservation[]>([]);
  const pendingSummaries = useRef(new Set<Promise<void>>());
  const unsavedSummaries = useRef(new Map<number, CompanionObservation>());
  const saveSummary = (clip: CompanionObservation) => {
    if (requestFactory !== createCompanionRequests && !archive) return;
    const entry = { from: clip.from, to: clip.to, text: clip.text };
    unsavedSummaries.current.set(clip.from, entry);
    const work = writer.summary(entry).then(() => {
      unsavedSummaries.current.delete(clip.from);
      archivedRef.current?.(charId, 'system');
    }).catch(() => {
      if (mounted.current) { setAnalysisPaused(true); setAnalysisProblem('视频摘要暂未保存，请检查本机存储后重试。'); }
    }).finally(() => pendingSummaries.current.delete(work));
    pendingSummaries.current.add(work);
  };
  const callViewport = useCallComposerViewport(foreground);
  const archivedRef = useRef(onArchived); archivedRef.current = onArchived;
  const roleCamera = useRoleCamera(char);
  const [previewPlacements, setPreviewPlacements] = useState<Record<string, CallRolePlacement>>({});
  const placement = {
    value: normalizePlacement((!savePlacement && previewPlacements[charId]) || char.companionAvatar?.callPlacements?.companion),
    save: (value: CallRolePlacement) => {
      if (savePlacement) savePlacement(charId, value);
      else setPreviewPlacements(previous => ({ ...previous, [charId]: value }));
    },
  };
  const currentFormat = useRef('');
  const [immersive, setImmersive] = useState(false);
  currentFormat.current = useMemo(() => companionPerformanceFormat(roleCamera.view, char, immersive), [roleCamera.view, char, immersive]);
  const [demoLanguage, setDemoLanguage] = useState(char.callVoiceLang || '');
  const language = saveLanguage ? char.callVoiceLang || '' : demoLanguage;
  const languageRef = useRef(language); languageRef.current = language;
  const ttsName = { fishaudio: '鱼声 Fish Audio', minimax: 'MiniMax', elevenlabs: 'ElevenLabs' }[resolveTtsProvider(api)];
  const [introOpen, setIntroOpen] = useState(() => {
    if (initialView === 'tools') return false;
    try { return localStorage.getItem(introKey) !== 'seen'; } catch { return true; }
  });
  const dismissIntro = () => {
    setIntroOpen(false);
    try { localStorage.setItem(introKey, 'seen'); } catch { /* storage unavailable */ }
  };
  const [style, setStyle] = useState(() => char.systemPrompt?.slice(0, 1600) || '保留角色的身份和熟悉的说话方式，自然回应眼前的话题。');
  const [settings, setSettings] = useState<CompanionToolPage | null>(initialView === 'tools' ? 'home' : null);
  const savePreference = (patch: Partial<APIConfig>) => {
    if (saveServiceConfig) saveServiceConfig(patch);
    else setPreviewConfig(previous => ({ ...previous, ...patch }));
  };
  const keepAwake = config.companionKeepAwake !== false;
  const continueAway = config.companionContinueAway !== false;
  const [outingActive, setOutingActive] = useState(true);
  const wake = useCompanionWakeLock(outingActive && keepAwake);
  const away = useRef(false);
  useLayoutEffect(() => {
    away.current = outingActive && continueAway;
    onRetentionChange?.(away.current);
  }, [outingActive, continueAway, onRetentionChange]);
  const quickSlot = useRef(config.companionQuickApi);
  quickSlot.current = config.companionQuickApi;
  const quickPresets = settings === 'quick' ? readStoredPresets() : [];
  const wrench = useRef<HTMLButtonElement>(null);
  const cameraToggle = useRef<HTMLButtonElement>(null);
  const cameraSelect = useRef<HTMLElement>(null);
  const cameraHintTrigger = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const closeTools = () => {
    const trigger = cameraHintTrigger.current;
    returnFocus.current = trigger ? (trigger.isConnected ? trigger : cameraToggle.current) : wrench.current;
    cameraHintTrigger.current = null;
    setSettings(null);
  };
  useLayoutEffect(() => {
    if (settings || !returnFocus.current) return;
    returnFocus.current.focus({ preventScroll: true });
    returnFocus.current = null;
  }, [settings]);
  const [avatarSettings, setAvatarSettings] = useState(false);
  const [service, setService] = useState<CompanionService | null>(null);
  const [lastService, setLastService] = useState<CompanionService | null>(null);
  const serviceTrigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!service && lastService) serviceTrigger.current?.focus({ preventScroll: true });
  }, [service, lastService]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [debug] = useState(() => new CompanionDebugStore());
  const [lines, setLines] = useState<CompanionLine[]>(() => previewLines ?? []);
  const [status, setStatus] = useState('在你身边');
  const [error, setError] = useState<string | CameraSourceHint | { message: string; setting: 'stt' | 'dialogue' }>('');
  const [input, setInput] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const draftText = useRef('');
  const draftTones = useRef<SpeechTone[]>([]);
  const interim = useRef('');
  const [partial, setPartial] = useState('');
  const [pendingInput, setPendingInput] = useState('');
  const [listening, setListening] = useState(false);
  const [micStatus, setMicStatus] = useState('');
  const [micLevels] = useState(() => new CompanionMicLevels());
  const [camera, setCamera] = useState(false);
  const [layout, setLayout] = useState<keyof typeof layouts>('overlay');
  const [cameraMain, setCameraMain] = useState(false);
  const [idleSeconds, setIdleSeconds] = useState<IdleConversationSeconds>(0);
  const idleBackground = useBlobRefUrl(!camera && roleCamera.enabled ? char.videoCallBackground : undefined);
  const [localQuickReply, setLocalQuickReply] = useState(api.companionQuickReply === true);
  const quickEnabled = saveQuickReply ? api.companionQuickReply === true : localQuickReply;
  const [localBargeIn, setLocalBargeIn] = useState(api.companionBargeIn !== false);
  const bargeIn = saveBargeIn ? api.companionBargeIn !== false : localBargeIn;
  const bargeInRef = useRef(bargeIn);
  bargeInRef.current = bargeIn;
  const [cameraPending, setCameraPending] = useState(false);
  const [cameraDeviceId, setCameraDeviceId] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [observation, setObservation] = useState<CompanionObservation>();
  const [observing, setObserving] = useState(false);
  const [analysisPaused, setAnalysisPaused] = useState(false);
  const [analysisProblem, setAnalysisProblem] = useState('');
  const [analysisClip, setAnalysisClip] = useState<{ from: number; to: number }>();
  const [imageMode, setImageMode] = useState<CompanionImageMode>('none');
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream>();
  const cameraGeneration = useRef(0);
  const cameraWanted = useRef(false);
  const cameraOpening = useRef(false);
  const observationRef = useRef<CompanionObservation>();
  const visionAbort = useRef<AbortController>();
  const stopListening = useRef<() => void>();
  const voice = useRef(new CompanionVoice());
  const session = useRef<CompanionSession<any>>();
  const voiceOn = useRef(voiceEnabled); voiceOn.current = voiceEnabled;
  const mounted = useRef(true);
  const canVoice = !!playSample || canSynthesizeSpeech(char, api);
  const primeVoice = () => {
    if (voiceOn.current && canVoice && !playSample) voice.current.prime(api);
  };
  const latest = lines.at(-1);
  const [subtitleClock] = useState(() => new CompanionSubtitleClock());
  const openHistory = () => { setHistoryOpen(true); trackEvent('打开通话记录'); };
  const speechProvider = companionSpeechProvider(api);
  const useDoubao = speechProvider === 'doubao';
  const fileSpeech = speechProvider !== 'browser' && !useDoubao;
  const canListen = useDoubao ? canUseDoubaoListening() : fileSpeech ? isAudioRecordingSupported() : canListenContinuously();
  const videoProvider = selectedVideoProvider(api);
  const domesticKey = domesticMiniMaxVideoKey(api);
  const overseasKey = api.minimaxRegion === 'overseas' ? api.minimaxApiKey : '';
  const videoApi = useMemo(() => resolveCompanionVideoApi(videoProfile(api, videoProvider), domesticKey, overseasKey),
    [videoProvider, api.companionVideoApi, api.companionVideoProfiles, domesticKey, overseasKey]);
  const finishRecording = useRef<() => void>();

  const stopMic = () => { finishRecording.current = undefined; stopListening.current?.(); stopListening.current = undefined; interim.current = ''; setListening(false); setPartial(''); setMicStatus(''); micLevels.update(); };
  const stopCamera = (remember = false) => {
    if (!remember) cameraWanted.current = false;
    cameraOpening.current = false;
    cameraGeneration.current++;
    visionAbort.current?.abort();
    mediaRef.current?.getTracks().forEach(track => track.stop()); mediaRef.current = undefined;
    observationRef.current = undefined;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera(false); setCameraPending(false); setObservation(undefined); setObserving(false);
    if (!remember) { setAnalysisPaused(false); setAnalysisProblem(''); }
    setAnalysisClip(undefined);
  };
  const stopConversation = () => { session.current?.interrupt('暂停对话'); stopMic(); };
  const pauseForSetup = () => {
    stopConversation();
    if (camera && companionVideoReady(videoApi)) {
      visionAbort.current?.abort();
      setObserving(false); setAnalysisClip(undefined); setAnalysisPaused(true);
      setAnalysisProblem('配置或测试期间暂停视频理解，实时镜头仍然开启。');
    }
  };
  const stopAll = () => { stopConversation(); stopCamera(); };
  const endOuting = () => { away.current = false; onRetentionChange?.(false); setOutingActive(false); setIdleSeconds(0); stopAll(); };
  const leaveOuting = async (destination: () => void) => {
    endOuting();
    try {
      await Promise.all(pendingSummaries.current);
      for (const clip of unsavedSummaries.current.values()) { await writer.summary(clip); unsavedSummaries.current.delete(clip.from); }
      await session.current?.flushHistory();
      destination();
    }
    catch { setOutingActive(true); setError('同行对话尚未保存。请检查本机存储，然后再次点击「结束同行」重试。'); }
  };

  useEffect(() => holdCompanionPresence(charId), [charId]);
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.hidden && !away.current) { stopConversation(); stopCamera(true); setStatus('已暂停，回到页面后可继续'); }
    };
    const leavePage = (event: PageTransitionEvent) => {
      if (event.persisted) { stopConversation(); stopCamera(true); setOutingActive(false); }
      else endOuting();
      setStatus('已暂停，可重新开启聆听');
    };
    document.addEventListener('visibilitychange', hidden);
    const restorePage = () => setOutingActive(true);
    window.addEventListener('pageshow', restorePage);
    window.addEventListener('pagehide', leavePage);
    return () => {
      mounted.current = false;
      session.current?.interrupt('离开同行'); stopListening.current?.(); visionAbort.current?.abort();
      cameraGeneration.current++; mediaRef.current?.getTracks().forEach(track => track.stop());
      voice.current.close(); document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pageshow', restorePage);
      window.removeEventListener('pagehide', leavePage);
      if (away.current) onRetentionChange?.(false);
    };
  }, []);

  const ensureSession = () => {
    if (!session.current) {
      const requests = requestFactory({ char, user, api, archive, sessionId, quickSlot: () => quickSlot.current, style, realtimeConfig, debug, replyFormat: () => currentFormat.current, observation: () => observationRef.current, imageMode,
        observationAt: at => recentClips.current.find(clip => clip.from <= at && at < clip.to),
        onArchived: (role, phase) => archivedRef.current?.(char.id, role, phase),
        onOutputTruncated: () => { if (mounted.current) setError(outputLimitTruncatedNote()); } });
      const save = requests.saveLine ?? (archive ? writer.line : undefined);
      session.current = new CompanionSession({ ...requests, saveLine: save && (async line => {
        const id = await save(line);
        savedLineIds.current.set(line.id, id);
        return id;
      }), debug,
        subtitlePosition: subtitleClock.update,
        observeUserReply: requestFactory === createCompanionRequests ? enabled => observeCompanionReply(enabled, !!quickSlot.current) : undefined,
        language: () => languageRef.current,
        play: async (text, signal, heard, started, speech) => {
          if (!voiceOn.current || !canVoice) { signal.throwIfAborted(); started('text'); heard(text); return; }
          if (playSample) return playSample(text, signal, heard, started, speech);
          await voice.current.play(text, char, api, signal, heard, () => started('audio'), speech);
        },
        change: (next, state) => { if (mounted.current) { setLines(next); setStatus(state); } },
        pendingInput: text => { if (mounted.current) setPendingInput(text); },
        error: err => {
          if (!mounted.current) return;
          setIdleSeconds(0);
          const message = err instanceof Error ? err.message : '本轮没有完成，请重试';
          setError(companionDialogueReady(api, char) ? message : { message, setting: 'dialogue' });
        },
      }, lines.map(line => ({ ...line, dbId: line.dbId ?? savedLineIds.current.get(line.id) })));
    }
    return session.current;
  };
  const appendDictation = (spoken: string, tones?: SpeechTone[]) => {
    const prefix = draftText.current;
    for (const tone of tones ?? []) draftTones.current.push({ ...tone, start: prefix.length + tone.start, end: prefix.length + tone.end });
    draftText.current = prefix + spoken;
    setInput(draftText.current);
  };
  const send = () => {
    const text = (draftText.current + interim.current).trimEnd();
    if (!text.trim()) return;
    const leading = text.length - text.trimStart().length;
    const cameraAt = draftSpeechAt.current ?? (interim.current ? speechAt.current : undefined);
    draftSpeechAt.current = undefined;
    const tones = draftTones.current.map(tone => ({ ...tone, start: Math.max(0, tone.start - leading), end: tone.end - leading }));
    stopMic(); interim.current = ''; draftText.current = ''; draftTones.current = [];
    setInput(''); setComposerOpen(false);
    setError('');
    primeVoice();
    try {
      const current = ensureSession();
      void current.send(text, quickEnabled, bargeInRef.current ? 'interrupt' : 'queue', tones, cameraAt);
    } catch (err) { setError((err as Error).message); }
  };

  const toggleMic = () => {
    setComposerOpen(true);
    if (listening) {
      if (finishRecording.current) finishRecording.current();
      else { if (interim.current) draftSpeechAt.current = speechAt.current; appendDictation(interim.current); stopMic(); interim.current = ''; }
      return;
    }
    if (!canListen) return;
    if (fileSpeech && !isSttProviderConfigured(speechProvider, api)) { setError({ message: '请先配置所选听写平台的 Key。', setting: 'stt' }); return; }
    if (useDoubao && !api.companionStt?.apiKey.trim()) { setError({ message: '豆包听写需要语音 Key。', setting: 'stt' }); return; }
    setError(''); micLevels.update(); primeVoice();
    try {
      interim.current = '';
      speechAt.current = undefined;
      const callbacks: ListeningCallbacks = {
        speechTime: at => { speechAt.current = at; },
        speech: () => { speechAt.current ??= Date.now(); }, partial: text => { if (text) speechAt.current ??= Date.now(); interim.current = text; setPartial(text); },
        final: (text, tones) => { if (text) draftSpeechAt.current = speechAt.current ?? Date.now(); interim.current = ''; setPartial(''); appendDictation(text, tones); stopMic(); },
        error: (message, setting) => { interim.current = ''; setError(setting ? { message, setting } : message); stopMic(); },
        state: setMicStatus, diagnostics: micLevels.update,
      };
      if (fileSpeech) {
        let cancelled = false, finishRequested = false;
        let recorder: Awaited<ReturnType<typeof startStt>> | undefined;
        stopListening.current = () => { cancelled = true; recorder?.cancel?.(); };
        finishRecording.current = () => { finishRequested = true; recorder?.stop(); };
        setListening(true); setMicStatus(MIC_OPENING);
        void startStt('zh-CN', {
          ended: () => cancelled ? 'cancelled' : finishRequested ? 'finished' : undefined,
          onListening: () => { if (!cancelled) setMicStatus(''); },
          onFinal: text => { if (!cancelled) { callbacks.speech(); callbacks.final(text); } },
          onTranscribing: active => { if (!cancelled) setMicStatus(active ? '正在转写' : ''); },
          onError: message => { if (!cancelled) callbacks.error(message, 'stt'); },
          onEnd: () => { if (!cancelled) { setListening(false); finishRecording.current = undefined; stopListening.current = undefined; } },
        }, { ...api, sttProvider: speechProvider }).then(session => {
          recorder = session;
          if (!cancelled) speechAt.current ??= Date.now();
          if (cancelled) session.cancel?.();
          else if (finishRequested) session.stop();
        }).catch(error => { if (!cancelled) callbacks.error(String(error), 'stt'); });
        return;
      }
      stopListening.current = useDoubao ? startDoubaoListening(api.companionStt!, callbacks, { detectEmotion: true }) : startCompanionListening(callbacks);
      setListening(true);
    } catch (err) { setError((err as Error).message); }
  };

  const openCamera = async (deviceId = cameraDeviceId) => {
    if (cameraOpening.current) return;
    cameraWanted.current = true; cameraOpening.current = true;
    setError(''); setCameraPending(true);
    const generation = ++cameraGeneration.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(IS_PACKAGED_APP ? '当前设备无法使用摄像头' : '当前浏览器无法使用摄像头，请通过 HTTPS 页面打开');
      const stream = await navigator.mediaDevices.getUserMedia(companionCameraConstraints(deviceId));
      if (generation !== cameraGeneration.current || !mounted.current) { stream.getTracks().forEach(track => track.stop()); return; }
      mediaRef.current = stream;
      for (const track of stream.getVideoTracks()) track.onended = () => {
        if (generation === cameraGeneration.current) {
          stopCamera(true);
          setError({ message: '摄像头已断开。请重新连接设备，或打开', setting: 'camera' });
        }
      };
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      if (generation !== cameraGeneration.current) return;
      setCamera(true);
    } catch (err) {
      if (generation === cameraGeneration.current) { stopCamera(document.hidden); setError(companionCameraError(err)); }
    } finally { if (generation === cameraGeneration.current) { cameraOpening.current = false; setCameraPending(false); } }
  };
  const toggleCamera = () => { if (camera || cameraOpening.current) stopCamera(); else void openCamera(); };
  const resumePreview = () => {
    if (!foreground || document.hidden || !cameraWanted.current || cameraOpening.current || !mounted.current) return;
    const stream = mediaRef.current;
    if (stream && stream.getVideoTracks().some(track => track.readyState !== 'ended')) {
      const video = videoRef.current;
      if (video && (video.paused || video.srcObject !== stream)) {
        if (video.srcObject !== stream) video.srcObject = stream;
        void video.play().catch(() => {});
      }
    } else { stopCamera(true); void openCamera(); }
  };
  const resumeCameraRef = useRef(resumePreview);
  resumeCameraRef.current = resumePreview;
  useEffect(() => {
    if (!foreground) return;
    const resume = () => resumeCameraRef.current();
    resume();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => { document.removeEventListener('visibilitychange', resume); window.removeEventListener('pageshow', resume); };
  }, [foreground]);

  useEffect(() => {
    if (!camera || analysisPaused || !companionVideoReady(videoApi) || !mediaRef.current) return;
    const abort = new AbortController(); visionAbort.current = abort;
    const stream = mediaRef.current;
    const failAnalysis = (err: unknown, fatal: boolean) => {
      if (abort.signal.aborted) return;
      setAnalysisProblem(`${err instanceof Error ? err.message : '视频理解失败'}${fatal ? '' : '；将尝试下一段视频。'}`);
      if (fatal) {
        // Cancel recording and model work, but keep the SAME preview stream alive.
        abort.abort(); setAnalysisPaused(true); setObserving(false); setAnalysisClip(undefined);
      }
    };
    const publish = (next: CompanionObservation) => {
      if (abort.signal.aborted || !mounted.current) return;
      const entry = { text: next.text, from: next.from, to: next.to };
      recentClips.current = [...recentClips.current.filter(clip => clip.from !== next.from).slice(-63), entry];
      observationRef.current = next; setObservation(next); setAnalysisProblem('');
    };
    let record: ReturnType<typeof createCompanionClipRecorder>;
    try { record = createCompanionClipRecorder(stream, abort.signal, videoApi.provider === 'minimax' || videoApi.provider === 'minimax-overseas'); }
    catch (err) { failAnalysis(err, true); return () => abort.abort(); }
    startCompanionVideoLoop({ signal: abort.signal,
      record,
      observe: async clip => {
        setObserving(true); setAnalysisClip({ from: clip.from, to: clip.to });
        let recorded = false;
        const onSummary = (next: CompanionObservation) => {
          if (abort.signal.aborted || !mounted.current) return;
          publish(next);
          if (!recorded) { recorded = true; saveSummary(next); }
        };
        try { onSummary(await videoObserver(clip, videoApi, char.id, char.name, abort.signal, { mode: imageMode, helper: api.visionApi }, onSummary)); }
        finally { if (!abort.signal.aborted && mounted.current) { setObserving(false); setAnalysisClip(undefined); } }
      },
      error: failAnalysis,
    });
    return () => abort.abort();
  }, [camera, analysisPaused, charId, videoApi, api.visionApi, imageMode, videoObserver]);

  const openSettings = (target: CompanionSetupTarget, provider?: string) => {
    if (!navigateSetup) { setError('请在主应用打开此设置。'); return; }
    if (introOpen) dismissIntro();
    if (away.current) pauseForSetup(); else endOuting();
    session.current = undefined; setService(null); setSettings(null);
    if (provider) navigateSetup(target, char.id, provider); else navigateSetup(target, char.id);
  };
  const openService = (target: CompanionService | CompanionSetupTarget) => {
    if (target === 'dialogue' || target === 'video' || target === 'stt' || target === 'voice') {
      setService(target); setLastService(target);
    } else openSettings(target);
  };
  const cameraSettingLink = (label: string) => <button type="button" className="companion-error-action" onClick={event => {
    cameraHintTrigger.current = event.currentTarget;
    setSettings('camera');
  }}>{label}</button>;
  const serviceLinks = <nav className="companion-tool-list companion-services" aria-label="服务设置">
    {([
      ['dialogue', SlidersHorizontal, resolveDialogueApi(api, char, api.companionDialogueApi).model || '待配置'],
      ['video', VideoCamera, COMPANION_VIDEO_PROVIDERS[videoProvider].name],
      ['stt', Microphone, speechProvider === 'browser' ? BROWSER_STT_LABEL : getSttProviderLabel(speechProvider)],
      ['voice', SpeakerHigh, ttsName],
    ] as const).map(([target, Icon, detail]) => <button type="button" key={target} ref={lastService === target ? serviceTrigger : undefined}
      aria-label={serviceTitles[target]} className="companion-tool-row" onClick={() => openService(target)}>
      <Icon size={20} aria-hidden="true"/><strong>{serviceTitles[target]}</strong><small>{detail}</small><CaretRight size={16} aria-hidden="true"/></button>)}
  </nav>;
  const busyTalking = latest?.role === 'assistant' && latest.status === 'speaking';
  const publicStatus = busyTalking ? '正在说话' : /接话|准备|继续想|生成/.test(status) ? '正在想'
    : listening ? (micStatus === MIC_OPENING ? MIC_OPENING : '正在聆听') : status === '已停下，听你说' ? '已停下' : status;
  const overlay = introOpen || !!settings || historyOpen || !!service || avatarSettings || confirmingReroll;
  const canReroll = latest?.phase === 'full' && !!latest.heard.trim() && !busyTalking && publicStatus !== '正在想' && !pendingInput;
  const reroll = async () => {
    if (!canReroll || !latest || confirmingReroll) return;
    primeVoice();
    const key = 'sullyos_notice_companion_regenerate_v1';
    try { rerollNoticeSeen.current ||= localStorage.getItem(key) === 'seen'; } catch { /* use session state */ }
    if (!rerollNoticeSeen.current) {
      setConfirmingReroll(true);
      const accepted = await requestConfirm({ title: '重新生成此回复？', confirmText: '重新生成', variant: 'info',
        message: '角色会重新读取当前聊天记录、记忆和已经解析的镜头。最新画面也可能影响回答。新回复会替换上一条正式回复及其本轮语音。' });
      setConfirmingReroll(false);
      if (!accepted || !mounted.current) return;
      rerollNoticeSeen.current = true;
      try { localStorage.setItem(key, 'seen'); } catch { /* use session state */ }
    }
    const work = ensureSession().regenerate(latest.id);
    if (work) { trackEvent('重新生成同行回复'); setError(''); await work; }
  };
  useEffect(() => { if (!overlay) resumeCameraRef.current(); }, [overlay]);
  const sessionFactory = useRef(ensureSession);
  sessionFactory.current = ensureSession;
  useEffect(() => {
    if (!idleSeconds || !charId || overlay || !foreground || input.trim()) return;
    const current = sessionFactory.current();
    const sync = () => current.setIdleConversation(document.hidden ? 0 : idleSeconds);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { current.setIdleConversation(0); document.removeEventListener('visibilitychange', sync); };
  }, [idleSeconds, charId, overlay, foreground, input]);
  const cameraAction = cameraPending ? '取消开启' : camera ? '关闭镜头' : '开启镜头';
  const retryVideo = () => { resumePreview(); setAnalysisProblem(''); setAnalysisPaused(false); };

  return <section className="companion-app" aria-label="同行" ref={callViewport}>
    <div className="companion-main" aria-hidden={overlay || undefined} ref={node => { if (node) node.inert = overlay; }}>
      <header className="companion-header">
        <button type="button" aria-label="返回桌面" onClick={() => { if (away.current) close(); else void leaveOuting(close); }}><ArrowLeft size={22}/></button>
        <div className="companion-title"><strong>{char.name}</strong><small>{publicStatus}</small></div>
        <div className="companion-head-tools"><button type="button" className="companion-log-entry" aria-label="历史记录" onClick={openHistory}><ClockCounterClockwise size={17}/><span>历史</span></button>
        <button type="button" ref={wrench} aria-label="同行设置" title="通话工具" onClick={() => setSettings('home')}><Wrench size={21}/></button></div>
      </header>
      <div className="companion-stage" data-layout={roleCamera.view === 'off' ? 'overlay' : layout} data-camera-main={cameraMain} data-camera={camera ? 'on' : 'off'} data-vision={analysisPaused ? 'paused' : observing ? 'analyzing' : 'idle'}>
        <div className="companion-scene">
          {idleBackground && !camera && roleCamera.enabled && <img className="companion-call-background" src={idleBackground} alt=""/>}
          <video ref={videoRef} muted playsInline autoPlay aria-label="摄像头实时画面" className={camera || cameraPending ? 'is-on' : ''}/>
          <div className="companion-role-pane">{foreground && roleCamera.view !== 'off' && !avatarSettings && <RolePlacementLayer key={char.id} control={placement}
            sceneModel={roleCamera.view === 'model' && char.videoAvatar?.format === 'live2d'}
            className="companion-foreground" view={roleCamera.view} label="角色画面">
              <CompanionCharacterView key={char.id} char={char} view={roleCamera.view} immersive={immersive}
                direction={latest?.role === 'assistant' && latest.status !== 'interrupted' ? latest.performance : undefined}
                spokenText={latest?.role === 'assistant' && latest.status !== 'interrupted' ? latest.text : undefined}
                motion={busyTalking ? 'speaking' : listening ? 'listening' : 'idle'}/>
          </RolePlacementLayer>}</div>
        </div>
        {!camera && roleCamera.view === 'off' && <div className="companion-lens-off"><CameraSlash size={28}/><span>{cameraPending ? '正在开启镜头' : '双方镜头已关闭'}</span></div>}
        <div className="companion-lenses" role="group" aria-label="镜头开关">
          <button type="button" aria-pressed={camera} ref={cameraToggle} aria-label={cameraAction} title={cameraAction} onClick={() => void toggleCamera()}>
            {camera ? <Camera size={17}/> : <CameraSlash size={17}/>}<span>{cameraPending ? '开启中…' : '我的镜头'}</span></button>
          <button type="button" aria-pressed={roleCamera.enabled} aria-label={roleCamera.enabled ? '关闭角色镜头' : '开启角色镜头'} onClick={roleCamera.toggle}>
            {roleCamera.enabled ? <Camera size={17}/> : <CameraSlash size={17}/>}<span>角色镜头</span></button>
        </div>
        {camera && (observing || !companionVideoReady(videoApi)) && <span className="companion-scene-status">{observing ? '正在看' : '仅实时预览'}</span>}
        {camera && analysisPaused && <button type="button" className="companion-retry" onClick={retryVideo} aria-label="重试视频理解">镜头已开 · 视频理解已暂停　<strong>重试</strong></button>}
      </div>
      {latest && <CompanionSubtitles key={latest.id} line={latest} clock={subtitleClock} visible={foreground && !overlay}
        original={latest.role === 'assistant' ? stripTtsMarkupForDisplay(latest.text, api) : latest.text}
        translation={latest.translation && stripTtsMarkupForDisplay(latest.translation, api)}
        repeatSample={previewLines?.at(-1)?.id === latest.id}/>}
      <footer className="companion-controls">
        {error && <div className="companion-error" role="alert">
          <span>{typeof error === 'string' ? error : error.setting === 'camera' ? <>
            {error.message}{cameraSettingLink('摄像头来源')}选择设备。
            {error.suggestVts && !IS_PACKAGED_APP && <>使用 VTS 时，请先开启虚拟输出，再选择{cameraSettingLink('VTubeStudioCam')}。</>}
          </> : <>{error.message} <button type="button" className="companion-error-action" onClick={() => error.setting === 'stt' ? openSettings('stt', speechProvider) : openService('dialogue')}>{error.setting === 'stt' ? '语音识别设置' : '对话模型设置'}</button></>}</span>
          {typeof error === 'string' && error.startsWith('回复失败') && session.current?.unanswered && <button type="button" className="companion-error-action" onClick={() => {
            setError(''); primeVoice(); void session.current?.retryUnanswered(quickEnabled);
          }}>重试</button>}
          <button type="button" className="companion-error-close" aria-label="关闭提示" onClick={() => setError('')}>×</button>
        </div>}
        {partial && <div className="companion-partial">{partial}</div>}
        {pendingInput && <div className="companion-pending" role="status" aria-label="下一轮待发送"><strong>下一轮待发送</strong> {pendingInput}</div>}
        {composerOpen && <form data-call-composer onSubmit={event => { event.preventDefault(); send(); }}>
          <input aria-label="对同行伙伴说" placeholder={listening ? '正在听，也可以打字…' : '说点什么…'} value={input} onChange={event => {
            draftSpeechAt.current = undefined; draftText.current = event.target.value; draftTones.current = []; setInput(event.target.value);
          }}/>
          <button type="button" aria-label="收起输入框" onClick={() => { appendDictation(interim.current); stopMic(); setComposerOpen(false); }}>×</button>
          <button type="submit" aria-label="发送" disabled={!(input + partial).trim() || (fileSpeech && listening)}><ArrowUp size={19}/></button></form>}
        <div className="companion-actions">
          <button aria-label="麦克风" aria-expanded={composerOpen} aria-pressed={listening} onClick={toggleMic} disabled={fileSpeech && micStatus === '正在转写'}><Microphone size={21}/><span>{micStatus === '正在转写' ? '转写中' : listening ? '结束听写' : '麦克风'}</span></button>
          <button aria-pressed={voiceEnabled && canVoice} onClick={() => { voiceOn.current = !voiceEnabled; setVoiceEnabled(!voiceEnabled); primeVoice(); void session.current?.skipReply(); }} disabled={!canVoice}>{voiceEnabled && canVoice ? <SpeakerHigh size={21}/> : <SpeakerSlash size={21}/>}<span>{canVoice ? voiceEnabled ? '角色语音' : '文字模式' : '未配音色'}</span></button>
          <button type="button" disabled={!canReroll} onClick={() => void reroll()}><ArrowsClockwise size={21}/><span>重新生成</span></button>
          <button onClick={() => void session.current?.skipReply()}><Stop size={21}/><span>打断</span></button>
          <button className="companion-hangup" onClick={() => void leaveOuting(returnToPartners)}><PhoneDisconnect size={21} weight="fill"/><span>结束同行</span></button>
        </div>
      </footer>
    </div>
    {foreground && introOpen && !service && <CompanionDialog title="开始同行" toolDetail close={dismissIntro}>
      <p>想让角色看街景、听你说话，可以在这里选配。</p>
      {serviceLinks}
      <button type="button" className="companion-primary" onClick={dismissIntro}>进入同行</button>
    </CompanionDialog>}
    {foreground && settings && !service && !avatarSettings && !historyOpen && <CompanionDialog toolPage={settings}
      title={{ home: '通话工具', camera: '镜头与形象', services: '连接与服务', outing: '亮屏与暂离', quick: '即时接话', debug: '本轮调试' }[settings]}
      close={settings === 'home' || cameraHintTrigger.current ? closeTools : () => setSettings('home')} dismissTools={closeTools}
      focusTarget={settings === 'camera' && cameraHintTrigger.current ? cameraSelect : undefined}>
      {settings === 'home' && <>
        <section aria-label="回复方式" className="companion-reply-options">
          <h3>回复方式</h3>
          <div className="companion-tool-row"><Timer size={22} aria-hidden="true"/>
            <span className="companion-tool-copy"><strong>自动续聊</strong><small>角色说完后，间隔多久自动继续对话</small></span>
            <CallChoice label="自动续聊" value={String(idleSeconds)} options={[{ value: '0', label: '关闭' }, { value: '30', label: '30 秒' }, { value: '60', label: '1 分钟' }]} onChange={value => {
              const next = Number(value);
              if (next !== 0 && next !== 30 && next !== 60) return;
              if (!next) session.current?.stopIdleConversation(); else primeVoice();
              setIdleSeconds(next);
              if (!!next !== !!idleSeconds) trackEvent('开关同行主动开口', { 状态: next ? '开' : '关' });
              if (next) trackEvent('设置同行续聊间隔', { 间隔: next === 30 ? '30 秒' : '1 分钟' });
            }}/>
          </div>
          <div className="companion-tool-row">
            <label htmlFor="companion-quick-toggle"><strong>即时接话</strong></label>
            <button type="button" data-tool="quick" className="companion-help-button" aria-label="了解即时接话" onClick={() => {
              trackEvent('打开同行接话说明'); setSettings('quick');
            }}><Question size={18}/></button>
            <input id="companion-quick-toggle" aria-label="即时接话" className="companion-switch" type="checkbox" checked={quickEnabled} onChange={event => {
              const enabled = event.target.checked;
              if (saveQuickReply) saveQuickReply(enabled); else setLocalQuickReply(enabled);
              trackEvent('开关同行即时接话', { 状态: enabled ? '开' : '关' });
            }}/>
          </div>
        </section>
        <section aria-label="交谈偏好" className="companion-call-preferences">
            <label className="companion-tool-row"><Waveform size={22} aria-hidden="true"/>
              <span className="companion-tool-copy"><strong>插话打断</strong><small id="companion-interrupt-hint">{bargeIn ? '发送时打断当前回复' : '发送后排入下一轮'}</small></span>
              <input aria-label="插话打断" aria-describedby="companion-interrupt-hint" className="companion-switch" type="checkbox" checked={bargeIn} onChange={event => {
                if (saveBargeIn) saveBargeIn(event.target.checked); else setLocalBargeIn(event.target.checked);
              }}/>
            </label>
            <div className="companion-tool-row"><Translate size={22} aria-hidden="true"/>
              <span className="companion-tool-copy"><strong>通话翻译</strong></span>
              <CallChoice label="通话翻译" value={language} options={VOICE_LANGUAGE_OPTIONS.map(option => ({ ...option, label: option.value ? option.label : '关闭' }))} onChange={value => {
                if (saveLanguage) saveLanguage(char.id, value); else setDemoLanguage(value);
                trackEvent('设置通话语音语种', { 语种: voiceLanguageAnalyticsValue(value) });
              }}/>
            </div>
        </section>
          <nav className="companion-tool-list companion-menu-index" aria-label="设备与服务">
            <button type="button" aria-label="镜头与形象" data-tool="camera" className="companion-tool-row" onClick={() => setSettings('camera')}>
              <VideoCamera size={22} aria-hidden="true"/><span className="companion-tool-copy"><strong>镜头与形象</strong></span><small>{layouts[layout]}</small><CaretRight size={17} aria-hidden="true"/>
            </button>
            <button type="button" aria-label="连接与服务" data-tool="services" className="companion-tool-row" onClick={() => setSettings('services')}>
              <PlugsConnected size={22} aria-hidden="true"/><span className="companion-tool-copy"><strong>连接与服务</strong></span><small>视频与语音</small><CaretRight size={17} aria-hidden="true"/>
            </button>
            <button type="button" aria-label="亮屏与暂离" data-tool="outing" className="companion-tool-row" onClick={() => setSettings('outing')}>
              <SunHorizon size={22} aria-hidden="true"/><span className="companion-tool-copy"><strong>亮屏与暂离</strong></span><CaretRight size={17} aria-hidden="true"/>
            </button>
          </nav>
        <button type="button" data-tool="debug" className="companion-tool-advanced" onClick={() => setSettings('debug')}>
          <SlidersHorizontal size={18}/>本轮调试<CaretRight size={15}/>
        </button>
      </>}
      {settings === 'outing' && <section className="companion-tool-group"><p className="companion-preference-note">下次进入同行时沿用。</p><div className="companion-tool-list">
        <label className="companion-tool-row"><span className="companion-tool-copy"><strong>保持亮屏</strong><small id="companion-wake-hint" role="status">{wake.hint}</small></span>
          <input className="companion-switch" type="checkbox" aria-label="保持亮屏" aria-describedby="companion-wake-hint" disabled={!wake.supported} checked={keepAwake} onChange={event => {
            savePreference({ companionKeepAwake: event.target.checked }); trackEvent('开关同行保持亮屏', { 状态: event.target.checked ? '开' : '关' });
          }}/>
        </label>
        <label className="companion-tool-row"><span className="companion-tool-copy"><strong>暂离时继续同行</strong><small id="companion-away-hint">切到桌面或其他应用时，已开启的镜头和麦克风会继续向所选服务发送。{IS_PACKAGED_APP ? '手机锁屏或系统暂停 App 时可能中断。' : '手机锁屏或冻结网页时可能暂停。'}</small></span>
          <input className="companion-switch" type="checkbox" aria-label="暂离时继续同行" aria-describedby="companion-away-hint" checked={continueAway} onChange={event => {
            savePreference({ companionContinueAway: event.target.checked }); trackEvent('开关同行暂离继续', { 状态: event.target.checked ? '开' : '关' });
          }}/>
        </label>
      </div></section>}
      {settings === 'camera' && <>
        <section><h3>双镜头布局</h3>
          <div className="companion-layout-picker" role="radiogroup" aria-label="画面布局">
            {(Object.keys(layouts) as (keyof typeof layouts)[]).map(value =>
              <label key={value}>
                <input type="radio" name="companion-layout" value={value} checked={layout === value}
                  onChange={() => { setLayout(value); trackEvent('切换同行画面布局', { 布局: layouts[value] }); }}/>
                <span aria-hidden="true" className="companion-layout-diagram" data-layout={value}><User size={12} weight="fill"/></span>
                <span>{layouts[value]}</span>
              </label>)}
          </div>
          {layout === 'pip' && <fieldset className="companion-main-picker"><legend>主画面</legend>
            {(['role', 'camera'] as const).map(side => <label key={side}><input type="radio" name="companion-pip-main"
              checked={cameraMain === (side === 'camera')} onChange={() => setCameraMain(side === 'camera')}/>{side === 'role' ? '角色' : '我的镜头'}</label>)}
          </fieldset>}
        </section>
        <section><h3>角色画面</h3><div className="companion-option"><span>角色镜头形象</span><RoleCameraSelect char={char} camera={roleCamera}/></div>
          <label className="companion-tool-row"><span className="companion-tool-copy"><strong>沉浸式表演</strong><small id="companion-acting-hint">动态模型随台词做动作，见面立绘切换已配置的表情，Chibi 保持原样。生成可能稍慢，取决于对话模型。</small></span>
            <input type="checkbox" className="companion-switch" aria-label="沉浸式表演" aria-describedby="companion-acting-hint" checked={immersive} onChange={event => {
              const on = event.target.checked; setImmersive(on); trackEvent('开关同行沉浸式表演', { 状态: on ? '开' : '关' });
            }}/>
          </label>
          <ResetRolePlacement control={placement}/>
          <p className="companion-preference-note">鼠标左键拖动角色。触屏用双指移动、缩放或旋转。</p>
          {editAvatar && <button className="companion-link" onClick={() => { stopConversation(); setAvatarSettings(true); }}>管理角色形象</button>}
        </section>
        <section><h3>我的画面</h3><CompanionCameraSource selectRef={cameraSelect} selected={cameraDeviceId} active={camera} change={deviceId => {
          const reopen = cameraWanted.current;
          stopCamera(); setCameraDeviceId(deviceId); setError('');
          if (reopen) void openCamera(deviceId);
        }}/></section>
      </>}
      {settings === 'services' && serviceLinks}
      {settings === 'quick' && <section className="companion-quick-help">
        <p>开启即时接话后，角色会更快回应。接话仅使用精简人设、已有的画面描述和本次同行最近 20 条对话，先回应当前这句话。长台词取节选，你刚说的话会完整保留。</p>
        <p>接话会跳过记忆召回。正式回复同时准备完整上下文，随后继续对话。</p>
        <dl><dt>你</dt><dd>这个好好看。</dd>
          <dt>即时接话</dt><dd>是好看！你戴上给我瞧瞧？</dd>
          <dt>正式回复</dt><dd>我想起来了，它跟你上次买的那条围巾是一个绿。配在一起，应该刚刚好。</dd></dl>
        <p>此功能处于测试阶段。每次回应你的发言可能多调用一次对话 API。提示词较短，但实际等待时间仍取决于模型。</p>
        <div className="companion-option"><span>接话模型</span><CallChoice label="接话模型" value={config.companionQuickApi?.presetId || (config.companionQuickApi ? 'snapshot' : '')}
          options={[{ value: '', label: '跟随正式回复' }, ...(config.companionQuickApi && !quickPresets.some(p => p.id === config.companionQuickApi?.presetId)
            ? [{ value: config.companionQuickApi.presetId || 'snapshot', label: config.companionQuickApi.model }] : []),
            ...quickPresets.map(p => ({ value: p.id, label: p.name }))]}
          onChange={id => { const preset = quickPresets.find(p => p.id === id); savePreference({ companionQuickApi: preset ? slotFromPreset(preset) : undefined }); }}/></div>
        {quickEnabled && <label>接话设定<textarea value={style} maxLength={2400} disabled={!!session.current} onChange={event => setStyle(event.target.value)}/></label>}
      </section>}
      {settings === 'debug' && <><section><h3>本轮回复</h3>
        <p>正式回复沿用{char.name}的聊天设置，{resolveContextRangeMode(char) === 'adaptive' ? '读取记忆水位线之后的聊天记录' : `最多读取最近 ${clampManualContextLimit(char.contextLimit)} 条聊天记录`}。</p>
        <CompanionReplyProgress store={debug}/><CompanionDebugPanel store={debug}/>
      </section>{(listening || camera || observation) && <section><h3>声音与画面</h3>
        {listening && <p>{micStatus}</p>}<LiveCompanionMicMeter levels={micLevels} active={listening}/>
        <CompanionVideoStatus active={camera} analyzing={observing} paused={analysisPaused} configured={companionVideoReady(videoApi)}
          clip={analysisClip} lastSeen={observation?.to} problem={analysisProblem} retry={retryVideo} configure={() => openService('video')}/>
        {observation && <details><summary>最近理解的视频</summary><p>{observationText(observation)}</p>{observation.imageNote && <p>{observation.imageNote}</p>}</details>}
      </section>}</>}
    </CompanionDialog>}
    {foreground && historyOpen && <CompanionHistory lines={lines} charId={charId} charName={char.name} userName={user.name}
      liveSpeaking={Boolean(busyTalking && voiceEnabled && canVoice)} stopListening={() => { if (listening) stopMic(); }} close={() => setHistoryOpen(false)}/>}
    {foreground && avatarSettings && <React.Suspense fallback={<div className="companion-settings" role="status">正在打开角色形象…</div>}>
      <AvatarSettings key={char.id} char={char} placement={placement} close={() => setAvatarSettings(false)}/>
    </React.Suspense>}
    {foreground && service && <CompanionDialog key={service} title={serviceTitles[service]} toolDetail close={() => setService(null)}>
      <CompanionSetupGuide service={service} char={char} api={config} beforeTest={pauseForSetup} imageMode={imageMode} changeImageMode={mode => {
        stopConversation(); session.current = undefined; debug.clear(); setImageMode(mode); setStatus('截图方式已更新');
      }} canListen={canListenContinuously()} navigate={openSettings} save={patch => {
        if (Object.entries(patch).every(([key, value]) => config[key as keyof APIConfig] === value)) return;
        stopConversation(); session.current = undefined; debug.clear();
        if (saveServiceConfig) saveServiceConfig(patch);
        else setPreviewConfig(previous => ({ ...previous, ...patch }));
      }}/>
    </CompanionDialog>}
    {confirmDialog}
  </section>;
}

export default function CompanionApp(props: Pick<CompanionSurfaceProps, 'foreground' | 'onRetentionChange'>) {
  const { characters, characterGroups, groups, userProfile, apiConfig, updateApiConfig, updateCharacter, memoryPalaceConfig, realtimeConfig, closeApp, openApp } = useOS();
  const charactersRef = useRef(characters); charactersRef.current = characters;
  return <CompanionSurface {...props} editAvatar saveServiceConfig={updateApiConfig} characters={characters} characterGroups={characterGroups} user={userProfile} api={apiConfig} realtimeConfig={realtimeConfig} close={closeApp}
    navigateSetup={(target, charId, provider) => openCompanionSetupTarget(target, charId, openApp, provider)}
    onArchived={(id, role, phase) => {
      const char = charactersRef.current.find(item => item.id === id);
      if (!char) return;
      markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
      if (role === 'assistant' && phase === 'full' && char.memoryPalaceEnabled) {
        void runCallMemoryPalacePostFlow({ char, getLiveChar: () => charactersRef.current.find(item => item.id === id),
          memoryPalaceConfig, apiConfig, userName: userProfile.name, updateCharacter }).catch(error => console.error('同行记忆整理失败', error));
      }
    }}
    saveLanguage={(charId, value) => updateCharacter(charId, { callVoiceLang: value })}
    savePlacement={(id, value) => updateCharacter(id, previous => patchCallPlacement(previous, 'companion', value))}
    saveQuickReply={enabled => updateApiConfig({ companionQuickReply: enabled })}
    saveBargeIn={enabled => updateApiConfig({ companionBargeIn: enabled })}/>;
}
