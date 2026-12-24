// 自定义 App 的宣传图：横排一行，点开全屏看。图片来自审核后端，不可信，只进 <img src>；加载失败的不显示。
import React, { useState } from 'react';
import { customAppCatalogScreenshotUrl } from '../../utils/customApps/catalog';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import { useImageViewer } from '../os/ImageViewer';
import OverflowRow from '../os/OverflowRow';

const CustomAppScreenshots: React.FC<{ appName: string; screenshots: readonly string[] }> = ({ appName, screenshots }) => {
  const { show, viewer } = useImageViewer();
  const [failed, setFailed] = useState<readonly string[]>([]);
  useOnlineRetry(failed.length > 0, () => setFailed([]));
  const [loaded, setLoaded] = useState<readonly string[]>([]);
  // 看图时的序号按显示出来的这几张算，和点的那一张对得上
  const shown = screenshots.filter((sha256) => !failed.includes(sha256));
  const open = (index: number) => show(shown.map((sha256, i) => ({ sources: [customAppCatalogScreenshotUrl(sha256)], name: `${appName} 宣传图 ${i + 1}`, noReferrer: true })), index);

  return (
    <>
      {/* 停靠位置离边 48px：OverflowRow 两头的渐隐有这么宽，停在中间某张时不能盖住它 */}
      {shown.length > 0 && (
        <OverflowRow wrapperClassName="-mx-4" className="no-scrollbar flex items-start gap-2 overflow-x-auto snap-x snap-mandatory scroll-px-12 px-4">
          {shown.map((sha256, index) => (
            <button key={sha256} type="button" onClick={() => open(index)} aria-label={`查看第 ${index + 1} 张宣传图`} className="flex min-h-16 min-w-16 shrink-0 snap-start items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
              {/* 高和宽都只给上限：竖图占满高度，横图按屏宽缩小，两种都完整显示。最多几张，不懒加载：没露出来的那张失败了也要及时从序号里去掉 */}
              <img src={customAppCatalogScreenshotUrl(sha256)} alt="" referrerPolicy="no-referrer"
                onLoad={() => setLoaded((list) => [...list, sha256])} onError={() => setFailed((list) => [...list, sha256])}
                className={`block ${loaded.includes(sha256) ? 'h-auto max-h-64 w-auto max-w-[min(calc(100vw-6rem),28rem)]' : 'h-64 w-32 opacity-0'}`} />
            </button>
          ))}
        </OverflowRow>
      )}
      {viewer}
    </>
  );
};

export default CustomAppScreenshots;
