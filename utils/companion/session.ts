import { generationErrorText } from '../generationErrorText';
import { extractVoiceTag } from '../callVoiceTranslation';
import { extractAvatarPerformance, type AvatarPerformanceDirection } from '../avatarPerformance';
import type { CompanionDebugStore, CompanionDebugTurn } from './debug';
import type { SpeechTone } from './doubaoProtocol';

interface CompanionInput { text: string; tones?: SpeechTone[]; at: number; cameraTimes: number[]; /** 重试：这句已在记录里，不再写一遍 */ recorded?: boolean }

export type IdleConversationSeconds = 0 | 30 | 60;

/** Session transcript, delivery order and optional idle conversation timer. */
export interface CompanionLine {
  id: number;
  dbId?: number;
  cameraTimes?: number[];
  proactive?: boolean;
  role: 'user' | 'assistant';
  text: string;
  heard: string;
  at: number;
  phase?: 'quick' | 'full';
  voiceFailed?: boolean;
  performance?: AvatarPerformanceDirection;
  translation?: string;
  language?: string;
  audio?: Blob[];
  status: 'ready' | 'speaking' | 'done' | 'interrupted';
}

export interface CompanionPorts<P> {
  saveLine?(line: CompanionLine): Promise<number>;
  language?(): string;
  observeUserReply?(quick: boolean): ((turn: CompanionDebugTurn) => void) | undefined;
  quick(history: CompanionLine[], signal: AbortSignal, language?: string, tones?: SpeechTone[]): Promise<string>;
  prepare(history: CompanionLine[], quick: Promise<string>, signal: AbortSignal, quickEnabled?: boolean, excludeDbId?: number): Promise<P>;
  full(payload: P, signal: AbortSignal, quickEnabled?: boolean, language?: string, proactive?: boolean, tones?: SpeechTone[], cameraTimes?: number[]): Promise<string>;
  subtitlePosition?(lineId: number, offset: number): void;
  play(text: string, signal: AbortSignal, heard: (text: string) => void, started: (mode: 'audio' | 'text') => void, voice: { language?: string; emotion?: string; record(blob: Blob): void; position(offset: number): void }): Promise<void>;
  debug?: CompanionDebugStore;
  change(lines: CompanionLine[], state: string): void;
  pendingInput?(text: string): void;
  error(error: unknown): void;
}

export class CompanionSession<P> {
  private controller?: AbortController;
  private serial = 0;
  private lines: CompanionLine[] = [];
  private pending: CompanionInput[] = [];
  private pendingQuickEnabled = true;
  private recognizing = false;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private idleSeconds: IdleConversationSeconds = 0;
  private afterFullReply = false;
  private activeProactive?: AbortController;
  private archiveQueue = new Map<number, CompanionLine>();
  private writing?: Promise<void>;
  private preparing?: AbortSignal;
  private heldQuick?: CompanionLine;
  private replacement?: { old: CompanionLine; next: CompanionLine };

  private archive(line: CompanionLine) {
    if (!this.ports.saveLine || !line.heard.trim()) return;
    this.archiveQueue.set(line.id, { ...line, text: line.heard, audio: undefined });
  }

  flushHistory(): Promise<void> {
    if (this.writing) return this.writing.then(() => this.flushHistory());
    if (!this.archiveQueue.size) return Promise.resolve();
    const write = async () => {
      for (const [id, line] of this.archiveQueue) {
        const dbId = await this.ports.saveLine!(line);
        const live = this.lines.find(item => item.id === id);
        if (live) live.dbId = dbId;
        if (this.archiveQueue.get(id) === line) this.archiveQueue.delete(id);
      }
    };
    this.writing = write().finally(() => { this.writing = undefined; });
    return this.writing;
  }

  private flushInBackground() {
    void this.flushHistory().catch(() => this.ports.error(new Error('同行对话暂未保存到消息，下一次发送或结束同行时会重试。')));
  }

  private finishPreparation(signal: AbortSignal) {
    if (this.preparing !== signal) return;
    this.preparing = undefined;
    if (this.heldQuick) {
      this.archive(this.heldQuick); this.heldQuick = undefined;
      this.flushInBackground();
    }
  }
  setIdleConversation(seconds: IdleConversationSeconds) {
    if (seconds === this.idleSeconds) return;
    this.idleSeconds = seconds;
    this.resetIdleTimer();
  }

  private resetIdleTimer() {
    clearTimeout(this.idleTimer);
    if (!this.idleSeconds || !this.afterFullReply || this.waitingForTurn || this.pending.length) return;
    this.idleTimer = setTimeout(() => {
      if (!this.waitingForTurn && !this.pending.length) void this.runTurn(undefined, false);
    }, this.idleSeconds * 1000);
  }

  stopIdleConversation() {
    this.setIdleConversation(0);
    if (this.activeProactive === this.controller && this.controller) {
      this.abortReply('关闭主动开口'); void this.dispatchPending();
    }
  }
  constructor(private ports: CompanionPorts<P>, history: readonly CompanionLine[] = []) {
    this.lines = history.map(line => ({ ...line }));
    const last = history.at(-1);
    this.afterFullReply = last?.phase === 'full' && last.status === 'done' && !last.voiceFailed && !!last.heard.trim();
    this.serial = history.reduce((last, line) => Math.max(last, line.id), 0);
  }

  private publish(state: string) { this.ports.change(this.lines.map(line => ({ ...line })), state); }

  private abortReply(reason: string) {
    if (!this.controller || this.controller.signal.aborted) return;
    // Abort listeners report the last audible position synchronously before we snapshot.
    this.controller.abort(new DOMException(`同行已停止：${reason}`, 'AbortError'));
    this.finishPreparation(this.controller.signal);
    const replacement = this.replacement;
    if (replacement && !replacement.next.heard.trim()) {
      const index = this.lines.indexOf(replacement.next);
      if (index >= 0) this.lines[index] = replacement.old;
    }
    this.replacement = undefined;
    this.lines.forEach(line => {
      if (line.status === 'speaking' || line.status === 'ready') {
        line.status = 'interrupted';
        this.archive(line);
      }
    });
    this.flushInBackground();
    this.publish('已停下，听你说');
  }

  /** Leaving or reconfiguring the session discards unsent speech as well as the active turn. */
  interrupt(reason = '手动打断') {
    this.setIdleConversation(0);
    this.recognizing = false;
    this.takePending();
    this.abortReply(reason);
  }

  speechStarted(allowInterruption: boolean) {
    this.recognizing = true;
    clearTimeout(this.idleTimer);
    if (allowInterruption) this.abortReply('识别到新的语音输入');
  }

  speechEnded() {
    const hadSpeech = this.recognizing;
    this.recognizing = false;
    // Silent recognition packets can repeatedly report an empty utterance.
    if (hadSpeech) this.resetIdleTimer();
    return this.dispatchPending();
  }

  skipReply() {
    this.abortReply('手动打断');
    return this.dispatchPending();
  }

  async send(text: string, quickEnabled = true, mode: 'queue' | 'interrupt' = 'interrupt', tones?: SpeechTone[], cameraAt?: number) {
    const input = text.trim();
    if (!input) return;
    if (mode === 'interrupt') {
      this.recognizing = false;
      this.abortReply('收到新一轮输入');
    }
    const at = Date.now();
    this.pending.push({ text: input, tones, at, cameraTimes: [cameraAt ?? at] });
    this.pendingQuickEnabled = quickEnabled;
    if (this.waitingForTurn) {
      this.ports.pendingInput?.(this.pending.map(item => item.text).join('\n'));
      return;
    }
    return this.dispatchPending();
  }

  private takePending(): CompanionInput | undefined {
    if (!this.pending.length) return;
    const tones: SpeechTone[] = [];
    let offset = 0;
    for (const item of this.pending) {
      for (const tone of item.tones ?? []) tones.push({ ...tone, start: tone.start + offset, end: tone.end + offset });
      offset += item.text.length + 1;
    }
    const text = this.pending.map(item => item.text).join('\n');
    const at = this.pending[0].at;
    const cameraTimes = this.pending.flatMap(item => item.cameraTimes);
    this.pending = [];
    this.ports.pendingInput?.('');
    return { text, at, cameraTimes, tones: tones.length ? tones : undefined };
  }

  private get waitingForTurn() {
    return this.recognizing || Boolean(this.controller && !this.controller.signal.aborted);
  }

  private dispatchPending() {
    if (this.waitingForTurn || !this.pending.length) return;
    return this.runTurn(this.takePending(), this.pendingQuickEnabled);
  }

  regenerate(id: number) {
    const last = this.lines.at(-1);
    if (this.waitingForTurn || this.pending.length || last?.id !== id || last.phase !== 'full' || !last.heard.trim()) return;
    return this.runTurn(undefined, false, last);
  }

  /** 最后一句用户的话还没得到正式回复（接话说完、正式回复失败的也算）。 */
  get unanswered(): CompanionLine | undefined {
    if (this.waitingForTurn || this.pending.length) return;
    const last = this.lines.at(-1);
    const line = last?.phase === 'quick' ? this.lines.at(-2) : last;
    return line?.role === 'user' ? line : undefined;
  }

  /** 失败或打断后重试同一句，不重复写入用户的话；接话已经说过的只补正式回复。 */
  retryUnanswered(quickEnabled = true) {
    const line = this.unanswered;
    if (!line) return;
    return this.runTurn({ text: line.text, at: line.at, cameraTimes: line.cameraTimes ?? [line.at], recorded: true },
      quickEnabled && this.lines.at(-1) === line);
  }

  private async runTurn(input: CompanionInput | undefined, quickEnabled: boolean, retry?: CompanionLine): Promise<void> {
    const text = input?.text;
    clearTimeout(this.idleTimer);
    this.afterFullReply = false;
    const controller = new AbortController();
    this.controller = controller;
    const proactive = retry ? retry.proactive === true : !input;
    const followsQuick = quickEnabled || (!!retry && this.lines.at(-2)?.phase === 'quick') || (!!input?.recorded && this.lines.at(-1)?.phase === 'quick');
    const cameraTimes = retry?.cameraTimes ?? input?.cameraTimes;
    this.activeProactive = proactive ? controller : undefined;
    const { signal } = controller;
    const language = this.ports.language?.();
    const trace = this.ports.debug?.start(signal, text ?? (retry ? '重新生成正式回复' : '角色主动开口'), quickEnabled,
      text === undefined ? undefined : this.ports.observeUserReply?.(quickEnabled));
    if (input && !input.recorded) {
      const line: CompanionLine = { id: ++this.serial, role: 'user', text: input.text, heard: input.text, at: input.at, cameraTimes, status: 'done' };
      this.lines.push(line); this.archive(line);
    }
    // Unheard drafts never become history in a new turn.
    const history = this.lines.filter(line => line !== retry && line.heard.trim()).map(({ audio, performance, translation, ...line }) => ({ ...line, text: line.heard }));
    this.publish(quickEnabled ? '正在接话' : '正在准备完整回复');
    let playing: Promise<void> | undefined;
    let quickFinished = false, fullReady = false, hadFailure = false;
    try {
      const quick = quickEnabled ? this.ports.quick(history, signal, language, input?.tones).catch(error => {
        signal.throwIfAborted();
        hadFailure = true;
        this.ports.error(new Error(`接话生成失败，会继续准备完整回复。${generationErrorText(error) || '请求已中断，请重试'}`, { cause: error }));
        // No invented assistant message; recall still completes for this input.
        return '';
      }) : Promise.resolve('');
      // A rejected preparation may finish before quick speech: attach its handler now.
      const spokenQuick = quick.then(raw => { const { display, voiceText } = extractVoiceTag(extractAvatarPerformance(raw).text); return display || voiceText; });
      void spokenQuick.catch(() => {});
      this.preparing = signal;
      const prepared = this.flushHistory().then(() => {
        signal.throwIfAborted();
        return this.ports.prepare(history, spokenQuick, signal, quickEnabled, retry?.dbId);
      }).finally(() => this.finishPreparation(signal));
      void prepared.catch(() => {});
      if (quickEnabled) {
        const a = await quick;
        signal.throwIfAborted();
        playing = this.deliver(a, 'quick', signal, language).then(failed => {
          hadFailure ||= failed;
          quickFinished = true;
          if (!fullReady) trace?.begin('wait_full');
        });
        void playing.catch(() => {});
      }
      // Generation starts as soon as recall + a are ready, regardless of audio duration.
      const continuation = prepared.then(payload => {
        signal.throwIfAborted();
        this.publish(quickEnabled ? '接话中 · 正在继续想' : '正在生成完整回复');
        return this.ports.full(payload, signal, followsQuick, language, proactive, input?.tones, cameraTimes);
      }).then(result => {
        signal.throwIfAborted(); fullReady = true; trace?.end('wait_full');
        if (quickEnabled && !quickFinished) trace?.begin('wait_audio');
        return result;
      });
      void continuation.catch(() => {});
      if (playing) {
        await playing;
        signal.throwIfAborted();
        this.publish('正在继续想');
      }
      const full = await continuation;
      signal.throwIfAborted();
      trace?.end('wait_full'); trace?.end('wait_audio');
      hadFailure = (await this.deliver(full, 'full', signal, language, retry, cameraTimes, proactive)) || hadFailure;
      signal.throwIfAborted();
      this.publish('在你身边');
      trace?.finish(hadFailure ? 'error' : 'done');
    } catch (error) {
      if (!signal.aborted) {
        trace?.finish('error');
        this.abortReply('本轮续答失败');
        this.ports.error(new Error(`回复失败：${generationErrorText(error) || '请求已中断，请重试'}`, { cause: error }));
      }
    } finally {
      if (this.controller === controller) {
        this.controller = undefined;
        this.activeProactive = undefined;
        void this.dispatchPending();
        this.resetIdleTimer();
      }
    }
  }

  private async deliver(raw: string, phase: 'quick' | 'full', signal: AbortSignal, language?: string, retry?: CompanionLine, cameraTimes?: number[], proactive?: boolean) {
    const { text: clean, direction } = extractAvatarPerformance(raw);
    const { display, voiceText, emotion } = extractVoiceTag(clean);
    const text = display || voiceText;
    const translation = language && voiceText ? voiceText : undefined;
    if (!text.trim()) return false;
    signal.throwIfAborted();
    const line: CompanionLine = { id: retry?.id ?? ++this.serial, dbId: retry?.dbId, role: 'assistant', text, heard: '', at: retry?.at ?? Date.now(), phase, performance: direction, translation, language, status: 'speaking', cameraTimes, proactive };
    if (retry) {
      this.replacement = { old: retry, next: line };
      this.lines[this.lines.indexOf(retry)] = line;
    } else this.lines.push(line);
    this.publish(phase === 'quick' ? '正在接话' : '正在和你说');
    const trace = this.ports.debug?.get(signal);
    trace?.begin(`${phase}_tts`);
    try {
      await this.ports.play(translation || text, signal, heard => {
        line.heard = heard;
        if (!signal.aborted) this.publish(phase === 'quick' ? '接话中 · 同时准备后续' : '正在和你说');
      }, mode => {
        trace?.deliveryStart(phase, mode);
        if (mode === 'audio' && !signal.aborted) this.ports.subtitlePosition?.(line.id, 0);
      }, {
        language: translation ? language : undefined, emotion,
        position: offset => { if (!signal.aborted) this.ports.subtitlePosition?.(line.id, offset); },
        record: blob => { if (blob.size) line.audio = [...(line.audio || []), blob]; },
      });
    } catch (error) {
      signal.throwIfAborted();
      this.replacement = undefined;
      // The full text is already visible in the caption/history. Record it as
      // displayed, explicitly mark voice failure, and keep the other LLM work alive.
      line.voiceFailed = true; line.heard = text; line.status = 'done';
      this.archiveDelivered(line, signal);
      trace?.deliveryFailed(phase);
      this.publish('语音失败，正文已展示');
      this.ports.error(new Error(`${phase === 'quick' ? '接话' : '回复'}语音失败：${error instanceof Error ? error.message : '播放失败'}。正文已保留${phase === 'quick' ? '，会继续准备完整回复' : ''}。`));
      return true;
    }
    signal.throwIfAborted();
    this.replacement = undefined;
    line.heard = text;
    line.status = 'done';
    if (phase === 'full') this.afterFullReply = true;
    this.archiveDelivered(line, signal);
    trace?.deliveryEnd(phase);
    this.publish(phase === 'quick' ? 'a 已结束 · 继续准备 a′' : '在你身边');
    return false;
  }

  private archiveDelivered(line: CompanionLine, signal: AbortSignal) {
    // This turn already injects a into a′. Until its context snapshot is built,
    // keep a out of the shared history so it cannot occupy a second slot.
    if (line.phase === 'quick' && this.preparing === signal) this.heldQuick = line;
    else { this.archive(line); this.flushInBackground(); }
  }
}
