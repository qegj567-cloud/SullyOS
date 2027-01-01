import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PaperPlaneTilt, X } from '@phosphor-icons/react';
import type { SpeechTone } from '../../utils/companion/doubaoProtocol';
import type { APIConfig } from '../../types';
import { resolveSttProvider, startStt, type SttCallbacks, type SttSession } from '../../utils/speechToText';
import { countVoiceInput } from '../../utils/chatVoiceUsage';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import './chatVoiceInput.css';

function RecordingIcon() {
    return <svg className="sully-chat-dialog-icon" xmlns="http://www.w3.org/2000/svg" width={32} height={32} fill="currentColor" viewBox="0 0 256 256" aria-hidden>
        <path d="M128 24a48 48 0 0 0-48 48v40a48 48 0 0 0 96 0V72a48 48 0 0 0-48-48Z
            M128 40a32 32 0 0 1 32 32v40a32 32 0 0 1-64 0V72a32 32 0 0 1 32-32Z
            M44 108a8 8 0 0 1 16 0v4a68 68 0 0 0 136 0v-4a8 8 0 0 1 16 0v4a84 84 0 0 1-76 83.62V216h28a8 8 0 0 1 0 16H92a8 8 0 0 1 0-16h28v-20.38A84 84 0 0 1 44 112Z" />
    </svg>;
}

interface Take {
    tones?: SpeechTone[];
    session?: SttSession;
    released?: boolean;
    recording?: Blob;
    transcript?: string;
    sending?: boolean;
}

interface VoiceDialogProps {
    listen?: (callbacks: SttCallbacks) => Promise<SttSession>;
    onSend(text: string, recording?: Blob, tones?: SpeechTone[]): Promise<void>;
    onClose(): void;
}

export default function ChatVoiceInput({ config, ...actions }: Omit<VoiceDialogProps, 'listen'> & { config: APIConfig }) {
    const listen = resolveSttProvider(config)
        ? (callbacks: SttCallbacks) => startStt('zh-CN', callbacks, config)
        : undefined;
    return <ChatVoiceDialog {...actions} listen={listen} />;
}

function ChatVoiceDialog({ listen, onSend, onClose }: VoiceDialogProps) {
    const [label, setLabel] = useState('按住说话');
    const [draft, setDraft] = useState('');
    const [error, setError] = useState('');
    const take = useRef<Take | null>(null);
    const down = useRef<number | 'keyboard' | null>(null);
    const mode = listen ? '录音' : '文字';
    const dialogRef = useRef<HTMLDialogElement>(null);
    useLocalBackHandler(() => { onClose(); return true; }, 40);
    useEffect(() => {
        countVoiceInput(mode, '打开');
    }, [mode]);
    useEffect(() => {
        const dialog = dialogRef.current!;
        const opener = document.activeElement;
        if (dialog.showModal) dialog.showModal();
        else dialog.setAttribute('open', '');
        return () => {
            dialog.close?.();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
        };
    }, []);
    const cancel = () => {
        const current = take.current;
        take.current = null;
        down.current = null;
        if (current && !current.sending) countVoiceInput(mode, '取消');
        current?.session?.cancel?.();
    };
    useEffect(() => {
        const leave = () => { if (document.hidden) { cancel(); setLabel('按住说话'); } };
        document.addEventListener('visibilitychange', leave);
        return () => { document.removeEventListener('visibilitychange', leave); cancel(); };
    }, []);
    const send = async (current: Take, text: string) => {
        current.sending = true; setLabel('正在发送…');
        try {
            if (current.tones?.length) await onSend(text, current.recording, current.tones);
            else await onSend(text, current.recording);
            countVoiceInput(mode, '发出');
            if (take.current === current) setDraft('');
        } catch {
            countVoiceInput(mode, '保存失败');
            if (take.current === current) setError('语音条未能保存，请重试。');
        } finally {
            if (take.current === current) { take.current = null; setLabel('按住说话'); }
        }
    };
    const begin = async (pointer: number | 'keyboard') => {
        if (!listen || take.current || down.current !== null) return;
        down.current = pointer;
        const current: Take = {};
        take.current = current;
        countVoiceInput(mode, '尝试');
        setError(''); setLabel('正在打开麦克风…');
        let capturing = false;
        const fail = (message: string, reason: '无文本' | '转写失败' | '收音失败' = capturing ? '转写失败' : '收音失败') => {
            if (take.current !== current) return;
            take.current = null; down.current = null;
            setError(message); setLabel('按住说话'); countVoiceInput(mode, reason);
        };
        try {
            const session = await listen({
                ended: () => take.current !== current ? 'cancelled' : current.released ? 'finished' : undefined,
                onListening() { capturing = true; if (take.current === current && !current.released) setLabel('松开发送'); },
                onTranscribing(active) { if (active && take.current === current) setLabel('正在转文字…'); },
                onRecording(blob) { current.recording = blob; },
                onFinal(text, tones) {
                    if (take.current !== current || !current.recording || current.sending) return;
                    current.transcript = text;
                    current.tones = tones;
                    if (current.released) void send(current, text);
                    else setLabel('录音已结束，松开发送');
                },
                onError: fail,
                onEnd() { if (take.current === current && !current.transcript && !current.sending) fail('未识别到语音，请重试。', '无文本'); },
            });
            current.session = session;
            if (take.current !== current) session.cancel?.();
            else if (current.released) session.stop();
        } catch (cause) { fail(cause instanceof Error ? cause.message : '麦克风未能启动'); }
    };
    const release = (pointer: number | 'keyboard') => {
        if (down.current !== pointer) return;
        down.current = null;
        const current = take.current;
        if (current && !current.released && !current.sending) {
            current.released = true;
            if (current.transcript) void send(current, current.transcript);
            else { setLabel('正在转文字…'); current.session?.stop(); }
        }
    };
    const discard = (pointer: number | 'keyboard') => {
        if (down.current === pointer) { cancel(); setLabel('按住说话'); }
    };
    return createPortal(<dialog ref={dialogRef} data-chat-dialog="voice-input" className="chat-voice-dialog sully-chat-dialog" aria-modal="true" aria-labelledby="chat-voice-title"
        onCancel={e => { e.preventDefault(); onClose(); }}
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
        <section className="chat-voice-card">
        <header className="chat-voice-header sully-chat-dialog-header">
            <h2 id="chat-voice-title" className="sully-chat-dialog-title">发送语音条</h2>
            <button type="button" aria-label="关闭语音输入" className="chat-voice-dismiss sully-chat-dialog-close" onClick={onClose}><X size={19}/></button>
        </header>
        {listen ? <div className="chat-voice-recorder"><button type="button" aria-label="按住说话，松开发送"
            className="chat-voice-hold sully-chat-dialog-primary" data-live={label === '松开发送'}
            onPointerDown={e => {
                if (e.button !== 0 || down.current !== null || take.current) return;
                e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); void begin(e.pointerId);
            }}
            onPointerUp={e => release(e.pointerId)} onPointerCancel={e => discard(e.pointerId)}
            onLostPointerCapture={e => discard(e.pointerId)} onContextMenu={e => e.preventDefault()}
            onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) void begin('keyboard'); } }}
            onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release('keyboard'); } }}
            onBlur={() => discard('keyboard')}>
            <RecordingIcon />
        </button><span role="status" className="sully-chat-dialog-note">{label}</span></div> : <>
            <p className="chat-voice-note sully-chat-dialog-desc">尚未配置语音识别，可以用文字发语音条。</p>
            <form className="chat-voice-form" onSubmit={event => {
                event.preventDefault();
                if (!draft.trim() || take.current) return;
                countVoiceInput(mode, '尝试');
                const current: Take = {};
                take.current = current; setError(''); void send(current, draft.trim());
            }}>
                <textarea className="sully-chat-dialog-input" aria-label="语音条文字" placeholder="想说点什么？" rows={3} value={draft} onChange={e => setDraft(e.target.value)} />
                <div className="chat-voice-footer sully-chat-dialog-footer"><button type="submit" className="sully-chat-dialog-primary" disabled={!draft.trim() || label === '正在发送…'}>
                    <span>{label === '正在发送…' ? '发送中' : '发送'}</span><PaperPlaneTilt size={16} aria-hidden />
                </button></div>
            </form>
        </>}
        {error && <p role="alert" className="chat-voice-error sully-chat-dialog-note">{error}</p>}
        </section>
    </dialog>, document.body);
}
