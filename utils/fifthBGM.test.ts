import { describe, expect, it, vi } from 'vitest';
import {
    claimFifthBGMTrack,
    encodeAssetPath,
    FIFTH_BGM_GROUPS,
    fifthStageToBGMGroup,
    prepareFifthBGMFadeIn,
    releaseFifthBGMTrack,
    stopFifthBGMTrack,
} from '../components/events/christmas/fifth/fifthBGM';
import { audioMirrors } from './assetUrl';

describe('Fifth Christmas BGM routing', () => {
    it('configures 01 and 02 for pre-blackout random pool and 03 for fireworks', () => {
        expect(FIFTH_BGM_GROUPS.market).toEqual([
            'bgm/圣诞节/01Silent Hearth on Holy Eve.mp3',
            'bgm/圣诞节/02_Silent Hearth on Holy Eve.mp3',
        ]);
        expect(FIFTH_BGM_GROUPS.fireworks).toEqual([
            'bgm/圣诞节/03_Silent Eve, Two Lanterns.mp3',
        ]);
    });

    it('builds valid encoded mirror URLs preferring GitHub Raw', () => {
        for (const path of [...FIFTH_BGM_GROUPS.market, ...FIFTH_BGM_GROUPS.fireworks]) {
            const mirrors = audioMirrors(encodeAssetPath(path));
            expect(mirrors[0]).toMatch(/^https:\/\/raw\.githubusercontent\.com\/qegj567-cloud\/SullyOS-assets\/main\/bgm\/%E5%9C%A3%E8%AF%9E%E8%8A%82\//);
            expect(mirrors[0]).not.toMatch(/\s/);
            expect(mirrors.length).toBeGreaterThan(1);
        }
    });

    it('is silent when inactive (cover or backgrounded)', () => {
        expect(fifthStageToBGMGroup(false, undefined)).toBeNull();
        expect(fifthStageToBGMGroup(false, 'draw')).toBeNull();
        expect(fifthStageToBGMGroup(false, 'fireworks')).toBeNull();
    });

    it('plays market pool before blackout (ticket/street/cafe/letter/album, draw, count)', () => {
        expect(fifthStageToBGMGroup(true, undefined)).toBe('market');
        expect(fifthStageToBGMGroup(true, 'draw')).toBe('market');
        expect(fifthStageToBGMGroup(true, 'count')).toBe('market');
    });

    it('is silent during blackout and return countdown', () => {
        expect(fifthStageToBGMGroup(true, 'black')).toBeNull();
        expect(fifthStageToBGMGroup(true, 'return')).toBeNull();
    });

    it('plays track 03 during fireworks', () => {
        expect(fifthStageToBGMGroup(true, 'fireworks')).toBe('fireworks');
    });
});

describe('Fifth Christmas BGM transitions', () => {
    it('stops immediately and rewinds when requested', () => {
        const audio = { currentTime: 42, pause: vi.fn(), volume: 0.32 };
        stopFifthBGMTrack(audio, true);
        expect(audio.pause).toHaveBeenCalledOnce();
        expect(audio.currentTime).toBe(0);
        expect(audio.volume).toBe(0);
    });

    it('preserves playback position when pausing without rewind', () => {
        const audio = { currentTime: 42, pause: vi.fn(), volume: 0.32 };
        stopFifthBGMTrack(audio, false);
        expect(audio.pause).toHaveBeenCalledOnce();
        expect(audio.currentTime).toBe(42);
        expect(audio.volume).toBe(0);
    });

    it('starts fade-in from silence', () => {
        const audio = { volume: 0.32 };
        prepareFifthBGMFadeIn(audio);
        expect(audio.volume).toBe(0);
    });

    it('enforces a single module-wide playing track', () => {
        const market = { currentTime: 28, pause: vi.fn(), volume: 0.32 };
        const fireworks = { currentTime: 0, pause: vi.fn(), volume: 0 };
        claimFifthBGMTrack(market);
        claimFifthBGMTrack(fireworks);
        expect(market.pause).toHaveBeenCalledOnce();
        expect(market.currentTime).toBe(0);
        expect(market.volume).toBe(0);
        expect(fireworks.pause).not.toHaveBeenCalled();
        releaseFifthBGMTrack(fireworks);
    });
});
