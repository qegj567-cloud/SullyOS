import {rect} from './postcardInk';

// Shadow, half-shadow, reflected light, lit surface and paper white.
// Work in the illustration only. Neither the puppet nor the postage is tinted.
const dyes={
  ember:'08071b 301036 932446 ff644c fff2dd',
  wine:'0a071a 281139 932054 fd6980 fff1dd',
  flame:'0b050f 390517 9b1020 fb4140 ffe5ca',
  evening:'070920 211947 684083 ff8189 fff2d6',
  rain:'050818 161944 405fa2 68c6dd f6f5ff',
  pearl:'090b24 272258 87639d f79fb3 fff8f5',
  tide:'050d23 102855 176e92 42d5c7 eafff8',
  meadow:'031323 092c36 167069 88dea3 f7ffe1',
  jade:'040f19 0a2733 175e65 6ccab4 e6fff9',
  mist:'061124 102545 345d80 87bad0 f0fbff',
  cove:'050b22 0b2148 195782 57bfd5 e7ffff',
  navy:'03091a 0c1d3b 274674 658eaf defaff',
  ocean:'030b22 0e2951 225999 75bbed f0fffc',
  indigo:'08091f 17114a 443597 9390f2 f5f1ff',
  iris:'0c081c 25124c 653996 cd79c5 ffe6f3',
  mulberry:'13091c 2d163d 872d65 f1709c fff1ed',
  lilac:'100b25 2a1f54 624a94 d296c4 fff2fc',
  rose:'180d20 40163f b23267 ff898c fff3e7',
  silver:'050505 252525 676767 bbbbbb ffffff',
};
// Light source in print coordinates, falloff, local colour retained in highlights.
const prints={
 utf8_alley:['ember',271,140,.59,.23],async_station:['evening',358,135,.48,.11],
 binary_maple:['flame',266,128,.66,.18],teapot_418:['pearl',174,187,.64,.14],
 redirect_ferry:['rain',151,155,.63,.06],stack_mill:['evening',360,136,.61,.13],
 mutex_hammock:['indigo',247,154,.69,.09],debounce_bell:['tide',278,187,.48,.09],
 gc_teahouse:['jade',283,158,.63,.12],cache_bookshop:['rain',231,183,.33,.03],
 coldboot_nursery:['meadow',180,195,.84,.16],slowlog_trail:['jade',299,173,.66,.16],
 recursive_glass:['jade',277,202,.82,.12],localhost_onsen:['mist',290,168,.46,.15],
 rubber_duck:['cove',161,183,.75,.13],fifo_pier:['cove',227,176,.74,.2],
 overflow_weir:['cove',182,151,.3,.72],echo_grotto:['ocean',245,196,.69,.15],
 sleep_aurora:['navy',229,121,.52,.55],timezone_inn:['navy',313,159,.59,.48],
 cliff_404:['ocean',151,104,.81,.12],breakpoint_lift:['navy',279,163,.75,.08],
 diff_ice:['ocean',269,153,.78,.1],bisect_dome:['indigo',315,138,.6,.38],
 cron_laundry:['iris',420,190,.69,.24],cdn_torii:['flame',253,149,.67,.02],
 git_bridge:['lilac',259,137,.31,.77],semaphore_reef:['lilac',166,162,.54,.28],
 udp_post:['mulberry',181,155,.63,.24],null_garden:['mulberry',212,158,.56,.48],
 ping_tower:['mulberry',173,130,.4,.64],idb_oasis:['rose',170,133,.41,.24],
 last_commit:['silver',264,164,.48,0],
};
const rgb=hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));
export function develop(scene,uid,print){
  if(!print)return scene;
  const [name,x,y,shade,local]=print;
  const ramp=dyes[name].split(' ').map(rgb);
  const mapped=new Map();
  // The source drawings use hex inks. Tiny local lights marked rgb() stay in
  // their own colour, even where the paper and the shadows are cold.
  function colour(_,attribute,hex){
    if(!mapped.has(hex)){
      const [r,g,b]=rgb(hex);
      const t=Math.min(3.9999,Math.max(0,((r*.26+g*.62+b*.12)-12)/240*4));
      const j=Math.floor(t);
      // Keep the red carriage, ceramics, and golden duck readable against blue shadows.
      const warm=r>g*1.25 && r>b*1.45 && r>148;
      const accent=['navy','cove','ocean','rain','tide'].includes(name) && warm ? .84 : local;
      const mix=accent*Math.min(1,t*.64);
      const paint=[r,g,b].map((v,i)=>Math.round(v*mix+(1-mix)*(ramp[j][i]+(ramp[j+1][i]-ramp[j][i])*(t-j))));
      mapped.set(hex,'rgb('+paint.join(',')+')');
    }
    return attribute+'="'+mapped.get(hex)+'"';
  }
  const grade=str=>str.replace(/(fill|stroke|stop-color)="#([a-fA-F0-9]{6})"/g,colour);
  const edge='#'+dyes[name].split(' ')[0];
  const vignette='<radialGradient id="'+uid+'-shade" gradientUnits="userSpaceOnUse" cx="'+x+'" cy="'+y+'" r="346">'+
      '<stop offset=".13" stop-color="'+edge+'" stop-opacity="0"/><stop offset=".66" stop-color="'+edge+'" stop-opacity="'+(shade*.34)+'"/>'+
      '<stop offset="1" stop-color="'+edge+'" stop-opacity="'+shade+'"/></radialGradient>';
  return {defs:grade(scene.defs)+vignette,back:grade(scene.back)+rect(0,0,540,420,'url(#'+uid+'-shade)'),front:grade(scene.front)};
}
export function expose(id,scene,uid){
  return develop(scene,uid,prints[id]);
}
