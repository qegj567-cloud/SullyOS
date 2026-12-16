import {linelessGlyph} from './mapArt';
import {REGIONS,LANDMARKS} from '../../utils/desktopPet/islands';

const notes={
 cliff_404:'顺着海鸟走到路的尽头，灯塔还亮着。替你捡了枚听得见浪声的贝壳。',
 binary_maple:'山路每过一棵枫树就分成两条，我挑了落叶多的那一边。',
 cache_bookshop:'书阁最上层那本旧诗集里，还留着去年秋天的银杏。',
 gc_teahouse:'店主扫完落叶才开第一壶茶。杯底的小月亮也跟着晃。',
 cdn_torii:'穿过最后一座鸟居，云海刚好让出一条路，风铃响了三声。',
 git_bridge:'两股溪水在雪桥下合流。我沿着只有一行脚印的桥面走了回来。',
 idb_oasis:'沙丘背面藏着一弯蓝水，月亮和泉水一起躺在明信片里。',
 ping_tower:'塔上的灯一层层亮起来，我试着叫你的名字，回声很快就到了。',
};
export function extraCard(id){
 const spot=LANDMARKS.find(s=>s.id===id),r=REGIONS.find(r=>r.id===spot.region);
 return {id,title:spot.name,archiveNo:'NO.'+String(spot.note ? LANDMARKS.indexOf(spot)+1 : Object.keys(notes).indexOf(id)+5).padStart(2,'0')+' · '+r.en,coord:spot.coord,stampCode:spot.name.split(' ')[0],stampInk:r.ink,tapeColor:r.tape,tapePattern:'check',souvenir:spot.souvenir,note:spot.note||notes[id],note02:spot.note02||notes[id],poseSingle:{pose:'wave',t:.43},slotSingle:{x:282,y:245,w:127,h:153,shadowX:344,shadowY:393},poseDual:[{x:224,y:241,w:122,h:150,pose:'stretch',t:.42},{x:328,y:247,w:118,h:145,pose:'wave',t:.5}]};
}
export function extraStamp(card){
 const spot=LANDMARKS.find(s=>s.id===card.id);
 return `<path d="M16 24L36 11H78L96 26V86L77 99H34L16 86Z" fill="none" stroke="${card.stampInk}" stroke-width="3"/><g transform="translate(56 48) scale(2.6)">${linelessGlyph(spot.icon)}</g><text x="56" y="83" text-anchor="middle" font-size="10" fill="${card.stampInk}">${spot.id.split('_')[0].toUpperCase()}</text>`;
}
