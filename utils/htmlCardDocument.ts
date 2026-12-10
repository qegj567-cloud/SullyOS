// 私聊 HTML 卡片放进隔离框的整页文档（components/chat/HtmlCard.tsx），以及自定义 App 写进来的卡片额外加的内容策略。
// 设计见 docs/custom-apps.md「写入」的「内容的处理」。

/**
 * 卡片文档。cspImageUrls 不传时和一直以来的一字不差（模型生成的卡片、咖啡厅值班卡都走这条）；
 * 传了就在 <head> 最前面放一条内容策略，只放行内嵌样式、data: 图片和字体，外加这几个图片地址。
 * body>* 清掉最外层的阴影和滤镜：模型常给卡片外层加阴影，隔离框比卡片宽不了多少，阴影会被裁成一圈假边框。
 */
export function buildHtmlCardDocument(html: string, cspImageUrls?: readonly string[]): string {
  const csp = cspImageUrls ? `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(htmlCardCsp(cspImageUrls))}">` : '';
  return `<!DOCTYPE html><html><head>${csp}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;background:transparent;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#334155;}body{display:flex;justify-content:center;padding:0;}*{box-sizing:border-box;}img{max-width:100%;}body>*{box-shadow:none!important;filter:none!important;}</style></head><body>${html}</body></html>`;
}

/**
 * 自定义 App 卡片的内容策略。消毒（utils/customApps/writeHtml.ts）漏掉的由浏览器在这里拦：除了这几个图片地址，什么都不加载。
 * 地址先过一遍 URL 解析：只收 https、主机里不能有 *；查询串和片段 CSP 本来就不比对，只拼「来源 + 路径」。
 * 路径里的 ; 和 , 按 CSP 的要求转义，否则一条登记地址就能在策略里拼出新的指令。
 */
export function htmlCardCsp(imageUrls: readonly string[]): string {
  const sources = imageUrls.flatMap((raw) => {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.hostname.includes('*')) return [];
      return [url.origin + url.pathname.replace(/;/g, '%3B').replace(/,/g, '%2C')];
    } catch {
      return [];
    }
  });
  return ["default-src 'none'", "style-src 'unsafe-inline'", ['img-src data:', ...sources].join(' '), 'font-src data:', "form-action 'none'", "base-uri 'none'"].join('; ');
}

/**
 * 消息该不该加内容策略、放行哪几个图片地址。只有自定义 App 写进来的卡片加：模型生成的和内置功能的卡片
 * 一直允许外链图片，加了会让已有的卡片显示不出图；App 的卡片在宿主消毒时就只留了登记过的地址，加上不影响正常显示。
 */
export function customAppCardImageUrls(metadata: unknown): string[] | undefined {
  const meta = metadata as { source?: unknown; htmlImageUrls?: unknown } | undefined;
  if (meta?.source !== 'custom_app') return undefined;
  return Array.isArray(meta.htmlImageUrls) ? meta.htmlImageUrls.filter((url): url is string => typeof url === 'string') : [];
}

/** 预览里顶替外部图片的浅色方块。宿主自己的内容，不是 App 给的，所以可以用 SVG。 */
const PREVIEW_IMAGE_PLACEHOLDER = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" rx="8" fill="#e2e8f0"/></svg>')}`;

/**
 * 写入确认框里的卡片预览不联网（内容策略只放行 data:），外部图片原样留着会显示成破图，看起来像出了错。
 * 预览前把它们换成浅色方块；宽高写在图片自己的属性和样式上的照样生效。地址由确认框在预览下面逐条列出。
 */
export function withPreviewImagePlaceholders(html: string): string {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}`, 'text/html');
  const images = Array.from(doc.body.querySelectorAll('img')).filter((img) => !(img.getAttribute('src') ?? '').startsWith('data:'));
  if (images.length === 0) return html;
  for (const img of images) img.setAttribute('src', PREVIEW_IMAGE_PLACEHOLDER);
  return doc.body.innerHTML;
}

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
