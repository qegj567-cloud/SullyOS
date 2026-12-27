import { beforeEach, describe, expect, it } from 'vitest';
import {
    LEGAL_CONSENT_KEY,
    LEGAL_VERSION,
    acceptLegalConsent,
    legalDocFromSearch,
    needsLegalConsent,
} from './legalConsent';
import { isSharedSpaceKey } from './userSpaces';
import { privateLocalExcluded } from './userSpaceBackup';

const DISCLAIMER_KEY = 'sullyos_disclaimer_accepted';

const throwingStorage = (): Storage => ({
    get length(): number { throw new Error('denied'); },
    key() { throw new Error('denied'); },
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
    clear() { throw new Error('denied'); },
});

describe('首次启动确认页的判定', () => {
    beforeEach(() => localStorage.clear());

    it('全新设备要确认，判定本身不写任何东西', () => {
        expect(needsLegalConsent()).toBe(true);
        expect(localStorage.getItem(LEGAL_CONSENT_KEY)).toBeNull();
    });

    it('点过免责弹窗的老设备静默记为已确认，不显示确认页', () => {
        localStorage.setItem(DISCLAIMER_KEY, '1700000000000');
        expect(needsLegalConsent(localStorage, 42)).toBe(false);
        expect(JSON.parse(localStorage.getItem(LEGAL_CONSENT_KEY)!)).toEqual({ version: LEGAL_VERSION, acceptedAt: 42, legacy: true });
    });

    it('应用启动时自动写的默认设置不算使用痕迹', () => {
        localStorage.setItem('os_theme', '{"hue":245}');
        localStorage.setItem('os_api_config', '{}');
        expect(needsLegalConsent()).toBe(true);
    });

    it('确认后不再需要', () => {
        expect(acceptLegalConsent(localStorage, 7)).toBe(true);
        expect(JSON.parse(localStorage.getItem(LEGAL_CONSENT_KEY)!)).toEqual({ version: LEGAL_VERSION, acceptedAt: 7, legacy: false });
        expect(needsLegalConsent()).toBe(false);
    });

    it('记录损坏时重新确认', () => {
        localStorage.setItem(LEGAL_CONSENT_KEY, 'not json');
        expect(needsLegalConsent()).toBe(true);
    });

    it('存储读不了时显示确认页，确认写不进去时不抛错', () => {
        expect(needsLegalConsent(throwingStorage())).toBe(true);
        expect(needsLegalConsent(null)).toBe(true);
        expect(acceptLegalConsent(throwingStorage())).toBe(false);
    });

    it('老设备写不进确认记录也照样放行', () => {
        const storage = throwingStorage();
        storage.getItem = (key: string) => key === DISCLAIMER_KEY ? '1' : null;
        expect(needsLegalConsent(storage)).toBe(false);
    });

    it('确认记录是设备状态：各用户空间共用，不进备份', () => {
        expect(isSharedSpaceKey(LEGAL_CONSENT_KEY)).toBe(true);
        expect(privateLocalExcluded(LEGAL_CONSENT_KEY)).toBe(true);
    });
});

describe('协议网址直达', () => {
    it('只认登记过的几份', () => {
        expect(legalDocFromSearch('?legal=privacy')).toBe('privacy');
        expect(legalDocFromSearch('?x=1&legal=terms')).toBe('terms');
        expect(legalDocFromSearch('?legal=privacy-en')).toBe('privacy-en');
        expect(legalDocFromSearch('?legal=terms-en')).toBe('terms-en');
        expect(legalDocFromSearch('?legal=crisis')).toBe('crisis');
        expect(legalDocFromSearch('?legal=crisis-en')).toBe('crisis-en');
        expect(legalDocFromSearch('?legal=other')).toBeNull();
        expect(legalDocFromSearch('')).toBeNull();
    });
});
