import { useCallback, useRef, useState } from 'react';
import { beautyRequest } from '../utils/beautyShareClient';
import type { BeautyKind, BeautyShare } from '../utils/beautyShareContract';

export function useBeautyUpdateHints() {
  // A visit to the wardrobe shares one lookup per code across tiles, previews and category changes.
  const requests = useRef(new Map<string, Promise<BeautyShare>>());
  const [revisions, setRevisions] = useState<ReadonlyMap<string, string>>(() => new Map());

  const check = useCallback((code: string, kind: BeautyKind, refresh = false): Promise<BeautyShare> => {
    if (!/^S-[A-F0-9]{12}$/.test(code)) return Promise.reject(Error('无效的美化码'));
    const key = kind + '/' + code;
    const cached = requests.current.get(key);
    if (cached && !refresh) return cached;

    const request: Promise<BeautyShare> = beautyRequest<BeautyShare>(`/shares/${code}`).then(share => {
      if (share.code !== code || share.kind !== kind || !share.revision) throw Error('更新来源不匹配');
      if (requests.current.get(key) === request) {
        setRevisions(previous => new Map(previous).set(key, share.revision));
      }
      return share;
    }).catch(error => {
      if (requests.current.get(key) === request) {
        requests.current.delete(key);
        setRevisions(previous => {
          if (!previous.has(key)) return previous;
          const next = new Map(previous);
          next.delete(key);
          return next;
        });
      }
      throw error;
    });
    requests.current.set(key, request);
    return request;
  }, []);

  return { revisions, check };
}

export type BeautyUpdateHints = ReturnType<typeof useBeautyUpdateHints>;
