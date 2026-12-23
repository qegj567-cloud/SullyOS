// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import OptionalOverlayBoundary from '../components/os/OptionalOverlayBoundary';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', () => ({ trackEvent }));

it('ships the unlock banner with the shell and keeps the feed itself on demand', () => {
  const shell = readFileSync('components/PhoneShell.tsx', 'utf8');
  expect(shell).toMatch(/import FriendFeedNotification from ['"]\.\/os\/FriendFeedNotification['"]/);
  expect(shell).not.toMatch(/import\(['"]\.\/os\/FriendFeedNotification['"]\)/);
  expect(shell).toMatch(/isDataLoaded && !isLocked && !disabledApps\.has\(AppID\.FriendFeed\) && \(\s*<OptionalOverlayBoundary>\s*<FriendFeedNotification \/>\s*<\/OptionalOverlayBoundary>/);
  expect(shell).toContain("lazyApp(() => import('../apps/FriendFeedApp'))");
  expect(shell).toMatch(/const petLayer = !startupNoticesBlocked && \(\s*<OptionalOverlayBoundary key="desktop-pets"><DesktopPetOverlay \/><\/OptionalOverlayBoundary>/);
});

it.each(['render', 'missing chunk'])('preserves the active screen and other overlays after %s failure', async failure => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const reload = vi.fn();
  vi.stubGlobal('window', Object.create(window, { location: { value: { reload } } }));
  // React reports caught render errors to the development console.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const banner = React.createElement('aside', null, '互动提醒');
  const render = async (overlay: React.ReactNode) => act(async () => root.render(
    React.createElement('main', null,
      React.createElement('input'),
      overlay && React.createElement(OptionalOverlayBoundary, { children: overlay }),
      React.createElement(OptionalOverlayBoundary, { children: '其他浮层' }),
    ),
  ));
  try {
    await render(banner);
    expect(host.querySelector('aside')).not.toBeNull();
    const draft = host.querySelector('input')!;
    draft.value = '未发送的内容';

    if (failure === 'missing chunk') {
      let reject!: (error: Error) => void;
      const pending = new Promise<{default: React.ComponentType}>((_, fail) => { reject = fail; });
      const Lazy = React.lazy(() => pending);
      await render(React.createElement(Lazy));
      expect(host.querySelector('input')).toBe(draft);
      // Suspense can keep the previous banner mounted but hidden while waiting.
      const previous = host.querySelector('aside');
      if (previous) expect(previous.style.display).toBe('none');
      expect(host.textContent).toContain('其他浮层');
      await act(async () => reject(new TypeError('Failed to fetch dynamically imported module: /assets/build/optional-old.js')));
    } else {
      function Broken(): never { throw new Error('private notification'); }
      await render(React.createElement(Broken));
    }

    expect(host.querySelector('input')).toBe(draft);
    expect(draft.value).toBe('未发送的内容');
    expect(host.textContent).toBe('其他浮层');
    expect(reload).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
    // A fresh unlock can mount a new instance without resetting the whole page.
    await render(null);
    await render(banner);
    expect(host.querySelector('aside')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
