/**
 * 本地音乐：从系统文件选择器导入的音频，存取见 utils/localMusic.ts。
 * iOS 安装包里音乐 App 只有这一页（没有网易云音源，见 docs/ios-package.md）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useMusic, Song } from '../../context/MusicContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { trackEvent } from '../../utils/analytics';
import { C, Sparkle, MizuHeader, BokehBg, MiniPlayer } from './MusicUI';
import { AUDIO_FILE_ACCEPT, LocalTrack, deleteLocalTrack, importLocalTracks, listLocalTracks, localTrackToSong } from '../../utils/localMusic';

interface Props {
  onBack: () => void;
  onOpenPlayer: () => void;
}

const LocalLibraryPage: React.FC<Props> = ({ onBack, onOpenPlayer }) => {
  const { addToast, characters, userProfile } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
  const {
    current, playing, playSong, togglePlay, nextSong, prevSong,
    listeningTogetherWith, removeListeningPartner, forgetLocalFile,
  } = useMusic();
  const [tracks, setTracks] = useState<LocalTrack[] | null>(null);
  const [importing, setImporting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // addToast 每次渲染都是新的，收进 ref，免得 reload 跟着反复触发
  const toastRef = useRef(addToast);
  toastRef.current = addToast;

  const reload = useCallback(async () => {
    try {
      setTracks(await listLocalTracks());
    } catch {
      setTracks(prev => prev ?? []);
      toastRef.current('读取本地音乐失败', 'error');
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const songs = useMemo(() => (tracks ?? []).map(localTrackToSong), [tracks]);

  const companions = useMemo(() => listeningTogetherWith
    .map(id => characters.find(c => c.id === id))
    .filter((c): c is typeof characters[number] => !!c)
    .map(c => ({ id: c.id, name: c.name, avatar: c.avatar })),
  [listeningTogetherWith, characters]);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // 清空后同一个文件还能再选一次
    if (!files.length) return;
    setImporting(true);
    try {
      const { imported: added, failed } = await importLocalTracks(files);
      const summary = added.length ? `已导入 ${added.length} 首` : failed.length ? '' : '未找到可导入的音频';
      const skipped = failed.length ? `${failed.slice(0, 3).map(item => `「${item.name}」`).join('')}${failed.length > 3 ? `等 ${failed.length} 个文件` : ''}未导入：${failed[0].reason}` : '';
      toastRef.current([summary, skipped].filter(Boolean).join('；'), failed.length ? 'error' : added.length ? 'success' : 'info');
      if (!added.length && failed.length) trackEvent('导入本地音乐', { result: 'failed', reason: 'other' });
      else trackEvent('导入本地音乐', { result: added.length ? 'success' : 'empty' });
    } catch (err) {
      const quota = (err as { name?: string })?.name === 'QuotaExceededError';
      toastRef.current(quota ? '存储空间不足，其余文件未导入' : '导入失败', 'error');
      // 原因只报写死的两档，报错原文和文件名不进统计（docs/analytics.md 规矩第 4 条）
      trackEvent('导入本地音乐', { result: 'failed', reason: quota ? 'quota' : 'other' });
    } finally {
      setImporting(false);
      await reload();
    }
  };

  const remove = async (song: Song) => {
    const confirmed = await requestConfirm({
      title: '删除此歌曲？',
      message: `《${song.name}》的文件会从本机删除。`,
      confirmText: '删除',
      variant: 'danger',
    });
    if (!confirmed || song.localFileId == null) return;
    try {
      await deleteLocalTrack(song.localFileId);
      forgetLocalFile(song.localFileId);
      trackEvent('删除一首本地音乐');
    } catch {
      toastRef.current('删除失败', 'error');
    }
    await reload();
  };

  const pickButton = (
    <button
      onClick={() => inputRef.current?.click()}
      disabled={importing}
      className="relative before:absolute before:-inset-1.5 before:content-[''] p-1.5 rounded-full transition-all disabled:opacity-40"
      style={{ color: C.primary }}
      title="导入"
    >
      <Plus size={16} weight="bold" />
    </button>
  );

  return (
    <div className="sully-side-inset flex flex-col h-full relative"
      style={{ background: `linear-gradient(180deg, #ffffff 0%, ${C.bg} 50%, ${C.bgDeep} 100%)` }}>
      <BokehBg />
      <MizuHeader title="本地音乐" onBack={onBack} right={pickButton} />
      <input ref={inputRef} type="file" accept={AUDIO_FILE_ACCEPT} multiple hidden onChange={onPick} />

      <div className="relative z-10 flex-1 overflow-y-auto pb-24 px-3 pt-3 shizuku-scrollbar">
        {tracks?.length === 0 && (
          <div className="text-center mt-16 space-y-4">
            <Sparkle size={24} className="mx-auto" color={C.glow} delay={0} />
            <div className="space-y-1.5">
              <div className="text-sm" style={{ color: C.text }}>暂无导入的音乐</div>
              <div className="text-xs leading-relaxed" style={{ color: C.muted }}>
                文件仅保存在此设备上，不包含在备份中
              </div>
            </div>
            <button
              onClick={() => inputRef.current?.click()}
              disabled={importing}
              className="px-5 py-2 rounded-full text-xs text-white tracking-wider disabled:opacity-60"
              style={{ background: `linear-gradient(135deg, ${C.primary}, ${C.accent})`, boxShadow: `0 3px 18px ${C.glow}30` }}
            >
              {importing ? '导入中…' : '导入音频'}
            </button>
          </div>
        )}
        {songs.map((s, idx) => {
          const active = current?.id === s.id;
          return (
            <div key={s.id} className="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-white/30 transition-colors">
              <button
                onClick={() => {
                  playSong(s, { replaceQueue: songs, startIdx: idx });
                  trackEvent('播放「我的」页列表里的一首歌', { source: 'imported' });
                }}
                className="flex-1 flex items-center gap-2.5 min-w-0 text-left"
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: active ? `linear-gradient(135deg, ${C.primary}, ${C.accent})` : `${C.faint}25` }}>
                  {active && playing ? (
                    <span className="flex gap-0.5">
                      <span className="w-0.5 h-2 bg-white rounded-full" style={{ animation: 'shizuku-twinkle 0.6s ease-in-out infinite' }} />
                      <span className="w-0.5 h-3 bg-white rounded-full" style={{ animation: 'shizuku-twinkle 0.8s ease-in-out 0.15s infinite' }} />
                      <span className="w-0.5 h-2 bg-white rounded-full" style={{ animation: 'shizuku-twinkle 0.7s ease-in-out 0.3s infinite' }} />
                    </span>
                  ) : (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill={active ? 'white' : C.muted}>
                      <path d="M8 5v14l11-7L8 5z" />
                    </svg>
                  )}
                </div>
                <span className="flex-1 text-[13px] truncate" style={{ color: active ? C.primary : C.text, fontWeight: active ? 600 : 400 }}>
                  {s.name}
                </span>
              </button>
              <button
                onClick={() => void remove(s)}
                className="relative before:absolute before:-left-2 before:-right-3 before:-inset-y-3 before:content-[''] text-xs px-1.5 py-0.5 rounded shrink-0 transition-colors"
                style={{ color: C.muted }}
                title="删除"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {current && (
        <MiniPlayer
          name={current.name}
          artists={current.artists}
          albumPic={current.albumPic}
          playing={playing}
          onTap={onOpenPlayer}
          onPrev={prevSong}
          onToggle={togglePlay}
          onNext={nextSong}
          userAvatar={userProfile?.avatar}
          userName={userProfile?.name}
          companions={companions}
          onKickCompanion={removeListeningPartner}
        />
      )}
      {confirmDialog}
    </div>
  );
};

export default LocalLibraryPage;
