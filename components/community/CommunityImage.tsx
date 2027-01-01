// 社区里的头像和附件图片。地址里带着凭证，不能写进 <img src>：取成 blob 再显示，最后一处用完就释放。
import React, { useEffect, useRef, useState } from 'react';
import { ImageBroken } from '@phosphor-icons/react';
import { fetchFeedbackImage } from '../../utils/community/forum';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';

interface Shared { users: number; controller: AbortController; url: Promise<string> }
/** 同一个人的头像在一页里出现很多次，共用一份。 */
const shared = new Map<string, Shared>();

function acquire(credential: string, path: string): Shared {
  const key = `${credential}/${path}`;
  let item = shared.get(key);
  if (!item) {
    const controller = new AbortController();
    const url = fetchFeedbackImage(credential, path, { signal: controller.signal, quiet: true }).then((blob) => URL.createObjectURL(blob));
    item = { users: 0, controller, url };
    shared.set(key, item);
    // 没取到的不留着，下次重新取
    url.catch(() => { if (shared.get(key) === item) shared.delete(key); });
  }
  item.users += 1;
  return item;
}

function release(credential: string, path: string, item: Shared) {
  item.users -= 1;
  if (item.users > 0) return;
  const key = `${credential}/${path}`;
  if (shared.get(key) === item) shared.delete(key);
  item.controller.abort();
  item.url.then((url) => URL.revokeObjectURL(url), () => {}); // 没取到就没有要释放的，原因已记日志
}

/** 滚到附近才去取，省流量。没有 IntersectionObserver 的环境直接取。 */
function useNearby(ref: React.RefObject<HTMLElement>): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { rootMargin: '300px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near]); // eslint-disable-line react-hooks/exhaustive-deps
  return near;
}

function useCommunityImage(credential: string, path: string | null, near: boolean) {
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState({});
    if (!path || !near) return;
    let alive = true;
    const item = acquire(credential, path);
    item.url.then((url) => { if (alive) setState({ url }); }, () => { if (alive) setState({ failed: true }); });
    return () => { alive = false; release(credential, path, item); };
  }, [credential, path, near, attempt]);
  const retry = () => setAttempt((value) => value + 1);
  useOnlineRetry(!!state.failed, retry);
  return { ...state, retry };
}

/** 取不到就显示名字的首字。 */
export const CommunityAvatar: React.FC<{ credential: string; path: string | null; name: string }> = ({ credential, path, name }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const { url } = useCommunityImage(credential, path, useNearby(ref));
  return (
    <span ref={ref} aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-sm font-bold text-slate-600">
      {url ? <img src={url} alt="" draggable={false} className="h-full w-full object-cover" /> : Array.from(name)[0]}
    </span>
  );
};

/** 附件缩略图，按原图比例占位，取到之前版面不跳。 */
export const CommunityPhoto: React.FC<{ credential: string; path: string; label: string; width: number; height: number; onOpen: (url: string) => void; onUrl: (url: string | undefined) => void }> = ({ credential, path, label, width, height, onOpen, onUrl }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const { url, failed, retry } = useCommunityImage(credential, path, useNearby(ref));
  const report = useRef(onUrl);
  report.current = onUrl;
  useEffect(() => { report.current(url); return () => report.current(undefined); }, [url]);
  const ratio = width > 0 && height > 0 ? Math.min(Math.max(width / height, 0.45), 2.4) : 1;
  return (
    <button ref={ref} type="button" aria-label={failed ? `${label}加载失败，重新加载` : `查看${label}`} onClick={() => { if (url) onOpen(url); else if (failed) retry(); }}
      className="grid h-40 max-w-full place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 short:h-32" style={{ aspectRatio: ratio }}>
      {url ? <img src={url} alt="" draggable={false} className="h-full w-full object-cover" /> : failed ? <span className="flex flex-col items-center gap-1"><ImageBroken size={20} />加载失败</span> : <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-slate-400" />}
    </button>
  );
};
