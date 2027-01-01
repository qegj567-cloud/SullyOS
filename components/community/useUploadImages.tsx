// 选几张图片等着上传：最多几张，点开看大图，箭头往前挪一位。应用内送审的宣传图和问题反馈的截图共用。
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, X } from '@phosphor-icons/react';
import { prepareUploadImage } from '../../utils/community/upload';
import { useImagePicker } from '../../hooks/useImagePicker';
import { useImageViewer } from '../os/ImageViewer';

interface PickedImage { blob: Blob; url: string }

export function useUploadImages({ label, max, maxBytes, size, onEdit }: {
  /** 界面和提示里的称呼，如「宣传图」。 */
  label: string;
  max: number;
  maxBytes: number;
  /** 缩略图和添加按钮的尺寸类名。 */
  size: string;
  onEdit?: () => void;
}) {
  const [images, setImages] = useState<PickedImage[]>([]);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const [error, setError] = useState('');
  const picker = useImagePicker(label, async (file) => {
    setError('');
    const blob = await prepareUploadImage(file, maxBytes, label);
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    onEdit?.();
    setImages((list) => (list.length < max ? [...list, { blob, url }] : list));
  }, { onError: setError });
  const { show, viewer } = useImageViewer();
  const edit = (change: (list: PickedImage[]) => PickedImage[]) => { onEdit?.(); setError(''); setImages(change); };
  /** 缩略图一排。addButton 为 false 时由界面自己放添加按钮，点按时调 open。 */
  const field = (locked: boolean, addButton = true) => (
    <>
      {locked && addButton && images.length === 0 && <p className="text-sm text-slate-500">未添加</p>}
      <div className="flex flex-wrap gap-3">
        {images.map((image, index) => (
          <div key={image.url} className="relative">
            <button type="button" onClick={() => show(images.map((item, i) => ({ sources: [item.url], name: `${label} ${i + 1}` })), index)} aria-label={`查看第 ${index + 1} 张${label}`} className={`block ${size} overflow-hidden rounded-xl border border-slate-200 bg-slate-50`}>
              <img src={image.url} alt="" className="h-full w-full object-contain" />
            </button>
            {!locked && (
              <>
                <button type="button" onClick={() => edit((list) => list.filter((item) => item !== image))} aria-label={`移除第 ${index + 1} 张${label}`} className="absolute -right-2 -top-2 grid h-10 w-10 place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-slate-700 text-white"><X size={12} weight="bold" /></span></button>
                {index > 0 && <button type="button" onClick={() => edit((list) => { const next = [...list]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })} aria-label={`将第 ${index + 1} 张${label}前移`} className="absolute -bottom-1 -left-1 grid h-10 w-10 place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-white text-slate-600 shadow ring-1 ring-slate-200"><ArrowLeft size={12} weight="bold" /></span></button>}
              </>
            )}
          </div>
        ))}
        {addButton && !locked && images.length < max && (
          <button type="button" onClick={picker.open} disabled={picker.reading} aria-label={`添加${label}`} className={`grid ${size} place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500 disabled:opacity-50`}><Plus size={22} /></button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-red-600">{error}</p>}
      {picker.input}
      {viewer}
    </>
  );
  return { images, field, error, reading: picker.reading, open: picker.open, clear: () => { setError(''); setImages([]); } };
}
