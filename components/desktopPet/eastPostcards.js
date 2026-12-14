import {citadel,flight,meridian,town} from './postcardTown';
import {arcade,star,at,birds,dust,fade,gold,ivory,line,oval,path,rect,repeat,vine,white,ring,round,light,flecks,pine,windowGrid} from './postcardInk';

// [painting, centre of the standing area, ground level, portrait height]
export const east = {
  async_station:[station,164,303,85],
  localhost_onsen:[bath,278,410,170],
  cliff_404:[cape,361,261,79],
  fifo_pier:[sushi,216,262,79],
  udp_post:[bottles,158,319,91],
  redirect_ferry:[ferry,346,306,75],
  echo_grotto:[shell,226,334,71],
  semaphore_reef:[flags,386,273,75],
};

function station({sky,glow,c:[,,far,mid,near,dark],ink}){
  const carriage=round(0,0,102,31,5,dark)+rect(1,22,100,3,'#d76545')+
    rect(3,5,96,13,ivory)+repeat(8,i=>rect(i*12+3,4,2,15,dark))+
    rect(8,4,12,26,near)+rect(10,6,8,10,gold)+rect(0,29,101,4,dark);
  const back=sky+light(365,125,56,glow)+at(269,116,.46,birds(0,0,near),-17)+
    path('M0 140Q73 146 155 181L212 187L339 198L450 173L540 160V259H0Z',mid)+
    rect(0,193,540,227,ink('tide',[far,near,dark]))+flecks(366,195,91,88,ivory)+
    fade(.65,repeat(6,i=>rect(78+i*83,207,5,110,near)))+
    fade(.38,oval(362,216,168,31,glow))+rect(0,202,540,8,dark)+repeat(6,i=>at(i*83+78,209,1,path('M0 21V0H82V21Q66 1 41 2Q16 2 0 21Z',dark)))+repeat(4,i=>at(236+78*i,176,.76,carriage))+
    line('M0 85Q129 148 270 136Q368 164 476 134L540 142M0 112L270 156L476 150L540 156',dark,1.3)+
    repeat(2,i=>at(270+206*i,132,1,rect(-2,-7,4,71,dark)+rect(-11,2,24,3,dark)))+
    path('M0 292L232 292L529 420H0Z',near)+path('M0 311H232L414 420H0Z',dark)+
    path('M211 294H231L523 420H466Z',far)+
    repeat(8,i=>line('M0 '+(320+i*i*2)+'H'+(233+i*i*3),near,1))+
    path('M0 0H329L300 17L85 56V303H57V59L0 69Z',dark)+
    line('M78 148L152 40M58 53L286 14',dark,7)+
    line('M183 26V80M241 19V80',dark,2)+round(161,76,102,34,4,dark)+
    '<text x="212" y="99" fill="#ffdfad" font-size="19" text-anchor="middle" letter-spacing="3">await</text>';
  return {back,front:rect(0,312,99,23,dark)+rect(0,346,104,10,dark)+rect(76,347,7,75,dark)+rect(0,311,95,22,dark)};
}

function bath({canopy,sky,c:[,,far,mid,near,dark],ink,mist,glow}){
  const back=sky+light(327,100,31,glow)+
    path('M0 71L136 95L242 159L310 151L451 93L540 133V420H0Z',mid)+
    repeat(15,i=>pine(110+i*22,227,.48+(i*7%9)*.11,near))+
    oval(273,203,229,68,mist)+
    ring(270,197,272,dark,196)+ring(270,197,167,'#c99a59',4)+
    line('M101 200H439M160 64V258M377 64V258',dark,6)+
    rect(0,249,540,12,'#9f6749')+rect(0,261,540,159,ink('pool',['#bcdec2',near,dark]))+
    flecks(270,266,310,64,white)+oval(286,275,273,31,mist)+
    canopy(7,0,1.07,'#405b38','#a3b55a')+line('M477 0V122',gold)+
    oval(477,142,75,85,glow)+round(457,99,40,78,15,'#ffc980')+
    repeat(7,i=>rect(457,113+i*8,40,1,'#ce8748'))+rect(466,97,22,6,near)+rect(466,173,22,5,near);
  const front=path('M0 333Q271 367 540 333V420H0Z','#754337')+
    path('M0 331Q271 365 540 331V349Q270 389 0 349Z','#cd8c5d')+
    oval(270,341,214,18,mist)+line('M0 365Q270 407 540 365','#ac6751',3);
  return {back,front};
}

function cape({sky,glow,c:[,,far,mid,near,dark],ink}){
  const back=sky+fade(.55,oval(364,134,191,174,glow))+
    path('M0 139L83 169L152 198L241 208L345 200L432 178L540 164V276H0Z',far)+
    rect(0,206,540,214,ink('surf',[mid,near,dark]))+flecks(307,210,321,147,white)+
    path('M0 149L122 170L206 213L166 220L136 268L92 275L41 342L0 363Z',near)+
    fade(.42,path('M98 37L540 10V186Z',ivory))+oval(107,46,183,131,glow)+
    fade(.56,repeat(7,i=>line('M'+(233+i*35)+' 217l-13 4',white,2)))+
    path('M63 171L77 44H111L131 182Z',white)+path('M96 47H111L131 182H107Z',far)+
    path('M73 80H116L119 101H71ZM67 132H123L126 153H65Z','#d97157')+
    rect(73,24,42,28,dark)+rect(78,31,32,14,ivory)+
    path('M63 26L94 4L124 26ZM61 49H127L117 59H70Z',dark)+
    fade(.43,path('M93 36L540 45V157Z',ivory))+oval(96,36,62,54,glow)+
    path('M0 152L128 168L213 212L150 192L93 188L0 164Z','#809a64')+
    line('M35 350L91 278L137 272L170 222L206 216M92 286L139 276L175 228L198 223',white,3)+
    at(270,114,.86,birds(0,0,dark),-15)+
    path('M540 213L438 254L282 259L224 276L283 291L295 323L412 420H540Z',dark)+
    path('M540 206L431 247L275 257L219 278L283 265L437 261Z','#97ae85');
  return {back,front:path('M0 343L91 374L149 420H0ZM540 257L462 293L444 349L389 420H540Z','#112538')+vine(291,265,.52,'#688657','#c2b562')};
}

function sushi({sky,mist,c:[,,far,mid,near,dark],ink}){
  const rice=ink('rice',[white,'#f0e9cd','#95aaa5'],false,38);
  const plate=(x,y,s,topping)=>at(x,y,s,oval(0,6,49,9,near)+oval(0,2,49,8,ivory)+
    round(-27,-15,54,19,8,rice)+path('M-33-7Q-29-30-9-25C18-23 31-35 35-7Q7-13-33-7Z',topping));
  return {back:sky+oval(267,113,290,197,mist)+
    fade(.42,town(-12,115,1,mid,3)+town(235,89,.62,mid,2))+rect(0,113,540,307,ink('ocean',[far,mid,near]))+
    path('M0 126Q431 98 437 169C444 229 77 174 22 265Q-21 337 540 302V420H0V210C92 159 404 197 410 163Q396 116 0 137Z',near)+
    flecks(351,130,176,127,white)+path('M0 122Q441 90 437 164C431 215 72 170 20 254Q-15 323 540 290V420H0V202C92 150 403 188 409 156Q396 110 0 133Z',ink('wharf',[near,mid,far,near,dark]))+oval(220,145,165,80,mist)+fade(.47,repeat(7,i=>rect(359+i*25,288-i,3,12,near)))+
    line('M0 205C127 151 404 192 411 155M27 266Q84 319 540 286',white,2)+
    plate(299,124,.36,'#ee8d67')+plate(405,174,.55,'#ffbf46')+plate(322,185,.54,'#d96a55')+
    fade(.65,path('M118 267H324L478 420H152Z',near))+plate(394,347,1.16,'#eb704a')+
    fade(.48,oval(208,305,116,25,near))+rect(110,260,14,92,dark)+rect(292,260,14,80,dark)+line('M118 334L290 266M117 269L299 321',dark,8)+rect(104,268,218,14,near)+
    path('M124 222H303L324 271H103Z','#bd865a')+
    repeat(5,i=>rect(120-i*4,225+i*10,188+i*8,2,'#ffda96'))+
    rect(92,141,5,148,dark)+line('M95 147H152',dark,4)+path('M99 151H148L125 197H99Z','#cf4a32')+
    oval(118,170,8,8,white)+at(98,67,.55,birds(0,0,near)),
    front:path('M0 0H540V9L406 21L41 42V294L158 337L212 420H0ZM540 284L491 373L455 420H540Z',dark)+line('M34 92L98 27M37 54L246 26',dark,7)+plate(60,330,1.03,'#ffbc48')};
}

function bottles({sky,mist,c:[,,far,mid,near,dark],ink}){
  const glass=ink('glass',['#f2fff1','#81cbc8','#24636c','#12324c'],false,52);
  const bottle=(x,y,s,a)=>at(x,y,s,path('M-10 -59H10V-36Q24 -30 24 -18V36Q24 44 15 44H-15Q-24 44 -24 36V-18Q-24 -30 -10 -36Z',glass)+
    rect(-9,-65,18,11,'#b47252')+line('M-17 -13V29M-13 -52H13',white,2)+at(1,5,1,rect(-8,-29,16,57,'#fff2c9')+rect(-8,-4,16,5,'#bb5253'),20),a);
  return {back:sky+oval(220,152,178,97,mist)+rect(0,165,540,255,ink('sea',[far,mid,near]))+
    flecks(212,171,426,112,ivory)+bottle(231,189,.22,67)+bottle(290,235,.4,56)+at(148,115,.6,birds(0,0,dark))+
    path('M0 0H540V420H348V101L325 68H79L42 108V420H0Z',dark)+
    line('M61 310V115L91 84H310L330 117V314M60 143H331','#cc9a74',3)+
    rect(352,133,188,7,mid)+rect(352,252,188,7,mid)+
    repeat(3,i=>at(380+i*51,189,1,rect(-14,-39,32,92,ivory)+rect(-8,-32,18,17,far)+line('M-7 20H12M-6 29H8',near,2),i===2?6:0))+
    rect(0,315,540,105,ink('sill',[near,dark]))+rect(0,312,540,10,'#ffcda6')+bottle(367,259,1.25,-9)+bottle(449,278,.85,4)+
    fade(.16,path('M76 86H192L452 420H198Z',ivory)),
    front:at(294,375,1.18,rect(-82,-34,164,68,ivory)+path('M-82 -34L0 16L82 -34Z','#e9c9a5')+oval(0,13,13,13,'#bd4656'),-8)};
}

function ferry({ink,glow,mist}){
  const shadow='#040613',stone='#232442',slate='#595a96',trim='#aaaac8';
  const lamp='rgb(255,209,137)';
  const sky=ink('harbour',['rgb(11,13,50)','rgb(57,69,156)','rgb(247,149,157)','rgb(246,216,190)']);
  const glass=ink('channel',['rgb(156,178,251)','rgb(78,89,171)','rgb(11,19,52)']);
  const packet=at(149,257,.72,
    path('M-76-8H85L64 8H-48ZM-45-8V-30H44L59-8ZM-19-31V-48H16V-31Z',stone)+
    rect(-60,-31,112,4,stone)+rect(-26,-49,49,3,stone)+rect(-5,-61,9,15,stone)+
    repeat(9,i=>rect(-36+i*9,-23,6,9,lamp))+line('M-56 2H61M-16-40H13',lamp,2)+
    line('M-66-11L-9-47L74-8',stone,1.5)+fade(.62,oval(-2,-21,91,17,glow)));
  const back=rect(0,0,540,230,sky)+dust(109,0,0,540,149,white,1.3)+
    meridian(218,54,.64,ivory)+oval(146,162,159,121,ink('salmon',['rgb(255,239,188)','rgb(255,136,82)'],true))+
    fade(.38,citadel(153,191,.58,slate,ivory)+town(-6,190,.94,slate,2))+
    fade(.84,citadel(356,212,1.06,stone,trim)+town(-20,221,1.05,stone,3))+
    rect(0,220,540,200,glass)+oval(153,233,150,36,mist)+flecks(155,225,125,125,lamp)+
    arcade(287,211,1.3,3,stone,trim)+repeat(3,i=>rect(280.5+i*104,399,13,24,stone))+packet+line('M13 267H198M86 276H165M143 283H218',ivory,1.4)+
    fade(.5,oval(153,274,135,11,glow))+fade(.52,oval(344,268,165,67,mist))+
    arcade(265,307,1.12,4,shadow,slate)+rect(258,305,282,5,trim)+flight(71,411,15,13,7,shadow,trim)+
    path('M0 0H60V14H92V25H75V45H64V319H73V344H85V420H0ZM540 0H459L492 43V349H540Z',shadow)+
    at(428,310,.84,rect(-4,-148,8,150,shadow)+path('M-50-135H27L40-124L27-113H-50ZM-25-104H47V-84H-25L-39-94Z',shadow)+
      line('M-15-124H19L12-130M19-124L12-118M18-94H-17L-10-88M-17-94L-10-100',lamp,2))+
    line('M52 16Q235 71 532-10',shadow,2);
  return {back,front:rect(0,397,110,23,shadow)+rect(472,367,73,53,shadow)+
    line('M270 320H540',trim,1)+star(142,280,5,ivory)};
}

function shell({sky,mist,c:[,,far,mid,near,dark],ink}){
  const back=sky+light(250,146,41,mist)+
    path('M0 165L158 194L193 209L296 225L438 174H540V420H0Z',mid)+
    rect(0,207,540,213,ink('surf',[far,mid,near]))+flecks(249,209,127,117,ivory)+
    path('M0 0H540V420H0ZM93 291C99 237 157 228 143 177C138 133 194 77 239 88C296 50 350 100 349 137Q407 165 378 232L436 319C354 290 187 269 93 291Z',near,true)+
    path('M0 0H540V420H0ZM57 354L104 251L87 210L119 147L122 99Q200 30 270 62C332 17 400 79 408 138L461 194L442 236L495 336L329 365Z',dark,true)+
    path('M0 322L95 277L194 331L245 332L320 321L354 278L540 247V420H0Z',dark)+
    path('M88 295L168 315L282 324L349 290L318 337L179 340Z',near)+
    line('M150 327L190 333H301L349 290',far,2)+
    fade(.57,oval(264,279,199,42,mist))+
    fade(.6,path('M195 116L249 85L301 95L370 307H84Z',mist))+
    at(158,170,.43,birds(0,0,dark),-17)+
    dust(38,139,136,240,173,white,1.2);
  return {back,front:oval(353,343,83,42,mist)+oval(354,350,48,5,dark)+at(353,332,.98,
    path('M-44 10Q-42-3-32-5Q-34-20-16-21Q-10-39 9-29Q33-31 34-10Q48-1 38 13Q17 23-44 10Z',ink('pearl',[white,'#ffdcac','#ce8086',near]))+
    line('M-32-5Q-29-13-21-2M-16-21Q-3-25 0-12M9-29Q27-21 20-9M34-10Q32 4 16 3Q4 3 5-6Q8-13 13-8',ivory,2)+
    path('M-30 9Q5 4 38 11Q29 22-30 9Z',near),-6)+
    repeat(3,i=>line('M'+(348+9*i)+' 307q15 -20 0 -40',far,1.5))+
    vine(126,62,.81,dark,near)+vine(412,74,1.05,near,dark)+path('M0 353L106 376L173 420H0ZM540 329L430 376L356 420H540Z','#05152a')};
}

function flags({sky,glow,c:[,,far,mid,near,dark],ink}){
  const sail=(x,y,s)=>at(x,y,s,path('M-39 0H39L21 13H-18Z',dark)+path('M-3 -5V-80L-33 -5ZM0 -68L28 -6H0Z',ivory)+
    line('M-34 18H52M-13 23H22',far,2)+fade(.36,path('M-31 17H22L-3 57L-25 34H-9Z',far)));
  return {back:sky+light(167,129,42,glow)+fade(.34,town(-21,207,1,mid,2))+fade(.5,town(203,208,.62,near,0))+rect(0,206,540,2,mid)+rect(0,206,540,214,ink('sea',[far,near,dark]))+oval(168,218,205,44,glow)+
    flecks(166,209,111,187,ivory)+sail(85,232,.39)+sail(193,274,.65)+
    path('M540 252L325 271L261 311L320 329L357 420H540Z',dark)+
    path('M538 249L313 270L256 313L325 282L540 266Z',mid)+
    rect(473,46,6,240,dark)+oval(476,43,6,6,gold)+
    path('M472 52C412 46 395 111 321 84C399 160 425 91 472 110Z',ink('signal',['#ee836b','#ad3541','#73293f'],false,37))+
    fade(.68,meridian(218,65,.52,white))+oval(425,88,11,10,ivory)+line('M477 133Q156 147 -10 20',dark,1.5)+
    repeat(6,i=>at(25+i*31,43+17*i-1.43*i*i,.59,path('M0 0L24 13L0 38Z',i%2?gold:ivory))),
    front:path('M0 297L44 327L52 375L155 420H0Z',dark)+path('M540 301L486 307L362 393L305 420H540Z','#101639')+line('M486 306L512 106',dark,3)};
}
