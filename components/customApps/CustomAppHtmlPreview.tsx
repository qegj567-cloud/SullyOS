// 写入确认框里 HTML 卡片的预览。设计见 docs/custom-apps.md「写入」的「内容的处理」。
// 不联网：隔离框不给任何权限，内容策略只放行 data:。登记的图片也不加载，用户还没点允许，请求就不该发出去；
// 那些地址由确认框在预览下面逐条列出，预览里换成浅色方块，不显示成破图。卡片文档和聊天里同一套拼法，看到的版式一致。
import React, { useMemo } from 'react';
import { buildHtmlCardDocument, withPreviewImagePlaceholders } from '../../utils/htmlCardDocument';

const CustomAppHtmlPreview: React.FC<{ html: string }> = ({ html }) => {
  const doc = useMemo(() => buildHtmlCardDocument(withPreviewImagePlaceholders(html), []), [html]);
  return (
    <iframe
      title="卡片预览"
      srcDoc={doc}
      sandbox=""
      referrerPolicy="no-referrer"
      className="block h-48 w-full rounded-xl border-0 bg-slate-50"
    />
  );
};

export default CustomAppHtmlPreview;
