import { describe, expect, it } from 'vitest';
import {
    BUILTIN_ROOM_ASSET_PREFIX,
    normalizeBuiltInRoomTemplateAssetsInPlace,
    resolveBuiltinRoomAssetUrl,
    toPortableBuiltinRoomAsset,
} from './roomTemplateAssets';

describe('built-in room template asset portability', () => {
    it('stores fetched template-relative assets without the current origin', () => {
        const template: any = {
            room: { wallImage: 'assets/wall.png', floorImage: 'linear-gradient(#fff,#eee)' },
            items: [{ image: 'assets/item-01.png' }],
        };

        normalizeBuiltInRoomTemplateAssetsInPlace(template, 'forest-cottage');

        expect(template.room.wallImage).toBe(`${BUILTIN_ROOM_ASSET_PREFIX}forest-cottage/assets/wall.png`);
        expect(template.room.floorImage).toBe('linear-gradient(#fff,#eee)');
        expect(template.items[0].image).toBe(`${BUILTIN_ROOM_ASSET_PREFIX}forest-cottage/assets/item-01.png`);
    });

    it('repairs legacy absolute URLs from another origin or deployment prefix', () => {
        expect(toPortableBuiltinRoomAsset(
            'http://localhost:5173/room-templates/blue-minimal/assets/item-07.png',
        )).toBe(`${BUILTIN_ROOM_ASSET_PREFIX}blue-minimal/assets/item-07.png`);

        expect(toPortableBuiltinRoomAsset(
            'https://old.example/SullyOS/room-templates/forest-cottage/assets/floor.png',
        )).toBe(`${BUILTIN_ROOM_ASSET_PREFIX}forest-cottage/assets/floor.png`);
    });

    it('resolves the same backup reference against the new deployment base', () => {
        const stored = `${BUILTIN_ROOM_ASSET_PREFIX}forest-cottage/assets/item-03.png`;

        expect(resolveBuiltinRoomAssetUrl(stored, {
            baseUrl: '/SullyOS/',
            pageHref: 'https://new.example/SullyOS/index.html',
        })).toBe('/SullyOS/room-templates/forest-cottage/assets/item-03.png');

        expect(resolveBuiltinRoomAssetUrl(stored, {
            baseUrl: './',
            pageHref: 'https://pages.example/SullyOS/',
        })).toBe('/SullyOS/room-templates/forest-cottage/assets/item-03.png');
    });

    it('存着旧网址的房间素材换到别的网址打开仍能显示', () => {
        const options = { baseUrl: '/NewDeploy/', pageHref: 'https://new.example/NewDeploy/' };
        expect(resolveBuiltinRoomAssetUrl('https://old.example/SullyOS/room-templates/forest-cottage/assets/item-03.png', options))
            .toBe('/NewDeploy/room-templates/forest-cottage/assets/item-03.png');
        expect(resolveBuiltinRoomAssetUrl('https://images.example/custom-floor.png', options)).toBe('https://images.example/custom-floor.png');
    });

    it('leaves external images and unknown template-like URLs untouched', () => {
        expect(toPortableBuiltinRoomAsset('https://images.example/furniture.png')).toBe('https://images.example/furniture.png');
        expect(toPortableBuiltinRoomAsset('https://old.example/room-templates/custom-room/assets/chair.png'))
            .toBe('https://old.example/room-templates/custom-room/assets/chair.png');
    });
});
