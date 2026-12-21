// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const roomCss = readFileSync(resolve(__dirname, '../apps/room3d/petSystem.css'), 'utf8');
const desktopCss = readFileSync(resolve(__dirname, '../components/desktopPet/desktopPet.css'), 'utf8');

afterEach(() => {
    document.body.replaceChildren();
});

it.each(['desktop-first', 'room-first'])('keeps the desktop overlay out of app layout (%s)', order => {
    // Both lazy stylesheets stay loaded after leaving the room.
    for (const css of order === 'desktop-first' ? [desktopCss, roomCss] : [roomCss, desktopCss]) {
        const style = document.createElement('style');
        style.textContent = css;
        document.body.append(style);
    }
    const panel = document.createElement('div');
    panel.className = 'h3-pets-sheet';
    panel.innerHTML = '<div class="h3-pet-stage" data-pet-motion="idle"><img></div>';
    const overlay = document.createElement('div');
    overlay.className = 'pet-stage';
    const settings = document.createElement('div');
    settings.className = 'pet-card';
    settings.innerHTML = '<img>';
    document.body.append(panel, overlay, settings);

    const preview = panel.querySelector('[data-pet-motion]')!;
    expect(getComputedStyle(preview).position).toBe('relative');
    expect(getComputedStyle(preview).pointerEvents).not.toBe('none');
    expect(getComputedStyle(overlay).position).toBe('absolute');
    panel.remove();
    expect(getComputedStyle(overlay).position).toBe('absolute');
    expect(getComputedStyle(overlay).height).toBe('auto');
    expect(getComputedStyle(settings.querySelector('img')!).height).toBe('auto');
});
