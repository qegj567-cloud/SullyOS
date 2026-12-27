// iOS 安装包里内置剧情预设的默认档位，见 docs/ios-package.md「内置剧情预设」。
import { expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));

import { BUILTIN_NIGHT_SCREENING_PRESET, compileStoryPreset, duplicateStoryPreset } from './storyTheater';

const CAMERA = ['nmj-v69-intimacy-camera-m0', 'nmj-v69-intimacy-camera-m1', 'nmj-v69-intimacy-camera-m2'];
const prompts = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts;
const byId = (id: string) => prompts.find(prompt => prompt.id === id)!;

it('镜头轴默认停在含蓄档，发给模型的是切镜那一档', () => {
    expect(CAMERA.filter(id => byId(id).enabled)).toEqual(['nmj-v69-intimacy-camera-m0']);
    expect(byId('nmj-v69-intimacy-camera-m0').name).toContain('｜默认');
    expect(byId('nmj-v69-intimacy-camera-m1').name).toContain('｜备选');
    const { messages } = compileStoryPreset({ preset: BUILTIN_NIGHT_SCREENING_PRESET, userName: '甲', characterNames: ['乙'],
        slots: { actors: '乙', persona: '甲', scenario: '重逢', worldBefore: '', worldAfter: '' } });
    const text = messages.map(message => message.content).join('\n');
    expect(text).toContain('镜头轴 M0');
    expect(text).toContain('默认 M0');
    expect(text).not.toContain('镜头轴 M1');
    expect(text).not.toContain('镜头轴 M2');
});

it('条目一条不少，三档都能切换；其余条目与网页版逐字相同', async () => {
    vi.resetModules();
    vi.doMock('./iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false, packageHas: () => true }));
    const web = (await import('./storyTheater')).BUILTIN_NIGHT_SCREENING_PRESET.document.prompts;
    expect(web.find(prompt => prompt.id === 'nmj-v69-intimacy-camera-m1')?.enabled).toBe(true);
    expect(prompts.map(prompt => prompt.id)).toEqual(web.map(prompt => prompt.id));
    const changed = new Set(['nmj-v69-intimacy-camera-m0', 'nmj-v69-intimacy-camera-m1', 'nmj-v69-intimacy-camera-note']);
    for (const prompt of web) {
        if (!changed.has(prompt.id)) expect(byId(prompt.id), prompt.id).toEqual(prompt);
        else if (prompt.id !== 'nmj-v69-intimacy-camera-note') expect(byId(prompt.id).content).toBe(prompt.content);
    }
    // 内置预设只读，换档是在复制出来的那份里开关条目。
    const copy = duplicateStoryPreset(BUILTIN_NIGHT_SCREENING_PRESET);
    expect(CAMERA.every(id => copy.document.prompts.some(prompt => prompt.id === id))).toBe(true);
});
