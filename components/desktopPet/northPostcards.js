import {town,flight} from './postcardTown';
import {at,dust,fade,gold,ivory,line,oval,path,pendant,rect,repeat,star,white,ring,round,light,pine} from './postcardInk';

export const north={
  cdn_torii:[gate,251,269,72],
  sleep_aurora:[aurora,357,310,82],
  breakpoint_lift:[lift,282,259,77],
  diff_ice:[ice,198,304,83],
  bisect_dome:[dome,169,314,81],
  coldboot_nursery:[nursery,354,302,85],
  timezone_inn:[inn,246,318,85],
};

function peaks(mid,far){
  return path('M0 107L81 165L164 73L217 136L242 129L311 172L421 87L479 123L540 80V420H0Z',mid)+
    path('M81 165L164 73L153 112L136 110L132 136ZM311 172L421 87L397 120L370 127L374 122ZM540 80V140L504 157Z',far);
}

function gate({ink,glow,mist,c:[,,far,mid,near,dark]}){
  // A ridge seen across a flooded approach. The opening catches the last light.
  const roof='M-151 -174Q-34 -155 151 -174L134 -155Q0 -140 -135 -155Z';
  const gate=(x,y,s,c)=>at(x,y,s,
    path('M-100 0L-94 -159H-79L-83 0ZM100 0L94 -159H79L83 0Z',c)+
    rect(-114,-128,228,9,c)+rect(-10,-156,20,34,c)+path(roof,c)+
    line('M-151 -174Q-34 -155 151 -174',far,1.7)+
    path('M-110 -4H-75V-13H-78V-33H-102V-13H-110ZM75 -4H110V-13H102V-33H78V-13H75Z',c)+
    line('M-79 -114Q-8 -71 79 -114',c,3)+
    repeat(7,i=>at(i*20-60,-93-1.4*(i-3)**2,.73,path('M-3 0H4L1 8H6L-4 23L-1 13H-5Z',c))));
  const ridge=path('M-30 154Q39 167 117 128L160 143L226 146L332 124L389 137L435 110L570 83V300H-30Z',mid);
  const back=rect(0,0,540,420,ink('lacquerSky',[dark,near,mid,far,near]))+
    oval(247,153,222,193,glow)+oval(244,151,62,62,ivory)+fade(.42,ridge)+
    fade(.6,at(-50,52,1.12,ridge))+fade(.5,at(0,0,1,gate(341,211,.37,near)+gate(402,196,.23,near)))+
    path('M0 156L92 173L109 194L230 216L296 211L386 199L393 185L540 143V254H0Z',near)+
    oval(246,204,244,62,glow)+rect(0,238,540,182,ink('lake',[mid,near,dark,dark]))+
    fade(.42,path('M202 238H306L337 420H104Z',mid))+oval(243,247,126,34,glow)+
    gate(254,266,1.16,dark)+
    path('M0 226L68 247L159 263H372L475 246L540 186V420H0Z',dark)+
    path('M191 264H311L468 420H32Z',ink('stairs',[mid,near,dark]))+
    repeat(9,i=>rect(191-i*i*2,270+i*i*2.2,121+i*i*4,1+i*.46,dark))+
    fade(.5,oval(251,253,109,19,glow))+dust(45,124,110,287,152,far,1.3);
  const lantern=rect(-5,-36,10,40,dark)+rect(-15,-42,30,6,dark)+rect(-12,-66,24,24,dark)+
    rect(-8,-63,16,19,ivory)+path('M-20 -65L0 -80L20 -65Z',dark)+oval(0,-54,35,35,glow);
  const front=at(94,335,1.03,lantern)+at(430,309,.77,lantern)+
    path('M0 0H66L47 282L136 420H0ZM540 0H496L487 246L424 420H540Z',dark)+
    pine(454,267,1.73,dark)+pine(94,247,1.13,dark)+
    line('M0 348L147 272M382 271L540 355',dark,8)+
    repeat(17,i=>at(50+i*71%418,175+i*53%231,.5+i%4*.13,oval(0,0,2,6,far),i*53));
  return {back,front};
}

function aurora({sky,ink,mist,glow,c:[,,far,mid,near,dark]}){
  const rays=ink('austral',['#274369','#14a29a','#acffcc','#5594b5']);
  const curtain=path('M-36 9C72 201 169 -38 302 45S465 84 571 -37Q496 186 315 101C123 15 62 226 -36 9Z',rays);
  const back=sky+dust(106,8,7,530,183,white,1.15)+
    fade(.35,at(-36,5,.82,curtain,-14))+fade(.85,curtain)+
    fade(.19,repeat(82,i=>{const x=i*6.8,y=80+42*Math.sin(x/71+.52);return line('M'+x+' '+y+'l11 -'+(22+(i*41%69)),far,i%4+1)}))+
    fade(.3,oval(255,98,267,45,mist))+
    at(0,89,1,peaks(near,far))+rect(0,266,540,154,ink('fjord',[mid,dark]))+
    path('M0 238Q46 265 183 294L269 315Q407 288 540 258V420H0Z',ink('snow',[far,near]))+
    repeat(9,i=>pine(i*18-12,282,.53+Math.sin(i*.73)*.33,dark))+
    path('M61 325L144 202L226 329Z','#e79643')+
    path('M144 202L214 228L266 308L226 329Z','#b45331')+
    path('M101 327L144 242L187 329Z',dark)+line('M57 328L145 199L232 332M141 201L261 314',ivory,2)+
    oval(224,314,90,79,glow)+
    rect(235,287,12,17,gold)+rect(233,284,16,4,dark)+
    repeat(10,i=>oval(340+i*11,326+i*6+i%2*6,6,2,near));
  return {back,front:pine(511,442,2.9,dark)+pine(469,430,1.3,dark)+
    path('M0 340Q97 339 235 420H0ZM540 361L284 420H540Z',dark)+star(371,73,6)};
}

function lift({sky,c:[,,far,mid,near,dark],mist,ink}){
  const red='#bf413a';
  const back=sky+peaks(mid,ivory)+oval(277,212,333,139,mist)+
    path('M0 276L139 304L224 382L385 301L540 209V420H0Z',near)+
    path('M0 357L149 365L239 420H0ZM291 420L409 357L540 335V420Z',far)+
    line('M-20 137L550 11M-21 143L550 17',dark,3)+
    at(276,73,1,round(-34,-8,68,16,5,dark)+oval(-21,0,5,5,far)+oval(21,0,5,5,far),-13)+
    line('M276 75Q311 95 279 133',dark,9)+
    fade(.58,repeat(16,i=>pine(254+i*20,367,.47+i%5*.21,near)))+
    path('M540 213L445 310L397 357L310 420H540Z',dark)+pine(505,381,2.31,dark)+pine(446,412,1.3,dark)+
    round(168,121,224,170,37,ink('lacquer',['#f47949',red,'#731930'],false,26))+round(179,137,202,120,24,ink('glass',[mid,far,white]))+
    rect(190,126,178,5,'#ffad69')+rect(206,154,5,111,red)+rect(348,154,5,111,red)+
    rect(185,255,190,5,dark)+
    path('M181 203L226 199L358 175L380 209V255H179Z',ink('tinted',[far,mid,near]))+
    fade(.45,oval(263,194,107,141,mist))+line('M197 158V228M364 158V228',dark,2)+
    rect(180,246,200,9,near)+line('M210 254H353',ivory,2)+
    fade(.29,path('M229 137H258L209 255H181ZM303 137H321L264 255H241Z',white))+
    rect(394,117,13,11,dark)+line('M401 116V48',dark,3)+rect(390,43,20,8,dark)+oval(400,112,7,7,'#ff3329')+oval(400,112,30,29,ink('blink',['#ffefb3','#ff4924'],true));
  return {back,front:rect(187,260,189,9,red)+rect(228,273,101,10,'#812f36')+repeat(12,i=>rect(236+i*7,275,3,6,red))+rect(179,269,199,4,'#ffe2b3')+
    pine(28,445,2.8,dark)+pine(103,442,1.25,dark)+dust(65,0,2,538,411,white,1.6)};
}

function ice({sky,c:[,,far,mid,near,dark],mist,ink}){
  const core=(x,y,r,color)=>at(x,y,1,
    oval(0,-70,74,156,mist)+path('M-21 7V-133L-8-163L15-153L21-127V7Z',near)+
    path('M-21-133L-8-163L15-153L-5-125Z',white)+path('M-5-125L15-153L21-127L3-49Z',far)+round(-17,-130,34,132,4,ivory)+repeat(12,i=>rect(-16,-121+i*10,32,9,i===r?color:i%2?mid:far))+
    fade(.52,path('M-15 -117H16V-96L-16 -71ZM-16 -48L15 -73V-64L-16 -39Z',white))+rect(-12,-123,3,112,white)+path('M-17-130L-5-125L-13-49ZM9-125L17-129L17-27L12-48Z',far)+rect(-19,-8,38,9,dark));
  const back=sky+path('M0 0H130L171 128L100 176L117 248L0 310ZM540 0H415L354 148L437 270L540 278Z',mid)+
    path('M120 0H175L208 96L110 182L153 104ZM384 0H437L356 149L318 99Z',far)+
    oval(241,118,153,218,mist)+path('M0 228L222 191L328 206L540 179V420H0Z',ink('lake',[white,mid,near]))+
    path('M0 0H72L126 96L60 181L0 219ZM540 0H473L406 193L540 341Z',near)+
    path('M0 307L125 283L255 286L301 255L540 258V420H0Z',dark)+
    path('M0 278L196 276L239 251L540 239V304H0Z',far)+
    oval(252,127,132,283,mist)+
    path('M0 205L53 178L118 277L45 245L91 388L0 420ZM540 91L472 193L501 289L460 257L478 420H540Z',dark)+
    line('M0 97L61 156L39 111L146 215M476 201L517 92',far,1.5)+
    fade(.61,repeat(8,i=>at(91+i*53,0,.22+(i*7%11)*.071,path('M-13 0H15L0 127Z',near))))+
    core(332,284,6,'#c34d46')+core(399,284,5,'#359b72')+
    repeat(12,i=>rect(359,162+i*10,i%2?7:14,1,dark))+
    repeat(7,i=>at(294+i*24,292,.35+i*13%7*.1,path('M-16 0L-14-37L2-67L15-34L16 0Z',mid)+path('M-16 0L-14-37L2-67L-6-12Z',ivory),i*14-39))+
    fade(.43,path('M100 0H190L265 420H129ZM213 0H226L313 420H294Z',white))+
    dust(61,0,10,538,278);
  return {back,front:line('M0 307H540M0 317H540',white,2)+
    path('M0 327L94 380L78 420H0ZM540 307L426 345L349 420H540Z',near)};
}

function dome({sky,c:[,,far,mid,near,dark],mist,ink}){
  const back=sky+dust(140,3,2,532,318,ivory,1.35)+
    fade(.9,oval(356,144,179,154,ink('nebula',[far,mid],true)))+
    fade(.57,repeat(4,i=>ring(307,157,51+i*42,ivory,.9))+
      line('M77 95L537 219M133 296L470 26M278 0L331 299',far,1.6))+
    line('M184 152L242 91L304 123L355 90L421 145',gold,1)+
    star(184,152,7)+star(242,91,6)+star(304,123,4)+star(355,90,6)+star(421,145,11)+
    path('M0 235L81 199L214 266L362 212L412 232L540 161V420H0Z',near)+
    path('M0 0H540V420H0ZM40 306V247A226 226 0 0 1 492 247V306Z',dark,true)+
    line('M30 304V244A236 236 0 0 1 502 244V304',mid,4)+
    oval(307,236,170,74,mist)+rect(0,306,540,13,far)+
    at(319,217,1,rect(-67,-16,128,32,near)+rect(49,-23,22,46,dark)+
      rect(65,-24,10,48,gold)+rect(-89,-8,23,16,dark)+rect(-39,-17,5,34,far),-27)+
    path('M314 219L278 308H286L322 233L355 308H364L329 219Z',dark)+oval(320,220,9,9,gold);
  return {back,front:path('M0 339H211V363H262V389H312V420H0Z',near)+
    rect(0,338,212,2,far)+rect(209,362,54,2,far)+pendant(84,7,83,gold)};
}

function nursery({sky,glow,c:[,,far,mid,near,dark],ink}){
  const back=sky+peaks(mid,ivory)+repeat(19,i=>pine(i*32,240,.6+i%3*.27,near))+
    fade(.8,dust(112,12,12,520,249,white,1.75))+
    fade(.6,oval(344,233,133,89,glow))+
    path('M0 0H94V306H0ZM540 0H472V303H540ZM0 0H540V29H0Z',dark)+
    line('M83 148H482M271 19V281M82 26L271 148L478 20',dark,7)+
    fade(.66,repeat(28,i=>oval(104+i*103%358,35+i*89%200,1.8,3,white)))+
    rect(0,277,540,143,ink('oak',[far,near,dark]))+rect(0,306,540,7,dark)+
    line('M178 0V65',gold,2)+path('M121 100L162 62H195L235 100Z',dark)+
    fade(.55,path('M121 100H235L324 306H20Z',white))+oval(177,289,129,17,glow)+
    oval(178,157,145,178,glow)+oval(178,101,19,9,ivory)+
    path('M132 239H224L211 296H146Z',ink('clay',['#ffdaa0','#ad5e36','#5d2828'],false,45))+rect(124,231,107,14,'#f0ae5b')+
    oval(178,231,54,6,'#282329')+
    path('M175 232L173 197Q134 199 125 169Q169 166 176 190Q189 151 218 153Q210 187 181 191L181 232Z',ink('leaf',[white,'#95cc51','#2a682f','#092d28']))+
    line('M178 228V193L199 169M177 197L146 181','#edeedd',2);
  return {back,front:fade(.58,path('M147 296H212L235 306H122Z',near))+rect(0,346,540,74,dark)+rect(0,349,540,2,mid)+pine(26,435,2.34,dark)+pine(507,408,1.82,dark)+repeat(4,i=>rect(102+i*96,369,42,4,near))};
}

// Two valleys seen through the same mountain pass. The openings are the clock.
function inn({ink,glow,c:[,,far,mid,near,dark]}){
  const dawn='rgb(255,185,146)',rim='rgb(255,238,204)';
  const back=rect(0,0,540,420,ink('midnight',[dark,near,mid,far]))+
    rect(270,0,270,335,ink('morning',['rgb(119,99,183)',dawn,rim]))+
    dust(64,2,25,244,174,white,1.3)+
    path('M128 70A37 37 0 1 0 175 115A44 44 0 0 1 128 70',ivory)+
    oval(381,149,98,112,glow)+oval(381,149,33,33,rim)+
    fade(.54,path('M0 228L42 188L71 197L153 124L179 167L196 161L286 216L332 171L349 177L461 111L540 192V335H0Z',mid))+
    fade(.59,town(-11,261,1,near,1))+path('M0 255H540V420H0Z',near)+
    fade(.48,oval(370,237,182,111,glow))+
    path('M0 0H540V420H0ZM28 289V140Q28 35 240 12V289ZM300 289V12Q512 35 512 140V289Z',dark,true)+
    line('M36 227V139Q36 47 230 24V277M308 276V24Q505 44 505 141V254',mid,1.7)+
    path('M128 227L127 157L60 121L130 153ZM397 91L400 157L462 191L396 160Z',dark)+
    star(129,155,7,far)+star(398,158,7,rim)+
    path('M246 0H294L288 123L283 246H257L251 136Z',near)+
    rect(0,271,540,149,ink('pass',[mid,dark,dark]))+
    path('M304 271H513L407 420H193Z',ink('daylight',[rim,dawn,mid]))+
    path('M31 271H238L107 420H0V297Z',ink('nightfall',[far,mid,dark]))+
    fade(.4,repeat(6,i=>rect(0,272+i*i*5,540,1+i*.28,near)))+
    fade(.22,path('M503 85V273L405 420H161Z',rim))+
    line('M270 20V218',far,1)+star(270,218,9,ivory);
  return {back,front:flight(-36,443,9,14,7,dark,mid)+rect(90,380,81,42,dark)+
    path('M540 370H491V393H418V420H540Z',dark)};
}
