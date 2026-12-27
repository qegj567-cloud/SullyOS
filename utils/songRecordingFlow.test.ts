// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import SongwritingApp from '../apps/SongwritingApp';
import { trackEvent } from './analytics';
import { shareOrDownloadBlob } from './shareExport';

const fixture = vi.hoisted(() => ({
  config: { minimaxApiKey: 'PRIVATE_MINIMAX', aceStepApiKey: 'PRIVATE_REPLICATE' },
  song: {
    id: 'test', title: 'PRIVATE_TITLE', status: 'completed', genre: 'pop', mood: 'happy',
    coverStyle: 'midnight', musicProvider: 'minimax-free', aceStepCustomTags: 'PRIVATE_TAGS',
    lines: [{ id: '1', content: 'PRIVATE_LYRICS', section: 'verse', authorId: 'user', timestamp: 1 }], comments: [],
    audio: { provider: 'minimax-free', assetKey: 'mmmusic_old' },
  },
  updateSong: vi.fn(), addToast: vi.fn(), markRegenerating: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
  ...fixture, apiConfig: fixture.config, songs: [fixture.song], characters: [], userProfile: {}, characterGroups: [],
}) }));
vi.mock('../context/MusicContext', () => ({ useMusic: () => ({ localAlbumSongs: [], markRegenerating: fixture.markRegenerating, addLocalSong: async () => true }) }));
vi.mock('../components/os/Modal', () => ({ default: (props: { isOpen: boolean; children: ReactNode; footer: ReactNode }) =>
  props.isOpen ? createElement('div', {}, props.children, props.footer) : null }));
vi.mock('../components/os/BackButton', () => ({ default: () => null }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('../components/character/CharacterGroupFilter', () => ({ GROUP_FILTER_ALL: 'all', filterCharactersByGroup: () => [], CharacterGroupFilterBar: () => null }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: vi.fn(async () => 'downloaded') }));
vi.mock('./appShortcutLaunch', () => ({ useAppShortcut: () => {} }));
vi.mock('./context', () => ({ ContextBuilder: {} }));
vi.mock('./chatContextRange', () => ({}));
vi.mock('./memoryPalace/pipeline', () => ({}));
vi.mock('./blobRef', () => ({ useBlobRefUrl: () => null, BLOBREF_PREFIX: 'blobref:', isBlobRef: () => false }));
vi.mock('./db', () => ({ DB: { getAssetRaw: async () => ({ blob: new Blob(['cached']), mimeType: 'audio/mpeg' }), saveAssetRaw: async () => {} } }));

const button = (name: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(name))!;

it.each(['2153', '预存失败', '录音落盘失败', '成功'])('旧免费录音重录 · %s，双击不重发，成功才替换播放器', async scenario => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  if (scenario === '预存失败') fixture.updateSong.mockRejectedValueOnce(new Error('quota'));
  if (scenario === '录音落盘失败') fixture.updateSong.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('quota'));
  const transport = vi.fn(async () => Response.json(scenario === '2153'
    ? { base_resp: { status_code: 2153, status_msg: 'PRIVATE_FAILURE' } }
    : { base_resp: { status_code: 0 }, data: { audio: '49443300' } }));
  vi.stubGlobal('fetch', transport);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const createURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const revokeURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  const revoke = vi.fn();
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:new').mockReturnValueOnce('blob:old') });
  try {
    await act(async () => root.render(createElement(SongwritingApp)));
    await act(async () => document.querySelector('h3')!.click());
    expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:old');
    await act(async () => button('重录').click());
    expect(button('请选择录制服务').disabled).toBe(true);
    expect(button('MiniMax 免费')).toBeUndefined();
    await act(async () => button('MiniMax').click());
    const confirm = button('确认付费录制 · MiniMax');
    expect(transport).not.toHaveBeenCalled();
    expect(confirm.disabled).toBe(false);
    await act(async () => { confirm.click(); confirm.click(); });
    expect(document.querySelector('audio')?.getAttribute('src')).toBe(scenario === '成功' ? 'blob:new' : 'blob:old');
    if (scenario !== '成功') expect(revoke).not.toHaveBeenCalledWith('blob:old');
    expect(fixture.updateSong).toHaveBeenCalledWith('test', { aceStepCustomTags: 'PRIVATE_TAGS' });
    if (scenario === '成功') {
      expect(transport).toHaveBeenCalledOnce();
      expect(fixture.updateSong).toHaveBeenLastCalledWith('test', expect.objectContaining({
        musicProvider: 'minimax-paid', aceStepCustomTags: 'PRIVATE_TAGS',
      }), expect.any(Blob));
      expect(trackEvent).toHaveBeenCalledWith('出歌生成结果', { provider: 'minimax-paid', 结果: '成功' });
    } else if (scenario === '预存失败') {
      expect(transport).not.toHaveBeenCalled();
      expect(fixture.addToast).toHaveBeenCalledWith(expect.stringContaining('保存'), 'error');
    } else if (scenario === '录音落盘失败') {
      expect(transport).toHaveBeenCalledOnce();
      expect(document.querySelector('[role=alert]')?.textContent).toContain('本机保存失败');
      expect(revoke).toHaveBeenCalledWith('blob:new');
      await act(async () => button('下载本次录音').click());
      expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({ blob: expect.any(Blob), nativeChunked: true }));
      expect(trackEvent).toHaveBeenCalledWith('导出未保存录音', { 结果: '成功' });
    } else {
      expect(transport).toHaveBeenCalledOnce();
      expect(document.querySelector('[role=alert]')?.textContent).toContain('2153');
      expect(fixture.updateSong).toHaveBeenCalledOnce();
      expect(trackEvent).toHaveBeenCalledWith('出歌生成结果', { provider: 'minimax-paid', 结果: '音乐权限受限' });
    }
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('PRIVATE');
  } finally {
    act(() => root.unmount());
    document.body.replaceChildren();
    if (createURL) Object.defineProperty(URL, 'createObjectURL', createURL);
    else Reflect.deleteProperty(URL, 'createObjectURL');
    if (revokeURL) Object.defineProperty(URL, 'revokeObjectURL', revokeURL);
    else Reflect.deleteProperty(URL, 'revokeObjectURL');
    vi.unstubAllGlobals();
  }
});
