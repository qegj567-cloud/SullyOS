import {linelessGlyph} from './mapArt';
import {REGIONS,LANDMARKS} from '../../utils/desktopPet/islands';

const mainlineExtras=['cliff_404','binary_maple','cache_bookshop','gc_teahouse','cdn_torii','git_bridge','idb_oasis','ping_tower'];
export function extraCard(id){
 const spot=LANDMARKS.find(s=>s.id===id),r=REGIONS.find(r=>r.id===spot.region);
 return {id,title:spot.name,archiveNo:'NO.'+String(mainlineExtras.includes(id) ? mainlineExtras.indexOf(id)+5 : LANDMARKS.indexOf(spot)+1).padStart(2,'0')+' · '+r.en,coord:spot.coord,stampInk:r.ink,souvenir:spot.souvenir,poseSingle:{pose:'wave',t:.43},slotSingle:{x:282,y:245,w:127,h:153},poseDual:[{x:224,y:241,w:122,h:150,pose:'stretch',t:.42},{x:328,y:247,w:118,h:145,pose:'wave',t:.5}]};
}
export function extraStamp(card){
 const spot=LANDMARKS.find(s=>s.id===card.id);
 return `<path d="M16 24L36 11H78L96 26V86L77 99H34L16 86Z" fill="none" stroke="${card.stampInk}" stroke-width="3"/><g transform="translate(56 48) scale(2.6)">${linelessGlyph(spot.icon)}</g><text x="56" y="83" text-anchor="middle" font-size="10" fill="${card.stampInk}">${spot.id.split('_')[0].toUpperCase()}</text>`;
}
