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
    it('configures 01/02 for hearth, gaming1 for night market, and 03 for fireworks', () => {
        expect(FIFTH_BGM_GROUPS.hearth).toEqual([
            'bgm/圣诞节/01Silent Hearth on Holy Eve.mp3',
            'bgm/圣诞节/02_Silent Hearth on Holy Eve.mp3',
        ]);
        expect(FIFTH_BGM_GROUPS.gaming).toEqual([
            'bgm/圣诞节/gaming1_0_暖冬夜市漫步.mp3',
        ]);
        expect(FIFTH_BGM_GROUPS.fireworks).toEqual([
            'bgm/圣诞节/03_Silent Eve, Two Lanterns.mp3',
        ]);
    });

    it('builds valid encoded mirror URLs preferring GitHub Raw for all 4 tracks', () => {
        const allPaths = [
            ...FIFTH_BGM_GROUPS.hearth,
            ...FIFTH_BGM_GROUPS.gaming,
            ...FIFTH_BGM_GROUPS.fireworks,
        ];
        expect(allPaths).toHaveLength(4);
        for (const path of allPaths) {
            const mirrors = audioMirrors(encodeAssetPath(path));
            expect(mirrors[0]).toMatch(/^https:\/\/raw\.githubusercontent\.com\/qegj567-cloud\/SullyOS-assets\/main\/bgm\/%E5%9C%A3%E8%AF%9E%E8%8A%82\//);
            expect(mirrors[0]).not.toMatch(/\s/);
            expect(mirrors.length).toBeGreaterThan(1);
        }
    });

    it('is silent when inactive (cover or backgrounded)', () => {
        expect(fifthStageToBGMGroup({ active: false, stage: 'ticket' })).toBeNull();
        expect(fifthStageToBGMGroup({ active: false, stage: 'street', inMarketPlay: true })).toBeNull();
        expect(fifthStageToBGMGroup({ active: false, stage: 'window', phase: 'draw' })).toBeNull();
        expect(fifthStageToBGMGroup({ active: false, stage: 'window', phase: 'fireworks' })).toBeNull();
    });

    it('plays hearth (01/02) while loading before entering any shop', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'ticket', inMarketPlay: false })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'street', inMarketPlay: false })).toBe('hearth');
    });

    it('switches to gaming once the player enters the first generated shop in the night market', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'street', inMarketPlay: true })).toBe('gaming');
    });

    it('returns to the same hearth track for cafe, gift, letter, fog window, and countdown', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'cafe', inMarketPlay: true })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'unwrap', inMarketPlay: true })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'letter', inMarketPlay: true })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'window', phase: 'draw', inMarketPlay: true })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'window', phase: 'count', inMarketPlay: true })).toBe('hearth');
    });

    it('is silent during blackout and return countdown', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'window', phase: 'black', inMarketPlay: true })).toBeNull();
        expect(fifthStageToBGMGroup({ active: true, stage: 'window', phase: 'return', inMarketPlay: true })).toBeNull();
    });

    it('plays track 03 during fireworks', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'window', phase: 'fireworks', inMarketPlay: true })).toBe('fireworks');
    });

    it('uses hearth in album summary and gaming when revisiting market shops', () => {
        expect(fifthStageToBGMGroup({ active: true, stage: 'album', inReplayMarket: false })).toBe('hearth');
        expect(fifthStageToBGMGroup({ active: true, stage: 'album', inReplayMarket: true })).toBe('gaming');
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
