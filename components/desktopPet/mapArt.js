import {branchGlyph} from './branchArt';

export function linelessGlyph(type) {
  switch (type) {
    case 'onsen':
      return `
        <path d="M-9 2.5 Q-9 8.5 0 8.5 Q9 8.5 9 2.5 Z" fill="#8CCDC0"/>
        <ellipse cx="0" cy="2.5" rx="9" ry="2.2" fill="#B5E5DA"/>
        <path d="M-4 -1 Q-5.5 -4.5 -3 -7 M0 -1.5 Q-1.5 -5.5 1 -8 M4 -1 Q2.5 -4.5 5 -7" fill="none" stroke="#F0947D" stroke-width="1.9" stroke-linecap="round"/>`;
    case 'tram':
      return `
        <rect x="-9" y="-5" width="18" height="11" rx="3.2" fill="#F8EED8"/>
        <path d="M-9 1.5 H9 V3.2 Q9 6 6.2 6 H-6.2 Q-9 6 -9 3.2 Z" fill="#78AE9B"/>
        <rect x="-6.5" y="-2.8" width="4.2" height="3.2" rx="1" fill="#F7C272"/>
        <rect x="2.3" y="-2.8" width="4.2" height="3.2" rx="1" fill="#F7C272"/>
        <rect x="-1.2" y="-2.8" width="2.4" height="7" rx="0.8" fill="#5D9280"/>`;
    case 'lighthouse':
      return `
        <path d="M-4.8 8 L-2.6 -4.5 H2.6 L4.8 8 Z" fill="#FFFFFF"/>
        <path d="M-3.8 2.2 H3.8 L3.4 -0.4 H-3.4 Z" fill="#7CA7D4"/>
        <path d="M-4 -4.5 H4 L0 -8.8 Z" fill="#7CA7D4"/>
        <polygon points="3.5,-5.8 11,-8.5 11,-3" fill="#FBE08B" opacity="0.72"/>`;
    case 'maple':
      return `
        <rect x="-1.2" y="1" width="2.4" height="7.5" rx="1.2" fill="#B48469"/>
        <circle cx="-5.5" cy="-3.5" r="4.3" fill="#EC8B68"/>
        <circle cx="5.5" cy="-3.5" r="4.3" fill="#F4B274"/>
        <circle cx="0" cy="-6.8" r="4.5" fill="#E36E5A"/>`;
    case 'book':
      return `
        <path d="M-8.5 6 V-4.5 Q-4.2 -6.5 0 -3.8 Q4.2 -6.5 8.5 -4.5 V6 Q4.2 4 0 6.5 Q-4.2 4 -8.5 6 Z" fill="#F7E8CF"/>
        <path d="M0 -3.8 Q4.2 -6.5 8.5 -4.5 V6 Q4.2 4 0 6.5 Z" fill="#EED9BA"/>
        <rect x="-6" y="-1.5" width="4" height="1.3" rx="0.6" fill="#B79276"/>
        <rect x="2" y="-1.5" width="4" height="1.3" rx="0.6" fill="#B79276"/>
        <rect x="-6" y="1.4" width="3.5" height="1.3" rx="0.6" fill="#C7A68C"/>`;
    case 'tea':
      return `
        <path d="M-7.5 -1 H7.5 Q7 7.5 0 7.5 Q-7 7.5 -7.5 -1 Z" fill="#9BC49C"/>
        <ellipse cx="0" cy="-1" rx="7.5" ry="2" fill="#C3DFBF"/>
        <circle cx="0" cy="-5.2" r="2.2" fill="#ECE4D5" opacity="0.9"/>`;
    case 'torii':
      return `
        <rect x="-5.5" y="-5" width="2.4" height="13" rx="1" fill="#E47364"/>
        <rect x="3.1" y="-5" width="2.4" height="13" rx="1" fill="#E47364"/>
        <path d="M-10 -6.5 Q0 -4 10 -6.5 L9 -3.6 Q0 -1.8 -9 -3.6 Z" fill="#DA5E4F"/>
        <rect x="-7.5" y="-1.8" width="15" height="2.2" rx="1" fill="#E47364"/>`;
    case 'tent':
      return `
        <polygon points="-9,7.5 0,-7.5 9,7.5" fill="#F7CF79"/>
        <polygon points="-3.2,7.5 0,-0.2 3.2,7.5" fill="#8B634A"/>
        <path d="M-6.5 -7.8 Q0 -11 6.8 -8" fill="none" stroke="#6ED6BF" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'bridge':
      return `
        <path d="M-9.5 6 Q0 -4.5 9.5 6 L9.5 3 Q0 -7.5 -9.5 3 Z" fill="#D59574"/>
        <path d="M-8 7.8 Q-4 5.8 0 7.8 T8 7.8" fill="none" stroke="#85B4D4" stroke-width="2" stroke-linecap="round"/>`;
    case 'lantern':
      return `
        <ellipse cx="0" cy="0.5" rx="6.2" ry="7.2" fill="#EC7A62"/>
        <ellipse cx="-1.5" cy="-1.2" rx="2.4" ry="4" fill="#F9B48B" opacity="0.55"/>
        <rect x="-3" y="-7.6" width="6" height="2.2" rx="1" fill="#8C5B4D"/>
        <rect x="-1" y="7.5" width="2" height="3.8" rx="1" fill="#F4C76E"/>`;
    case 'oasis':
      return `
        <path d="M-9.5 6.5 Q-3.5 0 2 5 Q6 7.5 9.5 5.5 V8 H-9.5 Z" fill="#ECC98E"/>
        <ellipse cx="0" cy="4.2" rx="5.5" ry="2.6" fill="#77BFC4"/>
        <path d="M4.5 -5.8 A3.8 3.8 0 1 0 7.5 -2.2 A3 3 0 1 1 4.5 -5.8 Z" fill="#F5CB69"/>`;
    case 'tower':
      return `
        <polygon points="-5.8,8 -1.4,-6 1.4,-6 5.8,8 2.4,8 0,3.2 -2.4,8" fill="#E67A65"/>
        <rect x="-4.4" y="1.5" width="8.8" height="2" rx="1" fill="#FFFDF9"/>
        <rect x="-1" y="-9.5" width="2" height="4" rx="1" fill="#E67A65"/>`;
    default:
      return branchGlyph(type) || `<circle r="5" fill="#E68B96"/>`;
  }
}
