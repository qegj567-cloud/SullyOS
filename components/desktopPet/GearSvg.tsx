import React from 'react';
const drawings=[
 <><path fill="#93bcaf" d="m3 10 11-5 11 5 11-5v24l-11 5-11-5-11 5z"/><path fill="#d1e4bf" d="M14 5l11 5v24l-11-5z"/><path fill="#fbebce" d="m5 23 9-8 7 4 11-7 1 3-12 8-7-4-8 7z"/><circle cx="26" cy="15" r="3" fill="#df9a81"/></>,
 <><rect x="3" y="11" width="34" height="22" rx="5" fill="#a18f80"/><path fill="#c5b6a0" d="M4 16h32v9H4z"/><rect x="8" y="7" width="11" height="6" rx="2" fill="#a18f80"/><circle cx="23" cy="22" r="8" fill="#e6d7ba"/><circle cx="23" cy="22" r="5" fill="#859ba4"/><circle cx="21" cy="20" r="2" fill="#c7d9dc"/></>,
 <><path fill="#d7a968" d="M2 32 16 7h8l14 25z"/><path fill="#f0cb92" d="M1 32 16 7l11 25z"/><path fill="#9b8070" d="m10 32 6-14 6 14z"/></>,
 <><circle cx="29" cy="21" r="7" fill="#b3c2a7"/><circle cx="29" cy="21" r="4" fill="#fff6e5"/><path fill="#99bca8" d="M5 14h23l-2 13q-9 10-18 0z"/><ellipse cx="16" cy="14" rx="12" ry="4" fill="#dae2bf"/><ellipse cx="16" cy="14" rx="9" ry="2" fill="#bc9879"/></>,
 <><path fill="#8d796a" d="M13 12q0-15 14-6l1 6h-3q0-8-6-7-4 0-4 7z"/><rect x="9" y="11" width="23" height="21" rx="9" fill="#dd9582"/><rect x="16" y="12" width="9" height="19" rx="4" fill="#ebaf8e"/><path fill="#a6816b" d="M13 10h16v4H13zm0 20h16v3H13z"/><path fill="#e4b975" d="M19 33h3v5h-3z"/></>,
 <><path fill="#e4aaa2" d="m3 16 22-9 13 18-23 10z"/><path fill="#f2c9b6" d="m8 14 4-1 13 17-4 2zm9-4 4-2 13 17-4 2z"/><path fill="#f7dcc5" d="m7 22 22-9 2 3-22 9zm5 7 22-10 2 3-22 9z"/></>,
];
export function GearSvg({item}:{item:number}){return <svg width="30" height="30" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="34" rx="15" ry="3" fill="#d1bda4" opacity=".35"/>{drawings[item]}</svg>;}
