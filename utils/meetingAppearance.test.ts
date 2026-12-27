import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { MEETING_APPEARANCES, MEETING_READING_CSS, STORY_READING_CSS_EXAMPLE, STORY_GAME_CSS_EXAMPLE, storyComposerAppearance, STORY_TEXT_SIZE_CSS, meetingAppearance, validateMeetingAppearance } from './meetingAppearance';
import { decorationPatches, portableDecoration, validateDecoration } from './chatDecoration';
import { BEAUTY_CATEGORIES, belongsInBeautyLibrary, decorationCategories } from './beautyCategories';
import { decorationPreviewScenes, decorationThumbnailPart } from './decorationPreviewScenes';
import { validateBeautyPackage } from './beautyShareContract';
import { makeWorkshopPreset, projectWorkshopPreset } from './decorationWorkshop';

describe('meeting appearance presets', () => {
    it('only explicit v2 selectors change the composer of a reading package', () => {
        const game = (customCss: string) => storyComposerAppearance({preset: 'paper', customCss}).game;
        expect(storyComposerAppearance().game).toBe(true);
        expect(storyComposerAppearance({preset: 'none', customCss: '.bad{}'})).toEqual({game:true,customCss:''});
        for (const css of [
            '', STORY_READING_CSS_EXAMPLE, '/* .meeting-reading .meeting-story-v2 {} */',
            '.meeting-reading .meeting-story-v20 {}', '.meeting-reading .meeting-story-v2-alt {}',
            '.meeting-reading:not(.meeting-story-v2) {}',
            '.meeting-reading [data-name=".meeting-reading .meeting-story-v2"] {}',
            '.meeting-reading .story-send-button::before { content: ".meeting-reading .meeting-story-v2"; }',
            '.meeting-reading .meeting-story-v2 {} body { color:black }',
        ]) expect(game(css), css).toBe(false);
        expect(game(STORY_GAME_CSS_EXAMPLE)).toBe(true);
        expect(game('.meeting-reading .meeting-story-footer, .meeting-reading /* new */ .meeting-story-v2 {}')).toBe(true);
        expect(game('@media (max-width:400px) { .meeting-reading .meeting-story-v2 .story-speaker { color: red } }')).toBe(true);
    });
    it.each(['date', 'story'] as const)('%s custom CSS survives sharing and application, while out-of-scope CSS is rejected', async part => {
        const css = part === 'story' ? STORY_READING_CSS_EXAMPLE : '.meeting-reading { --meeting-paper: #fff0ed; --meeting-font-size: 19px; }';
        const pack = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'自制书页',parts:{[part]:{preset:'novel',customCss:css}}});
        expect((validateBeautyPackage(pack).data.parts as any)[part].customCss).toBe(css);
        expect((await portableDecoration(pack)).parts[part]?.customCss).toBe(css);
        const patches = await decorationPatches(pack,[part],'character',{id:'c'} as any,{} as any);
        expect((part === 'date' ? patches.character.dateAppearance : patches.theme.storyAppearance)?.customCss).toBe(css);
        expect(() => validateMeetingAppearance({preset:'novel',customCss:'body {display:none}'})).toThrow();
    });
    it('two separate chat categories follow notification sounds', () => {
        const ids = BEAUTY_CATEGORIES.map(([id]) => id).filter(id => id !== 'collaboration');
        expect(ids.slice(ids.indexOf('sound') + 1, ids.indexOf('sound') + 3)).toEqual(['date', 'story']);
        expect(belongsInBeautyLibrary(['date'], 'chat')).toBe(true);
        expect(belongsInBeautyLibrary(['story'], 'appearance')).toBe(false);
    });
    it.each(['date', 'story'] as const)('%s roundtrips visual data only and applies to the correct scope', async part => {
        for (const style of MEETING_APPEARANCES) {
            const pack = validateDecoration({ format:'sullyos-chat-decoration', version:1, name:'我的书页', parts:{[part]:{preset:style.id,systemPrompt:'private',messages:['private']}} });
            expect(pack.parts[part]).toEqual({preset:style.id});
            expect(validateBeautyPackage(pack).kind).toBe('chat-decoration');
            expect(await portableDecoration(pack)).toEqual(pack);
            expect(decorationCategories(pack)).toEqual([part]);
            expect(decorationThumbnailPart(pack)).toBe(part);
            expect(decorationPreviewScenes(pack)[0].id).toBe(part+'-reading');
            const changes = await decorationPatches(pack,[part],'character',{id:'c'} as any,{} as any);
            if(part==='date') {
                expect(changes.character).toEqual({dateAppearance:{preset:style.id,name:'我的书页'},chatIndependentParts:['date']});
                expect(changes.theme).toEqual({});
            } else {
                // 角色范围应用会记下本次选择的部件；剧场外观仍只写全局主题
                expect(changes.character).toEqual({chatIndependentParts:['story']});
                expect(changes.theme).toEqual({storyAppearance:{preset:style.id,name:'我的书页'}});
            }
            expect(projectWorkshopPreset(pack,part)).toEqual(pack);
            expect(validateDecoration(makeWorkshopPreset(part)).parts[part]).toBeDefined();
        }
    });
    it('剧情标签和说明的默认字号只写在一处，元素上不带字号类', () => {
        for (const [part, size] of [['label', '12px'], ['meta', '11px']]) {
            const rules = (MEETING_READING_CSS + STORY_TEXT_SIZE_CSS).split('\n').filter(line => line.includes(`.meeting-story-${part}`) && line.includes('font-size'));
            expect(rules).toEqual([`:is(.story-theme,.meeting-reading) .meeting-story-${part} { font-size:var(--meeting-story-${part}-size,${size}); }`]);
        }
        const session = readFileSync(join(__dirname, '../components/date/story/StoryTheaterSession.tsx'), 'utf8');
        const classes = session.match(/meeting-story-(?:label|meta)\b[^'`]*/g) || [];
        expect(classes.length).toBeGreaterThan(0);
        expect(classes.filter(value => /\btext-(?:xs|sm|base|\[[\d.]+(?:px|rem)\])/.test(value))).toEqual([]);
    });
    it('rejects invalid or mixed packs; none restores the unmodified surface', () => {
        expect(()=>validateMeetingAppearance({preset:'evil'})).toThrow();
        expect(()=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:'bad',parts:{date:{preset:'novel'},css:'body{}'}})).toThrow();
        expect(meetingAppearance(undefined).name).toBe('无');
        expect(meetingAppearance({preset:'none',name:'旧书页'}).name).toBe('无');
        expect(meetingAppearance({preset:'novel',name:'自定义名字'}).name).toBe('自定义名字');
    });
});
