import {town,meridian} from './postcardTown';
import {at,birds,dust,fade,gold,ivory,line,oval,path,pendant,rect,repeat,star,vine,white,ring,light,flecks,pine,windowGrid} from './postcardInk';

export const west={
  binary_maple:[fork,268,306,79],
  gc_teahouse:[tea,154,292,82],
  stack_mill:[mill,366,328,81],
  recursive_glass:[hall,268,333,83],
  null_garden:[swing,357,302,79],
  slowlog_trail:[snail,180,268,75],
  mutex_hammock:[camp,340,332,79],
};

function fork({sky,glow,c:[,,far,mid,near,dark],ink}){
  const leaf=path('M0 5L-9 0L-6 -2L-8 -9L-2 -6L0 -15L3 -6L9 -9L6 -2L11 1L1 5V10H0Z',gold);
  const wood=path('M12 345L56 215L72 136L33 79L4 60L43 65L84 112L126 22L109 116L186 74L127 132L96 146L84 296Z',dark)+
    path('M0 0H245L217 33L147 39L124 64L73 57L0 100Z',near)+
    repeat(32,i=>at(i*83%227,73-i*83%227*.27+i*7%31,.4+i%5*.15,leaf,73*i));
  const back=sky+light(269,108,49,glow)+fade(.5,repeat(17,i=>at(i*35-4,223,1,
    path('M-4 0L0 -125L4 -73L24 -96L3 -63L7 0Z',mid))))+
    path('M0 175Q267 251 540 165V420H0Z',ink('carpet',[mid,near,dark]))+
    path('M201 187Q116 215 177 248L251 280L306 278L388 238Q412 217 352 185Q432 209 410 240L326 287L490 420H84L219 291L141 250Q93 214 201 187Z',far)+
    path('M243 307H297L393 420H147Z',mid)+wood+
    '<g transform="translate(540 -26) scale(-.97 1.06)">'+wood+'</g>'+
    fade(.7,oval(270,174,182,146,glow))+fade(.2,path('M94 420L263 117L203 420ZM291 134L526 420H409Z',far))+dust(43,143,81,283,165,ivory,1)+
    rect(357,222,5,79,dark)+path('M311 232L328 222H384V241H328ZM342 246H401L416 256L401 266H342Z',dark)+
    repeat(9,i=>at(144+i*28,126+i*73%190,.32+i%3*.15,leaf,i*39));
  return {back,front:path('M0 280Q62 353 181 420H0ZM540 288L393 420H540Z',dark)+repeat(17,i=>at(i*53%540,377+i*41%52,.27+i%5*.16,leaf,i*42))};
}

function tea({sky,glow,c:[,,far,mid,near,dark],ink}){
  const back=sky+oval(259,157,197,133,glow)+fade(.52,repeat(27,i=>at(i*25,234,1,
    line('M0 0V-194M0 -116L18 -148M0 -70L-13 -86',mid,3),i%4*5-8)))+
    path('M0 191Q320 157 540 194V420H0Z',far)+
    '<g transform="translate(295 238) scale(1 .31)">'+fade(.5,repeat(7,i=>ring(0,0,55+i*13,mid,1.7)))+'</g>'+
    fade(.7,oval(302,161,176,108,glow))+vine(371,20,1.32,near,mid)+vine(392,65,.8,near,mid)+path('M234 232L248 214L259 210L266 192L289 190L311 202L326 231ZM321 235L337 213L353 212L367 239Z',near)+
    path('M248 214L266 192L289 190L270 197L263 216ZM331 226L337 213L353 212L343 216Z',mid)+
    line('M221 232H306M243 237H355M307 242H369',ivory,1.5)+
    ring(277,153,255,dark,216)+ring(277,153,146,'#dcb06e',4)+
    path('M0 0H84V313H0ZM455 0H540V312H455Z',dark)+
    repeat(5,i=>rect(22+i*19,0,5,282,near)+rect(447+i*19,0,5,282,near))+
    rect(0,283,540,137,ink('cedar',['#bb894f',dark]))+
    repeat(6,i=>rect(0,287+i*i*4,540,2,dark))+
    fade(.34,path('M216 281H366L237 420H0Z',ivory));
  const front=path('M193 383H540V420H193Z',dark)+oval(391,377,197,18,'#b97342')+
    path('M303 322H428Q426 402 337 378Q306 370 303 322Z',ink('stoneware',[white,'#e5bd82','#694130'],false,32))+oval(365,321,63,13,white)+
    oval(365,324,52,9,'rgb(23,83,87)')+oval(388,322,11,4,ivory)+
    fade(.62,line('M364 293C340 263 401 256 370 227M382 297Q402 272 390 264',ivory,2));
  return {back,front};
}

function mill({motif,sky,c:[,,far,mid,near,dark],glow,ink}){
  const blade=motif(rect(-3,-143,6,146,dark)+rect(3,-141,27,99,ivory)+
    repeat(8,i=>rect(4,-140+13*i,26,1.2,mid))+rect(26,-141,2,99,mid));
  const back=sky+light(395,98,42,glow)+at(312,145,.66,birds(0,0,dark))+
    fade(.45,town(128,267,.81,near,2))+path('M0 224Q89 183 240 228Q401 283 540 150V420H0Z',mid)+
    path('M0 290L86 147L181 135L226 338L0 390Z',near)+
    path('M98 137L181 135L226 338H146Z','#f5d698')+
    path('M38 148Q120 11 211 145Z',dark)+rect(76,219,26,39,dark)+windowGrid(131,215,2,2,11,16,ivory)+
    at(124,138,1,repeat(4,i=>at(0,0,1,blade,i*90+26))+oval(0,0,11,11,dark)+oval(0,0,5,5,gold))+
    path('M0 289Q209 349 540 249V420H0Z',ink('wheat',[mid,near,dark]))+
    path('M187 420L357 321L540 283V307L398 338L352 420Z',far);
  const wheat=['rgb(255,165,117)',near].map(color=>motif(line('M0 0Q-8 -56 0 -121',dark,2)+
    repeat(5,j=>at(-j*.85,-122+9*j,.8,path('M0 6Q-10 5-11-9Q-2-6 0 6ZM0 9Q10 7 12-6Q2-5 0 9Z',color)))));
  const front=repeat(18,i=>at(i*13,422,.84+i%4*.21,wheat[i%2],i*19%36-21))+
    oval(451,388,66,9,dark)+at(449,383,1,repeat(4,i=>oval(0,-i*9,48,11,near)+oval(0,-i*9-4,48,11,'#ffc363'))+
      path('M-24 -32Q-12 -40 27 -32L31 -12Q27 -6 24 -25L13 -26C15 -5 6 -5 6 -26Z','#c45e28')+rect(-9,-43,21,11,ivory));
  return {back,front};
}

function hall({canopy,sky,c:[,,far,mid,near,dark],glow,ink}){
  const door=(s,c,w)=>at(270,206,s,
    line('M-186 178V-64L0 -185L186 -64V178M-186 -61H186M0 -180V-63',c,w)+
    line('M-183 -54H180M-171 175V-55M171 175V-55M-69 -135V-62M69 -135V-62',c,w*.4));
  return {back:sky+oval(267,175,175,185,glow)+rect(0,206,540,215,ink('tiles',[far,near,dark]))+
    fade(.65,repeat(11,i=>pine(12+i*52,206,.31+(i*5%8)*.069,near)))+
    oval(270,206,100,202,glow)+
    repeat(7,i=>line('M270 206L'+(i*173-250)+' 430',far,1.6))+
    repeat(6,i=>rect(0,214+i*i*8,540,1.5,far))+
    door(.19,white,9)+door(.39,mid,9)+door(.65,near,8)+door(1,near,8)+door(1.32,dark,9)+
    fade(.19,path('M84 145L271 21L175 420H0ZM303 47L347 75L316 420L257 420Z',white))+
    canopy(14,0,1.78,dark,near)+canopy(396,0,1.5,dark,near)+canopy(23,55,1.24,near,mid)+vine(454,147,1.26,near,mid)+pendant(270,27,37,gold)+
    fade(.84,dust(48,121,73,288,216)),
    front:fade(.4,oval(273,327,112,24,glow))+path('M0 343L138 378L202 420H0ZM540 334L390 388L303 420H540Z',dark)+repeat(12,i=>at(i%2?471:33,423,.58+i%4*.25,path('M0 0Q-89 -84 0 -137Q51 -75 0 0Z',i%3?dark:near),i*37%121-60))};
}

function swing({canopy,sky,c:[,,far,mid,near,dark],mist,ink}){
  const back=sky+oval(298,134,248,224,mist)+fade(.32,repeat(14,i=>at(42*i,203-i*31%39,.65+i%4*.15,
    path('M0 64V-66L23 -89L57 -66V64ZM13 -64V-88H18V-64Z',mid)+windowGrid(9,-53,3,3,12,16,ivory))))+fade(.46,oval(337,163,264,84,mist))+
    rect(0,192,540,228,ink('pond',[far,mid,near]))+flecks(275,211,378,125,ivory)+
    path('M0 0H66Q91 76 260 49L436 0L275 71L108 101L55 310L0 379Z',dark)+
    line('M145 91L158 271M244 69L257 271',near,3)+
    at(207,272,1,rect(-62,-5,125,10,dark)+rect(-65,-6,128,3,ivory),-3)+
    canopy(40,6,1.33,near,'#f090a3')+canopy(246,-17,.98,mid,far)+
    fade(.76,oval(206,349,62,6,near))+
    path('M540 247L296 299L269 310L263 335L540 405Z',near)+
    path('M539 248L290 298L263 310H540Z',far)+
    repeat(31,i=>at(i*67%520,58+i*37%260,1,oval(0,0,2,5,'#ffe4dd'),i*53));
  return {back,front:at(529,435,1.66,canopy(0,0,1,dark,near),123)+path('M0 307L76 420H0Z',dark)};
}

function snail({sky,mist,c:[,,far,mid,near,dark],ink}){
  const blade=path('M0 0C-93 -6 -158 -109 -155 -215Q-20 -177 0 0Z',dark)+
    line('M0 0Q-42 -81 -152 -209M-81 -116L-91 -158M-46 -76L-99 -88',near,2)+
    line('M-155 -215Q-20 -177 0 0',far,1.5);
  const opal=ink('pearl',['#ffffff','#fffeeb','#cfdfce','#7b928d','#384347'],false,42);
  const moon=ink('moon',['#ffffea','#f4ffca'],true);
  const shell=at(381,211,1.13,
    oval(0,0,63,62,opal)+
    line('M-53 30C-96 -57 39 -104 53 -11C59 58 -44 50 -32 -4C-25 -38 23 -34 19 -6C17 10 -6 10 -6 -4',mid,4)+
    line('M-53 30C-98 -55 38 -96 51 -10C57 54 -42 48 -30 -4C-23 -35 20 -30 17 -6',white,2)+
    path('M-53 -22Q-37 -57 4 -54Q-29 -47 -53 -22',white)+oval(-28,-28,4,2,white)+
    path('M-74 4Q-63 5 -57 25C-44 45 32 34 54 44L91 54C53 56 -30 60 -69 53Q-92 48 -90 20Q-89 3 -74 4Z',opal)+
    line('M-83 11Q-85 -10 -103 -26M-74 9Q-73 -15 -62 -22',near,2.2)+
    oval(-103,-26,4,4,dark)+oval(-62,-22,4,4,dark)+oval(-78,21,2.3,2.3,near)+
    line('M-89 26l-10 1M-89 29l-7 4',white,1.4)+star(-42,-41,9));
  const back=sky+fade(.29,at(588,308,1.67,blade,-10)+at(183,273,1.36,blade,13))+
    oval(239,108,252,277,moon)+fade(.64,path('M136 0H248L412 310H216ZM265 0H279L448 302H429Z',white))+
    path('M0 228Q148 183 300 233Q475 278 540 205V420H0Z',mid)+
    path('M0 291Q89 226 283 266Q405 293 540 229V420H0Z',ink('moss',[near,dark,dark]))+
    line('M38 273Q126 233 289 266Q391 288 507 244',far,3)+
    oval(367,262,143,42,mist)+
    path('M50 420C139 331 544 362 459 270C555 371 180 339 119 420Z',opal)+
    line('M10 418C115 334 492 351 459 271',white,1.4)+
    at(62,292,1.58,blade,32)+dust(40,85,25,377,171)+shell;
  return {back,front:at(502,460,.86,blade,80)+at(-18,473,.78,blade,113)+
    oval(324,333,88,16,moon)+star(290,337,7)+star(192,365,4)+star(414,314,4)};
}

function camp({sky,c:[,,far,mid,near,dark],glow,ink}){
  const back=sky+light(246,124,43,glow)+meridian(238,65,.61,ivory)+
    path('M0 98L163 173L290 203L540 97V420H0Z',mid)+
    repeat(15,i=>pine(i*41,282,.84+Math.cos(i*.72)*.52,near))+
    rect(0,267,540,153,ink('lake',[far,near,dark]))+
    path('M0 0H102L88 106L106 420H0ZM540 0H404L390 102L424 338L540 420Z',dark)+
    line('M88 165Q250 303 409 100',ivory,2)+
    path('M87 166Q219 270 407 103Q232 350 87 166Z',ink('linen',['#ffe5ab','#e47631','#9f3930']))+
    line('M107 186Q238 310 389 125','#fff5de',5)+
    path('M0 308L247 339L366 325L540 287V420H0Z',dark)+
    line('M242 335L375 329L466 310',far,4)+
    line('M88 114L126 45L172 38',dark,9)+
    ring(130,104,11,ivory,3)+line('M130 116V144H141M130 136H138M130 93V48',ivory,2)+
    fade(.6,dust(52,64,39,358,270,ivory,1.6));
  return {back,front:oval(209,339,101,82,glow)+oval(211,345,86,55,ink('fire',['rgb(255,231,122)','rgb(255,98,49)'],true))+path('M194 352Q182 332 211 309Q206 328 215 337L229 326Q235 344 224 355Z','rgb(255,245,182)')+
    line('M186 362L236 353M231 364L193 355',near,7)};
}
