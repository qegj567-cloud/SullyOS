// @vitest-environment jsdom
// iOS 包不带美化投稿和主屏图标编辑器（见 docs/ios-package.md）。
// 这里把构建开关换成 iOS 取值，钉住「判定处不生效」：备份带来的作者会话、自定义图标都不能让它们重新起作用，
// 而凭码领取和公开装扮库的请求照常发出。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getBlobForRef: vi.fn() }));
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('./blobRef', () => ({ isBlobRef: (v: unknown) => typeof v === 'string' && v.startsWith('blobref:'), getBlobForRef: mocks.getBlobForRef, blobToDataUrl: vi.fn() }));
vi.mock('./db', () => ({ DB: { getAsset: async () => null, saveAsset: async () => {} } }));
vi.mock('./exportGuard', () => ({ confirmExportSafety: async () => true }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
vi.mock('../context/OSContext', () => ({ useOS: () => { throw Error('iOS 包里图标编辑器不该读取系统状态'); } }));

import { beautyRequest, isBeautySubmissionRequest, readBeautySession } from './beautyShareClient';
import { injectPwaIcon, initPwaIcon } from './appIcon';
import BeautySharePanel from '../components/share/BeautySharePanel';
import AppIconEditor from '../components/appearance/AppIconEditor';

const SESSION_KEY = 'sully-beauty-author-session-v1';
const storedSession = JSON.stringify({ token: 'a'.repeat(64), authorCode: 'A-0123456789ABCDEF', expiresAt: Date.now() + 3_600_000 });
const share = { code: 'S-0123456789AB', kind: 'chat-decoration' };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock = vi.fn(async () => new Response(JSON.stringify(share), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, storedSession);
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('iOS 包不带美化投稿', () => {
  it('备份带来的作者会话原样留在本机，但不算已登录', () => {
    expect(readBeautySession()).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBe(storedSession);
  });

  it('投稿、登录、作者收件箱这一路请求在出口被拦下，不发网络请求', async () => {
    const token = 'a'.repeat(64);
    await expect(beautyRequest('/auth/login', { method: 'POST', body: {} })).rejects.toThrow('此安装包不提供美化投稿');
    await expect(beautyRequest('/auth/register', { method: 'POST', body: {} })).rejects.toThrow();
    await expect(beautyRequest('/submissions', { method: 'POST', token, body: {} })).rejects.toThrow();
    await expect(beautyRequest('/submissions?offset=0&status=all&q=', { token })).rejects.toThrow();
    await expect(beautyRequest('/submissions/x/terms', { method: 'POST', token, body: {} })).rejects.toThrow();
    await expect(beautyRequest('/repo-inbox?offset=0', { token })).rejects.toThrow();
    // 带着作者令牌的请求，哪怕路径看着像公开接口，也一律不发。
    await expect(beautyRequest('/shares/S-0123456789AB', { token })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('凭码读作品说明照常请求', async () => {
    await expect(beautyRequest('/shares/S-0123456789AB')).resolves.toEqual(share);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/shares\/S-0123456789AB$/);
  });

  it('请求分类：只有按码读说明和读者留言不算投稿', () => {
    expect(isBeautySubmissionRequest('/shares/S-0123456789AB')).toBe(false);
    expect(isBeautySubmissionRequest('/repos', { method: 'POST' })).toBe(false);
    expect(isBeautySubmissionRequest('/shares/S-0123456789AB', { method: 'DELETE' })).toBe(true);
    expect(isBeautySubmissionRequest('/submissions')).toBe(true);
    expect(isBeautySubmissionRequest('/auth/logout', { method: 'POST' })).toBe(true);
  });

  it('作者页整块不渲染；其他入口只剩用码领取，也不去拉「我的提交」', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    const base = { kind: 'chat-decoration' as const, sources: [{ id: 'one', name: '奶油气泡', read: async () => ({}) }], onReceive: async () => {}, defaultOpen: true };
    await act(async () => root.render(React.createElement(BeautySharePanel, { ...base, surface: 'author', initialTab: 'submit' })));
    expect(host.innerHTML).toBe('');
    await act(async () => root.render(React.createElement(BeautySharePanel, { ...base, initialTab: 'submit' })));
    const labels = [...host.querySelectorAll('button')].map(b => b.textContent);
    expect(labels).toContain('查看说明');
    expect(labels.some(t => /投稿|我的提交|作者收件箱|登录/.test(t || ''))).toBe(false);
    expect(host.querySelector('input[placeholder="S-…"]')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });
});

describe('iOS 包不带主屏图标编辑器', () => {
  it('编辑器入口不渲染', () => {
    expect(AppIconEditor()).toBeNull();
  });

  it('启动时不把已保存的自定义图标接到页面上', async () => {
    document.head.innerHTML = '<link rel="apple-touch-icon" href="/icons/original.png"><link rel="icon" href="/icons/fav.png">';
    await initPwaIcon({ _pwa_: 'blobref:abc' });
    await injectPwaIcon('data:image/png;base64,AAAA');
    await injectPwaIcon('builtin:classic');
    expect(mocks.getBlobForRef).not.toHaveBeenCalled();
    expect(document.querySelector('link[rel="apple-touch-icon"]')!.getAttribute('href')).toBe('/icons/original.png');
    expect(document.querySelector('link[rel="icon"]')!.getAttribute('href')).toBe('/icons/fav.png');
  });
});
