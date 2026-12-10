// @ts-nocheck — drawing code ported as-is from the approved prototype (Talón v8).
// Every background is drawn from a seed of the ticket code, so no two tickets look alike.
import { render as renderNB, pick as pickNB } from './boricua';
import { IDS, identityArt } from './identities';
import { BAYER, seed } from './dots';
import { ART_H, drawAgua, drawLamina, drawMarquesina } from './screens';
const dark=()=>getComputedStyle(document.documentElement).getPropertyValue('--abzu').trim();
/* the paper the art is printed on: black card in «negra», white paper in «blanca» */
const ground=()=>getComputedStyle(document.documentElement).getPropertyValue('--tk-art').trim()||'#000000';

function drawWave(cv,code){
  const W=96,H=36,r=seed(code); cv.width=W; cv.height=H; cv.classList.add('px');
  const x=cv.getContext('2d'), img=x.createImageData(W,H);
  const a=r()*Math.PI, f1=.08+r()*.18, f2=.05+r()*.14, ph=r()*6.28, amp=.25+r()*.25, k=2+Math.floor(r()*3);
  const blue=hex(dark()), gold=[242,169,0], g0=hex(ground()), dim=blue.map((q,i)=>q*.45+g0[i]*.55);
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const u=i*Math.cos(a)+j*Math.sin(a), w=-i*Math.sin(a)+j*Math.cos(a);
    const v=.5+amp*Math.sin(u*f1+ph+Math.sin(w*f2*k)*1.6)+.18*Math.sin(w*f2+ph*1.7);
    const th=BAYER[(j&3)*4+(i&3)], p=(j*W+i)*4; let c=g0;
    if(v>.86) c=gold; else if(v>th*.9+.08) c=v>.62?blue:dim;
    img.data.set([c[0],c[1],c[2],255],p);
  }
  x.putImageData(img,0,0);
}
/* hi-res backgrounds: 320×118 logical, drawn at 2× */
function hi(cv){cv.width=640;cv.height=236;cv.classList.remove('px');const x=cv.getContext('2d');x.setTransform(2,0,0,2,0,0);x.fillStyle=ground();x.fillRect(0,0,320,118);return x}
const GOLD='#F2A900';
function rgba(h,a){const[r,g,b]=hex(h);return`rgba(${r},${g},${b},${a})`}

function drawGuilloche(cv,code){ // banknote rosettes
  const x=hi(cv),r=seed(code),B=dark();
  const cx=200+r()*90, cy=59, R=40+r()*25, p=3+Math.floor(r()*6), q=5+Math.floor(r()*9), d=.25+r()*.35;
  x.lineWidth=.6;
  for(let k=0;k<26;k++){
    x.strokeStyle=k%6===0?rgba(GOLD,.9):rgba(B,.55+.4*(k%2)); x.beginPath();
    const rr=R*(.55+k*.03), o=k*.11;
    for(let t=0;t<=Math.PI*2+.01;t+=.01){
      const m=rr*(1+d*Math.sin(p*t+o))*(1+.12*Math.sin(q*t-o*2));
      const X=cx+m*Math.cos(t)*1.35, Y=cy+m*Math.sin(t)*.72;
      t?x.lineTo(X,Y):x.moveTo(X,Y);
    }x.stroke();
  }
  for(let k=0;k<14;k++){ // horizontal guilloché band
    x.strokeStyle=rgba(B,.35);x.beginPath();
    for(let X=0;X<=320;X+=2){const Y=96+k*1.4+6*Math.sin(X*.05+k*.5+r())*Math.sin(X*.013);X?x.lineTo(X,Y):x.moveTo(X,Y)}x.stroke();
  }
}
function drawTopo(cv,code){ // contour map of a unique terrain
  const x=hi(cv),r=seed(code),B=hex(dark()),G=[242,169,0],K=hex(ground());
  const peaks=[...Array(5)].map(()=>[r()*320,r()*118,18+r()*50,(r()<.3?-1:1)*(.5+r())]);
  const img=x.createImageData(640,236);
  let hiV=-1e9,hp=null;
  for(let j=0;j<236;j++)for(let i=0;i<640;i++){
    const X=i/2,Y=j/2;let v=0;for(const[px,py,s,a]of peaks)v+=a*Math.exp(-((X-px)**2+(Y-py)**2)/(2*s*s));
    if(v>hiV){hiV=v;hp=[X,Y]}
    const f=v*9, fr=f-Math.floor(f), line=fr<.07, major=line&&Math.floor(f)%5===0;
    const c=major?G:line?B:K;img.data.set([c[0],c[1],c[2],255],(j*640+i)*4);
  }
  x.putImageData(img,0,0);
  x.fillStyle=GOLD;x.beginPath();x.arc(hp[0],hp[1],2.5,0,7);x.fill();
}
function drawStars(cv,code){ // a constellation per ticket
  const x=hi(cv),r=seed(code),B=dark();
  x.fillStyle=rgba(B,.4);for(let j=4;j<118;j+=8)for(let i=4;i<320;i+=8)x.fillRect(i,j,1,1);
  for(let k=0;k<60;k++){x.fillStyle=rgba('#F2F2F0',.15+r()*.5);x.fillRect(r()*320,r()*118,1,1)}
  const n=6+Math.floor(r()*4),S=[];for(let k=0;k<n;k++)S.push([120+r()*190,10+r()*98,1.2+r()*2.6]);
  S.sort((a,b)=>a[0]-b[0]);
  x.strokeStyle=rgba(B,.9);x.lineWidth=.8;x.beginPath();S.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));
  const br=Math.floor(r()*(n-2))+1;x.moveTo(S[br][0],S[br][1]);x.lineTo(S[br][0]+(r()-.5)*60,Math.min(110,Math.max(8,S[br][1]+(r()-.5)*60)));x.stroke();
  for(const[a,b,s]of S){x.fillStyle=rgba(GOLD,.25);x.beginPath();x.arc(a,b,s*2.6,0,7);x.fill();x.fillStyle=GOLD;x.beginPath();x.arc(a,b,s,0,7);x.fill()}
}
function drawTruchet(cv,code){ // tiles of arcs, one path per code
  const x=hi(cv),r=seed(code),B=dark(),s=14;x.lineWidth=2.2;x.lineCap='round';
  for(let j=0;j*s<118+s;j++)for(let i=0;i*s<320+s;i++){
    const X=i*s,Y=j*s,g=r()<.07,flip=r()<.5;x.strokeStyle=g?GOLD:rgba(B,.85);x.beginPath();
    if(flip){x.arc(X,Y,s/2,0,Math.PI/2);x.moveTo(X+s,Y+s/2);x.arc(X+s,Y+s,s/2,-Math.PI/2,Math.PI,true)}
    else{x.arc(X+s,Y,s/2,Math.PI/2,Math.PI);x.moveTo(X+s/2,Y+s);x.arc(X,Y+s,s/2,-Math.PI/2,0)}
    x.stroke();
  }
}
function drawRings(cv,code){ // dot-matrix ripples, like a drop in the abzu
  const x=hi(cv),r=seed(code),B=dark(),s=6;
  const C=[...Array(1+Math.floor(r()*2))].map(()=>[150+r()*160,r()*118,.18+r()*.2]);
  for(let j=s/2;j<118;j+=s)for(let i=s/2;i<320;i+=s){
    let v=0;for(const[a,b,f]of C)v+=Math.sin(Math.hypot(i-a,j-b)*f);v/=C.length;
    const d=Math.hypot(i-C[0][0],j-C[0][1]),rad=Math.max(.3,(v*.5+.5)*s*.42);
    x.fillStyle=v>.82&&d<120?GOLD:rgba(B,.25+.6*(v*.5+.5));x.beginPath();x.arc(i,j,rad,0,7);x.fill();
  }
}
const STYLES=[
  /* Bâb's own tickets (screens.ts): the default is the first */
  {id:'agua',name:'Agua',fn:drawAgua,live:true},
  {id:'marquesina',name:'Marquesina',fn:drawMarquesina,live:true},
  {id:'lamina',name:'Lámina',fn:drawLamina,live:true},
  {id:'ondas',name:'Ondas',fn:drawWave},
  {id:'guilloche',name:'Guilloché',fn:drawGuilloche},
  {id:'topo',name:'Relieve',fn:drawTopo},
  {id:'estrellas',name:'Constelación',fn:drawStars},
  {id:'truchet',name:'Laberinto',fn:drawTruchet},
  {id:'anillos',name:'Gota',fn:drawRings},
];
/* Noche Boricua · special edition: six Puerto Rico scenes (boricua.ts); each ticket gets one at random, fixed by its code */
STYLES.splice(4,0,{id:'boricua',name:'Noche Boricua',fn:(cv,code,t)=>{cv.classList.add('px');renderNB(cv,code,pickNB(code),t||0)},live:true});
/* exclusive identities: a client's own, given to a workspace only by Abzu Studio (core/identities.ts) */
for(const i of IDS){const draw=identityArt(i.id);STYLES.push({id:i.id,name:i.name,en:i.en,fn:(cv,code,t)=>draw(cv,code,t||0),live:true,own:true})}
/** `info` (Nº, event name, whether to draw the glass key) is read only by Bâb's own tickets. */
function drawBg(cv,code,st,t=0,info={serial:27,name:'Noche de jazz'}){(STYLES.find(s=>s.id===st)||STYLES[0]).fn(cv,code,t,info)}
/** Height over width of a background's art: Bâb's own tickets are taller screens. */
const artRatio=st=>ART_H[st]?ART_H[st]/360:118/320;
/** Backgrounds that move when the ticket has «Escena viva» on. */
const canMove=st=>!!STYLES.find(s=>s.id===st)?.live;
function hex(h){h=h.replace('#','');return[0,2,4].map(i=>parseInt(h.substr(i,2),16))}
function drawFlag(cv){const x=cv.getContext('2d');for(let j=0;j<10;j++)for(let i=0;i<15;i++){
  const tri=i<=8.6*(1-Math.abs(j-4.5)/5)+.2,st=tri&&((i===2||i===3)&&(j===4||j===5)||i===3&&(j===3||j===6)||i===1&&j===4||i===4&&j===4);
  x.fillStyle=st?'#FFFFFF':tri?'#0050F0':(Math.floor(j/2)%2?'#FFFFFF':'#E8322A');x.fillRect(i,j,1,1)}}
const swatch=code=>{const r=seed(code);return `hsl(${215+r()*30} 70% ${45+r()*15}%)`};
const EN_BG = { agua: 'Water', marquesina: 'Marquee', lamina: 'Print', ondas: 'Waves', boricua: 'Noche Boricua', guilloche: 'Guilloché', topo: 'Relief', estrellas: 'Constellation', truchet: 'Maze', anillos: 'Drop' };
export const BACKGROUNDS = STYLES.map(s => ({ id: s.id, name: s.name, en: EN_BG[s.id] ?? s.en ?? s.name, own: !!s.own }));
export { drawBg, canMove, artRatio, drawFlag, swatch };
