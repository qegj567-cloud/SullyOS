import {svg} from './geometry.js';

// Hand-fitted to the two hidden lower-body groups in 补充.psd. Coordinates
// are relative to (400,1150) on the artist's 2048 × 2328 sheet.
export const specialBodies={
  deer:{name:'梅花鹿',colors:{
    coat:['毛色','#d69275'],bib:['胸腹','#ffeee4'],hoof:['鹿蹄','#735249'],
    tuft:['鹿尾','#ffeee4'],spots:['斑点','#ffeee4']
  }},
  snake:{name:'盘尾蛇',colors:{
    scales:['鳞色','#c09e8e'],coil:['尾圈','#be9c8e'],shade:['盘影','#a88374'],belly:['腹鳞','#ffefe5']
  }},
};

export function readSpecialBody(value,result){
  if(result.body==='original')return;
  if(typeof value.specialBody==='string' && Object.hasOwn(specialBodies,value.specialBody))result.specialBody=value.specialBody;
  for(const [style,{colors}] of Object.entries(specialBodies)){
    const saved=value.specialColors?.[style];
    if(!saved)continue;
    for(const key of Object.keys(colors)){
      const fill=saved[key];
      if(typeof fill!=='string' || !/^#[a-f\d]{6}$/i.test(fill))continue;
      const palette=result.specialColors ??= {};
      (palette[style] ??= {})[key]=fill;
    }
  }
}

// The project retains the normal wardrobe. Only the visible slots can be
// drawn, adjusted, dyed or replaced while the lower body is switched out.
export const legSlots=['bottom','shoe','sock','legwear'];
export function visibleClothes(state,clothes=state.clothes){
  if(!state.specialBody)return clothes;
  return Object.fromEntries(Object.entries(clothes).filter(([slot])=>!legSlots.includes(slot)));
}
export const legPart=part=>['legL','legR'].includes(part.skinPart || part.key);

// Keep the source clipping groups. The antialiased edges and paint extending
// outside a hoof or the tip of the tail do not belong to the silhouette.
function surface(layer,key,d,fill){
  const id=layer.dataset.bodyPrefix+key;
  const clip=svg('clipPath',{id});
  clip.append(svg('path',{d}));
  const details=svg('g',{'clip-path':'url(#'+id+')'});
  layer.append(svg('path',{d,fill}),clip,details);
  return details;
}

function deer(layer,color,skin){
  const coat='M444 367C467 424 530 449 607 452C692 455 753 418 798 323C850 379 985 384 1084 377Q1121 374 1144 380C1156 335 1264 352 1279 298C1324 343 1321 408 1280 449Q1256 473 1236 463C1260 540 1231 628 1215 684C1208 710 1243 742 1257 766C1273 794 1251 878 1257 918C1260 955 1273 992 1270 1019L1263 1074Q1262 1096 1195 1082C1187 1076 1205 1042 1211 1026C1221 968 1210 871 1194 817C1179 766 1143 761 1105 720C1083 698 1062 679 1046 675C1037 738 1089 754 1082 787C1077 812 1052 851 1044 891C1031 946 1033 999 1014 1043C1002 1069 968 1062 942 1053Q933 1048 958 1007C977 971 982 922 1001 863C1008 840 1008 799 995 778C982 757 936 719 916 694C856 715 814 725 761 708C747 746 730 798 726 821C724 835 732 839 726 860C699 937 712 1042 697 1093C692 1117 652 1118 616 1113Q594 1109 627 1066C642 1017 662 943 644 870C640 851 652 839 652 814C652 760 652 727 648 705C624 704 601 696 582 686C574 724 545 789 543 823C545 864 532 877 529 909C525 960 527 999 522 1039L510 1078C508 1092 466 1090 432 1084Q418 1081 451 1038C472 966 477 918 483 877C488 851 464 845 474 804C489 746 468 635 441 554C420 493 411 428 444 367Z';
  // The feathered waist follows the live skin. Keep the cream markings
  // separate so changing skin does not recolor the entire pelt.
  const id=layer.dataset.bodyPrefix+'waist';
  const gradient=svg('radialGradient',{id,gradientUnits:'userSpaceOnUse',cx:611,cy:305,r:211});
  for(const [offset,fill] of [[0,skin],[.8,skin],[1,color.coat]]){
    gradient.append(svg('stop',{offset,'stop-color':fill}));
  }
  layer.append(gradient);
  const markings=surface(layer,'pelt',coat,'url(#'+id+')');
  markings.append(
    svg('path',{fill:color.hoof,d:
      'M410 1056C456 1023 479 1057 531 1030L548 1105H410Z'+
      'M593 1059C634 1067 678 1084 718 1060L730 1147H578Z'+
      'M941 998Q976 1030 1000 1015Q1019 1009 1046 1012L1020 1080H917Z'+
      'M1192 1010C1213 1046 1231 1054 1292 1033L1284 1110H1174Z'}),
    svg('path',{fill:color.bib,d:
      'M478 414C486 471 477 513 449 529Q474 539 491 497Q495 529 501 573Q507 568 507 553C534 621 565 679 603 699L631 758C649 773 641 686 660 656C689 612 671 512 705 435Q607 474 478 414Z'+
      'M761 710L812 588C865 606 936 586 980 579C1024 572 1058 581 1059 629C1061 666 1080 697 1105 733C1035 645 1027 653 909 701L876 761H784Z'}),
    svg('path',{fill:color.tuft,d:'M1268 288Q1322 279 1353 342L1323 506Q1252 502 1232 459C1216 429 1266 435 1275 377Q1280 343 1268 288Z'}));
  for(const [cx,cy,rx,ry] of [[1033,456,14,14],[1068,423,24,28],[1108,449,11,14],[1116,404,8,9]]){
    markings.append(svg('ellipse',{cx,cy,rx,ry,fill:color.spots,transform:'rotate(26 '+cx+' '+cy+')'}));
  }
}

function snake(layer,color){
  const coil=surface(layer,'coil','M230 908C239 733 519 718 706 729C848 718 962 766 1052 826C1128 743 1213 657 1281 741Q1291 758 1276 747C1213 701 1174 826 1133 918C1072 1058 841 1116 648 1109C410 1105 217 1027 230 908Z',color.coil);
  coil.append(
    svg('path',{fill:color.belly,d:'M420 784C330 805 336 888 482 921Q422 849 471 792Z'+
      'M1294 758C1280 723 1247 704 1212 725C1143 765 1146 838 1115 896C1071 979 939 1033 850 1065C780 1089 709 1087 614 1120L700 1199L1191 1083Z'}),
    svg('path',{fill:color.shade,d:'M257 814C326 789 378 827 458 758L415 660H265ZM724 698Q932 714 1101 776L1052 826C951 870 825 837 744 772Z'}));
  const trunk=surface(layer,'trunk','M471 359Q628 320 777 361C838 465 750 649 763 742C773 843 896 856 1041 825C1065 820 1054 846 1024 861C947 903 749 997 581 959C434 928 393 795 411 654C421 573 487 446 471 359Z',color.scales);
  trunk.append(svg('path',{fill:color.belly,d:'M499 392C513 477 446 581 430 696C409 850 463 947 620 992L991 954L970 889C785 932 645 844 682 685C700 610 787 478 758 385Q625 299 499 392Z'}));
}
export function drawSpecialBody(state,skin,pose,prefix='studio'){
  const style=state.specialBody,source=specialBodies[style];
  const color=Object.fromEntries(Object.entries(source.colors).map(([key,[,fill]])=>[key,state.specialColors?.[style]?.[key] || fill]));
  // Align the back at the lower waist and the lowest hoof / coil at the
  // normal ground line. The shorter 02 keeps a broader chest at the join.
  const small=state.body==='02';
  const ankle=small?375.75:438.15,hip=small?265:283;
  const scaleX=small?.201:.24,scaleY=(ankle-hip)/((style==='deer'?1116:1110)-390);
  const layer=svg('g',{'data-special-body':style,'data-body-prefix':prefix+'-'+style+'-','data-figure-part':state.body+':special','pointer-events':'none',
    transform:pose.translate(233.15,hip).scale(scaleX,scaleY).translate(-612,-390).toString()});
  if(style==='deer')deer(layer,color,skin);else snake(layer,color);
  return layer;
}
