import { describe, expect, it } from 'vitest';
import { displayGameLocation } from '../../components/game/gameLocation';

describe('displayGameLocation', () => {
    it('旧存档里的英文占位当作没有地点', () => {
        expect(displayGameLocation('Unknown')).toBe('');
        expect(displayGameLocation('Start Point')).toBe('');
        expect(displayGameLocation(undefined)).toBe('');
    });

    it('真实地点原样显示', () => {
        expect(displayGameLocation(' 雾港码头 ')).toBe('雾港码头');
    });
});
