// @ts-nocheck — drawing code ported as-is from the approved mock «Noche Boricua» (nov 2026).
/* Noche Boricua · six scenes painted at 320×118 and dithered to 240×88 with each one's own palette.
   scene(x, r, t): x = logical 320×118 context, r = randomness fixed by the code, t = seconds (for the live version). */

const W = 320, H = 118, PI = Math.PI, TAU = PI * 2;
function seed(s){let h=1779033703^s.length;for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),3432918353);h=h<<13|h>>>19}return()=>{h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);return((h^=h>>>16)>>>0)/4294967296}}
const BAYER=[0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21].map(v=>(v+.5)/64);
function hex(h){h=h.replace('#','');return[0,2,4].map(i=>parseInt(h.substr(i,2),16))}
function rgba(h,a){const[r,g,b]=hex(h);return`rgba(${r},${g},${b},${a})`}
const lerp=(a,b,t)=>a+(b-a)*t;

/* ── helpers ── */
function sky(x,y0,y1,stops){const g=x.createLinearGradient(0,y0,0,y1);stops.forEach((c,i)=>g.addColorStop(Array.isArray(c)?c[0]:i/(stops.length-1),Array.isArray(c)?c[1]:c));x.fillStyle=g;x.fillRect(0,y0,W,y1-y0)}
function glow(x,X,Y,R,c,a=1){const g=x.createRadialGradient(X,Y,0,X,Y,R);g.addColorStop(0,rgba(c,a));g.addColorStop(1,rgba(c,0));x.fillStyle=g;x.fillRect(X-R,Y-R,2*R,2*R)}
function ell(x,X,Y,a,b,c,rot=0){x.fillStyle=c;x.beginPath();x.ellipse(X,Y,Math.max(.1,a),Math.max(.1,b),rot,0,TAU);x.fill()}
function poly(x,pts,c){x.fillStyle=c;x.beginPath();pts.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.closePath();x.fill()}
function rect(x,a,b,w,h,c){x.fillStyle=c;x.fillRect(a,b,w,h)}
function line(x,pts,c,w=1){x.strokeStyle=c;x.lineWidth=w;x.beginPath();pts.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.stroke()}
/** 1D smooth noise from the ticket's randomness */
function noise1(r,n=24){const v=Array.from({length:n+1},()=>r());return u=>{u=((u%n)+n)%n;const i=Math.floor(u),f=u-i,s=f*f*(3-2*f);return lerp(v[i],v[i+1],s)}}
function ridge(x,r,base,amp,scale,c,oct=3){const ns=Array.from({length:oct},()=>noise1(r));x.fillStyle=c;x.beginPath();x.moveTo(0,H);
  for(let X=0;X<=W;X+=2){let y=0,a=1,f=1,s=0;for(const n of ns){y+=n(X/scale*f)*a;s+=a;a*=.5;f*=2.1}x.lineTo(X,base-y/s*amp)}x.lineTo(W,H);x.fill()}
function cloud(x,r,X,Y,w,h,light,shade){for(let k=0;k<14;k++){const u=(r()-.5)*w,v=(r()-.3)*h*.6,R=h*(.35+r()*.45)*(1-Math.abs(u)/w);ell(x,X+u,Y+v+R*.25,R*1.25,R*.55,shade)}
  for(let k=0;k<16;k++){const u=(r()-.5)*w*.9,v=(r()-.6)*h*.6,R=h*(.3+r()*.4)*(1-Math.abs(u)/w);ell(x,X+u,Y+v,R*1.2,R*.7,light)}}
function palm(x,X,base,h,lean,t,o={}){ // palma real: tronco liso, capitel verde, pencas
  const trunk=o.trunk||'#D9D4C7',crown=o.crown||'#5E8F3A',leaf=o.leaf||'#2F6B2E',sw=Math.sin(t*1.3+X)*.6;
  const top=[X+lean,base-h];x.strokeStyle=trunk;x.lineCap='round';
  for(let k=0;k<1;k++){x.lineWidth=o.w||2.6;x.beginPath();x.moveTo(X,base);x.quadraticCurveTo(X+lean*.2,base-h*.5,top[0],top[1]);x.stroke()}
  x.strokeStyle=o.ring||'rgba(120,110,95,.5)';x.lineWidth=.5;for(let k=1;k<10;k++){const s=k/10,yy=base-h*s*.8,xx=X+lean*s*s*.8;x.beginPath();x.moveTo(xx-1.3,yy);x.lineTo(xx+1.3,yy);x.stroke()}
  ell(x,top[0],top[1]+3,1.8,5,crown);
  x.strokeStyle=leaf;x.lineWidth=o.lw||1.3;const n=o.n||9,L=o.L||h*.32;
  for(let k=0;k<n;k++){const a=-PI/2+(k/(n-1)-.5)*PI*1.7+sw*.06,ex=top[0]+Math.cos(a)*L,ey=top[1]-2+Math.sin(a)*L*.55+L*.35*Math.abs(Math.cos(a));
    x.beginPath();x.moveTo(top[0],top[1]-2);x.quadraticCurveTo(top[0]+Math.cos(a)*L*.55,top[1]-2+Math.sin(a)*L*.55-4,ex,ey+3);x.stroke();
    x.lineWidth=.6;for(let s=.3;s<1;s+=.12){const px=lerp(top[0],ex,s),py=lerp(top[1]-2,ey+3,s)-Math.sin(s*PI)*3;x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a+1.2)*3,py+2.6);x.moveTo(px,py);x.lineTo(px+Math.cos(a-1.2)*3,py+2.6);x.stroke()}x.lineWidth=o.lw||1.3}}
function stars(x,r,n,y1,t=0,c='255,244,226'){for(let k=0;k<n;k++){const X=r()*W,Y=r()*y1,b=r(),tw=.55+.45*Math.sin(t*(1.5+b*3)+k);x.fillStyle=`rgba(${c},${(.3+b*.7)*tw})`;const s=b>.93?2:1;x.fillRect(X,Y,s,s);if(b>.97){x.fillRect(X-1.5,Y+.5,4,.6);x.fillRect(X+.5,Y-1.5,.6,4)}}}
function flagPR(x,X,Y,w,t){const h=w*.66;for(let i=0;i<w;i++){const off=Math.sin(i*.35-t*6)*1.2*(i/w);for(let s=0;s<5;s++){x.fillStyle=s%2?'#FFFFFF':'#E3242B';x.fillRect(X+i,Y+off+s*h/5,1.05,h/5+.1)}
  const tri=(1-i/(w*.48));if(tri>0){x.fillStyle='#3A6FD8';x.fillRect(X+i,Y+off+h/2-h/2*tri,1.05,h*tri)}}
  const so=Math.sin(w*.12*.35-t*6)*.2;const sx=X+w*.15,sy=Y+h/2+so,R=h*.17;x.fillStyle='#FFFFFF';x.beginPath();for(let k=0;k<10;k++){const a=-PI/2+k*PI/5,rr=k%2?R*.42:R;x.lineTo(sx+rr*Math.cos(a),sy+rr*Math.sin(a))}x.fill()}
function coqui(x,cx,cy,s,c='#B9733A',t=0){x.save();x.translate(cx,cy);x.scale(s,s);
  const dk='#6A3A1C',sing=Math.max(0,Math.sin(t*2.2));
  // hind leg folded in a Z, with its toe pads
  ell(x,-3,1.4,3.6,1.9,dk,-.3);line(x,[[-5.5,2.4],[-8,3.8],[-3,4.6]],dk,1.1);for(const[a,b]of[[-2.6,4.7],[-1.6,4.4],[-3.4,5]])ell(x,a,b,.6,.6,'#E8B070');
  ell(x,0,0,5.6,3.3,c,-.18);ell(x,5,-1.8,3.3,2.5,c,-.1);poly(x,[[7.6,-2.6],[9.6,-1.4],[7.8,-.4]],c);
  ell(x,.6,-1.6,4,1.1,'#D69A5A',-.18);line(x,[[-4,-1],[3,-2.6],[5.4,-3.2]],dk,.7);
  ell(x,5.6,-3.6,1.7,1.6,'#E9B04A');rect(x,5,-3.8,1.4,.7,'#120A08');
  line(x,[[3.4,1.6],[4.8,3.6]],c,1);for(const[a,b]of[[5.4,3.9],[4.4,4.1]])ell(x,a,b,.55,.55,'#E8B070');
  if(sing>.2){ell(x,7.4,.6,1.2+sing*1.6,.9+sing*1.2,'#F4DDB0');x.strokeStyle=`rgba(255,250,232,${sing*.9})`;x.lineWidth=.6;for(let k=1;k<=2;k++){x.beginPath();x.arc(9,.2,2.4*k+sing,-.6,.6);x.stroke()}}
  x.restore()}

/* shared painting helpers for the forest and the stone */
function crown(x,r,X,Y,R,c){ // tree crown: shadow, body and light from the top right
  for(let k=0;k<7;k++){const a=r()*TAU,d=r()*R*.5;ell(x,X+Math.cos(a)*d,Y+Math.sin(a)*d*.6+R*.15,R*.55,R*.45,c[0])}
  for(let k=0;k<6;k++){const a=r()*TAU,d=r()*R*.45;ell(x,X+Math.cos(a)*d+R*.08,Y+Math.sin(a)*d*.5-R*.05,R*.42,R*.34,c[1])}
  for(let k=0;k<5;k++){const a=-PI/2+(r()-.2)*1.6,d=R*(.3+r()*.35);ell(x,X+Math.cos(a)*d+R*.12,Y+Math.sin(a)*d*.6-R*.1,R*.2,R*.15,c[2])}}
function boulder(x,r,X,Y,w,h,c=['#2E3A36','#4A5A54','#6E8078','#4E7A3C']){ell(x,X,Y,w,h,c[0]);ell(x,X+w*.12,Y-h*.2,w*.8,h*.7,c[1]);ell(x,X+w*.25,Y-h*.45,w*.4,h*.3,c[2]);
  if(c[3])for(let k=0;k<5;k++)ell(x,X+(r()-.5)*w*1.2,Y-h*.6-r()*h*.2,w*.18+r()*w*.15,h*.12,c[3])}
function leaf(x,X,Y,L,Wd,a,c,vein){x.save();x.translate(X,Y);x.rotate(a);x.fillStyle=c;x.beginPath();x.moveTo(0,0);x.quadraticCurveTo(L*.45,-Wd,L,0);x.quadraticCurveTo(L*.45,Wd,0,0);x.fill();if(vein){line(x,[[0,0],[L*.95,0]],vein,.6)}x.restore()}
function rays(x,X,Y,a0,n,len,c,al,t=0){x.save();x.globalCompositeOperation='lighter';for(let k=0;k<n;k++){const a=a0+k*.07,w=4+(k%3)*3,f=al*(.6+.4*Math.sin(t*.7+k*1.9));x.fillStyle=rgba(c,f);x.beginPath();x.moveTo(X+k*9,Y);x.lineTo(X+k*9+Math.cos(a)*len-w,Y+Math.sin(a)*len);x.lineTo(X+k*9+Math.cos(a)*len+w,Y+Math.sin(a)*len);x.closePath();x.fill()}x.restore()}

/* ── 1 · El Yunque: La Mina falls in the morning, giant ferns, heliconia and the coquí ── */
function yunque(x,r,t){
  sky(x,0,64,['#AFD3CF','#D3E6DA','#F3EFD4']);glow(x,262,-6,140,'#FFF4CC',.55);
  // the Luquillo range: peaks wrapped in cloud and the Yokahú tower on a hill
  const fr=noise1(r,16);x.fillStyle='#A3C3B6';x.beginPath();x.moveTo(0,64);
  for(let X=0;X<=W;X+=2){const p=Math.max(0,1-Math.abs(X-96)/70)*22+Math.max(0,1-Math.abs(X-206)/50)*16+fr(X/24)*8;x.lineTo(X,52-p)}x.lineTo(W,64);x.fill();
  for(let k=0;k<4;k++){const cx=((40+k*100+t*2.2)%440)-60;cloud(x,seed('yc'+k),cx,30+(k%2)*6,80,9,'rgba(252,252,246,.9)','rgba(214,230,224,.85)')}
  ridge(x,seed('y2'+r()),56,12,44,'#86AE98');
  const ty=40+r()*2;rect(x,276,ty,4,10,'#8E9C90');rect(x,275,ty-1,6,1.5,'#7A887C');poly(x,[[275,ty-1],[278,ty-5],[281,ty-1]],'#6E7C72');
  x.fillStyle='rgba(243,239,212,.55)';x.fillRect(0,50,W,6);
  // the canopy: crowns in rows, darker and sharper the closer they are
  sky(x,62,118,['#2C6040','#163A26','#0C2416']);
  const rows=[[54,7,['#6A9C80','#84B094','#A8CCAE']],[60,9,['#4A8262','#64A076','#90C48C']]];
  for(const[y0,R,c]of rows)for(let X=-12;X<W+12;X+=R*1.25+r()*R*.6)crown(x,r,X,y0+r()*4,R+r()*3,c);
  // the cliff behind the falls: wet rock, moss and hanging ferns
  const fx=170+r()*14;
  x.fillStyle='#26302C';x.beginPath();x.moveTo(fx-34,88);for(let k=0;k<=10;k++){const u=k/10;x.lineTo(fx-34+u*6+Math.sin(u*9)*3,88-u*50)}
  for(let k=0;k<=8;k++){const u=k/8;x.lineTo(fx-26+u*52,37-Math.sin(u*PI)*5+(r()-.5)*2)}for(let k=0;k<=10;k++){const u=k/10;x.lineTo(fx+28+u*8+Math.sin(u*7)*3,38+u*50)}x.fill();
  for(let k=0;k<22;k++){const yy=38+r()*46,xx=fx-32+r()*64;ell(x,xx,yy,3+r()*5,2+r()*2.5,r()<.45?'#3A4842':'#1C2420')}
  for(let k=0;k<26;k++){const xx=fx-34+r()*68,yy=36+r()*48;if(Math.abs(xx-fx)<10)continue;ell(x,xx,yy,2+r()*3,1.2+r()*1.6,r()<.5?'#3F7A3E':'#5E9A4A')}
  for(let k=0;k<8;k++){const xx=fx-30+r()*60;if(Math.abs(xx-fx)<11)continue;line(x,[[xx,36],[xx+(r()-.5)*3,44+r()*16]],'#4E8A40',.8)}
  for(let X=fx-50;X<fx+52;X+=6+r()*5){const dx=Math.abs(X-fx);if(dx<12)continue;crown(x,r,X,34+dx*.32+r()*8,5+r()*5,['#3E7656','#56906A','#86BA82'])}
  for(let k=0;k<10;k++){const vx=fx+(r()<.5?-1:1)*(10+r()*22);line(x,[[vx,38],[vx+(r()-.5)*2,46+r()*22]],'#3E7A44',.7)}
  for(let X=-12;X<W+12;X+=13+r()*7)crown(x,r,X,70+r()*5,11+r()*3,['#24563A','#3A764C','#64A060']);
  // the falls: white with streaks that drop, wider at the bottom
  x.fillStyle='#CDEDF0';x.beginPath();x.moveTo(fx-7,34);x.lineTo(fx+7,34);x.lineTo(fx+10,86);x.lineTo(fx-10,86);x.fill();
  for(let k=0;k<34;k++){const u=r(),ph=r()*60,y=34+((ph+t*46)%52),xx=fx-7-u*3+u*17+(y-34)*(u-.5)*.12;x.fillStyle=r()<.55?'#FFFFFF':'#8CC6CF';x.fillRect(xx,y,1,5+r()*7)}
  rect(x,fx-7,33,14,2,'#FFFFFF');
  // pool and foam
  ell(x,fx,90,40,6,'#3E98A4');ell(x,fx,89,28,3.6,'#7CC9CF');
  for(let k=0;k<26;k++){const a=r()*TAU,d=Math.sqrt(r())*18,bob=Math.abs(Math.sin(t*2.4+k));ell(x,fx+Math.cos(a)*d*1.6,88+Math.sin(a)*d*.25-bob*1.6,1.6+r()*2.4,1.2+bob*.6,'#FFFFFF')}
  for(let k=0;k<6;k++){const ph=(t*.25+k/6)%1;ell(x,fx+(k-2.5)*8+ph*6,84-ph*14,6+ph*10,2+ph*3,`rgba(255,255,255,${.45*(1-ph)})`)}
  // the river coming toward us between rocks
  x.fillStyle='#2F8592';x.beginPath();x.moveTo(fx-26,92);x.quadraticCurveTo(fx-10,104,fx-40,118);x.lineTo(fx+70,118);x.quadraticCurveTo(fx+30,104,fx+30,92);x.fill();
  for(let k=0;k<40;k++){const v=r(),y=93+v*25,xl=lerp(fx-26,fx-40,v),xr=lerp(fx+30,fx+70,v),xx=lerp(xl,xr,r()),ph=(t*1.2+r())%1;x.fillStyle=`rgba(220,246,248,${.35+.5*(1-ph)})`;x.fillRect(xx,y+ph*2,3+r()*6,.8)}
  boulder(x,r,fx-34,98,14,7);boulder(x,r,fx+40,101,16,8);boulder(x,r,fx+8,108,10,5);boulder(x,r,fx-18,112,12,5);boulder(x,r,fx+62,114,18,7);
  for(let X=-12;X<W+12;X+=16+r()*8){if(Math.abs(X-fx-10)<44)continue;crown(x,r,X,84+r()*6,13+r()*3,['#123420','#1E4A2C','#3E7A44'])}
  // dark undergrowth on the sides
  for(let k=0;k<40;k++){const side=r()<.5,xx=side?r()*120:250+r()*70,yy=80+r()*36;leaf(x,xx,yy,10+r()*12,3+r()*2,-PI/2+(r()-.5)*2.4,r()<.5?'#0F2E1A':'#1C4A28','#3E7A44')}
  // a giant fern on the left, framing it
  const hx=46+r()*10,hy=26;x.strokeStyle='#2E2418';x.lineWidth=3;x.beginPath();x.moveTo(hx-8,118);x.quadraticCurveTo(hx-3,74,hx,hy);x.stroke();
  for(let k=0;k<5;k++)rect(x,hx-4+(k*.6),hy+12+k*16,3,1.4,'#4A3A28');
  for(let k=0;k<13;k++){const a=-PI+.05+k*(PI-.1)/12,L=40+r()*12,sw=Math.sin(t*.8+k*.7)*.025;const ex=hx+Math.cos(a+sw)*L,ey=hy+Math.sin(a+sw)*L*.45+L*.5*Math.pow(Math.abs(Math.cos(a)),1.4);
    const back=k%2===0;x.strokeStyle=back?'#2A5A2C':'#3B7436';x.lineWidth=.9;x.beginPath();x.moveTo(hx,hy);x.quadraticCurveTo(hx+Math.cos(a)*L*.5,hy-7,ex,ey);x.stroke();
    for(let s=.12;s<.96;s+=.06){const q=1-(1-s)*(1-s);const px=lerp(hx,ex,s),py=lerp(hy,ey,q)-Math.sin(s*PI)*5,ln=6*(1-s*.7);x.strokeStyle=back?(s<.5?'#2E6630':'#3E7E38'):(s<.5?'#4A8A3C':'#76B04E');x.lineWidth=.8;
      x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a+1.35)*ln,py+Math.sin(a+1.35)*ln+1.8);x.moveTo(px,py);x.lineTo(px+Math.cos(a-1.35)*ln,py+Math.sin(a-1.35)*ln+1.8);x.stroke()}}
  ell(x,hx,hy,3.4,2.2,'#7A6A44');
  // a large heliconia (platanillo) on the right, with its wide leaf
  const ex=286+r()*10;leaf(x,ex-4,118,46,10,-1.95,'#1F4F2A','#5A9450');leaf(x,ex+6,118,40,9,-1.25,'#2A6232','#6AA858');
  x.strokeStyle='#2B5A2C';x.lineWidth=1.8;x.beginPath();x.moveTo(ex,118);x.quadraticCurveTo(ex+4,94,ex-2,70);x.stroke();
  for(let k=0;k<7;k++){const yy=74+k*5.6,s=k%2?1:-1,sz=7-k*.4,bx=ex-2+(118-yy)*.02;
    poly(x,[[bx,yy],[bx+s*sz*1.6,yy-sz*.5],[bx+s*sz*1.9,yy+sz*.15],[bx,yy+sz*.7]],'#D72A26');poly(x,[[bx+s*sz*1.6,yy-sz*.5],[bx+s*sz*1.9,yy+sz*.15],[bx+s*sz*1.3,yy-.2]],'#F2C230');rect(x,bx+s*sz*.5,yy+sz*.2,s*sz,.9,'#8A1A18')}
  // the coquí on a leaf, singing
  const cx=104+r()*12;leaf(x,cx-26,108,52,9,-.1,'#3C8A3E','#9AD27A');leaf(x,cx-20,110,40,6,.18,'#2A6A30','#78B266');coqui(x,cx,99,2,'#B9733A',t);
  // morning light between the trees and floating motes
  rays(x,190,-4,1.95,6,150,'#FFF0C0',.07,t);
  for(let k=0;k<22;k++){const X=(r()*W+t*4*(r()+.2))%W,Y=20+r()*70+Math.sin(t+k)*2;x.fillStyle=`rgba(255,250,220,${.4+.4*Math.sin(t*2+k)})`;x.fillRect(X,Y,1,1)}
}

/* ── 2 · Viejo San Juan: Calle Fortaleza under the umbrellas, the golden afternoon at the end ── */
function sanjuan(x,r,t){
  const vx=166+r()*8,vy=58;
  // at the end: the afternoon sky and the blue and white La Fortaleza
  sky(x,0,70,['#7EC3E6','#BFE2F0','#FFE6B0']);glow(x,vx,vy-2,46,'#FFF2C8',.9);
  rect(x,vx-15,vy-12,30,22,'#7FB6E0');rect(x,vx-15,vy-12,30,2,'#FFFFFF');for(let k=0;k<4;k++){rect(x,vx-12+k*7,vy-8,3,6,'#FFFFFF');rect(x,vx-11.4+k*7,vy-7.2,1.8,4.6,'#3A5A86')}
  rect(x,vx-15,vy+2,30,2,'#FFFFFF');rect(x,vx-4,vy+3,8,7,'#3A5A86');
  // walls in perspective: u = depth (0 near, 1 far), v = height
  const L=u=>lerp(-24,vx-15,u),Rr=u=>lerp(W+24,vx+15,u),T=u=>lerp(-30,vy-14,u),B=u=>lerp(H+6,vy+10,u);
  const P=(side,u,v)=>[side<0?L(u):Rr(u),lerp(B(u),T(u),v)];
  const quad=(side,u0,u1,v0,v1,c)=>poly(x,[P(side,u0,v0),P(side,u1,v0),P(side,u1,v1),P(side,u0,v1)],c);
  const COL=[['#F2C14E','#D9A23A'],['#EE7A8C','#D25C70'],['#4FC1C8','#35A2AA'],['#B49AE0','#9478C8'],['#F28A4A','#D86E30'],['#9ED27A','#7CB45A'],['#6FA0E8','#5080CC'],['#F6E3B3','#DCC690']];
  for(const side of[-1,1]){let u=0,k=Math.floor(r()*8);
    while(u<.98){const du=.11+r()*.07,u1=Math.min(1,u+du),[c,cs]=COL[k++%COL.length];
      quad(side,u,u1,0,1,c);quad(side,u,u1,0,.06,cs);
      quad(side,u,u1,.9,.94,'#FFF6E2');quad(side,u,u1,.94,.96,cs);
      const m=(u+u1)/2,dw=(u1-u)*.22;
      // ground floor: tall arched wooden door
      quad(side,m-dw*1.15,m+dw*1.15,0,.4,'#FFF6E2');quad(side,m-dw,m+dw,0,.37,'#6A3A24');quad(side,m-dw*.12,m+dw*.12,0,.37,'#4A2414');
      // upper floor: iron balcony and green shutters
      quad(side,m-dw*1.5,m+dw*1.5,.52,.545,'#2A3A2E');
      quad(side,m-dw*1.1,m+dw*1.1,.545,.8,'#FFF6E2');quad(side,m-dw,m+dw,.555,.79,'#2F7A5A');quad(side,m-dw*.08,m+dw*.08,.555,.79,'#1E5A40');
      for(let b=0;b<=8;b++){const ub=m-dw*1.45+b*dw*2.9/8;line(x,[P(side,ub,.545),P(side,ub,.63)],'#1E1A22',.5)}
      line(x,[P(side,m-dw*1.5,.63),P(side,m+dw*1.5,.63)],'#1E1A22',.7);
      if(r()<.5){for(let q=0;q<40;q++){const uu=m-dw*1.5+r()*dw*3,vv=.63-r()*.16-(r()<.3?.1:0);const[a,b]=P(side,uu,vv),sz=Math.max(.8,(B(uu)-T(uu))/80);x.fillStyle=r()<.7?'#E8338E':'#2E7A3A';x.fillRect(a,b,sz*1.4,sz*1.4)}}
      line(x,[P(side,u1,0),P(side,u1,1)],'rgba(60,30,30,.35)',.6);
      u=u1}}
  // the afternoon shadow on the left wall
  poly(x,[P(-1,0,0),P(-1,1,0),P(-1,1,.5),P(-1,0,.85)],'rgba(70,40,110,.22)');
  // blue cobblestones in perspective, shining at the end
  poly(x,[[L(0),B(0)],[Rr(0),B(0)],[Rr(1),B(1)],[L(1),B(1)]],'#36628E');
  for(let j=0;j<22;j++){const u=1-Math.pow(j/22,1.5),u2=1-Math.pow((j+.62)/22,1.5),yA=B(u),yB=B(u2),n=10+j;
    for(let i=0;i<n;i++){const s0=(i+(j%2)*.5)/n,s1=s0+.8/n;if(s1>1)continue;
      poly(x,[[lerp(L(u),Rr(u),s0),yA],[lerp(L(u),Rr(u),s1),yA],[lerp(L(u2),Rr(u2),s1),yB],[lerp(L(u2),Rr(u2),s0),yB]],(i*7+j*3)%9===0?'#5E94C2':(i+j)%2?'#4C82B2':'#4678A8')}}
  x.save();x.globalCompositeOperation='lighter';const sh=x.createLinearGradient(0,B(1),0,B(.5));sh.addColorStop(0,'rgba(255,220,150,.45)');sh.addColorStop(1,'rgba(255,220,150,0)');x.fillStyle=sh;poly(x,[[vx-30,B(.5)],[vx+30,B(.5)],[vx+15,B(1)],[vx-15,B(1)]],sh);x.restore();
  // people strolling up and down the street, each in colourful clothes
  const CL=['#E8322A','#F6D55C','#2FD0C0','#ED6A9E','#FFFFFF','#3FA7D6','#FF8A2B','#7BC67E'];
  const folk=[];for(let k=0;k<11;k++){const dir=r()<.5?1:-1,sp=.018+r()*.02,u0=r(),lane=.18+r()*.64,c=CL[k%CL.length],skin=['#6A3E26','#A8704A','#D8A27A','#4A2A1A'][k%4],hair=['#1A1214','#3A2418','#C8A060'][k%3];
    folk.push({u:((u0+dir*sp*t)%1+1)%1*.86+.04,lane,c,skin,hair,ph:r()*6,kid:r()<.18,bag:r()<.3?CL[(k+3)%CL.length]:null})}
  folk.sort((a,b)=>b.u-a.u);
  const walker=f=>{const X=lerp(L(f.u),Rr(f.u),f.lane),Y=B(f.u),h=(B(f.u)-T(f.u))*(f.kid?.17:.27),st=Math.sin(t*7+f.ph);
    ell(x,X,Y,h*.22,h*.05,'rgba(30,20,40,.3)');
    line(x,[[X-h*.04,Y-h*.42],[X-h*.04+st*h*.09,Y]],'#2A2440',Math.max(.5,h*.08));line(x,[[X+h*.04,Y-h*.42],[X+h*.04-st*h*.09,Y]],'#2A2440',Math.max(.5,h*.08));
    poly(x,[[X-h*.13,Y-h*.82],[X+h*.13,Y-h*.82],[X+h*.15,Y-h*.4],[X-h*.15,Y-h*.4]],f.c);
    line(x,[[X-h*.13,Y-h*.78],[X-h*.16-st*h*.06,Y-h*.5]],f.skin,Math.max(.4,h*.06));line(x,[[X+h*.13,Y-h*.78],[X+h*.16+st*h*.06,Y-h*.5]],f.skin,Math.max(.4,h*.06));
    if(f.bag)rect(x,X+h*.14,Y-h*.6,h*.14,h*.16,f.bag);
    ell(x,X,Y-h*.93,h*.1,h*.11,f.skin);ell(x,X,Y-h*.98,h*.11,h*.07,f.hair)};
  folk.forEach(walker);
  // pigeons pecking at the cobblestones; now and then they take off
  for(let k=0;k<9;k++){const u=.05+r()*.5,X=lerp(L(u),Rr(u),.25+r()*.5),Y=B(u),s2=(B(u)-T(u))/120,peck=Math.max(0,Math.sin(t*3+k*1.3))*s2*1.2;
    ell(x,X,Y-1.6*s2,2.4*s2,1.5*s2,'#8A8EA0');ell(x,X+2*s2,Y-2.8*s2+peck,1*s2,1*s2,'#6A6E84');rect(x,X-.4*s2,Y-1.4*s2,1.6*s2,.5*s2,'#5A9A8A')}
  for(let k=0;k<3;k++){const p=(t*.12+k/3)%1,X=lerp(40+k*90,200+k*40,p),Y=lerp(100,10,p),f2=Math.sin(t*10+k)*1.6;line(x,[[X-3,Y-f2],[X,Y],[X+3,Y-f2]],'#4A4A5A',.8)}
  // flags on the balconies
  for(const[side,u]of[[-1,.12],[1,.3],[-1,.46]]){const[a,b]=P(side,u,.63),s2=(B(u)-T(u))/120;line(x,[[a,b],[a,b+12*s2]],'#1E1A22',Math.max(.4,s2*.6));
    const fw=10*s2,fh=7*s2;for(let q=0;q<5;q++)rect(x,a+(side<0?0:-fw),b+q*fh/5,fw,fh/5+.1,q%2?'#FFFFFF':'#E3242B');poly(x,[[a+(side<0?0:-fw),b],[a+(side<0?fw*.45:-fw*.55),b+fh/2],[a+(side<0?0:-fw),b+fh]],'#3A6FD8')}
  // a cat on the doorstep
  const gx=L(.08)+20,gy=B(.08)-2,tail=Math.sin(t*2)*2;ell(x,gx,gy-3,4,3,'#1A1418');ell(x,gx+3,gy-7,2.2,2,'#1A1418');poly(x,[[gx+1.6,gy-8.4],[gx+2,gy-10.4],[gx+2.8,gy-8.6]],'#1A1418');poly(x,[[gx+3.6,gy-8.6],[gx+4.4,gy-10.4],[gx+4.6,gy-8.2]],'#1A1418');line(x,[[gx-4,gy-2],[gx-7,gy-6],[gx-6+tail,gy-9]],'#1A1418',1);rect(x,gx+2.6,gy-7.6,.8,.6,'#F2C230');
  // the umbrellas, rows fading into the distance, and their coloured shadow on the ground
  const UC=['#E8322A','#FF8A2B','#F6D55C','#7BC67E','#3FA7D6','#B28DDB','#ED6A9E','#2FD0C0'];
  for(let row=9;row>=0;row--){const u=Math.pow(row/10,.85)*.95,yT=lerp(B(u),T(u),.82),xl=L(u),xr=Rr(u),n=4,sz=(xr-xl)/n*.5;
    for(let i=0;i<n;i++){const cx=lerp(xl,xr,(i+.5)/n)+Math.sin(t*1.3+row*.7+i)*sz*.05,cy=yT+Math.sin(t*1.1+i*1.7+row)*sz*.05,c=UC[(i*3+row*5)%UC.length];
      const sy=lerp(B(u),T(u),0)-1;x.fillStyle=rgba(c,.1);x.beginPath();x.ellipse(cx,sy-sz*.06,sz*.8,sz*.12,0,0,TAU);x.fill();
      x.fillStyle=c;x.beginPath();x.moveTo(cx-sz,cy+sz*.2);x.quadraticCurveTo(cx,cy-sz*.7,cx+sz,cy+sz*.2);for(let s2=0;s2<6;s2++){const a=cx+sz-(s2+1)*sz/3;x.quadraticCurveTo(a+sz/6,cy+sz*.34,a,cy+sz*.2)}x.fill();
      x.strokeStyle='rgba(30,10,20,.4)';x.lineWidth=Math.max(.35,sz*.035);for(let s2=-2;s2<=2;s2++){x.beginPath();x.moveTo(cx,cy-sz*.27);x.lineTo(cx+s2*sz*.38,cy+sz*.24);x.stroke()}
      ell(x,cx+sz*.3,cy-sz*.1,sz*.3,sz*.09,'rgba(255,255,255,.4)',.25);line(x,[[cx,cy-sz*.3],[cx,cy-sz*.6]],'rgba(30,10,20,.5)',Math.max(.3,sz*.03))}
    line(x,[[xl,yT-sz*.62],[xr,yT-sz*.62]],'rgba(30,10,20,.35)',Math.max(.3,sz*.02))}
  // iron street lamps, lit
  for(const side of[-1,1])for(const u of[.22,.55]){const[a,b]=P(side,u,.7),s2=(B(u)-T(u))/130,lx=a+(side<0?1:-1)*7*s2;line(x,[[a,b],[lx,b]],'#1E1A22',Math.max(.5,s2*1.6));
    rect(x,lx-2.6*s2,b,5.2*s2,8*s2,'#1E1A22');rect(x,lx-1.8*s2,b+1.4*s2,3.6*s2,5.4*s2,'#FFE6A0');glow(x,lx,b+4*s2,11*s2,'#FFD27A',.45)}
  // soft vignette at the edges
  const vg=x.createRadialGradient(vx,vy,40,vx,vy,240);vg.addColorStop(0,'rgba(40,20,60,0)');vg.addColorStop(1,'rgba(40,20,60,.35)');x.fillStyle=vg;x.fillRect(0,0,W,H);
}

/* ── 3 · Parque de Bombas, Ponce: red and black stripes, the Fountain of the Lions and the piragüero ── */
function bombas(x,r,t){
  sky(x,0,92,['#1C5FB8','#3C8EDC','#8CC8F0','#CFE8F4']);
  for(let k=0;k<4;k++)cloud(x,seed('pb'+k+r()),((k*96+20+t*2.5)%430)-55,10+(k%2)*10,64+r()*30,12,'#FFFFFF','#C8DDF0');
  // the Guadalupe Cathedral behind: two square towers with silver domes and crosses
  const kx=168,cat='#C9D6E2',catS='#9AAABB',catD='#7A8A9C';
  rect(x,kx-56,34,112,40,cat);poly(x,[[kx-30,34],[kx,18],[kx+30,34]],cat);poly(x,[[kx-24,33],[kx,21],[kx+24,33]],catS);rect(x,kx-1,10,2,9,'#E8ECF2');rect(x,kx-4,13,8,2,'#E8ECF2');
  for(const s2 of[-1,1]){const tx=kx+s2*44;rect(x,tx-9,12,18,62,cat);rect(x,tx+(s2>0?4:-9),12,5,62,catS);for(let k=0;k<3;k++){rect(x,tx-10,20+k*14,20,1.6,'#E8ECF2');rect(x,tx-3,24+k*14,6,8,catD)}
    x.fillStyle='#D8DEE6';x.beginPath();x.ellipse(tx,12,9,9,0,PI,TAU);x.fill();x.fillStyle='#F4F6FA';x.beginPath();x.ellipse(tx-3,10,3,6,0,PI,TAU);x.fill();rect(x,tx-.6,-2,1.2,6,'#E8ECF2');rect(x,tx-2.4,0,4.8,1.2,'#E8ECF2')}
  // colonial buildings around the square
  const CB=[['#F2C14E','#D9A23A'],['#EE9AA8','#D27884'],['#9ED2C8','#78B4A8'],['#F6E3B3','#DCC690']];
  for(const[a,w,h,k]of[[-6,46,40,0],[38,34,34,1],[262,36,36,2],[296,40,42,3]]){const[c,cs]=CB[k];rect(x,a,92-h,w,h,c);rect(x,a,92-h,w,3,'#FFF6E2');rect(x,a,89-h+4,w,1,cs);
    for(let i=0;i<Math.floor(w/9);i++){rect(x,a+3+i*9,92-h+8,5,9,'#3A4A6A');rect(x,a+3+i*9,92-h+22,5,10,'#5A3A2A');rect(x,a+2+i*9,92-h+17,7,1,'#2A3A2E')}}
  // trimmed Indian laurels and the tiled square
  for(const[a,R]of[[30,16],[70,13],[262,14],[300,17]])crown(x,r,a,72,R,['#1E5A32','#2E7A42','#5AA05A']);
  for(const a of[30,70,262,300])rect(x,a-1.4,80,2.8,14,'#5A4A3A');
  sky(x,90,118,['#D9C8C0','#C8B2A8']);
  for(let j=0;j<6;j++){const y=91+j*j*.85;for(let i=-12;i<=12;i++){const xa=160+i*(10+j*3.6);x.fillStyle=(i+j)%2?'#B8828A':'#E8DCD0';poly(x,[[xa,y],[xa+(5+j*1.8),y+1+j*.9],[xa,y+2+j*1.8],[xa-(5+j*1.8),y+1+j*.9]],x.fillStyle)}}
  // 19th-century street lamps and marble benches
  for(const a of[104,232]){rect(x,a-.6,70,1.2,26,'#1E2228');ell(x,a,70,2.4,3,'#1E2228');ell(x,a,70,1.4,2,'#FFE6A0');rect(x,a-2,95,4,1.4,'#1E2228')}
  for(const a of[88,248]){rect(x,a-8,98,16,2,'#F0ECE6');rect(x,a-7,100,1.4,3,'#C8C2BA');rect(x,a+5.6,100,1.4,3,'#C8C2BA')}
  // the building
  const cx=166+r()*6,w=150,bx=cx-w/2,RED='#D8262D',RD2='#A81A22',BLK='#141012',GRN='#2F7A4A',YEL='#F2C230',CRM='#F6EEDA';
  const stripes=(a,b,ww,hh)=>{for(let i=0;i<ww;i+=4){const red=Math.floor(i/4)%2===0;x.fillStyle=red?RED:BLK;x.fillRect(a+i,b,Math.min(4,ww-i),hh);if(red){x.fillStyle=RD2;x.fillRect(a+i+3,b,Math.min(1,ww-i-3),hh)}}};
  x.fillStyle='rgba(60,40,30,.25)';x.beginPath();x.moveTo(bx-4,96);x.lineTo(bx+w+4,96);x.lineTo(bx+w+40,104);x.lineTo(bx+26,104);x.fill();
  // the upper floor's roof
  poly(x,[[bx-8,50],[bx+w+8,50],[bx+w-4,40],[bx+4,40]],'#4E5E58');for(let i=bx;i<bx+w;i+=3)line(x,[[i,41],[i-2,50]],'#3E4C47',.5);
  stripes(bx,50,w,22);rect(x,bx-5,71,w+10,3,CRM);rect(x,bx-5,74,w+10,1.5,GRN);rect(x,bx-5,75.5,w+10,1,YEL);
  stripes(bx,76.5,w,19);rect(x,bx-3,94,w+6,2.5,'#3A2E2A');
  // central pavilion with its pediment and lookout
  const pw=46,px=cx-pw/2;stripes(px,30,pw,20);
  poly(x,[[px-7,31],[cx,13],[px+pw+7,31]],BLK);poly(x,[[px-3,30],[cx,16],[px+pw+3,30]],RED);
  for(let k=0;k<5;k++)line(x,[[px+2+k*3.5,30-k*3],[px+pw-2-k*3.5,30-k*3]],'rgba(120,10,20,.35)',.5);
  ell(x,cx,24,3.4,3.4,CRM);ell(x,cx,24,2.4,2.4,GRN);rect(x,px-7,30,pw+14,2.4,YEL);
  stripes(cx-7,4,14,9);poly(x,[[cx-9.5,5],[cx,-1],[cx+9.5,5]],'#4E5E58');rect(x,cx-7,12,14,1.4,YEL);rect(x,cx-3,7,2,4,'#2A3F5A');rect(x,cx+1,7,2,4,'#2A3F5A');
  // arched windows with cream frames
  const arch=(a,b,ww,hh,fill,lit)=>{x.fillStyle=CRM;x.beginPath();x.moveTo(a-1.2,b+hh);x.lineTo(a-1.2,b+ww/2);x.arc(a+ww/2,b+ww/2,ww/2+1.2,PI,0);x.lineTo(a+ww+1.2,b+hh);x.fill();
    x.fillStyle=fill;x.beginPath();x.moveTo(a,b+hh);x.lineTo(a,b+ww/2);x.arc(a+ww/2,b+ww/2,ww/2,PI,0);x.lineTo(a+ww,b+hh);x.fill();if(lit){rect(x,a+1,b+ww/2,ww-2,1,'rgba(160,210,240,.6)')}rect(x,a+ww/2-.4,b+2,.8,hh-2,CRM)};
  const n=10,step=(w-8)/n;
  for(let i=0;i<n;i++){const ax=bx+4+i*step+step/2-4.5;if(Math.abs(ax+4.5-cx)<10)continue;arch(ax,54,9,15,'#22385A',1)}
  for(let i=0;i<n;i++){const ax=bx+4+i*step+step/2-4.5;arch(ax,79,9,15,'#22385A',0)}
  arch(cx-8,34,16,14,'#22385A',1);arch(cx-7,54,14,16,'#22385A',1);
  for(let i=bx-4;i<bx+w+4;i+=2)rect(x,i,66.5,.7,4.5,CRM);rect(x,bx-5,66,w+10,1,CRM);
  // the big door open and the old fire truck
  x.fillStyle='#1A0E0C';x.beginPath();x.moveTo(cx-13,95);x.lineTo(cx-13,84);x.arc(cx,84,13,PI,0);x.lineTo(cx+13,95);x.fill();
  const tx=cx-12;rect(x,tx,85,22,7,'#C8201F');rect(x,tx+15,80,8,8,'#C8201F');rect(x,tx+16,81.5,5,3,'#BFE3F5');rect(x,tx+1,83,13,2,'#E9C060');line(x,[[tx+2,84],[tx+13,80]],'#E9C060',.8);
  for(const wx of[tx+5,tx+18]){ell(x,wx,93,3.4,3.4,'#141012');ell(x,wx,93,1.4,1.4,'#E9C060')}
  // the Fountain of the Lions: octagonal basin, lions at the corners and jets
  const fx=42+r()*6,fy=106;const oct=(R,ry,c)=>{x.fillStyle=c;x.beginPath();for(let k=0;k<8;k++){const a=k/8*TAU+PI/8;x.lineTo(fx+Math.cos(a)*R,fy+Math.sin(a)*ry)}x.fill()};
  oct(42,10,'#8A8F98');oct(40,8.6,'#C8CCD2');oct(36,7,'#3E8EC0');oct(30,5,'#7CC0E2');
  for(let k=0;k<4;k++){const a=k/4*TAU+PI/8+PI/4,lx=fx+Math.cos(a)*40,ly=fy+Math.sin(a)*9.4;if(ly>fy+2)continue;rect(x,lx-4,ly-4,8,4,'#B8BCC4');ell(x,lx,ly-6,4.4,2.6,'#C8A64A');ell(x,lx+(Math.cos(a)>0?2.6:-2.6),ly-8.6,2.6,2.6,'#C8A64A');ell(x,lx+(Math.cos(a)>0?3:-3),ly-9,2.8,2.4,'#A88A30')}
  rect(x,fx-4,84,8,22,'#98A4AA');ell(x,fx,84,16,3.4,'#98A4AA');ell(x,fx,83.2,13.6,2.2,'#5AA6D2');rect(x,fx-2,68,4,15,'#98A4AA');ell(x,fx,68,8,2,'#98A4AA');ell(x,fx,67.4,6.4,1.3,'#5AA6D2');rect(x,fx-1,60,2,7,'#98A4AA');ell(x,fx,59.4,2,2,'#C8A64A');
  for(const k of[1,2]){const a=k/4*TAU+PI/8+PI/4,lx=fx+Math.cos(a)*40,ly=fy+Math.sin(a)*9.4;rect(x,lx-4,ly-4,8,4,'#B8BCC4');ell(x,lx,ly-6,4.4,2.6,'#C8A64A');ell(x,lx+(Math.cos(a)>0?2.6:-2.6),ly-8.6,2.6,2.6,'#C8A64A');ell(x,lx+(Math.cos(a)>0?3:-3),ly-9,2.8,2.4,'#A88A30')}
  for(let k=0;k<44;k++){const a=k/44*TAU,ph=(t*1.1+k*.37)%1,tier=k%2,R=(tier?6:13)+ph*(tier?8:16);const X=fx+Math.cos(a)*R,Y=(tier?62:68)-Math.sin(ph*PI)*(tier?6:5)+ph*(tier?6:16);x.fillStyle=`rgba(236,248,255,${.95-ph*.55})`;x.fillRect(X,Y,1.1,1.6)}
  glow(x,fx,66,12,'#FFFFFF',.45);
  // palmas reales
  palm(x,316,100,84,-5,t,{n:11});
  // the piragüero: cart, umbrella and the coloured syrups
  const vx=246+r()*6,vy=104;ell(x,vx+4,vy+1,16,2.2,'rgba(60,40,30,.3)');rect(x,vx-8,vy-12,22,10,'#F6EEDA');rect(x,vx-8,vy-12,22,2,'#2FB5A8');
  ['#E8322A','#F2C230','#2FB5A8','#ED6A9E','#7BC67E','#FF8A2B'].forEach((c,k)=>{rect(x,vx-6+k*3.2,vy-17,2,5,c);rect(x,vx-5.6+k*3.2,vy-18.6,1.2,1.8,c)});
  ell(x,vx-5,vy-1,2.6,2.6,'#141012');ell(x,vx+11,vy-1,2.6,2.6,'#141012');line(x,[[vx+3,vy-12],[vx+3,vy-30]],'#3A2E2A',.8);
  x.fillStyle='#F2C230';x.beginPath();x.moveTo(vx-10,vy-29);x.quadraticCurveTo(vx+3,vy-40,vx+16,vy-29);x.fill();for(let k=0;k<4;k++){x.fillStyle=k%2?'#E8322A':'#F2C230';x.beginPath();x.moveTo(vx+3,vy-36);x.lineTo(vx-10+k*6.5,vy-29);x.lineTo(vx-10+(k+1)*6.5,vy-29);x.fill()}
  rect(x,vx+16,vy-15,3,13,'#2A3E6A');ell(x,vx+17.5,vy-17.6,2,2.2,'#6A3E26');rect(x,vx+16,vy-17,3,1.2,'#F6EEDA');
  // the afternoon light, warm from the left
  x.save();x.globalCompositeOperation='lighter';const lg=x.createLinearGradient(0,0,W,0);lg.addColorStop(0,'rgba(255,200,120,.12)');lg.addColorStop(1,'rgba(255,200,120,0)');x.fillStyle=lg;x.fillRect(0,0,W,H);x.restore();
}

/* ── 4 · La Parguera: the bay that lights up as you paddle, under the Milky Way ── */
function parguera(x,r,t){
  sky(x,0,68,['#04051A','#0B1040','#1E1C62','#3A2C7A']);
  // the Milky Way in an arc
  x.save();x.translate(176,30);x.rotate(-.3);const g=x.createLinearGradient(0,-18,0,18);g.addColorStop(0,'rgba(170,150,230,0)');g.addColorStop(.5,'rgba(214,196,255,.42)');g.addColorStop(1,'rgba(170,150,230,0)');x.fillStyle=g;x.fillRect(-210,-18,420,36);
  glow(x,30,0,40,'#F2C8A8',.25);for(let k=0;k<30;k++)ell(x,-190+r()*380,(r()-.5)*9,6+r()*14,1.2+r()*2.4,'rgba(8,8,36,.5)');x.restore();
  const sr=seed('pst'+r());for(let k=0;k<520;k++){const X=sr()*W,Y=30+(176-X)*.31+(sr()+sr()+sr()-1.5)*15;if(Y>66)continue;const b=sr();x.fillStyle=`rgba(255,244,255,${(.25+b*.75)*(.6+.4*Math.sin(t*2+k))})`;x.fillRect(X,Y,1,1)}
  stars(x,r,110,66,t);
  // the shore: mangrove cays and the stilt houses with their lights
  ridge(x,seed('pr'+r()),67,4,30,'#080A22');
  for(const[a,b]of[[34,40],[110,26]]){for(let k=0;k<16;k++)ell(x,a-b*.5+r()*b,65-r()*4,3+r()*4,2.6,r()<.5?'#071A18':'#0A2420')}
  let hx=170+r()*8;const HC=['#E87A5A','#5AC0C8','#F2C14E','#ED6A9E'];
  for(let k=0;k<4;k++){const w=15+r()*7,h=9+r()*4,y=65,C=HC[k];
    for(let p=0;p<4;p++)rect(x,hx+1+p*(w-2)/3,y,1,4,'#141020');
    rect(x,hx,y-h,w,h,C);rect(x,hx,y-h,w,h,'rgba(10,10,40,.45)');poly(x,[[hx-2,y-h],[hx+w/2,y-h-5],[hx+w+2,y-h]],'#2A1A30');rect(x,hx-1.5,y-1,w+3,1.5,'#2A2030');
    for(const wx of[hx+3,hx+w-7]){rect(x,wx,y-h+3,4,4,'#FFD66A');glow(x,wx+2,y-h+5,8,'#FFC860',.5)}
    hx+=w+5}
  // the water: dark, with the sky reflected
  sky(x,66,118,['#0C0E34','#070820','#04051A']);
  for(let k=0;k<90;k++){const X=r()*W,Y=68+Math.pow(r(),1.3)*48;x.fillStyle=`rgba(200,190,255,${.08+r()*.18})`;x.fillRect(X,Y,1+r()*5,.6)}
  hx=170;for(let k=0;k<8;k++){const X=hx+8+k*11+r()*4;for(let j2=0;j2<10;j2++){x.fillStyle=`rgba(255,200,110,${.42-j2*.04})`;x.fillRect(X+Math.sin(t*2.3+j2+k)*1.4,68+j2*3.4,3,1)}}
  // the bay lights up: swirls, wake and sparks
  x.save();x.globalCompositeOperation='lighter';
  const kx=136+r()*16+Math.sin(t*.35)*2,ky=88;
  for(let j2=0;j2<60;j2++){const s2=j2/60,X=kx-30-s2*150,sp=4+s2*20;for(const sd of[-1,1])glow(x,X,ky+5+sd*sp*.3+s2*4,3+s2*5,'#2FF3E0',(1-s2)*.35*(.7+.3*Math.sin(t*4+j2*.7)))}
  for(let k=0;k<220;k++){const s2=Math.pow(r(),.7),X=kx-26-s2*170,Y=ky+5+s2*5+(r()-.5)*(4+s2*26),tw=.5+.5*Math.sin(t*6+k*1.7);x.fillStyle=`rgba(${tw>.85?'255,255,255':'124,255,242'},${(1-s2*.8)*tw})`;x.fillRect(X,Y,1,1)}
  // the paddle: each stroke, a swirl of light
  const ph=(t*.8)%1,side=Math.floor(t*.8)%2?1:-1,px2=kx+side*12,py=ky+9;
  for(let k=0;k<3;k++){const R=4+k*5+ph*6;x.strokeStyle=`rgba(124,255,242,${(1-ph)*(.9-k*.25)})`;x.lineWidth=1.4;x.beginPath();x.ellipse(px2,py+k,R*1.6,R*.45,0,0,TAU);x.stroke()}
  glow(x,px2,py,14,'#7CFFF2',.8*(1-ph*.6));glow(x,px2,py,4,'#FFFFFF',.9*(1-ph));
  for(let k=0;k<14;k++){const a=r()*PI,d=r()*10*ph;x.fillStyle=`rgba(200,255,250,${1-ph})`;x.fillRect(px2+Math.cos(a)*d*1.6,py-Math.sin(a)*d*1.4-ph*4,1,1)}
  // fish passing by, leaving their streak
  for(let k=0;k<9;k++){const p2=(t*.18+r())%1,X=(r()*W+p2*90)%W,Y=96+r()*20,L=10+r()*12;const gr=x.createLinearGradient(X-L,Y,X,Y);gr.addColorStop(0,'rgba(47,243,224,0)');gr.addColorStop(1,'rgba(160,255,248,.9)');x.strokeStyle=gr;x.lineWidth=1.2;x.beginPath();x.moveTo(X-L,Y);x.quadraticCurveTo(X-L/2,Y-1.6,X,Y);x.stroke()}
  for(let k=0;k<200;k++){const X=r()*W,Y=70+Math.pow(r(),.6)*46,tw=Math.max(0,Math.sin(t*3+k*2.3));x.fillStyle=`rgba(47,243,224,${tw*.75})`;x.fillRect(X,Y,1,1)}
  x.restore();
  // the kayak and the paddler: a silhouette rimmed with the water's light
  const fig=(c,dy)=>{x.save();x.translate(kx,ky+dy);x.scale(1.8,1.8);
    x.fillStyle=c;x.beginPath();x.moveTo(-26,1);x.quadraticCurveTo(0,7,28,0);x.quadraticCurveTo(0,-1,-26,1);x.fill();
    x.beginPath();x.moveTo(-4,0);x.lineTo(-3.4,-9);x.quadraticCurveTo(0,-12,3,-9);x.lineTo(4,0);x.fill();ell(x,0,-12.6,2.4,2.6,c);
    const sw=side*7;x.lineWidth=1.1;x.strokeStyle=c;x.beginPath();x.moveTo(-sw-1,-14);x.lineTo(sw*1.1+1,5);x.stroke();
    x.beginPath();x.moveTo(-2.6,-8);x.lineTo(-sw*.4,-10.5);x.moveTo(2.6,-8);x.lineTo(sw*.35,-5);x.stroke();ell(x,sw*1.1+1,5.2,1.6,2.8,c,-side*.5);ell(x,-sw-1,-14.4,1.2,2.2,c,-side*.5);x.restore()};
  fig('#3EE8D8',1.8);fig('#0A0A1E',0);
  x.save();x.translate(kx,ky);x.scale(1.8,1.8);x.fillStyle='#F07A40';x.beginPath();x.moveTo(-22,1.6);x.quadraticCurveTo(0,5.6,24,.6);x.quadraticCurveTo(0,2.6,-22,1.6);x.fill();x.restore();
  // mangrove in the foreground with roots touching the water
  for(const sd of[0,1]){const x0=sd?W-34:0,x1=sd?W:30;for(let k=0;k<22;k++)ell(x,x0+r()*(x1-x0),sd?20+r()*30:26+r()*32,6+r()*8,4+r()*4,r()<.5?'#06181A':'#020C0C');
    x.strokeStyle='#030E0E';x.lineWidth=1.3;for(let k=0;k<8;k++){const rx=x0+3+r()*(x1-x0-6),ex2=rx+(r()-.5)*22;x.beginPath();x.moveTo(rx,52);x.quadraticCurveTo(rx+(r()-.5)*18,70,ex2,84);x.stroke();
      x.save();x.globalCompositeOperation='lighter';glow(x,ex2,84,5,'#2FF3E0',.35*(.5+.5*Math.sin(t*3+k)));x.restore()}}
}

/* ── 5 · El bohío: the mountains at golden hour, the smoke of the hearth and the Taíno sun on the stone ── */
function bohio(x,r,t){
  sky(x,0,70,['#C8506A','#F07A4A','#FFB054','#FFE3A0']);
  const sx=226+r()*24,sy=58;glow(x,sx,sy,90,'#FFE6A0',.55);glow(x,sx,sy,26,'#FFF6D8',.9);ell(x,sx,sy,9,9,'#FFF8E0');
  rays(x,sx-40,sy-60,1.3,7,90,'#FFE0A0',.06,t);
  for(let k=0;k<4;k++)ell(x,((k*90+r()*40+t*1.2)%420)-50,14+r()*26,34+r()*30,1.8+r()*1.5,'rgba(255,190,150,.55)');
  // the mountains in layers, with mist in the valleys
  const C=['#C88A96','#A87488','#7A6A7A','#4E6A52'];
  for(let k=0;k<4;k++){ridge(x,seed('bh'+k+r()),60+k*8,24-k*3,64-k*8,C[k],4);x.fillStyle=`rgba(255,214,160,${.3-k*.06})`;x.fillRect(0,56+k*8,W,5)}
  // the plain, in the low afternoon light
  ridge(x,seed('bhv'+r()),98,8,90,'#3E6630');sky(x,98,118,['#3E6630','#24401C']);
  for(let k=0;k<200;k++){const X=r()*W,Y=94+r()*24;x.fillStyle=r()<.5?(X>sx-60?'#8AAE46':'#5E8A38'):'#2A4A22';x.fillRect(X,Y,1.4,1)}
  // the fence fading into the distance
  for(let k=0;k<16;k++){const fx2=150+k*7,fy=96-k*.4;rect(x,fx2,fy-6,1.4,6,'#5A3A22')}line(x,[[150,92],[262,86]],'#6A4A2A',.8);line(x,[[150,94.4],[262,88.4]],'#6A4A2A',.8);
  // a large flamboyán on the right, in bloom
  const fx=292+r()*6;x.strokeStyle='#2A1A12';x.lineWidth=4;x.beginPath();x.moveTo(fx,112);x.quadraticCurveTo(fx-6,88,fx-4,70);x.stroke();
  x.lineWidth=2;for(let k=0;k<6;k++){const a=-PI+.3+k*(PI-.6)/5;x.beginPath();x.moveTo(fx-4,72);x.quadraticCurveTo(fx+Math.cos(a)*18,62,fx+Math.cos(a)*44,58+Math.abs(Math.cos(a))*8);x.stroke()}
  for(let k=0;k<520;k++){const a=-PI*r(),d=Math.sqrt(r()),X=fx-6+Math.cos(a)*56*d,Y=58+Math.sin(a)*20*d+r()*8,c=r(),lit=X<fx-6;ell(x,X,Y,1.5+r()*1.5,1.3,c<.18?'#1E3A1E':c<.62?(lit?'#FF4A2E':'#C8222A'):c<.9?(lit?'#FF8A3A':'#E8502A'):'#FFD060')}
  for(let k=0;k<8;k++){const p2=(t*.12+k/8)%1;ell(x,fx-30+k*9+Math.sin(t+k)*6+p2*20,58+p2*50,1.2,1,'#FF5A2E')}
  // palms and the swaying hammock
  const p1=170+r()*6,p2=224+r()*6;palm(x,p1,104,56,-5,t,{n:9,trunk:'#C8A87A',ring:'rgba(80,50,30,.4)',crown:'#7A9A3A',leaf:'#3E6A2A'});palm(x,p2,104,62,6,t,{n:10,trunk:'#C8A87A',ring:'rgba(80,50,30,.4)',crown:'#7A9A3A',leaf:'#3E6A2A'});
  const sw=Math.sin(t*1.2)*2.4;line(x,[[p1,78],[p1+9,87+sw*.2]],'#6A4A2A',.6);line(x,[[p2+1,80],[p2-9,87+sw*.2]],'#6A4A2A',.6);
  const hm=(c,dy,lw)=>{x.strokeStyle=c;x.lineWidth=lw;x.beginPath();x.moveTo(p1+9,86.4+sw*.2+dy);x.quadraticCurveTo((p1+p2)/2+sw,99+sw*.4+dy*.6,p2-9,86.4+sw*.2+dy);x.stroke()};
  hm('#B8221E',0,3.4);hm('#F2C230',-.8,.8);hm('#2FB5A8',.6,.8);hm('#FFFFFF',1.6,.6);
  // the Taíno bohío: cane walls and a conical thatched roof, lit on the sun's side
  const bx=86+r()*8,by=106,bw=64;ell(x,bx+14,by+1,50,4,'rgba(30,20,10,.35)');
  // round walls: the canes bunch toward the edges and the light comes from the right
  x.save();x.beginPath();x.moveTo(bx-bw/2,by-26);x.lineTo(bx+bw/2,by-26);x.lineTo(bx+bw/2,by-2);x.ellipse(bx,by-2,bw/2,4,0,0,PI);x.closePath();x.clip();
  const wg=x.createLinearGradient(bx-bw/2,0,bx+bw/2,0);wg.addColorStop(0,'#4A3018');wg.addColorStop(.45,'#8A6232');wg.addColorStop(.8,'#C8904A');wg.addColorStop(1,'#A8783A');x.fillStyle=wg;x.fillRect(bx-bw/2,by-30,bw,34);
  for(let k=0;k<34;k++){const a=PI-k/33*PI,X=bx+Math.cos(a)*bw/2;line(x,[[X,by-28],[X,by+3]],'rgba(60,34,12,.3)',.6)}
  x.restore();
  x.fillStyle='#1E120A';x.beginPath();x.moveTo(bx-1,by+1.6);x.lineTo(bx-1,by-15);x.arc(bx+6,by-15,7,PI,0);x.lineTo(bx+13,by+1.6);x.fill();glow(x,bx+6,by-6,10,'#FF9A3A',.6);rect(x,bx+3,by-4,6,2,'#FFB050');
  // conical thatched roof with a rounded edge
  const ex1=bx-bw/2-11,ex2=bx+bw/2+11,ey=by-23;
  x.fillStyle='#8A5E28';x.beginPath();x.moveTo(ex1,ey);x.quadraticCurveTo(bx-10,by-44,bx,by-68);x.lineTo(bx+2,by-14);x.ellipse(bx,ey,bw/2+11,6,0,PI*.5,PI);x.closePath();x.fill();
  x.fillStyle='#E2B862';x.beginPath();x.moveTo(ex2,ey);x.quadraticCurveTo(bx+10,by-44,bx,by-68);x.lineTo(bx+2,by-14);x.ellipse(bx,ey,bw/2+11,6,0,PI*.5,0,true);x.closePath();x.fill();
  for(let k=0;k<130;k++){const s2=Math.sqrt(r()),yy=by-68+s2*45,hw=(bw/2+11)*s2,xx=bx-hw+r()*hw*2,lit=xx>bx+2;line(x,[[xx,yy],[xx+(xx-bx)*.05,yy+3+r()*4]],lit?(r()<.5?'#F6D282':'#C89A48'):(r()<.5?'#6A4A1E':'#A8783A'),.6)}
  for(let i=0;i<=60;i++){const a=PI-i/60*PI,X=bx+Math.cos(a)*(bw/2+11),Y=ey+Math.sin(a)*6;line(x,[[X,Y],[X+.3,Y+3+Math.sin(i*1.9)*1.4]],Math.cos(a)>0?'#B88A40':'#5A3E1A',.8)}
  rect(x,bx-1,by-71,2,6,'#5A3A1A');
  // the hearth and its smoke
  for(const[dx,dy]of[[-4,0],[0,1],[4,0]])ell(x,bx+45+dx,by-2+dy,2.6,1.8,'#6A5A4E');glow(x,bx+45,by-4,9,'#FF9A3A',.6);ell(x,bx+45,by-4,3,1.4,'#FF7A2A');ell(x,bx+45,by-8,5,3.6,'#1A1210');rect(x,bx+40.5,by-11,9,1.4,'#2A2018');
  for(let k=0;k<12;k++){const ph=(t*.16+k/12)%1;ell(x,bx+45+Math.sin(ph*6+k)*4+ph*16,by-13-ph*50,2+ph*7,1.6+ph*4,`rgba(255,240,226,${.55*(1-ph)})`)}
  // plantain plants in the foreground
  for(const[a,s2,sc]of[[22,1,1.3],[44,-1,1],[150,1,1.1]]){x.strokeStyle='#3A5A26';x.lineWidth=2.4*sc;x.beginPath();x.moveTo(a,118);x.lineTo(a+s2,118-30*sc);x.stroke();
    for(let k=0;k<6;k++){const ang=-PI/2+(k-2.5)*.5+Math.sin(t*.8+k+a)*.05;x.save();x.translate(a+s2,118-30*sc);x.rotate(ang);leaf(x,0,0,26*sc,6*sc,0,k%2?'#2E5A22':'#4A7E30','#9AC060');x.restore()}}
  // the stone with the Jayuya sun carved in it
  const rx=258+r()*8;ell(x,rx,113,22,9,'#5A4E44');ell(x,rx-2,110,18,7,'#8A7E6E');ell(x,rx+3,108,10,3.6,'#B0A28E');
  x.strokeStyle='#3E342C';x.lineWidth=.9;x.beginPath();x.arc(rx-2,110,5,0,TAU);x.stroke();for(const s2 of[-1,1]){x.beginPath();x.arc(rx-2+s2*2,109,1,0,TAU);x.stroke()}x.beginPath();x.arc(rx-2,111.4,1.8,.3,PI-.3);x.stroke();
  for(let k=0;k<10;k++){const a=k/10*TAU;line(x,[[rx-2+Math.cos(a)*6.2,110+Math.sin(a)*6.2*.62],[rx-2+Math.cos(a)*8.6,110+Math.sin(a)*8.6*.62]],'#3E342C',.8)}

}

/* ── 6 · El Morro: the sentry box over the sea at sunset, the lighthouse, the flag and the kites ── */
function morro(x,r,t){
  sky(x,0,72,['#24185A','#5A2A7A','#B8407A','#F26A4A','#FFB860','#FFE0A0']);
  const sx=118+r()*20,sy=68;glow(x,sx,sy,110,'#FFB070',.45);glow(x,sx,sy,30,'#FFF0C0',.9);ell(x,sx,sy,9,9,'#FFF6DC');
  for(let k=0;k<6;k++){const cy=10+k*8+r()*4;ell(x,((k*70+r()*80+t*1.4)%440)-60,cy,30+r()*40,1.4+r(),k<3?'rgba(120,50,110,.5)':'rgba(255,170,120,.6)')}
  // the sea: the sun's path and the swell
  sky(x,70,118,['#6A3A7A','#3A2A6A','#20204E']);rect(x,0,70,W,1,'#FFD890');
  for(let k=0;k<140;k++){const Y=71+Math.pow(r(),1.5)*46,sp=(Y-68)*1.3,X=sx+(r()-.5)*sp,gw=2+r()*5,tw=Math.sin(t*3+k);if(tw>-.3){x.fillStyle=`rgba(255,${190+tw*50|0},130,${.35+tw*.5})`;x.fillRect(X,Y,gw,.8)}}
  for(let k=0;k<70;k++){x.fillStyle='rgba(200,150,220,.28)';x.fillRect(r()*W,74+r()*42,3+r()*10,.6)}
  // at the back: the stepped fort, the lighthouse and the flag, against the sky
  x.fillStyle='#4A2A5A';x.beginPath();x.moveTo(0,70);x.lineTo(0,52);x.lineTo(30,52);x.lineTo(34,56);x.lineTo(62,56);x.lineTo(66,60);x.lineTo(92,60);x.lineTo(100,70);x.fill();
  for(let k=0;k<8;k++)rect(x,4+k*11,50.5,5,2,'#4A2A5A');
  const lx=26+r()*4;rect(x,lx-3,30,6,22,'#5A3466');rect(x,lx-4.2,28,8.4,2,'#3A1E46');rect(x,lx-2.2,22,4.4,6,'#FFE7A0');glow(x,lx,25,10,'#FFE0A0',.7);poly(x,[[lx-3.4,22],[lx,18],[lx+3.4,22]],'#3A1E46');
  x.save();x.globalCompositeOperation='lighter';const ba=Math.sin(t*.5)*.25;x.fillStyle='rgba(255,231,160,.07)';x.beginPath();x.moveTo(lx,25);x.lineTo(lx+120,25+Math.sin(ba)*40-8);x.lineTo(lx+120,25+Math.sin(ba)*40+8);x.fill();x.restore();
  rect(x,58,26,1.2,30,'#2A1A3A');flagPR(x,59.2,27,18,t);
  // the kites over the esplanade
  const KC=[['#E8322A','#FFFFFF'],['#3A6FD8','#F6D55C'],['#2FB5A8','#ED6A9E'],['#F6D55C','#E8322A'],['#FFFFFF','#3A6FD8'],['#ED6A9E','#F6D55C']];
  for(let k=0;k<6;k++){const kx=24+k*26+r()*14+Math.sin(t*.9+k*2)*3,ky=8+r()*22+Math.cos(t*1.2+k)*2.4,s2=3.6+r()*2.4,ang=Math.sin(t*1.5+k)*.25,[c1,c2]=KC[k];
    x.strokeStyle='rgba(255,230,220,.4)';x.lineWidth=.35;x.beginPath();x.moveTo(kx,ky+s2);x.quadraticCurveTo(kx-10,ky+30,kx-20+r()*10,60);x.stroke();
    x.save();x.translate(kx,ky);x.rotate(ang);poly(x,[[0,-s2],[s2*.75,0],[0,s2*1.3],[-s2*.75,0]],c1);poly(x,[[0,-s2],[s2*.75,0],[0,0]],c2);poly(x,[[0,0],[-s2*.75,0],[0,s2*1.3]],c2);
    x.strokeStyle=c1;x.lineWidth=.6;x.beginPath();x.moveTo(0,s2*1.3);for(let q=1;q<6;q++)x.lineTo(Math.sin(t*4+q+k)*1.4,s2*1.3+q*2.2);x.stroke();x.restore()}
  // gaviotas
  for(let k=0;k<4;k++){const bx=150+k*28+Math.sin(t*.5+k)*8,by=24+k*5+Math.sin(t*1.7+k)*2,f=Math.sin(t*6+k)*1.4;line(x,[[bx-3,by-f],[bx,by],[bx+3,by-f]],'#2A1A3A',.7)}
  // the wall in the foreground: from the bottom left to the sentry box's corner
  const gx=246+r()*8;
  x.fillStyle='#5A3A5A';x.beginPath();x.moveTo(0,118);x.lineTo(0,92);x.lineTo(gx-6,82);x.lineTo(gx+40,84);x.lineTo(W,90);x.lineTo(W,118);x.fill();
  const wg=x.createLinearGradient(0,82,0,118);wg.addColorStop(0,'#9A5A5A');wg.addColorStop(1,'#4A2A4A');x.fillStyle=wg;x.beginPath();x.moveTo(0,96);x.lineTo(gx-6,86);x.lineTo(gx+40,88);x.lineTo(W,94);x.lineTo(W,118);x.lineTo(0,118);x.fill();
  for(let j=0;j<6;j++){const yy=j*5;line(x,[[0,100+yy],[gx-6,90+yy*.9],[W,98+yy]],'rgba(40,20,40,.35)',.5);for(let i=0;i<22;i++){const u=(i+(j%2)*.5)/22,X=u*W,Y=lerp(100+yy,98+yy,u)-(u<(gx-6)/W?(1-Math.abs(u-(gx-6)/W))*8:0);line(x,[[X,Y],[X,Y+5]],'rgba(40,20,40,.25)',.4)}}
  x.fillStyle='#F0A070';x.beginPath();x.moveTo(0,92);x.lineTo(gx-6,82);x.lineTo(gx+40,84);x.lineTo(W,90);x.lineTo(W,92);x.lineTo(gx+40,86.4);x.lineTo(gx-6,84.4);x.lineTo(0,94.6);x.fill();
  // the sentry box: round body, dome, arrow slits and its conical base
  const gy=82,gw=24;
  const body=x.createLinearGradient(gx-gw/2,0,gx+gw/2,0);body.addColorStop(0,'#FFC890');body.addColorStop(.35,'#D88A6A');body.addColorStop(1,'#6A3A5A');
  x.fillStyle=body;x.beginPath();x.moveTo(gx-gw/2,gy-32);x.lineTo(gx+gw/2,gy-32);x.lineTo(gx+gw/2,gy-4);x.quadraticCurveTo(gx+gw/2,gy+2,gx+3,gy+12);x.lineTo(gx,gy+16);x.lineTo(gx-3,gy+12);x.quadraticCurveTo(gx-gw/2,gy+2,gx-gw/2,gy-4);x.fill();
  for(let k=0;k<3;k++)line(x,[[gx-gw/2+1,gy-2+k*4],[gx+gw/2-1,gy-2+k*4]],'rgba(60,30,50,.4)',.5);
  rect(x,gx-gw/2-2,gy-35,gw+4,3.4,'#E8A078');rect(x,gx-gw/2-2,gy-32,gw+4,1,'#6A3A5A');
  const dome=x.createLinearGradient(gx-gw/2,0,gx+gw/2,0);dome.addColorStop(0,'#FFD8A0');dome.addColorStop(.4,'#E0987A');dome.addColorStop(1,'#6A3A5A');
  x.fillStyle=dome;x.beginPath();x.ellipse(gx,gy-35,gw/2+1,13,0,PI,TAU);x.fill();
  rect(x,gx-1.4,gy-54,2.8,6,'#C8806A');ell(x,gx,gy-55,2.6,2.6,'#E8A078');
  for(const dx of[-6,2])rect(x,gx+dx,gy-26,2.4,10,'#2A1426');
  rect(x,gx-gw/2-6,gy-2,6,2,'#E8A078');
  // waves breaking at the foot of the wall
  for(let k=0;k<24;k++){const X=gx-30+r()*100,ph=(t*.5+r())%1,Y=104+r()*12;x.fillStyle=`rgba(255,236,226,${.7*(1-ph)})`;x.fillRect(X+ph*6,Y,3+ph*6,1)}
}

const SCENES={yunque,sanjuan,bombas,parguera,bohio,morro};
const NAMES={yunque:['El Yunque','El Yunque'],sanjuan:['Viejo San Juan','Old San Juan'],bombas:['Parque de Bombas','Parque de Bombas'],parguera:['La Parguera','La Parguera'],bohio:['El Bohío','El Bohío'],morro:['El Morro','El Morro']};

/* each scene's palette: median cut of a reference painting, so the dithering keeps its colours */
const PAL_CACHE={};
function medianCut(px,n){const boxes=[px];while(boxes.length<n){let bi=-1,bs=-1,bc=0;boxes.forEach((b,i)=>{if(b.length<2)return;for(let c=0;c<3;c++){let lo=255,hi=0;for(const p of b){if(p[c]<lo)lo=p[c];if(p[c]>hi)hi=p[c]}const sp=(hi-lo)*Math.sqrt(b.length);if(sp>bs){bs=sp;bi=i;bc=c}}});if(bi<0)break;
  const b=boxes[bi].sort((p,q)=>p[bc]-q[bc]),m=b.length>>1;boxes.splice(bi,1,b.slice(0,m),b.slice(m))}
  return boxes.map(b=>{const s=[0,0,0];for(const p of b)for(let c=0;c<3;c++)s[c]+=p[c];return s.map(v=>Math.round(v/b.length))})}
function palOf(id){if(PAL_CACHE[id])return PAL_CACHE[id];const c=document.createElement('canvas');render(c,'PALETA-'+id,id,0,{raw:true,w:240,h:88});
  const d=c.getContext('2d').getImageData(0,0,240,88).data,px=[];for(let i=0;i<d.length;i+=4)px.push([d[i],d[i+1],d[i+2]]);return PAL_CACHE[id]=[...medianCut(px,PAL_N[id]||32),...(PAL_ADD[id]||[]).map(hex)]}
const PAL_N={};
const PAL_ADD={morro:['#FFF6DC','#FFE7A0','#E3242B','#FFFFFF','#3A6FD8','#F6D55C','#2FB5A8','#ED6A9E','#E8322A','#2A1426','#F0A070','#FFC890','#2A1A3A'],bohio:['#D8A85E','#8A6232','#4A3018','#E2B862','#8A5E28','#F6D282','#FFF8E0','#FFE6A0','#E8322A','#FF4A2E','#C8222A','#FF8A3A','#FFD060','#F2C230','#2FB5A8','#FFFFFF','#B8221E','#1E120A','#FF9A3A','#2A6A4A','#A82A1A'],parguera:['#2FF3E0','#7CFFF2','#C8FFFA','#FFFFFF','#127C86','#0E4E5A','#E8603A','#FFD66A','#FFC860','#E87A5A','#5AC0C8','#F2C14E','#ED6A9E','#D6C4FF'],bombas:['#D8262D','#A81A22','#141012','#F2C230','#F6EEDA','#2F7A4A','#22385A','#E8322A','#2FB5A8','#ED6A9E','#7BC67E','#FF8A2B','#FFFFFF','#C8A64A','#5AA6D2','#BFE3F5'],sanjuan:['#E8322A','#FF8A2B','#F6D55C','#7BC67E','#3FA7D6','#B28DDB','#ED6A9E','#2FD0C0','#E8338E','#FFF6E2','#1E1A22','#FFE6A0','#2F7A5A','#F2C14E','#EE7A8C','#4FC1C8'],yunque:['#FFFFFF','#D72A26','#F2C230','#B9733A','#6A3A1C','#E9B04A','#120A08','#F4DDB0','#0C2416','#9AD27A']};
/* paint at 2× and dither down to GW×GH with the scene's own palette */
const GW=240,GH=88;
function render(cv,code,id,t=0,opt={}){
  const gw=opt.w||GW,gh=opt.h||GH;
  const off=render.off||(render.off=document.createElement('canvas'));off.width=640;off.height=236;const ox=off.getContext('2d');ox.setTransform(2,0,0,2,0,0);ox.fillStyle='#000';ox.fillRect(0,0,W,H);
  SCENES[id](ox,seed(code+id),t);
  cv.width=gw;cv.height=gh;const x=cv.getContext('2d');x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';x.drawImage(off,0,0,gw,gh);
  if(opt.raw)return;
  const img=x.getImageData(0,0,gw,gh),d=img.data,P=opt.pal||palOf(id);
  for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){
    const p=(j*gw+i)*4,c0=d[p],c1=d[p+1],c2=d[p+2];let a=P[0],b=P[0],da=1e9,db=1e9;
    for(const q of P){const rm=(q[0]+c0)/2,e=(2+rm/256)*(q[0]-c0)**2+4*(q[1]-c1)**2+(2+(255-rm)/256)*(q[2]-c2)**2;if(e<da){b=a;db=da;a=q;da=e}else if(e<db){b=q;db=e}}
    const tt=Math.sqrt(da)/(Math.sqrt(da)+Math.sqrt(db)+1e-6),o=tt>BAYER[(j&7)*8+(i&7)]*.5?b:a;d[p]=o[0];d[p+1]=o[1];d[p+2]=o[2];d[p+3]=255}
  x.putImageData(img,0,0);
}
/* which scene a ticket gets: random, fixed by its code */
const LIST=Object.keys(SCENES);
const pick=code=>LIST[Math.floor(seed(code+'escena')()*LIST.length)];
export { render, pick, LIST, NAMES };
