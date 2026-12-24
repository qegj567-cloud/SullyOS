import { expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false }));

import { ensureProviderConsent, pendingProviderConsentHost, requireProviderConsent } from './providerConsent';

it('网页版和安卓包不询问，直接放行', async () => {
    expect(await ensureProviderConsent('https://api.a.example/v1/chat/completions')).toBe(true);
    await expect(requireProviderConsent(['https://api.a.example/v1', 'https://b.example/v1'])).resolves.toBeUndefined();
    expect(pendingProviderConsentHost()).toBeNull();
});
