// All coordinates are in the 540 × 420 print, including
// the points where the traveller's feet meet the architecture.
const repeat = (n, draw) => Array.from({length:n}, (_,i) => draw(i)).join('');
const path = (d, fill,cutout=false) => `<path d="${d}" fill="${fill}"${cutout ? ' fill-rule="evenodd"' : ''}/>`;
const line = (d,c,w=1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const rect = (x,y,w,h,c) => path(`M${x} ${y}h${w}v${h}h${-w}Z`,c);
const oval = (x,y,rx,ry,c) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}"/>`;
const at = (x,y,s,art,angle=0) => `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">${art}</g>`;
const fade = (a,art) => `<g opacity="${a}">${art}</g>`;
const ivory = '#fff9e0', white = '#fffef2', gold = '#ffdc84';

function inks(uid) {
  let defs = '';
  function ink(name, colors, radial=false, angle=0) {
    const id = uid+'-print-'+name;
    const stops = colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('');
    defs += radial
      ? `<radialGradient id="${id}"><stop stop-color="${colors[0]}"/><stop offset=".32" stop-color="${colors[1]}" stop-opacity=".46"/><stop offset="1" stop-color="${colors[1]}" stop-opacity="0"/></radialGradient>`
      : `<linearGradient id="${id}" x2="0%" y2="100%" gradientTransform="rotate(${-angle} .5 .5)">${stops}</linearGradient>`;
    return 'url(#'+id+')';
  }
  // Each card must also work as a standalone SVG during PNG export.
  let nextMotif = 0;
  function motif(art) {
    const id = uid+'-motif-'+nextMotif++;
    defs += `<g id="${id}">${art}</g>`;
    return `<use href="#${id}"/>`;
  }
  function canopy(x,y,s,dark,light) {
    const shaded = motif(vine(0,0,1,dark,light));
    const lit = motif(vine(0,0,1,light,light));
    return at(x,y,s,repeat(7,i=>at(i*14,Math.sin(i)*9-8,.52+((i*7)%11)*.074,
      i%3 ? shaded : lit,14-i*4)));
  }
  const glow = ink('light',[white,'#ffeab0'],true);
  const mist = ink('mist',[white,'#e0fffa'],true);
  return {ink,glow,mist,motif,canopy, get defs(){return defs;}};
}

// Batch the flecks into one path. Keep the same pattern when sharing a card.
function dust(n,x,y,w,h,color=white,size=1) {
  return path(repeat(n,i=>{
    const r = (size*(.32+(i*37%23)/27)).toFixed(1);
    return `M${x+(i*317+i*i*29)%w} ${y+(i*137+i*i*13)%h}l${r} -${r} ${r} ${r} -${r} ${r}Z`;
  }),color);
}
function star(x,y,r,c=white) {
  return at(x,y,r,path('M0 -1Q.06 -.07 .72 0Q.06 .06 0 1Q-.06 .06 -.72 0Q-.06 -.07 0 -1',c));
}
function pendant(x,y,h,c) {
  return at(x,y,1,line('M0 0V'+h,c,.8)+at(0,h,1,
    oval(0,-9,1.7,1.7,c)+path('M0 -6L3 0L0 8L-3 0Z',c)+oval(0,12,1,1,c)));
}
function birds(x,y,c) {
  return at(x,y,1,repeat(5,i=>at(i*22,[-4,4,-15,-22,-17][i],.62+i%3*.28,
    path('M-11 -5Q-5 -5 0 0Q4 -2 10 -1Q4 0 0 4Q-4 -1 -11 -5',c),i*17-42)));
}
function vine(x,y,s,c,accent,angle=0) {
  const stem = line('M0 0Q-9 24 1 44T-3 94',c,1.1);
  const leaves = repeat(12,i=>at(-4*Math.sin(i*.51),5+i*6.7,1-i*.042,
    path('M0 0Q-8 7 1 19Q8 8 0 0Z',i%4===1?accent:c),i%2?34+i%5*7:-29-i%4*10));
  return at(x,y,s,stem+leaves,angle);
}
function arcade(x,y,s,n,c,trim) {
  const span = `<path fill="${c}" fill-rule="evenodd" d="M0 0H80V146H75V57A35 35 0 0 0 5 57V146H0Z
    M12 12l4 6 -4 6 -4 -6Z M68 12l4 6 -4 6 -4 -6Z"/>`;
  const pier = path('M-10 49H10L7 55H6L5 82H-5L-6 55H-7Z M-7 109H7L5 116H-5Z',c)+
    line('M-9 52H9M-7 60H7M-5 66H5M-5 112H5M-2 69V105',trim,1.3);
  return at(x,y,s,repeat(n,i=>at(i*80,0,1,span+line('M2 57A38 38 0 0 1 78 57',trim,1.25)))+
    repeat(n+1,i=>at(i*80,0,1,pier))+rect(-4,-4,n*80+8,6,c)+rect(0,4,n*80,2,trim));
}



// Small silhouettes shared across different compositions.
const ring=(x,y,r,c,w)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const round=(x,y,w,h,r,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const light=(x,y,r,halo)=>oval(x,y,r*3.6,r*3.6,halo)+oval(x,y,r,r,ivory);
const flecks=(x,y,w,h,c)=>fade(.55,repeat(29,i=>{
  const length=4+i*47%29;
  return rect(x+(i*167%w)-w/2-length/2,y+i*31%h,length,1+i%3*.46,c);
}));
const pine=(x,y,s,c)=>at(x,y,s,path('M-2 0V-16L-28 -11L-13 -38L-23 -33L-11 -58L-18 -51L0 -94L16 -54L9 -58L21 -30L13 -34L29 -12L2 -17V0Z',c));
const windowGrid=(x,y,cols,rows,dx,dy,c)=>repeat(rows,j=>repeat(cols,i=>rect(x+dx*i,y+dy*j,dx*.66,dy*.75,c)));

export {at,birds,dust,fade,gold,ivory,line,oval,path,pendant,rect,repeat,star,vine,white,ring,round,light,flecks,pine,windowGrid,arcade,inks};
