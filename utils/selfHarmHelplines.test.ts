import { describe, expect, it } from 'vitest';
import { SELF_HARM_DIRECTORY_URL, SELF_HARM_REGION_HELP, selfHarmHelpFor } from './selfHarmHelplines';

const PHONE = /^(?=.*\d)[\d +-]+$/;

describe('各地区求助热线', () => {
    it.each(Object.entries(SELF_HARM_REGION_HELP))('%s 的号码和说明齐全', (code, help) => {
        expect(help.region).toBe(code);
        expect(code).toMatch(/^[A-Z]{2}$/);
        expect(help.emergency).toMatch(PHONE);
        for (const line of help.helplines) {
            expect(line.contact).toMatch(PHONE);
            expect(line.name).not.toBe('');
            expect(line.hours).not.toBe('');
            if (line.url) expect(new URL(line.url).protocol).toBe('https:');
            expect(Intl.getCanonicalLocales(line.languages)).toHaveLength(line.languages.length);
        }
    });

    it('苹果商店的三位代码能查到对应地区，且每个收录地区都有', () => {
        const alpha3 = ['CHN', 'HKG', 'MAC', 'TWN', 'JPN', 'KOR', 'SGP', 'MYS', 'USA', 'CAN', 'GBR', 'AUS', 'NZL', 'DEU', 'FRA'];
        const alpha2 = ['CN', 'HK', 'MO', 'TW', 'JP', 'KR', 'SG', 'MY', 'US', 'CA', 'GB', 'AU', 'NZ', 'DE', 'FR'];
        expect(alpha3.map(code => selfHarmHelpFor(code)?.region)).toEqual(alpha2);
        expect(Object.keys(SELF_HARM_REGION_HELP).sort()).toEqual([...alpha2].sort());
    });

    it('大小写不限', () => {
        expect(selfHarmHelpFor('us')?.region).toBe('US');
        expect(selfHarmHelpFor('jpn')?.region).toBe('JP');
    });

    it('没有核实过的地区和空值返回 null', () => {
        for (const code of ['BR', 'BRA', 'OTHER', '', null, undefined]) expect(selfHarmHelpFor(code)).toBeNull();
    });

    it('美国 988 带官网链接', () => {
        for (const line of SELF_HARM_REGION_HELP.US.helplines) expect(line.url).toMatch(/^https:\/\/988lifeline\.org\//);
    });

    it('目录链接是 https', () => {
        expect(new URL(SELF_HARM_DIRECTORY_URL).protocol).toBe('https:');
    });
});
