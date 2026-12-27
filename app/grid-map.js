// The live grid map (constraintiq.uk/grid-map): dark, full-screen, with the real routes of GB's transmission lines.
// Shapes, lines and stations: grid-map.json. Everything else is read live from Elexon and NESO.
(async()=>{
'use strict';
let DATA;try{const r=await fetch('grid-map.json');if(!r.ok)throw new Error(r.status);DATA=await r.json()}catch(e){console.error(e);document.getElementById('pv').textContent='The map did not load. Reload the page to try again.';return}
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`),n0=v=>Math.round(v).toLocaleString('en-GB'),gw=v=>(v/1000).toFixed(1)+' GW';
const XY=(la,lo)=>[(lo+8)*58.07,(60.95-la)*100],css=v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COL={wind:'#3987e5',gas:'#d95926',nuclear:'#9085e9',imports:'#199e70',biomass:'#c98500',hydro:'#d55181',ps:'#d55181',other:'#8b989c',batt:'#e8f56a',coal:'#8b989c',oil:'#8b989c'};
const NAME={wind:'Wind',gas:'Gas',nuclear:'Nuclear',imports:'Imports',biomass:'Biomass',hydro:'Hydro and pumped storage',other:'Other'},TY={...NAME,hydro:'Hydro',ps:'Pumped storage',batt:'Battery'};
const IC={INTFR:['IFA','France',[51.1,.97],[50.89,1.77]],INTIFA2:['IFA2','France',[50.83,-1.24],[49.15,-.15]],INTELEC:['ElecLink','France',[51.1,1.13],[50.8,1.9]],INTNEM:['Nemo','Belgium',[51.3,1.34],[51.27,3.23]],INTNED:['BritNed','Netherlands',[51.44,.7],[51.96,4.02]],INTNSL:['NSL','Norway',[55.14,-1.51],[59.5,6.6]],INTVKL:['Viking','Denmark',[52.93,-.2],[55.5,9]],INTEW:['EWIC','Ireland',[53.23,-3.07],[53.47,-6.48]],INTIRL:['Moyle','N Ireland',[55.07,-4.98],[54.84,-5.77]],INTGRNL:['Greenlink','Ireland',[51.68,-4.99],[52.27,-6.97]]};
const mixOf=g=>{const s=k=>Math.max(0,g[k]||0),imp=Object.keys(IC).reduce((a,k)=>a+s(k),0);return {wind:s('WIND'),nuclear:s('NUCLEAR'),gas:s('CCGT')+s('OCGT'),imports:imp,biomass:s('BIOMASS'),hydro:s('NPSHYD')+s('PS'),other:s('OTHER')+s('COAL')+s('OIL')}};
const total=m=>Object.values(m).reduce((a,b)=>a+b,0);
const ST=Object.entries(DATA.st).map(([k,s])=>({k,n:s[0],p:XY(s[1],s[2]),t:s[3],ap:s[4]==='a',o:s[5]}));
const land=new Path2D(DATA.land),near=new Path2D(DATA.near);
// line paths by voltage, and the parts of 400 and 275 kV lines near where they cross each boundary
const PL={};for(const [v,a] of Object.entries(DATA.L)){const p=PL[v]=new Path2D();for(const l of a){p.moveTo(l[0]/10,l[1]/10);for(let i=2;i<l.length;i+=2)p.lineTo(l[i]/10,l[i+1]/10)}}
const cross=(a,b,c,d)=>{const x=(b[0]-a[0])*(d[1]-c[1])-(b[1]-a[1])*(d[0]-c[0]);if(!x)return null;const t=((c[0]-a[0])*(d[1]-c[1])-(c[1]-a[1])*(d[0]-c[0]))/x,u=((c[0]-a[0])*(b[1]-a[1])-(c[1]-a[1])*(b[0]-a[0]))/x;return t>=0&&t<=1&&u>=0&&u<=1?[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]:null};
const B=DATA.cfg.map(b=>{const q=b.pts.map(p=>XY(...p)),hot=new Path2D(),R=17;
 for(const v of ['400','275'])for(const l of DATA.L[v]){const P=[];for(let i=0;i<l.length;i+=2)P.push([l[i]/10,l[i+1]/10]);const X=[];
  for(let i=1;i<P.length;i++)for(let j=1;j<q.length;j++){const c=cross(P[i-1],P[i],q[j-1],q[j]);if(c&&!(b.g==='FLOWSTH'&&v==='275')&&!(b.g==='SSHARN3'&&c[0]<293))X.push([i,c])}
  for(const [i,c] of X)for(const s of [-1,1]){hot.moveTo(...c);let left=R,at=c;for(let j=s<0?i-1:i;j>=0&&j<P.length&&left>0;j+=s){const d=Math.hypot(P[j][0]-at[0],P[j][1]-at[1]),f=Math.min(1,left/(d||1));hot.lineTo(at[0]+(P[j][0]-at[0])*f,at[1]+(P[j][1]-at[1])*f);left-=d;at=P[j]}}}
 const bp=new Path2D();q.forEach((p,i)=>i?bp.lineTo(...p):bp.moveTo(...p));return {...b,q,hot,bp}});
const cv=$('map'),cx=cv.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const CAP={INTFR:2000,INTIFA2:1000,INTELEC:1000,INTNEM:1000,INTNED:1000,INTNSL:1400,INTVKL:1400,INTEW:500,INTIRL:450,INTGRNL:500};let view='volt',selb='';
let cur=null,z=1,ox=310,oy=557,W=0,Hh=0,sel='',playing=false,last=0,ph=0;const TOWN=[['Inverness',57.48,-4.22],['Aberdeen',57.15,-2.1],['Glasgow',55.86,-4.25],['Edinburgh',55.95,-3.19],['Newcastle',54.98,-1.62],['Leeds',53.8,-1.55],['Manchester',53.48,-2.24],['Birmingham',52.49,-1.89],['Norwich',52.63,1.3],['Cardiff',51.48,-3.18],['Bristol',51.45,-2.59],['London',51.51,-.13],['Southampton',50.91,-1.4],['Plymouth',50.37,-4.14]].map(t=>[t[0],XY(t[1],t[2])]);
const wide=()=>innerWidth>=1000,area=()=>[wide()?170:0,W-(wide()?60:0),8,wide()?Hh-128:Hh-8];
const K=()=>{const [a,b,c,d]=area();return Math.min((d-c)/1090,(b-a)/660)*z},mid=()=>{const [a,b,c,d]=area();return [(a+b)/2,(c+d)/2]};
const scr=p=>{const k=K(),m=mid();return [(p[0]-ox)*k+m[0],(p[1]-oy)*k+m[1]]};
const C={none:'#6b7b82',ok:css('--ok'),near:css('--near'),over:css('--over'),up:css('--up'),dn:css('--dn')},cls=r=>r==null?'none':r>=1?'over':r>=.8?'near':'ok';
const ratio=b=>{const x=cur?.b?.[b.g];return x?Math.abs(x[0]/x[1]):null};
const base=document.createElement('canvas'),bx=base.getContext('2d');let dirty=true;
function size(){const r=cv.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);W=r.width;Hh=r.height;for(const c of [cv,base]){c.width=W*d;c.height=Hh*d}dirty=true;chart();fq()}
function world(c){const d=cv.width/W,k=K(),m=mid();c.setTransform(d*k,0,0,d*k,d*(m[0]-ox*k),d*(m[1]-oy*k));return k}
function flat(c){const d=cv.width/W;c.setTransform(d,0,0,d,0,0)}
const rad=mw=>Math.max(1.6,Math.sqrt(Math.abs(mw))*.2)*Math.pow(z,.45)*Math.min(1,.55+Hh/2000);
function text(c,s,x,y,col,a='left',w=500,f=13){c.font=`${w} ${f}px Inter,sans-serif`;c.textAlign=a;c.lineWidth=4;c.strokeStyle='#0a0f12dd';c.lineJoin='round';c.strokeText(s,x,y);c.fillStyle=col;c.fillText(s,x,y)}
function drawBase(){const c=bx,k=(flat(c),c.fillStyle='#0b1013',c.fillRect(0,0,W,Hh),world(c)),h=cur?.h||{pl:{},st:{},g:{}},bv=view==='bnd',gv=view==='gen';
 c.fillStyle='#11181c';c.fill(near);c.strokeStyle='#1f2a30';c.lineWidth=1/k;c.stroke(near);c.fillStyle='#192126';c.fill(land);c.strokeStyle='#34444c';c.stroke(land);
 c.lineJoin=c.lineCap='round';for(const [v,col,w] of [['132',bv?'#2b383f':'#465761',.7],['275',bv?'#3b4b54':'#8d93f5',1.4],['400',bv?'#54666f':'#3aa283',1.8]]){c.strokeStyle=col;c.lineWidth=w*Math.pow(z,.35)/k;c.globalAlpha=gv?.4:1;c.stroke(PL[v])}c.globalAlpha=1;
 if(!gv)for(const b of B){const s=cls(ratio(b)),col=C[s],on=b.g===selb;c.setLineDash([5/k,5/k]);c.strokeStyle=col;c.lineWidth=(on?2.6:1.2)/k;c.stroke(b.bp);c.setLineDash([]);if((bv&&s!=='none')||s==='over'){if(bv){c.globalAlpha=.28;c.lineWidth=10/k;c.stroke(b.hot);c.globalAlpha=1}c.lineWidth=(bv?3.2:2.4)/k;c.stroke(b.hot)}}
 flat(c);
 if(!gv)for(const [x0,y0,v] of DATA.S){if(z<1.5&&v<400)continue;const [x,y]=scr([x0,y0]);if(x<-9||y<-9||x>W+9||y>Hh+9)continue;const q=Math.min(3.6,1.6+z*.4);c.fillStyle='#192126';c.strokeStyle=bv?'#54666f':v<400?'#8d93f5':'#3aa283';c.lineWidth=1.2;c.fillRect(x-q,y-q,2*q,2*q);c.strokeRect(x-q,y-q,2*q,2*q)}
 const mvs=s=>{const m=h.st[s.k];return m?m[0]+m[1]:0};
 for(const s of [...ST].sort((a,b)=>Math.abs(h.pl[b.k]||0)-Math.abs(h.pl[a.k]||0))){const v=h.pl[s.k];if(!v||(bv&&Math.abs(mvs(s))<20))continue;const [x,y]=scr(s.p),r=rad(v)*(gv?1.35:1);c.beginPath();c.arc(x,y,r,0,7);c.fillStyle=COL[s.t]||COL.other;c.fill();c.strokeStyle='#0b1013';c.lineWidth=1;c.stroke()}
 for(const s of ST){const v=mvs(s);if(Math.abs(v)<20||gv)continue;const up=v>0,[x,y]=scr(s.p),r=Math.max(rad(h.pl[s.k]||0),rad(v))+3,col=up?C.up:C.dn;c.beginPath();c.arc(x,y,r,0,7);c.strokeStyle=col;c.lineWidth=1.8;c.stroke();const a=up?-1:1,q=y+a*(r+4);c.beginPath();c.moveTo(x-3.5,q-a*3);c.lineTo(x+3.5,q-a*3);c.lineTo(x,q+a*3);c.fillStyle=col;c.fill()}
 const box=[],free=(x,y,w)=>{if(x<4||x+w>W-4||box.some(b=>x<b[0]+b[2]&&b[0]<x+w&&y<b[1]+16&&b[1]<y+16))return false;box.push([x,y,w]);return true};
 const put=(t,p,r,col,wt,must)=>{const [x,y]=scr(p);if(x<0||x>W||y<8||y>Hh-(wide()?125:8))return 0;c.font=`${wt} 13px Inter`;const w=c.measureText(t).width;for(const a of [x+r,x-r-w])if(free(a,y,w)){text(c,t,a,y+4,col,'left',wt);return 1}if(must){text(c,t,Math.max(4,Math.min(W-w-4,x+r)),y+4,col,'left',wt);return 1}return 0};
 if(!gv)for(const b of B){const s=cls(ratio(b));put(s==='none'?b.short:`${b.short} ${Math.round(ratio(b)*100)}%`,b.q[b.lab??b.q.length-1],9,s==='ok'?'#a9d8d3':s==='none'?'#a5b3b7':C[s],600,1)}
 if(sel){const s=ST.find(s=>s.k===sel);put(s.n,s.p,rad(h.pl[s.k]||0)+8,'#fff',600,1)}
 for(const [n,p] of TOWN)put(n,p,4,'#8fa0a7',500);
 let n=0;for(const s of [...ST].sort((a,b)=>Math.abs(h.pl[b.k]||0)-Math.abs(h.pl[a.k]||0))){if(n>=(gv?8:2)+z*(z>1.5?5:2))break;if(s.k!==sel&&h.pl[s.k])n+=put(s.n,s.p,rad(h.pl[s.k])*(gv?1.35:1)+5,'#dbe6e6',500)}
 if(sel){const s=ST.find(s=>s.k===sel),[x,y]=scr(s.p);c.beginPath();c.arc(x,y,rad(h.pl[sel]||0)+9,0,7);c.strokeStyle='#fff';c.lineWidth=1.5;c.stroke()}
 dirty=false}
function frame(t){if(dirty)drawBase();cx.setTransform(1,0,0,1,0,0);cx.drawImage(base,0,0);flat(cx);if(!reduce)ph=t/32;const h=cur?.h||{g:{}};
 for(const [k,[nm,co,a,b]] of Object.entries(IC)){const v=h.g[k]||0;if(Math.abs(v)<1)continue;const A=scr(XY(...a)),E=scr(XY(...b)),dx=E[0]-A[0],dy=E[1]-A[1],Q=[(A[0]+E[0])/2+dy*.14,(A[1]+E[1])/2-dx*.14];
  const full=Math.abs(v)/CAP[k]>=.95,col=full?'#ff5d4d':'#e9f0f0',w=1.6+Math.abs(v)/900;cx.beginPath();cx.moveTo(...A);cx.quadraticCurveTo(...Q,...E);cx.strokeStyle=col;cx.lineWidth=w;cx.setLineDash([11,8]);cx.stroke();cx.setLineDash([]);
  cx.fillStyle='#fff';cx.strokeStyle='#0b1013';cx.lineWidth=1;for(let d=0;d<3;d++){let u=(ph/190+d/3)%1;if(v>0)u=1-u;const x=(1-u)**2*A[0]+2*u*(1-u)*Q[0]+u*u*E[0],y=(1-u)**2*A[1]+2*u*(1-u)*Q[1]+u*u*E[1];cx.beginPath();cx.arc(x,y,3,0,7);cx.fill();cx.stroke()}}
 
 requestAnimationFrame(frame)}
const KEY={volt:[['s','#3aa283','400 kV'],['s','#8d93f5','275 or 220 kV'],['s','#465761','132 kV'],['s','#ff5d4d','Lines at a boundary over its limit'],['d','#ff5d4d','Link to another country, 95% full or more'],['r','#ff9a4a','Turned down by NESO'],['r','#5aa9ff','Turned up by NESO']],bnd:[['s','#ff5d4d','Over the limit'],['s','#f2b134','80% or more'],['s','#5fb5ad','Under 80%'],['r','#ff9a4a','Turned down by NESO'],['r','#5aa9ff','Turned up by NESO']],gen:['wind','gas','nuclear','biomass','hydro','batt','other'].map(k=>['c',COL[k],k==='hydro'?'Hydro, pumped storage':TY[k]])};
function key(){$('keyb').innerHTML=KEY[view].map(([t,c,l])=>`<div>${t==='s'||t==='d'?`<s style="border-color:${c}${t==='d'?';border-top-style:dashed':''}"></s>`:`<i style="border-radius:50%;${t==='r'?`border:2px solid ${c}`:`background:${c}`}"></i>`}${l}</div>`).join('')}
function panels(){head();if(!cur)return;const h=cur.h;
 $('tot').textContent=h.t?n0(h.t)+' MW':'Not available';$('hz').innerHTML=h.f?h.f.toFixed(3)+' <small>Hz</small>':'Not available';
 const genok=h.t>0,mx=Object.entries(NAME).map(([k,l])=>[k,l,h.m[k]]);
 $('st').innerHTML=mx.map(([k,l,v])=>`<i style="flex:${v} 0 0;background:${COL[k]}"></i>`).join('');
 $('mix').innerHTML=mx.map(([k,l,v])=>`<div><i style="background:${COL[k]}"></i>${k==='hydro'?'Hydro':l}<b>${genok?n0(v):'–'}</b></div>`).join('');
 $('bnd').innerHTML=B.map(b=>{const r=ratio(b),c=C[cls(r)];return `<button class="b" data-b="${b.g}"><span>${esc(b.short)}<b style="color:${r==null?'var(--ink2)':c}">${r==null?(cur.bfail?'Did not load':'No forecast published'):Math.round(r*100)+'%'}</b></span><em><i style="width:${Math.min(100,(r||0)*50)}%;background:${c}"></i><u></u></em></button>`}).join('');
 const I=Object.entries(IC).map(([k,i])=>[i,h.g[k]||0,CAP[k]]),nt=I.reduce((a,x)=>a+x[1],0);$('net').textContent=genok?`Net ${nt>=0?'import':'export'} ${n0(Math.abs(nt))} MW`:'';
 $('ics').innerHTML=I.sort((a,b)=>b[1]-a[1]).map(([i,v,c])=>`<div class="ic"><span>${i[0]}, ${i[1]}<b>${genok?`${v>0?'in ':v<0?'out ':''}${n0(Math.abs(v))} / ${n0(c)} MW`:'Not available'}</b></span><em><i style="width:${Math.min(100,Math.abs(v)/c*100)}%;background:${Math.abs(v)/c>=.95?'#ff5d4d':'#e9f0f0'}"></i></em></div>`).join('');
 const sum=a=>a.reduce((t,[,m])=>[t[0]+m[0],t[1]-m[1]],[0,0]),mv=sum(Object.entries(h.st)),off=sum(Object.entries(h.st).filter(([k])=>!DATA.st[k]));
 $('mv').innerHTML=!h.acok?'<p class="note">Did not load</p>':`<dl style="margin:8px 0 0;display:grid;grid-template-columns:1fr auto;gap:5px"><dt>Turned up from plan</dt><dd style="color:var(--up)">▲ ${n0(mv[0])} MW</dd><dt>Turned down from plan</dt><dd style="color:var(--dn)">▼ ${n0(mv[1])} MW</dd></dl>${off[0]+off[1]>=1?`<p class="note">${n0(off[0]+off[1])} MW of this is at units with no known location, so it is not on the map.</p>`:''}`;fq();card()}
function fq(){const c=$('fq'),W=c.clientWidth,h=c.clientHeight,d=Math.min(2,devicePixelRatio||1);if(!W)return;c.width=W*d;c.height=h*d;const F=cur?.h.fr||[],g=c.getContext('2d');g.scale(d,d);const n=Math.max(1,F.length-1),X=i=>46+i*(W-56)/n,Y=v=>h/2-(v-50)*(h/2-9)/.2;g.font='12px Inter';g.fillStyle='#a5b3b7';g.strokeStyle='#52636b';g.setLineDash([3,3]);for(const v of [50.2,49.8]){g.beginPath();g.moveTo(46,Y(v));g.lineTo(W-10,Y(v));g.stroke();g.fillText(v.toFixed(2),7,Y(v)+4)}g.setLineDash([]);if(!F.length)return;g.strokeStyle='#2fd08a';g.lineWidth=1.8;g.beginPath();F.forEach((x,i)=>g.lineTo(X(i),Y(x)));g.stroke();g.beginPath();g.arc(X(F.length-1),Y(F[F.length-1]),4,0,7);g.fillStyle='#fff';g.fill()}
function card(){const e=$('card'),s=ST.find(s=>s.k===sel),b=B.find(b=>b.g===selb),h=cur?.h||{pl:{},st:{}};e.classList.toggle('on',!!(s||b));if(!s&&!b)return;const row=(k,v,c)=>`<dt>${k}</dt><dd${c?` style="color:${c}"`:''}>${v}</dd>`,top=(t,u)=>`<button id="cx" aria-label="Close">×</button><div><h3>${esc(t)}</h3><span style="color:var(--ink2)">${esc(u)}</span></div>`;
 if(s){const m=h.st[s.k]||[0,0];e.innerHTML=top(s.n,TY[s.t]||'Type not published')+`<dl>${row('Plan',h.pnok===false?'Did not load':n0(h.pl[s.k]||0)+' MW')}${row('Turned up',m[0]?'▲ '+n0(m[0])+' MW':h.acok===false?'Did not load':'0 MW',m[0]&&'var(--up)')}${row('Turned down',m[1]?'▼ '+n0(-m[1])+' MW':h.acok===false?'Did not load':'0 MW',m[1]&&'var(--dn)')}${row('Owner group',s.o.length?esc(s.o.join(', ')):'Not mapped')}</dl>${s.ap?'<p>Location approximate</p>':''}`}
 else if(ratio(b)==null)e.innerHTML=top(b.l.replace(/ \([A-Z0-9_]+\)$/,''),cur?.bfail?'The forecast did not load':'NESO has published no forecast for this half-hour')+'<p>No limit is assumed where NESO gives none.</p>';
 else{const x=cur.b[b.g],r=ratio(b),hd=x[1]-Math.abs(x[0]);e.innerHTML=top(b.l.replace(/ \([A-Z0-9_]+\)$/,''),r>=1?'Over its limit':r>=.8?'80% of its limit or more':'Under 80% of its limit')+`<dl>${row('Forecast flow',n0(Math.abs(x[0]))+' MW')}${row('Limit',n0(x[1])+' MW')}${row(hd<0?'Over by':'Room left',n0(Math.abs(hd))+' MW',hd<0&&C.over)}${row('How full',Math.round(r*100)+'%')}</dl><p>NESO's day-ahead forecast, before balancing actions</p>`}
 $('cx').onclick=()=>{sel=selb='';card();dirty=true}}
const show=()=>{if(!wide()&&(sel||selb))$('card').scrollIntoView({behavior:reduce?'auto':'smooth',block:'end'})};
// generation by type over the stretch the slider covers; a half-hour Elexon has no figures for is a gap
function chart(){const c=$('chart'),r=c.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);if(!r.width||!RNG)return;c.width=r.width*d;c.height=r.height*d;const g=c.getContext('2d');g.scale(d,d);
 const M=RNG.S.map((s,i)=>RNG.live&&i===RNG.S.length-1?(NOW?.h.t?NOW.h.m:null):RNG.hh?.[s]||null),mx=Math.max(1,...M.filter(Boolean).map(total)),n=RNG.S.length-1,X=i=>8+i*(r.width-16)/n,Y=v=>r.height-v/mx*(r.height-4);
 for(let a=0;a<=n;a++){if(!M[a])continue;let z=a;while(z<n&&M[z+1])z++;let b=M.map(()=>0);for(const k of ['nuclear','biomass','hydro','wind','imports','gas','other']){const t=M.map((m,i)=>b[i]+(m?m[k]:0));g.beginPath();for(let i=a;i<=z;i++)g.lineTo(X(i),Y(t[i]));for(let i=z;i>=a;i--)g.lineTo(X(i),Y(b[i]));g.closePath();g.fillStyle=COL[k];g.globalAlpha=.85;g.fill();g.globalAlpha=1;g.strokeStyle='#141b1f';g.lineWidth=1.2;g.stroke();b=t}a=z}
 const x=X(pos);g.strokeStyle='#fff';g.lineWidth=2;g.beginPath();g.moveTo(x,0);g.lineTo(x,r.height);g.stroke()}
const lim=()=>{z=Math.max(1,Math.min(14,z));if(z===1){ox=310;oy=557}ox=Math.max(-40,Math.min(660,ox));oy=Math.max(0,Math.min(1115,oy));cv.style.touchAction=z>1?'none':'';dirty=true};
function zoom(f,x,y){const m=mid(),k=K();x??=m[0];y??=m[1];const w=[(x-m[0])/k+ox,(y-m[1])/k+oy];z=Math.max(1,Math.min(14,z*f));const q=K();ox=w[0]-(x-m[0])/q;oy=w[1]-(y-m[1])/q;lim()}
const PT=new Map();let moved=0,pd=0;
cv.onpointerdown=e=>{PT.set(e.pointerId,[e.offsetX,e.offsetY]);cv.setPointerCapture(e.pointerId);if(PT.size===1)moved=0;pd=0};
cv.onpointermove=e=>{if(!PT.has(e.pointerId))return;const p=PT.get(e.pointerId),q=[e.offsetX,e.offsetY];PT.set(e.pointerId,q);
 if(PT.size===2){const [a,b]=[...PT.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pd)zoom(d/pd,(a[0]+b[0])/2,(a[1]+b[1])/2);pd=d;moved=9;return}
 moved+=Math.hypot(q[0]-p[0],q[1]-p[1]);if(moved>4){ox-=(q[0]-p[0])/K();oy-=(q[1]-p[1])/K();lim()}};
cv.onpointercancel=e=>PT.delete(e.pointerId);
cv.onpointerup=e=>{PT.delete(e.pointerId);if(moved>4)return;let best='',bd=20;for(const s of ST){if(!cur||(!cur.h.pl[s.k]&&!cur.h.st[s.k]))continue;const [x,y]=scr(s.p),d=Math.hypot(x-e.offsetX,y-e.offsetY)-Math.min(12,rad(cur.h.pl[s.k]||0));if(d<bd){bd=d;best=s.k}}sel=best;selb='';card();show();dirty=true};
cv.addEventListener('wheel',e=>{if(!wide()&&!e.ctrlKey)return;e.preventDefault();zoom(Math.exp(-e.deltaY*.0016),e.offsetX,e.offsetY)},{passive:false});
cv.onkeydown=e=>{const s=60/K(),a={ArrowLeft:[-s,0],ArrowRight:[s,0],ArrowUp:[0,-s],ArrowDown:[0,s]}[e.key];if(a){ox+=a[0];oy+=a[1];lim()}else if(e.key==='+'||e.key==='=')zoom(1.5);else if(e.key==='-')zoom(1/1.5);else if(e.key==='0'){z=1;lim()}else return;e.preventDefault()};
$('zi').onclick=()=>zoom(1.6);$('zo').onclick=()=>zoom(1/1.6);$('zr').onclick=()=>{z=1;lim()};
$('bnd').onclick=e=>{const b=e.target.closest('[data-b]');if(!b)return;const q=B.find(x=>x.g===b.dataset.b).q;z=3.2;ox=q.reduce((a,p)=>a+p[0],0)/q.length;oy=q.reduce((a,p)=>a+p[1],0)/q.length;selb=b.dataset.b;sel='';card();lim();show()};
$('seg').onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;view=b.dataset.v;for(const x of $('seg').children)x.setAttribute('aria-pressed',x===b);key();dirty=true};
key();if(!wide())$('key').open=false;

/* ---------- the feeds ----------
   Live: Elexon's generation by fuel (5-minute), frequency (15-second), NESO's instructions in the last 30 minutes against
   each unit's plan at the same moment, and NESO's day-ahead boundary forecast for the current half-hour.
   Earlier half-hours use the same feeds for that half-hour. Nothing is estimated: a part that fails says so. */
const API='https://data.elexon.co.uk/bmrs/api/v1',SQL='https://api.neso.energy/api/3/action/datastore_search_sql?sql=',BRES='38a18ec1-9e40-465d-93fb-301e80fd1352';
const HALF=18e5,EVERY=5*60e3,FREQ=60e3;
let RNG=null,pos=0,NOW=null,seq=0,nextT=null;const CACHE=new Map();
const iso=t=>new Date(t).toISOString().slice(0,16)+'Z',wait=ms=>new Promise(r=>setTimeout(r,ms));
async function json(u){for(let i=0;;i++){const c=new AbortController(),t=setTimeout(()=>c.abort(),30e3);try{const r=await fetch(u,{signal:c.signal});if(!r.ok)throw Object.assign(new Error('HTTP '+r.status),{stop:r.status<500&&r.status!==429});return await r.json()}catch(e){if(e.stop||i>1)throw e;await wait(800*(i+1))}finally{clearTimeout(t)}}}
const elx=async p=>(await json(API+p)).data;
const FMT=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const lon=t=>{const p=Object.fromEntries(FMT.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return {d:`${p.year}-${p.month}-${p.day}`,h:`${p.hour}:${p.minute}`}};
const shift=(D,n)=>new Date(Date.parse(D+'T12:00Z')+n*864e5).toISOString().slice(0,10);
// London midnight in UTC, and which settlement period a half-hour is
const mid0=D=>{const u=Date.parse(D+'T00:00Z');return lon(u).h==='01:00'?u-36e5:u};
const spOf=t=>{const D=lon(t).d;return [D,Math.round((t-mid0(D))/HALF)+1]};
const words=D=>new Date(D+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'long',timeZone:'UTC'});
const keyOf=n=>String(n).replace(/[-_]?\d+[A-Z]?$/,'')||n;
function level(S,t){let b=null;for(const g of S||[]){const a=Date.parse(g.timeFrom),e=Date.parse(g.timeTo);if(t>=a&&t<=e)return e>a?g.levelFrom+(g.levelTo-g.levelFrom)*(t-a)/(e-a):g.levelTo;if(e<=t&&(!b||e>b.e))b={e,v:g.levelTo}}return b?b.v:null}
const byUnit=R=>{const o={};for(const r of R||[])if(r.bmUnit)(o[r.bmUnit]=o[r.bmUnit]||[]).push(r);return o};
// how far each station has been moved from its plan at time t: the unit's latest instruction less its plan at that moment
function moves(acc,pn,t){const S={},P=byUnit(pn);for(const [u,rs] of Object.entries(byUnit(acc))){const n=Math.max(...rs.map(r=>r.acceptanceNumber)),g=rs.filter(r=>r.acceptanceNumber===n).sort((a,b)=>a.timeFrom<b.timeFrom?-1:1),at=Math.min(Math.max(t,Date.parse(g[0].timeFrom)),Date.parse(g[g.length-1].timeTo)),x=level(g,at),y=level(P[u],at);if(x==null||y==null||Math.abs(x-y)<1)continue;const k=keyOf(g[0].nationalGridBmUnit||u),s=S[k]||(S[k]=[0,0]);s[x>y?0:1]+=x-y}return S}
const plans=(pn,t)=>{const o={};for(const r of Object.values(byUnit(pn))){const v=level(r,t);if(v){const k=keyOf(r[0].nationalGridBmUnit||r[0].bmUnit);if(DATA.st[k])o[k]=(o[k]||0)+v}}return o};
const lastGen=R=>{const at=R.reduce((a,r)=>r.startTime>a?r.startTime:a,''),g={};for(const r of R)if(r.startTime===at)g[r.fuelType]=(g[r.fuelType]||0)+r.generation;return {g,at}};
async function boundaries(from,to){ // NESO's own UK clock times, from the first half-hour to the last
 const f=t=>{const x=lon(t);return `${x.d}T${x.h}:00`},q=`SELECT "Constraint Group" AS bg,"Date_ Time GMT_BST" AS bt,"Limit_MW" AS bl,"Flow_MW" AS bf FROM "${BRES}" WHERE "Constraint Group" IN (${DATA.cfg.map(b=>`'${b.g}'`)}) AND "Date_ Time GMT_BST" >= '${f(from)}' AND "Date_ Time GMT_BST" <= '${f(to)}' LIMIT 2000`;
 const j=await json(SQL+encodeURIComponent(q));if(!j.success)throw new Error('NESO');const o={};for(const r of j.result.records){const l=Number(r.bl),v=Number(r.bf);if(r.bf!=null&&isFinite(v)&&l>0)(o[String(r.bt).slice(0,16)]=o[String(r.bt).slice(0,16)]||{})[r.bg]=[v,l]}return o}
const bAt=(b,t)=>{const x=lon(t);return b?.[`${x.d}T${x.h}`]||{}};
// one moment: live (now) or the half-hour starting at t0
async function moment(t0,live,R){const now=Date.now(),a=live?now-HALF:t0,b=live?now:t0+HALF,at=live?now:t0+HALF/2,fail=[],T=(w,p)=>p.catch(e=>{console.error(w,e);fail.push(w);return null});
 const [fu,ac,fr]=await Promise.all([T('generation',elx(`/datasets/FUELINST?publishDateTimeFrom=${iso(live?now-40*60e3:t0+5*60e3)}&publishDateTimeTo=${iso(live?now:b+5*60e3)}`)),T('NESO\'s instructions',elx(`/datasets/BOALF?from=${iso(a)}&to=${iso(b+(live?60e3:0))}`)),T('frequency',elx(`/system/frequency?from=${iso(a)}&to=${iso(b)}`))]);
 const need=new Set([spOf(live?now-now%HALF:t0).join('|')]);if(live)for(const r of ac||[])if(r.settlementDate&&r.settlementPeriodFrom)need.add(r.settlementDate+'|'+r.settlementPeriodFrom);
 const pn=(await Promise.all([...need].map(k=>{const [D,n]=k.split('|');return T('station plans',elx(`/datasets/PN?settlementDate=${D}&settlementPeriod=${n}`))}))).flat().filter(Boolean);
 const pnok=!fail.includes('station plans'),{g,at:gAt}=lastGen(fu||[]),m=mixOf(g),F=(fr||[]).slice().sort((x,y)=>x.measurementTime<y.measurementTime?-1:1);
 return {live,t0,at:b,fail:[...new Set(fail)],gAt,h:{g,m,t:total(m),fr:F.map(x=>x.frequency),f:F.length?F[F.length-1].frequency:null,fAt:F.length?F[F.length-1].measurementTime:null,pl:pnok?plans(pn,at):{},st:ac&&pnok?moves(ac,pn,at):{},pnok,acok:!!ac&&pnok}}}
const withB=m=>({...m,b:bAt(RNG.b,m.live?Math.floor(m.at/HALF)*HALF:m.t0),bfail:RNG.b===null});
// the stretch the slider covers: the last 24 hours ending now, or one earlier day
async function range(D){const now=Date.now(),e=Math.floor(now/HALF)*HALF;let S;
 if(D){S=[];for(let t=mid0(D);t<Math.min(mid0(shift(D,1)),e);t+=HALF)S.push(t)}else S=Array.from({length:49},(_,i)=>e-(48-i)*HALF);
 const r={D:D||'',live:!D,S,hh:{},b:undefined};
 const d0=lon(S[0]).d,d1=lon(S[S.length-1]).d;
 r.ready=Promise.all([elx(`/datasets/FUELHH?settlementDateFrom=${d0}&settlementDateTo=${d1}`).then(R=>{const o={};for(const x of R){const k=Date.parse(x.startTime);(o[k]=o[k]||{})[x.fuelType]=x.generation}for(const k in o)r.hh[k]=mixOf(o[k])}).catch(e=>{console.error('half-hourly generation',e);r.hhfail=true}),
  boundaries(S[0],S[S.length-1]).then(b=>r.b=b).catch(e=>{console.error('boundaries',e);r.b=null})]);return r}
function head(){const c=cur,p=$('pv'),lv=c?.live,none=lv&&!c.h.t&&!c.h.f;p.className=lv&&!none?'live':'';p.textContent=!c?'Loading the live grid…':none?'The live feeds did not load':lv?`Live at ${lon(c.at).h}`:`Replay, not live: ${words(lon(c.t0).d)}`;
 $('clock').textContent=c?lon(lv?c.at:c.t0).h:'';$('lab').textContent=c?(lv?'Now':words(lon(c.t0).d)):'';$('go').hidden=!c||lv;$('sp').setAttribute('aria-valuetext',c?`${lv?'Now':words(lon(c.t0).d)} ${$('clock').textContent}`:'Loading');
 const F=[...(c?.fail||[]),...(RNG?.hhfail?['the generation chart']:[]),...(c?.bfail?['boundary forecasts']:[])];$('msg').textContent=F.length?`Did not load: ${F.join(', ')}. ${lv?'It will try again at the next refresh.':'Move the slider to try again.'}`:''}
function show2(m){cur=withB(m);panels();dirty=true;chart()}
// load what the slider points at; a later move wins over a slower earlier one
async function go(i,quick){pos=Math.max(0,Math.min(RNG.S.length-1,i));$('sp').value=pos;chart();const n=++seq,R=RNG,lv=R.live&&pos===R.S.length-1;
 if(lv&&NOW){show2(NOW);return true}const t=R.S[pos],k=String(t);if(!quick&&!CACHE.has(k)){await wait(180);if(n!==seq)return false}
 $('clock').textContent=lv?'…':lon(t).h;const m=await load(t,lv);if(n!==seq)return false;if(lv)NOW=m;show2(m);return true}
function load(t,lv){const k=String(t);if(!lv&&CACHE.has(k))return CACHE.get(k);const p=moment(t,lv);if(!lv){CACHE.set(k,p);p.then(m=>{if(m.fail.length)CACHE.delete(k)},()=>CACHE.delete(k));if(CACHE.size>120)CACHE.delete(CACHE.keys().next().value)}return p}
async function setRange(D){stop();const r=await range(D);RNG=r;$('sp').max=r.S.length-1;$('day').value=D||'';if(!D)NOW=null;
 r.ready.then(()=>{if(RNG!==r)return;if(cur)show2(cur);chart()});return go(D?0:r.S.length-1,true)}
let busy=false;
async function refresh(){if(busy||!RNG?.live)return;busy=true;try{const e=Math.floor(Date.now()/HALF)*HALF,atEnd=pos===RNG.S.length-1,old=RNG;
 if(RNG.S[RNG.S.length-1]!==e||RNG.b===null||RNG.hhfail){const keep=RNG.S[pos],r=await range('');await r.ready;if(RNG!==old)return;RNG=r;pos=atEnd?48:Math.max(0,r.S.indexOf(keep));$('sp').value=pos}
 const m=await moment(0,true);NOW=m;if(RNG.live&&pos===RNG.S.length-1)show2(m);else chart()}catch(e){console.error('refresh',e)}finally{busy=false}}
// frequency is measured every 15 seconds, so it is read each minute between the full refreshes
async function freq(){if(!cur?.live||busy)return;const n=Date.now();try{const F=(await elx(`/system/frequency?from=${iso(n-HALF)}&to=${iso(n)}`)).sort((x,y)=>x.measurementTime<y.measurementTime?-1:1);if(!F.length||!NOW)return;Object.assign(NOW.h,{fr:F.map(x=>x.frequency),f:F[F.length-1].frequency,fAt:F[F.length-1].measurementTime});if(cur?.live){$('hz').innerHTML=NOW.h.f.toFixed(3)+' <small>Hz</small>';fq()}}catch(e){console.error('frequency',e)}}
function stop(){playing=false;clearTimeout(nextT);$('play').textContent='Play'}
async function step(){if(!playing)return;const end=RNG.S.length-1;if(pos>=end){stop();return}if(pos+2<=end&&!(RNG.live&&pos+2===end))load(RNG.S[pos+2],false).catch(()=>{});const t=Date.now();await go(pos+1,true);if(playing)nextT=setTimeout(step,Math.max(150,900-(Date.now()-t)))}
function start(){
 $('yr').textContent=lon(Date.now()).d.slice(0,4);
 $('sp').oninput=e=>{stop();go(+e.target.value)};
 $('play').onclick=async()=>{if(playing){stop();return}playing=true;$('play').textContent='Pause';if(pos>=RNG.S.length-1)await go(0,true);step()};
 $('go').onclick=()=>RNG.live?(stop(),go(RNG.S.length-1,true)):setRange('');
 const today=lon(Date.now()).d;$('day').max=shift(today,-1);$('day').min='2019-01-01';
 $('day').onchange=e=>{const D=e.target.value;if(!D)setRange('');else if(D>='2019-01-01'&&D<lon(Date.now()).d)setRange(D)};
 setRange('').then(()=>{if(cur?.live)NOW=cur}).catch(e=>{console.error(e);$('msg').textContent='The live feeds did not load. Reload the page to try again.'});
 let lastR=Date.now();setInterval(()=>{if(document.hidden||playing)return;if(Date.now()-lastR>=EVERY){lastR=Date.now();refresh()}else freq()},FREQ);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastR>=EVERY){lastR=Date.now();refresh()}});
}
const ro=new ResizeObserver(size);ro.observe(cv);ro.observe($('fq'));size();panels();start();document.fonts?.ready.then(()=>{dirty=true;fq()});requestAnimationFrame(frame);

})();
