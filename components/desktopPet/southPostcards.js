import {at,dust,fade,gold,ivory,line,oval,path,rect,repeat,star,white,ring,round,light,flecks,windowGrid} from './postcardInk';

export const south={
  utf8_alley:[market,270,302,82],
  teapot_418:[cafe,174,316,87],
  rubber_duck:[duck,343,295,83],
  cron_laundry:[laundry,254,331,84],
  pixel_marsh:[reeds,234,278,77],
  last_commit:[cinema,349,309,83],
};

function market({sky,c:[,,far,mid,near,dark],glow,ink}){
  function lantern(x,y,s){
    return at(x,y,s,rect(-1,-72,2,64,dark)+oval(0,0,70,70,glow)+
      round(-18,-26,36,52,15,'#ff7e35')+oval(0,0,14,24,gold)+
      repeat(6,i=>rect(-17,i*7-17,34,1,'#ff9c36'))+
      rect(-10,-29,20,5,dark)+rect(-10,24,20,5,dark)+line('M0 29V43',gold,3));
  }
  const block=path('M0 0H119L104 68L170 97V143L210 177V309L0 403Z',dark)+
    path('M0 66L143 16L112 94L198 132L147 125L217 177L0 171Z',near)+
    windowGrid(8,190,4,3,22,36,gold)+windowGrid(134,183,3,2,17,24,far)+
    lantern(89,107,1.3)+lantern(155,150,.76)+lantern(196,183,.5);
  const back=sky+light(273,121,37,glow)+
    fade(.58,repeat(14,i=>rect(137+i*21,197-i*17%36,20,73,near)))+
    rect(0,217,540,110,ink('port',[mid,near]))+flecks(273,222,89,42,ivory)+
    block+'<g transform="translate(540 -36) scale(-1 1.13)">'+block+'</g>'+
    path('M0 341L210 263H330L540 338V420H0Z',dark)+
    repeat(10,i=>rect(206-i*i*3,272+i*i*2,129+i*i*6,1.5+i*.5,mid))+
    fade(.32,path('M150 280L213 281L94 423H0ZM370 288L410 302L532 401L324 373Z',gold))+
    line('M108 14Q285 123 473 1',dark,2)+
    repeat(5,i=>at(182+i*44,71-2*(i-2)**2,.34,lantern(0,0,1)));
  return {back,front:rect(0,318,101,102,dark)+lantern(37,75,2.25)+rect(479,309,61,111,dark)};
}

function cafe({sky,glow,ink,c:[,,far,mid,near,dark]}){
  // The same window is reflected in the glaze, tea and polished counter.
  const glaze=ink('china',['#fffef7','#ffedc5','#cb8169','#693345'],false,32);
  const brass=ink('brass',['#fff2aa','#bb633c','#652633']);
  const counter=ink('counter',[mid,near,dark]);
  const town=repeat(10,i=>at(49*i,195-i*37%55,1,path('M0 112V0L26 -35L53 0V112Z',mid)+
    windowGrid(8,14,3,3,14,23,ivory)));
  const pot=at(342,248,1.12,
    line('M44 -28C147 -85 103 37 49 25',near,15)+
    line('M44 -30C145 -84 102 31 49 22',glaze,10)+
    path('M-51 24C-85 12 -80 -29 -111 -39L-85 -43Q-71 -41 -60 -19L-42 -13Z',glaze)+
    path('M-106 -37Q-84 -36 -73 -9L-87 -37Z',white)+oval(-98,-41,14,3,brass)+
    path('M-45 -37Q-94 -2 -49 41Q-21 56 39 45C84 29 69 -26 42 -37Z',glaze)+
    path('M-52 35Q-8 56 49 37L40 46Q-9 55 -43 44Z',brass)+
    oval(0,-36,48,6,brass)+path('M-44 -39Q0 -77 44 -39Q0 -34 -44 -39Z',glaze)+
    line('M-43 -39Q-5 -35 44 -39',white,1.4)+oval(0,-60,9,8,brass)+oval(-3,-63,3,2,white)+
    path('M-45 -23L-30 -28L-38 -13L-53 -7ZM-55 -4L-40 -10L-43 2L-57 7Z',white)+
    line('M-52 22Q-21 40 50 26',ivory,1.2)+
    '<text x="4" y="16" text-anchor="middle" font-family="serif" font-size="28" fill="#722a29">418</text>');
  const back=sky+fade(.44,town)+oval(177,166,248,184,glow)+
    path('M0 0H540V288H0ZM58 288V46H477V288Z',dark,true)+
    line('M54 99H484M300 5V280M109 8V280M436 9V280',near,7)+
    path('M0 0H540V42L0 70Z',dark)+
    repeat(10,i=>at(54*i,67-i*2.8,1,path('M0 -6H54V3Q37 40 0 16Z',i%2?near:dark)))+
    rect(0,278,540,142,counter)+
    path('M67 279H289L421 420H-35ZM309 279H430L540 366V420H453Z',ink('sunlit',[ivory,'#ed9866',near]))+
    oval(244,282,222,29,glow)+
    fade(.58,path('M291 294L375 290L540 371V420H461Z',dark))+oval(366,302,90,9,near)+
    pot+fade(.74,path('M231 199C195 158 275 150 211 99C294 145 213 172 231 199Z',white))+
    fade(.67,line('M236 192C233 174 267 167 251 138',white,1.5))+dust(40,83,93,188,113);
  return {back,front:oval(93,379,117,12,near)+oval(97,371,96,10,glaze)+ring(157,344,16,brass,6)+
    path('M35 330H157Q150 384 86 371Q42 369 35 330Z',glaze)+
    oval(96,330,61,10,ivory)+oval(96,332,54,7,'#9e4022')+oval(74,330,21,2,gold)+
    path('M0 394L540 379V420H0Z',dark)+line('M0 394L382 383',far,2)};
}

function duck({sky,c:[,,far,mid,near,dark],glow,ink}){
  const butter=ink('down',['#ffffe6','#ffe999','#ffc144','#d65d27','#733042'],false,35);
  const bill=ink('bill',['#ffd377','#f37032','#ae3131']);
  const pool=ink('pool',[far,mid,near,dark]);
  const bubble=(x,y,s)=>at(x,y,s,ring(0,0,11,ivory,.85)+line('M-8 -3Q-6 -8 -2 -8',white,2)+oval(5,6,1,1,white));
  const back=sky+oval(195,152,250,203,glow)+
    path('M0 0H540V198H0ZM30 198V154A122 122 0 0 1 274 154V198ZM301 198V156A122 122 0 0 1 545 156V198Z',dark,true)+
    line('M23 198V154A129 129 0 0 1 281 154V198M294 198V156A129 129 0 0 1 552 156',near,2)+
    rect(0,196,540,224,pool)+fade(.48,path('M30 196H274L397 420H0ZM303 196H540V415Z',glow))+
    fade(.26,path('M281 197H300L470 420H359Z',dark))+
    flecks(197,209,378,163,ivory)+fade(.4,oval(158,283,113,33,'#efa536'))+
    oval(151,263,147,18,ivory)+oval(151,263,142,16,mid)+oval(149,262,105,11,near)+
    path('M39 171Q39 165 46 169Q81 193 130 183C96 115 196 79 226 142Q244 179 211 200C284 280 23 309 39 165Z',butter)+
    path('M40 166Q88 212 135 187Q80 185 40 166Z',ivory)+
    line('M126 171C112 115 193 91 220 137',white,3)+
    path('M70 206C116 225 128 184 163 204C189 225 122 278 70 206Z',butter)+
    line('M74 209C114 224 131 185 162 204',ivory,2)+
    oval(201,155,7,9,'#48212a')+oval(199,152,2.5,3,white)+
    path('M222 167Q229 159 239 168Q244 173 264 171Q272 189 228 190Q214 184 222 167Z',bill)+
    line('M222 179Q244 183 263 174','#b44e27',1.5)+oval(231,167,4,1.5,ivory)+
    at(159,113,1,path('M-36 13L-43 -38Q0 -50 43 -38L35 13Q1 2 -36 13Z',ink('cap',[white,'#d1e2d4']))+
      path('M-5 -33H5V-23H15V-13H5V-3H-5V-13H-15V-23H-5Z','#dc4d38'),-16)+
    line('M40 266Q100 277 170 269M52 281Q180 301 276 274M80 297H187',ivory,1.6)+
    path('M244 295L540 247V420H290Z',dark)+path('M244 291H421L540 246V275L433 303H249Z',far)+
    line('M244 291H421L540 246',white,3)+repeat(4,i=>rect(286+i*50,304,2,98,near));
  const pad=path('M0 0L-26 -12C-122 -7 -28 39 57 14Q113 -18 -4 -15Z',dark)+line('M-65 -3Q-50 -11 -26 -12L0 0L-4 -15Q47 -18 65 -11',far,1.5);
  return {back,front:at(35,416,1.5,pad)+at(88,349,1,pad,-7)+at(190,396,1.15,pad,9)+at(489,391,1.7,pad,-9)+
    bubble(280,150,1.2)+bubble(310,100,.72)+bubble(256,84,.44)};
}

function laundry({sky,glow,c:[,,far,mid,near,dark],ink}){
  const drum=(x,y,s)=>at(x,y,s,
    round(-87,-102,174,208,6,near)+rect(-79,-94,157,24,dark)+oval(55,-83,6,6,gold)+
    rect(-65,-87,38,7,mid)+ring(0,12,65,mid,6)+oval(0,12,59,59,dark)+
    path('M-49 -17A55 55 0 1 0 49 -16A50 50 0 0 1 -49 -17Z',ivory)+
    oval(0,19,79,79,glow)+star(6,3,6));
  const back=sky+dust(60,5,0,529,105)+rect(0,104,540,190,dark)+
    drum(51,184,.84)+drum(427,157,1.17)+drum(224,159,.64)+rect(175,239,111,5,near)+rect(206,250,56,8,mid)+
    rect(0,274,540,146,ink('tiles',[mid,near,dark]))+
    repeat(6,i=>line('M'+(105+i*65)+' 275L'+(i*174-164)+' 428',dark,2))+
    repeat(5,i=>rect(0,281+i*i*9,540,2,dark))+
    fade(.37,path('M391 275H470L540 420H292Z',ivory))+oval(424,300,113,53,glow)+line('M0 3Q146 62 342 32',dark,2)+
    at(134,33,1,path('M0 0H24V37L10 51Q-7 52 -10 39L0 31Z',ivory)+rect(0,7,24,4,mid)+rect(0,15,24,3,mid),16)+
    round(218,13,82,36,6,dark)+'<text x="229" y="37" fill="#ffe8a0" font-size="20" font-family="monospace">00:00</text>';
  return {back,front:at(5,364,1,round(0,-7,111,65,8,dark)+repeat(7,i=>rect(i*14+9,4,6,51,near)))+
    rect(0,409,540,11,dark)};
}

function reeds({motif,sky,ink,c:[,,far,mid,near,dark]}){
  const haze=ink('moonMist',['#b4d7fa','#608fd9'],true);
  const gleam=ink('firefly',['#fff9bf','#dce991'],true);
  const stem=motif(path('M0 0Q-2 -104 10 -168L5 -68Q24 -133 48 -147Q25 -110 8 -40L5 0Z',dark)+
    line('M0 0Q14 -83 -25 -125',dark,2)+round(-31,-156,8,35,4,dark));
  // Tiny pinpoints, with just enough falloff to show up against the near shore.
  const mote=motif(fade(.31,oval(0,0,6,6,gleam))+round(-1.35,-1.35,2.7,2.7,.8,'#fffac0'));
  const lights=points=>points.map(([x,y,s])=>at(x,y,s,mote)).join('');
  const back=sky+fade(.56,oval(223,198,252,112,haze))+
    path('M0 87Q64 74 110 136T221 176Q278 135 302 151T392 105L540 44V215H0Z',near)+
    fade(.64,oval(224,196,185,64,haze))+
    fade(.63,repeat(30,i=>at(i*19,215,.16+.55*Math.abs(i-12)/18+i%4*.047,stem,i%9*3-14)))+
    rect(0,203,540,217,ink('pond',[mid,near,dark]))+
    path('M0 166Q54 180 112 199L159 205L85 208L125 213L0 221ZM540 137L414 202L346 207L425 210L397 212L540 223Z',near)+
    oval(225,211,221,87,haze)+fade(.65,flecks(217,212,170,106,far))+
    fade(.64,path('M93 284L161 315L273 334L345 305L278 344L167 325Z',dark))+
    lights([[94,156,.7],[151,96,.88],[121,188,.55],[184,125,.55],[225,68,.68],
      [256,151,.63],[319,112,.89],[337,97,.5],[299,184,.7],[157,226,.81]])+
    path('M77 262Q225 300 411 244Q362 323 157 302Q104 295 77 262Z',dark)+
    line('M76 262Q225 300 411 244',far,1.5)+rect(165,276,143,7,dark)+
    line('M307 269L359 123',dark,3)+
    at(353,141,.76,line('M0 0L49 -10V47',dark,2)+fade(.65,oval(49,58,34,42,gleam))+
      round(43,45,12,22,3,'#ffefb0')+path('M39 45L49 37L59 45ZM41 66H57V69H41Z',dark))+
    fade(.5,oval(390,223,18,28,gleam)+line('M387 212h7M383 217h9M389 226h5M387 233h4','#fff4ae',1.4))+
    fade(.76,line('M123 298L181 306H249M229 313H307L354 299M146 322H211',far,1.1));
  const banks=path('M0 0H540V420H0V0ZM24 33Q94 47 193 10Q290 -1 381 31Q493 80 487 216L451 287L431 357L339 366Q243 401 86 359L33 290L21 148Z',dark,true)+
    path('M0 38Q62 61 160 22Q87 68 43 57L0 153ZM340 14Q408 50 433 55L503 39L495 240Q472 153 434 118Q406 95 364 98Q400 91 422 102Q397 66 346 49Q397 59 436 101L463 118Q445 48 340 14Z',dark)+
    at(4,430,1.95,stem,11)+at(69,433,1.34,stem,-19)+at(112,443,.94,stem,2)+
    at(536,423,1.7,stem,-4)+at(483,428,1.25,stem,-4)+at(416,445,.95,stem,7);
  const willow=motif(path('M0 0Q10 39 -4 103Q7 47 0 0M3 20Q0 42 -15 58Q-12 35 3 20M4 34Q18 50 14 77Q4 54 4 34M1 64Q-13 79 -11 107Q-2 92 1 64',dark));
  const edge=at(60,51,.96,willow,7)+at(78,51,.55,willow,-4)+at(126,34,.43,willow,8)+
    at(389,65,.39,willow,3)+at(422,99,.72,willow,-6)+at(465,130,1,willow,8)+
    path('M48 369Q49 326 110 282Q67 338 88 367Q101 348 158 339L123 363Q191 344 209 394H0ZM540 285Q445 311 416 364Q384 339 344 342Q389 357 393 372Q347 349 286 382L400 420H540Z',dark);
  const front=banks+edge+lights([[44,202,1.1],[94,285,.85],[130,321,1.15],[64,356,.65],
    [211,372,.86],[303,347,1.1],[338,376,.55],[431,293,.84],[474,254,1.24],
    [503,226,.56],[459,164,.87],[409,73,.95],[383,52,.63],[497,99,.55]]);
  return {back,front};
}

// Last frame: the lighthouse from the first coastline is the last light left on.
function cinema({ink,c:[,,far,mid,near,dark]}){
  const paper='#ffffff';
  const flare=ink('arc',[paper,paper],true);
  const seats=(x,y,n,s)=>at(x,y,s,repeat(n,i=>at(i*49,0,1,
    round(0,0,46,58,8,dark)+path('M0 10Q0 -2 11 0H40Q46 1 46 8Q43 3 38 3H10Q3 3 0 10Z',mid))));
  const spool=oval(0,0,20,20,dark)+repeat(5,i=>at(0,0,1,oval(0,-11,5,5,mid),i*72))+oval(0,0,2,2,paper);
  const back=rect(0,0,540,420,ink('air',[near,mid,paper,paper,mid]))+
    path('M0 205L55 185L124 210L299 205L363 172L410 185L488 124L540 108V280H0Z',mid)+
    path('M287 204L445 188L504 160L540 162V214H287Z',near)+
    rect(0,214,540,141,ink('sea',[paper,far,mid]))+flecks(410,218,190,63,paper)+
    line('M24 54V290M328 54V285M21 59H331',dark,4)+
    path('M25 59Q165 70 328 59V239Q173 232 25 243Z',paper)+
    line('M26 59Q165 70 327 59M26 243Q173 232 327 239',near,2)+
    path('M32 69Q162 80 321 69V230L32 234Z',ink('film',['#414141','#acacac',paper]))+
    path('M32 234V150L98 160L116 183L157 191L151 203L121 217L147 220L181 224L128 226L220 231Z',near)+
    path('M74 166L81 117H94L101 171ZM77 120V101H98V120ZM73 101L87 90L102 101Z',dark)+
    rect(79,104,17,9,paper)+path('M88 108L321 87V134Z',paper)+oval(88,108,41,42,flare)+line('M135 217H192M180 224H208M215 222H227',mid,1)+
    fade(.83,dust(26,32,75,282,77,paper))+
    path('M0 258Q248 276 540 258V420H0Z',ink('shore',[far,mid,near]))+
    path('M11 420L328 271H428L540 409V420Z',paper)+
    fade(.88,path('M321 70L438 205V210L321 229Z',paper))+
    fade(.84,dust(42,334,143,97,83,paper,1.5))+
    at(471,206,1,line('M12 14L-23 131M12 13L42 121M12 18V125',dark,5)+
      at(-4,-34,.94,spool)+at(36,-34,1.08,spool)+
      round(-14,-15,67,43,5,dark)+rect(-31,-6,18,15,near)+rect(-34,-9,6,20,dark)+
      oval(-34,2,48,48,flare)+star(-34,2,10,paper))+
    path('M0 348L287 305H409L532 420H0Z',near)+line('M266 308L286 305H409',paper,2)+
    seats(-17,274,8,.72)+seats(-35,310,7,1);
  return {back,front:seats(-41,365,10,1.37)+fade(.63,dust(29,14,313,244,56,far))};
}
