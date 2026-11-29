import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { companionSubtitles, type CompanionSubtitleClock } from '../../utils/companion/subtitles';
import type { CompanionLine } from '../../utils/companion/session';

interface Props {
  line: CompanionLine;
  original: string;
  translation?: string;
  clock: CompanionSubtitleClock;
  visible: boolean;
  repeatSample?: boolean;
}

export function CompanionSubtitles({ line, original, translation, clock, visible, repeatSample }: Props) {
  const pages = useMemo(() => companionSubtitles(original, translation), [original, translation]);
  const audiblePage = useSyncExternalStore(clock.subscribe, () => clock.page(line.id, pages));
  const [readingPage, setReadingPage] = useState(0);
  const [finished, setFinished] = useState(false);
  const audio = audiblePage >= 0 && !line.voiceFailed;
  const index = audio ? audiblePage : readingPage;
  const page = pages[index];
  useEffect(() => {
    if (!visible || !page || line.status !== 'done' || finished) return;
    // Without audio, leave enough time to read each language. This timer never reports playback.
    const readingUnits = (text = '') => Array.from(text).reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 0.42 : 1), 0);
    const duration = audio ? 1600 : Math.max(2000, 800 + 190 * Math.max(readingUnits(page.text), readingUnits(page.translation)));
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(() => {
        if (!audio && index + 1 < pages.length) setReadingPage(index + 1);
        else if (repeatSample && !audio && pages.length > 1) setReadingPage(0);
        else setFinished(true);
      }, duration);
    };
    schedule(); document.addEventListener('visibilitychange', schedule);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', schedule); };
  }, [visible, page, line.status, audio, finished, index, pages.length, repeatSample]);

  if (!visible || finished || !page || line.status === 'interrupted' || (line.status === 'speaking' && !audio)) return null;
  return <section className="companion-caption" aria-label="当前台词" data-role={line.role}>
    <p>{page.text}</p>
    {page.translation && <p className="companion-subtitle" lang={line.language}>{page.translation}</p>}
  </section>;
}
