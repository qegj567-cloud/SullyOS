import React from 'react';
import { useGeneration } from '../../hooks/useGeneration';
import GenerationStatus from '../os/GenerationStatus';

export const voiceTranslationKey = (messageId: number) => 'chat:voice-translation:' + messageId;

/** 转语音前把台词译成所选语种的那一步：等待、停止和失败原因显示在这条消息下面。 */
export default function VoiceTranslationStatus({ messageId, onRetry }: { messageId: number; onRetry?: () => void }) {
    const generation = useGeneration(voiceTranslationKey(messageId));
    if (!generation.running && !generation.failure) return null;
    return <div className="mt-1 w-full" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
        <GenerationStatus generation={generation} onRetry={onRetry} layout="inline" className="sully-chat-generation" />
    </div>;
}
