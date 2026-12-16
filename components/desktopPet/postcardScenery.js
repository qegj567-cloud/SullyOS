import {citadel,flight,town} from './postcardTown';
import {at,birds,dust,fade,gold,ivory,line,oval,path,pendant,rect,repeat,star,vine,white,arcade} from './postcardInk';

// In the lull, the paper tails of the glass chimes point almost straight down.
function windWood({canopy,ink,glow,mist}) {
  const sky=ink('grove',['rgb(17,43,83)','rgb(25,137,159)','rgb(156,239,218)','rgb(36,116,146)']);
  const bark=ink('elm',['#191821','#3d3136','#533833','#19151e']);
  const moss=ink('moss',['#f6e3a7','#a17a50','#583b39']);
  const glass=ink('glass',['#fffff2','#bce8cc','#86baa0']);
  function chime(x,y,s,len){
    const dome='M-23 10C-32 -32 32 -32 23 10Q0 17 -23 10Z';
    return at(x,y,s,line('M0 -'+len+'V-20',ivory,1.1)+oval(0,-22,2.7,2.7,gold)+
      fade(.47,oval(0,0,58,58,glow))+fade(.66,path(dome,glass))+line(dome,white,1.3)+
      line('M-17 -2Q-16 -10 -9 -12M-21 9Q0 4 21 9',white,1.8)+
      line('M0 -18V20L-3 31',ivory,.8)+oval(0,11,4,5,'#efb951')+
      path('M-9 30L3 32Q4 60 -19 79L-31 74Q-11 57 -9 30Z','rgb(255,92,68)')+
      path('M-9 30L3 32L0 39L-10 37ZM-18 62L-6 65L-10 69L-21 66Z',ivory));
  }
  const stone='#07101a',edge='#8ccdcf';
  const back=rect(0,0,540,420,sky)+
    fade(.18,repeat(9,i=>at(i*69-23,0,.7+i%4*.23,
      path('M0 -40Q38 168 -13 540H28L20 407Q52 225 29 98L82 10L30 73L20 -40Z','#673631'),i%3*6-5)))+
    fade(.44,citadel(345,229,.76,'#536270',ivory)+town(-28,242,1.1,'#344c63'))+
    fade(.63,arcade(77,218,.82,8,'#444459','#8daabd')+repeat(8,i=>rect(72.9+i*65.6,335,8.2,86,'#444459')))+
    fade(.61,oval(316,193,228,262,mist))+fade(.38,oval(367,271,304,92,glow))+
    path('M0 0H540V420H470V131Q455 75 326 23Q208 65 182 137V420H159V134Q148 88 90 78V0Z',stone)+
    line('M177 208V137Q199 66 326 15Q460 70 478 130V290',edge,1.4)+
    rect(148,128,46,7,stone)+rect(457,129,42,7,stone)+
    fade(.19,path('M375 0H483L119 420H-17ZM498 0H525L174 420H143Z',ivory))+
    fade(.35,canopy(401,0,1.5,'#925631','#f8bc54')+chime(428,161,.52,176))+
    path('M-9 411V-12H121Q80 47 145 66C212 81 215 44 306 45L372 14L325 49L371 53L300 56C205 64 193 125 91 95Q52 203 114 285L179 317L28 373Z',bark)+
    path('M27 270Q61 214 46 141Q64 215 27 270M68 70Q184 99 214 70Q168 109 68 70','#745347')+
    canopy(9,6,1.15,'#633924','#ffc15b')+canopy(124,1,.93,'#d6782c','#ffe795')+
    vine(216,65,.61,'#d3ad6e','#f5eac7',12)+chime(202,156,.55,127)+chime(274,115,.73,76)+
    fade(.78,dust(43,90,73,396,225,ivory,1.3))+
    arcade(18,311,1.23,3,stone,edge)+flight(307,310,16,11,6,stone,edge)+
    rect(484,214,56,214,stone)+line('M145 309H307M483 214H540',ivory,3)+
    path('M0 311H134L164 339Q107 382 124 420H0Z',bark)+
    path('M0 280Q56 264 147 304L221 308Q155 334 0 315Z',moss)+
    vine(114,307,1.1,'#336262','#82cabc')+vine(145,318,.71,'#403747','#f29662');
  const front=at(18,449,1.43,canopy(-19,0,1,'#602833','#9d412f'),-121)+
    at(546,427,1.3,canopy(0,0,1,'#5b2b2e','#b5552a'),122)+star(245,111,4);
  return {back,front};
}

// Two limestone basins divide the moon's reflection. The flood mark sits on the lip.
function weir({ink,mist}) {
  const sky=ink('lagoon',['#123449','#218989','#acfff1','#f6f6e1']);
  const pool=ink('pool',['#6da8a1','#e1fff8','#4c797c']);
  const fall=ink('fall',['#edffff','#97eace','#47a497','#b8ead8']);
  const stone=ink('basalt',['#235052','#0e1625']);
  const back=rect(0,0,540,420,sky)+oval(193,113,153,154,mist)+oval(193,113,54,54,white)+
    fade(.32,path('M0 75L46 107L73 112L149 174L237 184L318 143L370 125L437 68L540 24V229H0Z','#176265'))+
    path('M0 114L51 140L84 149L114 172L179 193L272 184L328 160L364 163L457 111L540 100V221H0Z','#348578')+
    fade(.8,oval(236,194,312,51,mist))+
    rect(0,192,540,228,pool)+
    fade(.83,repeat(15,i=>rect(157+17*Math.sin(i*2),193+i*2.6,52+i%4*12,1.9,white)))+
    path('M0 212Q135 248 278 222L260 334Q124 355 0 297Z',fall)+
    fade(.46,repeat(18,i=>rect((i*73)%240,236+i%3*4,1+i%3,48+i*19%58,white)))+
    path('M0 208Q135 247 278 218L275 228Q166 247 0 218Z',white)+
    oval(110,316,188,40,mist)+fade(.66,dust(67,0,296,250,35))+
    fade(.87,path('M130 349Q179 314 234 335L219 337H148L209 340L229 344Q200 361 133 353L195 350Z',white))+
    path('M540 188Q448 212 292 215L249 228L243 276L254 326L220 366L181 420H540Z',stone)+
    path('M540 187Q391 213 292 211L249 225L298 212Q404 210 540 184Z',white)+
    path('M248 225Q330 217 398 222L540 199V229L407 240H247Z','#d9f7e9')+
    path('M249 229L431 227L395 251H247Z','#69b8a2')+
    line('M248 227H433',white,3)+line('M272 167V242','#254742',3)+
    repeat(8,i=>rect(271,171+i*8,i%2?5:10,2,white))+
    at(272,116,.51,birds(0,0,white),-8)+fade(.65,dust(36,49,11,390,127));
  const front=path('M540 270L497 308L480 306L471 317L448 318L369 388L273 420H540Z','#050f1a')+
    path('M540 264L497 308L479 304L450 318L414 340L487 280Z','#205853')+
    oval(73,411,302,51,mist)+star(158,226,7)+star(198,343,5);
  return {back,front};
}

function snowBridge({ink,mist,glow}) {
  const sky=ink('winter',['#87708e','#f6dcd5','#fff8e9','#b390a9']);
  const bank=ink('ravine',['#a993b5','#fdf4ee']);
  const stream=ink('thaw',['#e6ccdc','#9587ac','#645777']);
  const timber='#4c213a';
  const cedar=(x,y,s,c)=>at(x,y,s,path('M0 0V-23L-23 -16L-12 -33L-20 -29L-8 -50L-15 -44L-5 -66L-9 -62L0 -92L9 -62L6 -65L17 -42L10 -45L20 -29L13 -32L25 -16L4 -23V0Z',c));
  const rail=path('M-26 292Q269 127 566 292V299Q269 134 -26 299Z',timber)+
    repeat(17,i=>{
      const x=i*37-26,y=210+82*((i-8)/8)**2;
      return rect(x-2,y-4,4,32,timber)+oval(x,y-4,3.6,3,ivory);
    });
  const back=rect(0,0,540,420,sky)+oval(279,101,229,199,glow)+
    fade(.49,path('M0 107L68 56L86 74L117 67L243 167L328 126L357 132L456 37L540 100V420H0Z',bank))+
    fade(.65,path('M0 107L68 56L83 74L68 66L45 95L46 81Z M357 132L456 37L439 76L420 79L411 99L403 94Z',white))+
    fade(.42,repeat(32,i=>cedar(17*i,189+16*Math.sin(i*.52),.35+i%5*.13,'#7d618c')))+
    oval(262,166,351,81,mist)+at(178,121,.53,birds(0,0,'#b94045'),-11)+
    path('M0 158Q137 166 203 205L325 203Q404 146 540 158V420H0Z',bank)+
    path('M82 172C259 182 161 271 270 292C392 244 275 197 455 166C316 194 427 253 310 307Q278 337 387 420H162Q307 342 228 306C113 251 228 191 82 172Z',stream)+
    fade(.39,oval(248,302,143,53,mist))+
    path('M-26 315Q270 145 566 315V420H508C458 234 88 234 32 420H-26Z',timber)+
    path('M-26 311Q270 139 566 311V322Q270 156 -26 322Z',white)+rail+
    line('M108 336Q270 202 430 336','#d78975',2)+
    path('M0 252L45 237L77 253L100 309L162 356L63 420H0ZM540 256L490 283L431 371L460 420H540Z',bank)+
    path('M0 249Q103 218 97 302L164 356L55 315ZM540 278L489 294L430 377L540 342Z',white)+
    cedar(44,263,1.63,'#432d56')+cedar(80,286,1.08,'#89658a')+
    fade(.81,dust(87,8,13,523,378,white,1.55));
  const front=cedar(520,396,2.65,'#432d56')+cedar(474,404,1.2,'#63406a')+
    path('M0 357Q130 361 216 420H0ZM540 359Q469 352 360 420H540Z','#fff6f0');
  return {back,front};
}

function library({motif,ink,glow}) {
  const night=ink('vault',['#0d2726','#245745','#669262','#102221']);
  const pane=ink('glass',['rgb(213,94,114)','rgb(255,169,99)','rgb(255,250,202)','rgb(255,161,117)']);
  const stone=ink('stairs',['#38593e','#132c29']);
  const brass='#ffe09b', dark='#0b2422';
  function lancet(x,y,s){
    return at(x,y,s,path('M-54 340V75Q-54 36 0 0Q54 36 54 75V340Z',pane)+
      line('M-47 322V83Q-47 36 0 9Q47 36 47 83V322M0 328V108M-47 108Q-47 77 -24 69Q0 77 0 108Q0 77 24 69Q47 77 47 108M-24 75V340M24 75V340','rgb(125,66,91)',2)+
      line('M0 19Q-39 48 0 70Q39 48 0 19M-47 120H47M-47 126H47',brass,1.5)+
      star(0,45,13));
  }
  function flight(x,y,s){
    const steps=repeat(20,i=>at(i*9,-i*4.5,1,
      path('M0 0H10V16L0 21Z',stone)+rect(0,0,10,1.5,brass)+
      line('M2 0V-22',brass,1.1)+oval(2,-12,1.3,2.2,brass)));
    return at(x,y,s,path('M0 -2L180 -92V-72L0 24Z',stone)+steps+
      line('M0 -22L180 -112',ivory,1.5)+line('M0 17L180 -73','#b4a467',1.5));
  }
  const shelf=motif(repeat(6,i=>at(0,68*i,1,rect(0,0,88,68,dark)+
    repeat(10,j=>rect(3+j*8,11+j*i%13,6,44-j*i%13,['#234039','#183931','#102e2c','#344337'][j%4]))+
    rect(0,55,89,3,'#566347'))));
  const back=rect(0,0,540,420,night)+fade(.23,lancet(91,99,.73)+lancet(443,86,.76))+
    oval(249,179,198,268,ink('aura',['rgb(255,140,120)','rgb(71,74,205)'],true))+lancet(232,19,1)+
    fade(.48,oval(241,192,89,214,glow))+
    fade(.34,arcade(-17,187,.96,8,'#264634','#558356'))+
    fade(.76,at(147,152,.8,birds(0,0,white),-23))+
    flight(108,267,1.12)+rect(305,165,245,11,stone)+rect(305,164,245,2,brass)+
    fade(.22,path('M179 90L278 89L434 420H210Z','rgb(255,197,128)'))+
    fade(.84,dust(96,98,37,300,317,'#fff5c3',1.45))+
    shelf+at(458,-30,1.15,shelf)+
    path('M0 0H179Q96 51 96 130V420H69V0M540 0H358Q445 43 445 144V420H476V0',dark)+
    rect(0,267,124,18,stone)+rect(0,266,124,2,brass)+
    arcade(222,340,1.35,3,dark,'#456743')+rect(209,332,331,5,brass)+
    oval(248,332,45,36,glow)+rect(236,328,25,4,'#ebbc7e')+
    path('M223 321Q235 317 248 326Q259 317 272 321L267 327L247 329L229 327Z',ivory);
  const front=path('M0 309H69V355H127V401H176V420H0ZM540 245H471V328H458V420H540Z','#071a1a')+
    pendant(138,0,74,'#cfaa68')+star(138,74,6)+star(257,137,5)+star(219,282,7);
  return {back,front};
}


function tower({ink,glow}) {
  const sky=ink('dusk',['#321535','#943762','#f79689','#ffd389']);
  const midnight='#220f29';
  function roofs(x,y,s,c,light) {
    return at(x,y,s,repeat(11,i=>at(i*62,[18,-10,25,34,6,43,14,-7,11,35,-4][i],1,
      rect(0,0,63,192,c)+path(i%3?'M-6 1L23 -19H56L67 1Z':'M-4 2L28 -46L65 2Z',c)+
      rect(43,-29,6,24,c)+path('M9 11h4v7H9ZM17 11h4v7H17ZM41 35h4v8H41Z',light))));
  }
  const mast=at(147,279,1,path('M-57 0Q-10 -59 -7 -152H7Q10 -59 57 0H37Q0 -67 -37 0Z',midnight)+
    path('M-36 -65H36L28 -58H-28ZM-20 -127H20L14 -122H-14Z',midnight)+
    rect(-17,-139,34,11,midnight)+rect(-13,-136,26,5,gold)+
    line('M0 -151V-187M-12 -118L19 -88L-22 -65M10 -118L-16 -88L22 -65',midnight,2)+
    oval(0,-187,26,26,glow)+star(0,-187,8,gold));
  const back=rect(0,0,540,420,sky)+fade(.52,oval(149,98,150,151,glow))+
    fade(.55,repeat(3,i=>line('M'+(172+15*i)+' '+(72-10*i)+'q'+(15+i*8)+' '+(20+i*10)+' 0 '+(40+20*i),ivory,1.3)))+
    fade(.77,dust(83,8,4,533,165,ivory,1.1))+
    fade(.38,path('M275 160Q357 143 408 152L540 139V147L429 154L450 158Z',ivory))+
    star(264,41,3)+star(327,47,4,gold)+star(403,92,7)+star(80,129,5)+
    fade(.42,roofs(-38,204,.92,'#b46079',ivory))+
    fade(.59,roofs(-4,234,1,'#88335c',ivory))+mast+
    roofs(-37,271,1.2,'#511742','#f1b9a7')+
    rect(0,292,540,128,ink('bay',['#932d5b','#411435']))+
    fade(.52,repeat(20,i=>rect(332+23*Math.sin(i*4),295+i*3,8+i%5*4,1.5,gold)))+
    path('M0 277L62 234L140 292V420H0Z M186 354H540V420H186Z',midnight)+
    rect(175,350,365,4,'#f4b796')+rect(180,355,360,6,midnight);
  const front=at(445,238,1,line('M0 117V0M30 117V0M60 117V0M90 117V0M0 18H100',midnight,4)+
    repeat(4,i=>oval(i*30,0,4,4,gold)))+fade(.38,rect(177,364,366,2,'#d6a3ae'));
  return {back,front};
}

function oasis({ink,glow,mist}) {
  const sky=ink('sand',['#957185','#eaad97','#ffe0ac','#d58a6f']);
  const dune=ink('dune',['#f9bf86','#c46550','#7d4259']);
  function minaret(x,y,s,c){
    return at(x,y,s,path('M-17 0L-12 -89H12L17 0ZM-20 -86H20L13 -79H-13ZM-13 -116Q-19 -124 0 -143Q19 -124 13 -116Z',c)+
      rect(-14,-117,28,4,c)+repeat(4,i=>rect(-13+i*8,-115,3,30,c))+line('M0 -139V-158',c,2));
  }
  const back=rect(0,0,540,420,sky)+fade(.58,oval(169,135,196,171,glow))+
    path('M122 106A52 52 0 1 0 204 90A44 44 0 1 1 122 106Z',ivory)+
    fade(.38,dust(47,10,4,513,106))+
    fade(.26,arcade(174,205,.67,7,'#a66466',ivory)+minaret(321,209,.64,'#a66466')+minaret(446,212,1.04,'#a66466'))+
    fade(.6,oval(182,225,320,59,mist))+
    path('M0 155Q87 222 245 232Q388 222 540 157V420H0Z','#f0b07e')+
    path('M0 269Q108 232 208 254Q327 274 540 211V420H0Z',dune)+
    path('M16 297C104 277 197 247 348 278Q132 269 83 315Q71 334 283 323Q94 367 0 339Z',ink('spring',['#fed392','#76afa8','#646a80']))+
    fade(.7,repeat(9,i=>rect(161-9*i,272+i*3,38-i*2,1.2,ivory)))+
    path('M540 221Q430 340 0 383V420H540Z',dune)+
    arcade(384,74,2.18,1,'#59243c','#ae6660')+
    path('M369 0H540V76H369ZM372 360H396V420H372Z','#59243c')+
    pendant(468,116,94,gold)+star(468,210,10)+
    path('M214 316H540V420H273V360L254 341H223Z','#38162b')+
    rect(210,313,330,5,'#ffda96')+rect(215,324,330,3,'#b97664')+
    fade(.28,path('M468 0H525L230 420H102Z',ivory));
  return {back,front:path('M0 341Q85 396 270 420H0Z','#241627')};
}

// Foot line and figure height are art direction, never part of the stored recipe.
export const views = {
  debounce_bell: [windWood,247,309,73],
  overflow_weir: [weir,365,227,77],
  git_bridge: [snowBridge,270,237,73],
  cache_bookshop: [library,355,334,88],
  ping_tower: [tower,304,352,82],
  idb_oasis: [oasis,305,315,80],
};
