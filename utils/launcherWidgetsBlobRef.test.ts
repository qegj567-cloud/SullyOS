import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 桌面小组件图（OSTheme.launcherWidgets，槽位 tl / tr / wide；dsq 是方图的旧槽位，迁移成照片组件后清空）存的是 `blobref:` 令牌
// （见 utils/blobRef.ts），二进制在 IndexedDB 里。令牌塞进裸 <img src> 就是一张裂图，所以：
//   · 桌面（Launcher）和外观设置页（Appearance）的每一处缩略图都走 TokenImg；
//   · 上传时用 processImageToBlob + putImageBlob 产出令牌，且必须原样带上各槽位的
//     maxWidth（wide 800 / 其余 500）与 quality 0.9——换成 skipCompression
//     等于把用户的图从压缩过的变成原图直存，体积翻几倍；
//   · OSContext 往 assets 表写 widget_<slot> 时不能按 `data:` 前缀挑着存：令牌不带这个
//     前缀，挑的结果是图只剩 localStorage 一份，下次启动小组件直接没了。
const launcherSource = readFileSync(path.resolve(__dirname, '../apps/Launcher.tsx'), 'utf8');
// 桌面组件各自的源码在 components/launcher/ 下（注册表、内置组件、以后加的组件），和 Launcher.tsx 一起算「桌面」
const launcherWidgetDir = path.resolve(__dirname, '../components/launcher');
const launcherWidgetSources = readdirSync(launcherWidgetDir, { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.tsx'))
  .map(file => readFileSync(path.join(launcherWidgetDir, file), 'utf8'));
const imageWidgetsSource = readFileSync(path.join(launcherWidgetDir, 'builtin/ImageWidgets.tsx'), 'utf8');
const photoWidgetSource = readFileSync(path.join(launcherWidgetDir, 'widgets/PhotoWidget.tsx'), 'utf8');
const widgetRegistrySource = readFileSync(path.join(launcherWidgetDir, 'widgetRegistry.tsx'), 'utf8');
const appearanceSource = readFileSync(path.resolve(__dirname, '../apps/Appearance.tsx'), 'utf8');
const osContextSource = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');

describe('桌面小组件图的 blobref 读写路径', () => {
  it('上传后存的是令牌，不是 base64', () => {
    expect(appearanceSource).toContain('const blob = await processImageToBlob(file, { maxWidth: maxW, quality: 0.9 });');
    expect(appearanceSource).toContain('const ref = await putImageBlob(blob);');
    expect(appearanceSource).toContain('updateTheme({ launcherWidgets: { ...current, [activeWidgetSlot]: ref } });');
    expect(appearanceSource).not.toContain('const dataUrl = await processImage(file, { maxWidth: maxW, quality: 0.9 });');
  });

  it('选完图清空输入框，同一张图可以再选', () => {
    for (const handler of ['handleWallpaperUpload', 'handleLockWallpaperUpload', 'handleWidgetUpload', 'handleDecoUpload']) {
      expect(appearanceSource).toMatch(new RegExp(`${handler}\\(e\\.target\\.files\\[0\\]\\);\\s*(\\}\\s*)?e\\.target\\.value = ''`));
    }
  });

  it('压缩口径没变：各槽位的 maxWidth 原样保留，也没顺手加 skipCompression', () => {
    expect(appearanceSource).toContain(
      "const maxW = activeWidgetSlot === 'wide' ? 800 : 500;",
    );
    const upload = appearanceSource.slice(
      appearanceSource.indexOf('const handleWidgetUpload'),
      appearanceSource.indexOf('const removeWidget'),
    );
    expect(upload).not.toContain('skipCompression');
  });

  it('桌面（Launcher）的三个槽位都走 TokenImg，不是裸 <img>', () => {
    // 方图（dsq 槽位）已并入照片组件，桌面上不再读 dsq
    expect(imageWidgetsSource).not.toContain("'dsq'");
    // 左上 / 右上 / 宽图三个装饰图组件共用 decorImageWidget，各自读自己的槽位
    expect(imageWidgetsSource).toContain('const image = theme.launcherWidgets?.[slot];');
    expect(imageWidgetsSource).toContain('<TokenImg value={image} className="w-full h-full object-cover" alt="" loading="lazy" />');
    expect(widgetRegistrySource).toContain("imageTL: decorImageWidget('tl', true),");
    expect(widgetRegistrySource).toContain("imageTR: decorImageWidget('tr', true),");
    expect(widgetRegistrySource).toContain("imageWide: decorImageWidget('wide', false),");
    expect(widgetRegistrySource).not.toContain('SquareImageWidget');
    // 照片组件（每个实例一张图，config.image）也在下面的 <img> 计数范围里
    expect(widgetRegistrySource).toContain('photo: PhotoWidget,');
    // Launcher.tsx 和 components/launcher/ 下所有组件合起来只有两处 <img>：
    // 自由贴纸（内容是 data: / http，不是令牌）、照片组件（令牌先经 useLauncherImage 换成地址）
    expect(launcherWidgetSources.length).toBeGreaterThan(0);
    const bareImgCount = [launcherSource, ...launcherWidgetSources].reduce((count, source) => count + (source.match(/<img\b/g) || []).length, 0);
    expect(bareImgCount).toBe(2);
    expect(launcherSource).toContain('src={deco.content}');
    expect(photoWidgetSource).toContain('const { src } = useLauncherImage(image);');
    expect(photoWidgetSource).toContain('<img src={src} ');
  });

  it('外观设置页的槽位缩略图与 DIY 预览都走 TokenImg', () => {
    // tl / tr / wide 三个槽位共用同一段缩略图 JSX
    expect(appearanceSource).toContain('<TokenImg value={img} className="w-full h-full object-cover" />');
    expect(appearanceSource).not.toContain('<img src={img} className="w-full h-full object-cover" />');
    // 桌面装饰 DIY 的实时预览
    expect(appearanceSource).toContain('<TokenImg value={w[k]} className="w-full h-full object-cover" />');
    expect(appearanceSource).toContain('<TokenImg value={w[\'wide\']} className="w-full h-full object-cover" />');
    expect(appearanceSource).not.toContain('<img src={w[k]}');
  });

  it('assets 表的 widget_<slot> 一律原样落库，不按 data: 前缀挑', () => {
    expect(osContextSource).toContain('DB.saveAsset(`widget_${slot}`, val)');
    // 旧写法：令牌不带 data: 前缀，会被这道判断整个跳过，assets 里一行都不落
    expect(osContextSource).not.toContain("if (val && val.startsWith('data:'))");
    const block = osContextSource.slice(
      osContextSource.indexOf('// Save widget images to IndexedDB'),
      osContextSource.indexOf('// Save desktop decoration images to IndexedDB'),
    );
    expect(block).toContain('if (val) {');
    expect(block).not.toContain("startsWith('data:')");
  });

  it('应用外观预设时把小组件图写进 assets（不写的话下次启动会被上一套主题盖回去）', () => {
    expect(osContextSource).toContain('await DB.saveAsset(`widget_${slot}`, stored);');
  });

  it('localStorage 镜像不剥令牌（os_theme 是孤儿清理的引用面之一）', () => {
    // 剥 data: 是防 base64 撑爆 quota 的运行时兜底，令牌必须原样留在 os_theme 里，
    // 否则这一面就没人引用了。
    expect(osContextSource).toContain("cleanWidgets[k] = (v && v.startsWith('data:')) ? '' : v;");
  });
});
