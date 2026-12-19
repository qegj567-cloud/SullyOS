import {rings,split} from './curves.js';
import {drawnProfile} from './drawnEdge.js';

// Keep cubic edges for display and local profiles for point edits.
function outline(path,place,mirror=false){
  let edges=rings(path)[0].map(span=>span.map(p=>place(p).map(n=>+n.toFixed(3))));
  if(mirror){
    edges=edges.reverse().map(span=>span.reverse());
    edges.push(edges.shift());
  }
  const points=edges.map(span=>span[0]);
  edges.forEach((span,i)=>{span[3]=points[(i+1)%points.length]});
  const edgeProfiles=edges.map(span=>drawnProfile(Array.from({length:17},(_,i)=>split(span,i/16)[0][3])));
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return {rings:[points],curveEdges:edges.map(span=>[span]),edgeProfiles,
    bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
}

const shell='M190,1C223,1 272,15 299,37C351,80 392,126 413,174C418,186 413,229 410,247C399,306 323,379 217,427C163,454 120,449 70,405C20,366 1,312 1,250C1,191 22,131 55,87C72,65 93,49 112,36C120,22 163,1 190,1Z';
const inner='M68,407C15,340 1,170 69,120C80,90 94,90 101,76C113,52 164,20 206,34C269,55 268,154 321,216C348,248 379,255 421,279C384,372 221,480 130,455C102,447 79,421 68,407Z';
const fluff='M165,318C130,264 216,241 250,274C314,267 344,320 321,383C279,452 122,426 133,356C136,338 151,323 165,318Z';
function ear(right){
  const place=([x,y])=>[right?386.95-x*.272:80+x*.272,-39+y*.272];
  const region=(key,name,path)=>({key,name,curveD:path.replace(/(\d+),(\d+)/g,(_,x,y)=>place([+x,+y]).map(n=>+n.toFixed(3)).join(','))});
  return {key:right?'right':'left',name:right?'右鼠耳':'左鼠耳',anchor:'head',plane:'front',
    headAttach:true,hairLinked:true,earFade:true,color:'#aaaaaa',...outline(shell,place,right),
    regions:[region('accent1','内耳',inner),region('accent2','耳绒',fluff)]};
}

// The drawing uses four pixels per studio unit. Register both silhouettes
// to the head axis and mirror one ear so paired point edits stay symmetric.
const drooping='M420,0C443,0 462,21 462,43C462,60 450,63 440,94C409,186 412,248 397,359C383,466 348,595 285,696C245,760 199,799 134,799C75,799 0,767 0,709C0,657 59,599 106,528C149,463 179,393 209,299C243,193 286,97 339,46C369,18 400,0 420,0Z';
const upright='M58,0C128,0 198,83 221,175C226,195 231,210 231,229C193,234 174,247 162,269C158.5,275.5 155.75,278.75 152.75,278.875C149.75,279 146.5,276 142,270C124,245 94,206 54,166C17,129 0,109 0,66C0,25 16,0 58,0Z';
function rabbitEars(id,name,path,halfWidth,top,color,depth={plane:'front'}){
  const parts=[false,true].map(right=>{
    const place=([x,y])=>[233.475+(right?1:-1)*(halfWidth-x)/4,top+y/4];
    return {key:right?'right':'left',name:(right?'右':'左')+name,anchor:'head',...depth,
      headAttach:true,hairLinked:true,color,...outline(path,place,right)};
  });
  return {id,name,slot:'headwear',parts};
}

// The root remains tucked behind the waist as the end lifts. Smoothstep
// keeps both rounded ends tangent to the original silhouette.
const sweep='M0,44C0,18 10,0 28,0C43,0 44,14 48,31C58,74 83,108 109,151C151,220 209,243 295,243C356,243 451,225 496,189C536,157 564,106 577,56C581,41 599,43 598,57C586,199 486,299 314,309C207,315 111,281 61,216C22,165 0,90 0,44Z';
function bendTail(amount){
  return outline(sweep,([x,y])=>{
    const u=Math.max(0,Math.min(1,(x-110)/450));
    return [238+x*.26,268+y*.26-amount*.56*u*u*(3-2*u)];
  });
}

// The 2048 × 2328 reference is centred at x=1012, four pixels per unit.
// Regions are clipped by the parent silhouette, as in the painter's masks.
function accent(place,key,name,defaultColor,path){
  const curveD=path.replace(/(\d+),(\d+)/g,(_,x,y)=>place([+x,+y]).map(n=>+n.toFixed(3)).join(','));
  return {key,name,defaultColor,curveD};
}
function pairedFur(name,color,path,regions,{antler=false,earFade=false}={}){
  return [false,true].map(right=>{
    // headAttachFit applies the 12-unit crown shift after local edits.
    const place=([x,y])=>[233.475+(right?-1:1)*(x-1012)/4,(y-408)/4-12];
    const key=antler?(right?'antlerR':'antlerL'):(right?'right':'left');
    return {key,name:(right?'右':'左')+name,anchor:'head',headAttach:true,plane:'front',
      color,optionalHair:!antler,earFade,...outline(path,place,right),
      regions:regions.map(row=>accent(place,...row))};
  });
}
const deer=pairedFur('鹿耳','#e3b193',
  'M582,411C583,387 590,379 607,380C634,380 663,397 696,418C763,461 801,527 818,588C809,603 785,611 757,609C693,605 638,573 608,523C586,488 578,451 582,411Z',
  [['inner','耳心','#ffeee4','M591,419C592,408 599,398 610,404C658,427 679,445 699,489C725,546 745,579 810,616L762,663C681,587 573,572 591,419Z']],{earFade:true});
const antlers=pairedFur('鹿角','#8b5c40',
  'M621,257C594,245 599,214 626,213C660,211 698,242 720,277C743,313 753,350 766,394C782,362 813,361 813,387C813,411 799,433 805,471C808,516 814,536 894,584C886,603 852,619 820,606C762,552 752,463 730,402C715,358 654,323 611,316C599,314 601,307 611,302C629,292 656,300 680,311C664,292 637,265 621,257Z',
  [],{antler:true,earFade:true});
const wolf=pairedFur('狼耳','#7e7e7e',
  'M553,273C551,264 555,262 562,267C634,328 659,343 724,367C780,388 847,431 868,464C881,484 844,491 809,524C744,585 702,658 676,669C666,699 652,688 637,649C631,668 621,688 609,673C622,681 624,654 629,625C612,574 616,561 600,527C575,472 554,397 552,337L546,304Q546,299 561,303Q555,287 553,273Z',
  [['inner','耳心','#c5c5c5','M575,350C576,323 599,326 606,345C631,440 686,510 753,550Q766,554 754,567L686,644C657,675 641,626 620,526C587,460 565,394 575,350Z'],
   ['fur','耳绒','#e5e5e5','M637,519C607,509 648,478 694,500C721,510 726,534 752,543C786,558 775,627 715,641C701,660 680,660 666,647Q635,647 639,614C586,598 600,555 637,519Z']]);
const fox=pairedFur('狐狸耳','#f28c5b',
  'M627,197C641,180 658,180 672,197C731,269 798,378 875,500C854,547 732,654 648,677Q624,686 616,674C584,681 573,672 581,659L599,631L571,610Q556,592 592,591C583,543 585,512 579,463C565,343 590,240 627,197Z',
  [['tip','耳尖','#744b37','M547,309L642,161L805,331C785,360 764,346 746,337C748,381 746,397 731,392C710,386 709,349 701,331L664,232Q641,205 626,232L617,375L600,348L562,412Z'],
   ['inner','耳心','#ffbb9a','M626,232Q650,200 665,237C684,283 701,353 731,443L611,460Q615,333 626,232Z'],
   ['fur','耳绒','#ffeadf','M622,422C574,388 630,379 720,421C739,430 752,472 773,524C793,569 618,705 619,634C588,651 578,628 614,522C570,509 603,453 622,422Z']],{earFade:true});

// Both tips lift around a fixed attachment. Warp the clipped accent using
// the same control points so its markings stay on the fur as the tail bends.
function furTail(id,name,color,path,tipColor,tip,start,length,lift){
  function bendTail(amount){
    const place=([x,y])=>{
      const t=Math.max(0,Math.min(1,(x-start)/length));
      return [233.475+(x-1012)/4,(y-408)/4-amount*lift*t*t*(3-2*t)];
    };
    return {...outline(path,place),regions:[accent(place,'tip','尾尖',tipColor,tip)]};
  }
  return {id,name,slot:'back',bendTail,parts:[{key:'whole',name,color,tailShape:true,
    optionalHair:true,plane:'back',anchor:'torso',...bendTail(0)}]};
}
// Registered directly on the current 01 / 02 head. These five pairs were
// drawn on the fitted portrait, so there is no second crown drop.
function pairedHorn(id,name,color,path,marks,{earFade=false,opening}={}){
  const parts=[false,true].map(right=>{
    const place=([x,y])=>[233.475+(right?-1:1)*(x-1012)/4,(y-408)/4];
    const shape=outline(path,place,right);
    if(opening)shape.rings.push(opening.map(place));
    return {key:right?'right':'left',name:(right?'右':'左')+name,
      anchor:'head',headAttach:true,plane:'front',color,earFade,...shape,
      regions:marks.map(([key,label,tone,curve,options])=>({...accent(place,key,label,tone,curve),...options}))};
  });
  return {id:'cloth-'+id,name,slot:'headwear',parts};
}

const newHorns=[
  pairedHorn(300,'镂空盘角','#5c5c5c',
    'M534,652C552,618 562,604 598,571L660,508Q675,493 682,496Q716,502 719,513C728,548 741,574 776,602Q780,598 782,577Q784,565 790,583C802,612 796,732 776,777Q775,781 770,781C748,786 689,805 661,824Q655,830 647,825C619,807 614,809 593,772C571,735 550,698 534,661Q532,656 534,652Z',
    [['inside','角内侧','#777777',
      'M571,645Q585,625 602,614Q618,624 649,638Q662,645 667,648Q615,639 572,663Z'+
      'M573,668Q617,641 671,651L687,665L689,673Q641,672 586,697Z'+
      'M588,701Q641,676 689,677L691,693Q660,703 606,728Z'+
      'M608,731Q650,710 692,698L693,709C670,712 655,729 618,742Z'],
     ['sheen','角尖亮面','#6c6c6c',
      'M782,551C774,627 754,676 727,710Q716,707 693,709C724,780 759,800 814,785L820,551Z',{softLight:true}]],
    {opening:[[687,664],[697,666],[730,683],[718,694],[705,702],[692,709]]}),

  pairedHorn(301,'新月长角','#5c5c5c',
    'M695,213Q719,221 741,255C719,242 695,234 665,244C631,259 624,322 651,396C694,486 735,539 795,605Q757,631 699,680C628,575 564,448 582,317C586,262 643,214 695,213Z',
    [['tip','角尖亮面','#7c7c7c','M665,201C612,270 629,347 655,402L765,254L708,185Z']],
    {earFade:[1.13,2.34,1.77,.30]}),

  pairedHorn(302,'回旋羊角','#636363',
    'M715,457Q711,453 718,454C748,460 776,511 798,565C819,617 833,681 814,720C795,773 748,801 669,784C626,776 598,744 583,703C571,665 608,610 674,616C697,617 724,627 734,641C754,612 755,545 740,503Q726,461 715,457Z',
    [['shadow','卷角暗面','#535353',
      'M564,702C617,674 623,638 733,648L740,603L565,589Z'+
      'M578,741Q603,694 630,683Q638,682 630,691C617,702 609,734 608,761Z'],
     ['bands','角纹','#535353',
      'M722,478Q745,480 759,484L762,489Q742,484 722,482Z'+
      'M736,507Q767,510 790,531L793,538Q770,517 736,511Z'+
      'M743,550Q781,558 812,583L814,590Q780,562 743,554Z'+
      'M737,595Q794,628 825,686L823,693Q790,632 735,599Z'+
      'M734,640C758,665 769,734 749,795L744,796C766,729 753,666 731,643Z'+
      'M732,642C705,650 664,729 649,787L645,784C659,719 708,644 729,639Z']]),

  pairedHorn(303,'短弯羊角','#525252',
    'M504,595C508,556 576,500 622,498C701,489 765,569 760,617C751,661 697,694 665,691C659,665 649,640 645,615C641,586 600,572 554,584Q535,589 531,595Q526,609 530,640Q529,648 522,642C513,628 507,615 504,595Z',
    [['tip','角尖亮面','#868686','M486,612Q529,572 565,582L538,660L499,653Z'],
     ['bands','角纹','#636363',
      'M498,584Q520,568 565,581L566,585Q525,572 498,588Z'+
      'M552,516Q580,538 589,583L585,584Q576,541 549,519Z'+
      'M620,487Q639,544 605,589L609,591Q643,544 624,487Z'+
      'M697,508Q701,578 634,609L633,605Q697,574 693,508Z'+
      'M739,544C729,602 692,651 648,665L650,669C695,654 733,603 743,544Z']]),

  pairedHorn(304,'螺纹长角','#525252',
    'M635,169Q628,161 636,162C682,182 736,219 747,262C756,297 751,339 758,365C760,374 807,379 805,394C800,416 782,469 795,484C807,500 850,516 857,544Q739,582 673,648C650,612 665,581 673,529C663,513 646,502 653,484L683,424Q638,388 648,367C681,300 685,204 635,169Z',
    [['bands','螺旋角纹','#616161',
      'M640,194Q673,180 687,178L690,183Q666,190 640,199Z'+
      'M654,231Q676,215 717,202L718,208Q689,216 655,238Z'+
      'M659,294Q710,263 759,267L759,273Q708,270 657,303Z'+
      'M642,348Q693,310 765,318L765,324Q697,317 641,356Z'+
      'M634,381Q706,347 788,373L790,378Q698,358 636,389Z'+
      'M663,437Q740,382 819,386L818,391Q746,390 665,445Z'+
      'M650,529Q725,457 807,428L809,435Q732,460 654,537Z'+
      'M653,558C705,520 781,515 853,507L855,513C785,521 710,527 656,568Z']],
    {earFade:[.83,2.29,1.59,.155]}),
];

// Both ears are drawn on the 01 head template. The fade centres are above
// the ear roots, opposite the other ears that grow up from the crown.
function sheepEars(id,name,plane,path,inner,earFade){
  const parts=[false,true].map(right=>{
    const place=([x,y])=>[233.475+(right?-1:1)*(x-1012)/4,(y-408)/4];
    return {key:right?'right':'left',name:(right?'右':'左')+name,anchor:'head',headAttach:true,plane,
      optionalHair:true,color:'#efd5ba',earFade,...outline(path,place,right),
      regions:[accent(place,'inner','耳心','#fffdfa',inner)]};
  });
  return {id,name,slot:'headwear',parts};
}

// Keep the first point at the waist. The two fins rise as a unit while
// the tapered shaft carries the bend, including on the shorter torso.
function bendFishTail(amount){
  const path='M1038,1499C1033,1516 1173,1642 1158,1732C1144,1819 983,1892 852,1892C763,1892 692,1870 681,1820'+
    'C644,1676 750,1670 729,1533C725,1475 682,1392 649,1350Q644,1343 644,1352C652,1476 493,1466 525,1692'+
    'C470,1555 243,1618 178,1474Q176,1466 174,1477C152,1650 309,1820 548,1825C595,1826 602,1844 643,1891'+
    'C794,2051 1080,2067 1250,1990C1470,1882 1464,1600 1297,1487C1224,1434 1129,1464 1038,1499Z';
  const tail=outline(path,([x,y])=>{
    const t=Math.max(0,Math.min(1,(1038-x)/570));
    return [233.475+(x-1012)/4,(y-408)/4-amount*.54*t*t*(3-2*t)];
  });
  // The broad outer arc passes beyond both of its handles. Include the
  // arc in the gallery viewBox without adding extra editable points.
  const midpoints=tail.curveEdges.map(([span])=>split(span,.5)[0][3]);
  const points=tail.rings[0].concat(midpoints),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  tail.bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  return tail;
}
const sheepAndFish=[
  sheepEars('cloth-305','垂绒羊耳','clothes',
    'M701,926C730,925 691,929 734,1019C732,1086 672,1145 609,1145C561,1145 520,1126 495,1118'+
    'C484,1114 476,1111 476,1097C476,1081 494,1070 521,1054Q504,1054 508,1046Q512,1042 540,1043'+
    'Q570,1024 593,1008Q567,1011 565,1005Q562,1001 575,1000Q609,994 620,984C654,955 678,926 701,926Z',
    'M498,1104C532,1116 556,1115 584,1115Q575,1122 565,1124C613,1114 663,1106 684,1073Q671,1082 665,1085C697,1058 720,1033 719,977L757,1000C746,1096 680,1139 613,1135C562,1132 522,1124 498,1104Z',
    [2.30,-.28,1.69,.34]),
  sheepEars('cloth-306','横绒羊耳','front',
    'M646,702C681,699 672,757 713,843Q718,858 692,871C652,891 529,898 472,882C451,876 431,869 431,857'+
    'C431,844 455,828 465,819Q431,820 437,810C481,798 516,780 538,762C594,722 620,704 646,702Z',
    'M466,872Q529,869 561,854C609,832 653,796 700,768L718,839C679,881 612,891 525,888Q482,885 466,872Z',
    [3.70,-.24,3.24,.39]),
  {id:'cloth-307',name:'流光鱼尾',slot:'back',bendTail:bendFishTail,parts:[{key:'whole',name:'流光鱼尾',color:'#aaaaaa',
    optionalHair:true,tailShape:true,tailLight:true,fitTailToTorso:true,plane:'back',anchor:'torso',...bendFishTail(0)}]},
];

export const animalItems=[
  rabbitEars('cloth-266','垂兔耳',drooping,591.5,36.75,'#949494',{plane:'back',defaultLayer:0}),
  rabbitEars('cloth-267','短立兔耳',upright,296,-8.25,'#bcbcbc'),
  {id:'cloth-188',name:'绒绒鼠耳',slot:'headwear',parts:[ear(false),ear(true)]},
  {id:'cloth-189',name:'尖细弯尾',slot:'back',bendTail,parts:[{key:'whole',name:'尖细弯尾',
    anchor:'torso',plane:'back',color:'#aaaaaa',hairLinked:true,tailShape:true,...bendTail(0)}]},
  {id:'cloth-270',name:'鹿耳鹿角',slot:'headwear',parts:[...deer,...antlers]},
  {id:'cloth-271',name:'狼耳',slot:'headwear',parts:wolf},
  {id:'cloth-272',name:'狐狸耳',slot:'headwear',parts:fox},
  furTail('cloth-273','蓬松大狐尾','#f28c5b',
    'M1067,1546C1067,1488 1131,1450 1170,1464C1235,1451 1291,1502 1417,1502C1466,1502 1509,1466 1505,1433C1503,1422 1514,1424 1518,1436C1528,1464 1509,1494 1470,1521C1562,1506 1595,1460 1599,1386C1604,1267 1702,1195 1827,1207Q1843,1208 1828,1220C1764,1271 1745,1383 1776,1448C1811,1522 1824,1613 1789,1692C1750,1785 1640,1831 1533,1857Q1565,1866 1598,1864C1616,1863 1614,1877 1599,1883C1544,1906 1480,1893 1420,1869C1376,1865 1330,1851 1296,1833Q1320,1877 1351,1885C1362,1889 1356,1899 1342,1895C1257,1873 1210,1802 1183,1731C1142,1674 1067,1620 1067,1546Z',
    '#744b37','M1538,1458L1625,1413C1627,1446 1641,1502 1656,1511C1672,1521 1670,1483 1701,1418C1706,1475 1765,1514 1770,1578C1773,1598 1793,1581 1789,1548L1810,1629L1932,1271L1822,1092L1538,1215Z',
    1200,600,.48),
  furTail('cloth-274','鹿尾','#d69275',
    'M1159,1571Q1147,1561 1133,1554C1125,1550 1131,1538 1144,1544C1183,1560 1198,1566 1247,1533C1279,1511 1296,1488 1310,1470Q1325,1450 1337,1472C1369,1556 1357,1642 1289,1671C1208,1704 1102,1625 1159,1571Z',
    '#ffeee4','M1312,1435C1337,1512 1335,1586 1254,1640C1213,1654 1177,1654 1124,1616L1115,1735L1395,1732L1407,1430Z',
    1160,196,.13),
  ...newHorns,...sheepAndFish,
];
