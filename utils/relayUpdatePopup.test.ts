// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { shouldOfferRelayNotice } from '../components/os/NovemberUpdatePopups';

it('is offered on official sites and the APK but not on forks, which cannot use the relay', () => {
    expect(shouldOfferRelayNotice('https://friedsully.com/')).toBe(true);
    expect(shouldOfferRelayNotice('https://localhost/')).toBe(true);
    expect(shouldOfferRelayNotice('https://someone.github.io/SullyOS/')).toBe(false);
});
