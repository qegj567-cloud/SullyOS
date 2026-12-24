// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateAvatar } from './defaultAvatar';
import { DEFAULT_CHARACTER_NAME, LEGACY_DEFAULT_USER_BIO, avatarAfterRename, clearLegacyDefaultBio, isAutoAvatar, upgradeLegacyDefaultUser } from './defaultProfiles';

describe('旧版英文默认简介', () => {
    it('完全等于旧默认串时清空', () => {
        expect(clearLegacyDefaultBio({ name: '小明', bio: 'No description yet.' })).toEqual({ name: '小明', bio: '' });
    });

    it('用户写过的不动，不用改时返回同一个对象', () => {
        for (const bio of ['大学生，喜欢吃辣', 'No description yet. 其实我是猫', ' No description yet.', '', undefined]) {
            const profile = { name: '小明', bio };
            expect(clearLegacyDefaultBio(profile)).toBe(profile);
        }
        expect(LEGACY_DEFAULT_USER_BIO).toBe('No description yet.');
    });
});

describe('改名时自动头像跟着变', () => {
    it('新建角色默认叫中文名', () => {
        expect(DEFAULT_CHARACTER_NAME).toBe('新角色');
    });

    it('自动生成的头像按新名字重新生成', () => {
        const before = { name: DEFAULT_CHARACTER_NAME, avatar: generateAvatar(DEFAULT_CHARACTER_NAME) };
        expect(avatarAfterRename(before, { ...before, name: '林澈' })).toBe(generateAvatar('林澈'));
    });

    it('旧版「New Character」生成的「N」头像，改过名后再改一次也能跟上', () => {
        const stuck = { name: '林澈', avatar: generateAvatar('New Character') };
        expect(avatarAfterRename(stuck, { ...stuck, name: '林澈澈' })).toBe(generateAvatar('林澈澈'));
    });

    it('名字清空的中间态先不动，再输入名字时照样生成', () => {
        const before = { name: '林澈', avatar: generateAvatar('林澈') };
        const cleared = { ...before, name: '' };
        expect(avatarAfterRename(before, cleared)).toBe(before.avatar);
        expect(avatarAfterRename(cleared, { ...cleared, name: '苏' })).toBe(generateAvatar('苏'));
    });

    it('用户上传的头像、或这次连头像一起换了，都原样保留', () => {
        const uploaded = { name: '林澈', avatar: 'blobref:b_avatar' };
        expect(avatarAfterRename(uploaded, { ...uploaded, name: '苏' })).toBe('blobref:b_avatar');
        const auto = { name: '林澈', avatar: generateAvatar('林澈') };
        expect(avatarAfterRename(auto, { name: '苏', avatar: 'blobref:b_new' })).toBe('blobref:b_new');
        // 名字没变（改别的字段）不重新生成
        expect(avatarAfterRename(auto, { ...auto })).toBe(auto.avatar);
    });

    it('只认 generateAvatar 的字母头像', () => {
        expect(isAutoAvatar(generateAvatar('User'))).toBe(true);
        expect(isAutoAvatar('data:image/svg+xml;utf8,<svg></svg>')).toBe(false);
        expect(isAutoAvatar('https://example.com/a.png')).toBe(false);
        expect(isAutoAvatar(undefined)).toBe(false);
    });
});

describe('字母头像', () => {
    it.each([['🐱小花', '🐱'], ['👩‍👩‍👧一家', '👩‍👩‍👧'], ['#1', '#'], ['<b>', '<'], ['&x', '&'], ['%a', '%'], [' 小夏', '小'], ['林澈', '林']])('%s 显示完整的首字 %s', (name, letter) => {
        const [head, ...rest] = generateAvatar(name).split(',');
        expect(head).toBe('data:image/svg+xml;utf8');
        expect(rest.join(',')).not.toContain('#'); // 地址里的 # 之后都会被丢掉
        const document = new DOMParser().parseFromString(decodeURIComponent(rest.join(',')), 'image/svg+xml');
        expect(document.querySelector('text')?.textContent).toBe(letter);
        expect(isAutoAvatar(generateAvatar(name))).toBe(true);
    });
});

describe('OSContext 接上了这几条', () => {
    const source = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');

    it('默认值不再是英文实际值', () => {
        expect(source).not.toContain("'No description yet.'");
        expect(source).not.toContain("'New Character'");
        expect(source).toContain('const name = DEFAULT_CHARACTER_NAME;');
    });

    it('启动时清旧默认简介，改角色、改用户资料都过一遍改名头像', () => {
        expect(source).toContain('upgradeLegacyDefaultUser(dbUser)');
        expect(source.match(/avatarAfterRename\(/g)).toHaveLength(2);
    });
});

describe('upgradeLegacyDefaultUser', () => {
    it('renames the legacy default "User" and regenerates its auto avatar', () => {
        const next = upgradeLegacyDefaultUser({ name: 'User', avatar: generateAvatar('User'), bio: 'No description yet.' });
        expect(next).toEqual({ name: '用户', avatar: generateAvatar('用户'), bio: '' });
    });
    it('keeps an uploaded avatar and leaves user-chosen names alone', () => {
        const uploaded = { name: 'User', avatar: 'blobref:abc', bio: '' };
        expect(upgradeLegacyDefaultUser(uploaded)).toEqual({ name: '用户', avatar: 'blobref:abc', bio: '' });
        const own = { name: 'Users', avatar: generateAvatar('Users'), bio: 'hi' };
        expect(upgradeLegacyDefaultUser(own)).toBe(own);
    });
});
