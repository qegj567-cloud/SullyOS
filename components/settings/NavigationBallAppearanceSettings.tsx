import React, { useEffect, useRef, useState } from 'react';
import { ImageSquare } from '@phosphor-icons/react';
import { blobToDataUrl } from '@rei-standard/blob-store';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { processImageToBlob } from '../../utils/file';
import {
  isBallThumbnail, readNavigationBallAppearance, saveNavigationBallAppearance,
  useNavigationBallAppearance, type NavigationBallAppearance,
} from '../../utils/navigationBallAppearance';
import { trackBallAppearance } from '../../utils/navigationSettingsAnalytics';
import ImageCropDialog from '../os/ImageCropDialog';
import NavigationBallFace from '../os/NavigationBallFace';

const DEFAULT_COLOR = '#23262b';
export const COLOR_COMMIT_DELAY_MS = 800;
const control = 'flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-medium text-slate-700 hover:bg-slate-200';

export default function NavigationBallAppearanceSettings() {
  const appearance = useNavigationBallAppearance();
  const { color, image } = appearance;
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const colorInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File>();
  const cropped = useRef<Blob>();
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });

  function save(action: Parameters<typeof trackBallAppearance>[0], next: NavigationBallAppearance) {
    const saved = saveNavigationBallAppearance(next);
    setError(saved ? '' : '无法保存悬浮球样式，请检查本机存储空间后重试。');
    trackBallAppearance(action, saved ? '成功' : '保存失败');
  }

  // Safari 和部分平台的 Chrome 在拖动取色时每选中一个颜色就发一次 change，不是关掉取色器才发。
  // 所以 change 只用来预览，停手一会儿、失焦或离开页面时才保存一次。
  useEffect(() => {
    const picker = colorInput.current!;
    const file = fileInput.current!;
    let timer = 0;
    const commit = () => {
      window.clearTimeout(timer);
      timer = 0;
      const current = readNavigationBallAppearance();
      if (current.color !== picker.value) {
        trackBallAppearance('改色', '开始');
        save('改色', { ...current, color: picker.value });
      }
      setPreview(undefined);
    };
    const schedule = () => {
      setPreview(picker.value);
      window.clearTimeout(timer);
      timer = window.setTimeout(commit, COLOR_COMMIT_DELAY_MS);
    };
    const flush = () => { if (timer) commit(); };
    const cancel = () => trackBallAppearance('传图', '取消');
    picker.addEventListener('change', schedule);
    picker.addEventListener('blur', flush);
    file.addEventListener('cancel', cancel);
    return () => {
      flush();
      picker.removeEventListener('change', schedule);
      picker.removeEventListener('blur', flush);
      file.removeEventListener('cancel', cancel);
    };
  }, []);

  async function changeImage(action: '传图' | '移除图片' | '恢复默认', file?: Blob) {
    if (action !== '传图') trackBallAppearance(action, '开始');
    setBusy(true);
    setError('');
    try {
      let thumbnail: string | undefined;
      if (file) {
        const blob = await processImageToBlob(file, { maxWidth: 144, outputType: 'image/webp', flattenGif: true });
        thumbnail = await blobToDataUrl(blob);
        if (!isBallThumbnail(thumbnail)) throw Error('Invalid thumbnail');
      }
      if (!fileInput.current) return;
      if (image && !await requestConfirm({
        title: action === '传图' ? '更换悬浮球图片？' : action === '移除图片' ? '移除悬浮球图片？' : '恢复默认样式？',
        message: action === '恢复默认' ? '将移除当前图片并恢复默认底色，位置和快捷入口会保留。'
          : '当前悬浮球图片将被移除，手机相册里的原图会保留。',
        confirmText: action === '传图' ? '更换' : action === '移除图片' ? '移除' : '恢复默认',
      })) {
        trackBallAppearance(action, '取消');
        return;
      }
      const current = readNavigationBallAppearance();
      if (current.image !== image) {
        setError('悬浮球图片已在其他页面更改，请重试。');
        trackBallAppearance(action, '取消');
        return;
      }
      save(action, action === '恢复默认' ? {} : { color: current.color, image: thumbnail });
    } catch (reason) {
      console.warn('[navigation-ball] 图片处理失败', reason);
      setError('无法读取此图片，请更换为 JPG、PNG 或 WebP 图片。');
      trackBallAppearance(action, '处理失败');
    } finally { setBusy(false); }
  }

  return <div className="mt-4 border-t border-slate-100 pt-3">
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h3 className="text-xs font-medium text-slate-600">悬浮球样式</h3>
      {(color || image) && <button type="button" disabled={busy} onClick={() => changeImage('恢复默认')}
        className="py-2 text-xs text-slate-500">恢复默认样式</button>}
    </div>
    <div className="mt-2.5 flex items-center gap-3">
      <NavigationBallFace color={preview ?? color} image={image} />
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <label className={control + ' relative cursor-pointer focus-within:ring-2 focus-within:ring-slate-400'}>
          <span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: preview ?? color ?? DEFAULT_COLOR }} />
          更改底色
          <input type="color" aria-label="悬浮球底色" ref={colorInput} disabled={busy}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            value={preview ?? color ?? DEFAULT_COLOR} onChange={event => {
              if (event.nativeEvent.type === 'input') setPreview(event.target.value);
            }} />
        </label>
        <button type="button" className={control} disabled={busy} onClick={() => {
          trackBallAppearance('传图', '开始');
          fileInput.current?.click();
        }}><ImageSquare size={16} aria-hidden="true" />{image ? '更换图片' : '上传图片'}</button>
        {image && <button type="button" disabled={busy} onClick={() => changeImage('移除图片')}
          className="min-h-10 text-xs text-slate-500">移除图片</button>}
      </div>
    </div>
    <input ref={fileInput} type="file" accept="image/*" hidden aria-label="选择悬浮球图片"
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) setPicked(file);
        else trackBallAppearance('传图', '取消');
      }} />
    <p className="mt-2 text-xs leading-relaxed text-slate-500">样式仅保存在此设备的当前用户下。</p>
    {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    {picked && <ImageCropDialog place="悬浮球" file={picked} round allowOriginal={false} maxSize={288}
      onDone={blob => { cropped.current = blob; }}
      // 裁剪层在浏览器顶层，会盖住换图确认框，所以等它关掉再走后面的步骤
      onClose={() => {
        const blob = cropped.current;
        cropped.current = undefined;
        setPicked(undefined);
        if (blob) void changeImage('传图', blob);
        else trackBallAppearance('传图', '取消');
      }} />}
    {confirmDialog}
  </div>;
}
