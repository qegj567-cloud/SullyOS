import { beforeEach, describe, expect, it } from 'vitest';
import {
    LEGAL_CONSENT_KEY,
    LEGAL_REVISION,
    LEGAL_VERSION,
    acceptLegalConsent,
    isLegalRevisionUnread,
    markLegalRevisionSeen,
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

describe('重大修订提示', () => {
    const record = () => JSON.parse(localStorage.getItem(LEGAL_CONSENT_KEY)!);
    const confirmedAt = (version: string) => localStorage.setItem(LEGAL_CONSENT_KEY, JSON.stringify({ version, acceptedAt: 7, legacy: false }));
    beforeEach(() => localStorage.clear());

    it('确认过更早版本的设备提示一次，关掉后不再提示，确认记录原样保留', () => {
        confirmedAt('2026-12-29');
        expect(isLegalRevisionUnread()).toBe(true);
        markLegalRevisionSeen();
        expect(isLegalRevisionUnread()).toBe(false);
        expect(record()).toEqual({ version: '2026-12-29', acceptedAt: 7, legacy: false, revisionSeen: LEGAL_REVISION.version });
        expect(needsLegalConsent()).toBe(false);
    });

    it('看过以前那次修订的设备，这次照样提示', () => {
        localStorage.setItem(LEGAL_CONSENT_KEY, JSON.stringify({ version: '2026-11-29', acceptedAt: 7, legacy: false, revisionSeen: '2026-12-01' }));
        expect(isLegalRevisionUnread()).toBe(true);
    });

    it('新装设备确认的就是修订后的正文，不提示', () => {
        expect(isLegalRevisionUnread()).toBe(false);
        acceptLegalConsent();
        expect(isLegalRevisionUnread()).toBe(false);
    });

    it('静默记为已确认的老设备没看过确认页，要提示', () => {
        localStorage.setItem(DISCLAIMER_KEY, '1700000000000');
        needsLegalConsent();
        expect(isLegalRevisionUnread()).toBe(true);
        markLegalRevisionSeen();
        expect(isLegalRevisionUnread()).toBe(false);
    });

    it('修订版本不晚于当前正文版本，不然新装设备一确认就会弹', () => {
        expect(LEGAL_REVISION.version <= LEGAL_VERSION).toBe(true);
    });

    it('存储读写不了时不提示也不抛错', () => {
        expect(isLegalRevisionUnread(throwingStorage())).toBe(false);
        expect(() => markLegalRevisionSeen(throwingStorage())).not.toThrow();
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
