import { useMemo, useRef, useState } from 'react';
import type { AuthoredLive2DMotion } from '../../types';
import { trackEvent } from '../../utils/analytics';
import type { Live2DAction } from '../../utils/live2dModelStore';
import { editMotionTuning, readMotionTuning, sampleMotionTuning, writeMotionTuning,
  type MotionTuningEdit, type MotionTuningTimeline } from '../../utils/live2dMotionTuning';
import type { Live2DActionTrigger, Live2DParameterInfo } from './Live2DAvatarCanvas';

export function useLive2DMotionTuning(
  action: Live2DAction | undefined, parameters: Live2DParameterInfo[],
  setPreview: (trigger: Live2DActionTrigger | null) => void, commit: (motion: AuthoredLive2DMotion) => void,
) {
  const [timeline, setTimeline] = useState<MotionTuningTimeline | null>(null);
  const original = useRef<MotionTuningTimeline | null>(null);
  const [time, setTime] = useState(0);
  const [audition, setAudition] = useState<Live2DAction>();
  const [error, setError] = useState('');
  const playTicket = useRef(0);
  const dirty = useMemo(() => {
    const base = original.current;
    return Boolean(timeline && base && timeline !== base && (timeline.duration !== base.duration ||
      timeline.tracks.some((track, i) => {
        const before = base.tracks[i].keys;
        return track.keys.length !== before.length || track.keys.some((key, j) => key.time !== before[j].time || key.value !== before[j].value);
      })));
  }, [timeline]);
  const pose = useMemo(() => timeline && !audition ? sampleMotionTuning(timeline, time) : [], [timeline, time, audition]);

  function stop() {
    playTicket.current++;
    setPreview(null);
    setAudition(undefined);
  }
  function open() {
    if (!action?.authoredMotion) return;
    try {
      const next = readMotionTuning(action.authoredMotion, parameters);
      stop(); setTime(0); setError('');
      original.current = next;
      setTimeline(next);
      trackEvent('打开 Live2D 动作微调');
    } catch (err) {
      setError(err instanceof Error ? err.message : '这个动作暂时无法微调。');
      trackEvent('无法打开 Live2D 动作微调');
    }
  }
  function close() {
    stop(); setTimeline(null); setError('');
    original.current = null;
  }
  function seek(seconds: number) {
    if (!timeline || !Number.isFinite(seconds)) return;
    stop(); setTime(Math.min(timeline.duration, Math.max(0, seconds))); setError('');
  }
  function edit(command: MotionTuningEdit) {
    if (!timeline) return false;
    try {
      const next = editMotionTuning(timeline, command);
      stop(); setTimeline(next); setError('');
      if (next.duration !== timeline.duration) setTime(t => t / timeline.duration * next.duration);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : '这个数值无法应用。');
      return false;
    }
  }
  function togglePlay() {
    if (!timeline || !action) return;
    if (audition) { stop(); return; }
    try {
      const motion = writeMotionTuning(timeline);
      const ticket = ++playTicket.current;
      setError(''); setAudition({ ...action, authoredMotion: motion });
      setPreview({ id: action.id, nonce: ticket, onFinish: () => { if (playTicket.current === ticket) stop(); } });
    } catch (err) {
      setError(err instanceof Error ? err.message : '这个动作暂时无法试播。');
    }
  }
  function apply() {
    if (!timeline || !dirty) return;
    try {
      const motion = writeMotionTuning(timeline);
      close(); commit(motion);
      trackEvent('应用 Live2D 动作微调');
    } catch (err) {
      setError(err instanceof Error ? err.message : '动作暂时无法应用。');
    }
  }
  function playbackError(message: string) {
    stop(); setError(message);
  }
  return { timeline, time, audition, pose, error, dirty, open, close, seek, edit, togglePlay, apply, playbackError };
}
