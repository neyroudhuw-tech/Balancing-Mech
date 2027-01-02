// A week of wind (constraintiq.uk/wind-week): the real wind over Britain, 22 to 28 October 2026, with the wind power
// turned down and the gas power turned up. Its figures are fixed: see CLAUDE.md, A week of wind. Data: wind-week/.
// The week of 22 to 28 October 2026: the wind over Britain, and what the grid did with it.
const T_HOURS=169,PI=Math.PI,C56=Math.cos(56*PI/180),SC=40075.017*C56/1000; // 1 unit = 1,000 km at 56 N
const mercY=la=>.5-Math.log(Math.tan(PI/4+la*PI/360))/(2*PI),mercX=lo=>lo/360+.5;
const MX0=mercX(-3.3),MY0=mercY(55.2);
const wx=lo=>(mercX(lo)-MX0)*SC,wy=la=>(MY0-mercY(la))*SC;
const latOf=y=>(Math.atan(Math.exp((.5-(MY0-y/SC))*2*PI))*2-PI/2)*180/PI,lonOf=x=>(x/SC+MX0-.5)*360;
// ground tile area: zoom 7, x 55..70, y 31..46
const GX0=(55/128-MX0)*SC,GX1=(71/128-MX0)*SC,GY0=(MY0-31/128)*SC,GY1=(MY0-47/128)*SC;
const HZ=.030; // height of 1,300 m, exaggerated
function mulberry(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// ---- matrices (column major)
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],norm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)};
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o}
// camera: target x,y; distance; tilt (0 = straight down); turn; shift of the picture's centre (ndc)
function camMat(c,asp){
  const st=Math.sin(c.tilt),ct=Math.cos(c.tilt),sr=Math.sin(c.rot),cr=Math.cos(c.rot);
  const eye=[c.x-sr*st*c.d,c.y-cr*st*c.d,ct*c.d],t=[c.x,c.y,0],f=norm(sub(t,eye)),up0=[sr*ct+1e-6,cr*ct,st];
  const s=norm(cross(f,up0)),u=cross(s,f);
  const V=new Float32Array([s[0],u[0],-f[0],0,s[1],u[1],-f[1],0,s[2],u[2],-f[2],0,-dot(s,eye),-dot(u,eye),dot(f,eye),1]);
  const fov=34*PI/180,h=1/Math.tan(fov/2),n=.02,F=12;
  const P=new Float32Array([h/Math.min(asp,1)*(asp<1?1:1/asp),0,0,0,0,asp<1?h*asp/Math.min(asp,1):h,0,0,-(c.sx||0),-(c.sy||0),(F+n)/(n-F),-1,0,0,2*F*n/(n-F),0]);
  return mul(P,V)}

class Engine{
  constructor(cv,A,o={}){
    this.o=Object.assign({amb:13000,mwh:20,layers:16,every:3,dt:.0625,seed:7,bloom:true,pool:128},o);
    const gl=this.gl=cv.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:!!o.keep,powerPreference:'high-performance'});
    if(!gl)throw new Error('no webgl2');this.cv=cv;this.A=A;
    if(!gl.getExtension('EXT_color_buffer_float')&&!gl.getExtension('EXT_color_buffer_half_float'))throw new Error('no float buffers');
    gl.getExtension('EXT_float_blend');
    this.wind=A.wind;this.D=A.data;this.prep();this.build();this.reset()}
  prep(){
    const D=this.D;this.st=D.st.map(s=>({...s,x:wx(s.lon),y:wy(s.lat),off:0}));
    this.wf=this.st.filter(s=>s.g||s.d);this.gs=this.st.filter(s=>s.u);
    const cum=a=>{let t=0;const o=[0];for(const v of a)o.push(t+=v);return o};
    this.cum={d:cum(D.tot.d),u:cum(D.tot.u),gbp:cum(D.tot.gbp)}}
  // running total up to hour h
  total(k,h){const c=this.cum[k],t=Math.max(0,Math.min(c.length-1,h*2)),i=Math.min(c.length-2,Math.floor(t));return c[i]+(c[i+1]-c[i])*(t-i)}
  // value of a half-hourly series at hour h, eased between half-hour centres
  at(a,h){if(!a)return 0;const t=h*2-.5,i=Math.floor(t),f=t-i,v=j=>a[Math.max(0,Math.min(a.length-1,j))]||0;return h<0||h>T_HOURS?0:v(i)*(1-f)+v(i+1)*f}
  uv(h,x,y,o){ // wind in units an hour
    const la=latOf(y),lo=lonOf(x);let gx=(lo+22)/.5,gy=(66-la)/.5,gt=h+9;
    gx=Math.max(0,Math.min(75.99,gx));gy=Math.max(0,Math.min(39.99,gy));gt=Math.max(0,Math.min(178.99,gt));
    const i=gx|0,j=gy|0,k=gt|0,a=gx-i,b=gy-j,c=gt-k,W=this.wind;let u=0,v=0;
    for(let q=0;q<2;q++)for(let r=0;r<2;r++)for(let s=0;s<2;s++){const w=(q?c:1-c)*(r?b:1-b)*(s?a:1-a),n=((k+q)*41*77+(j+r)*77+i+s)*2;u+=w*W[n];v+=w*W[n+1]}
    u*=.4;v*=.4;const m=3.6/1000*C56/Math.cos(la*PI/180);o[0]=u*m;o[1]=v*m;o[2]=Math.hypot(u,v)}
  reset(h=-7){
    const o=this.o,N=this.N=this.PW*this.PH;this.h=h;this.frame=0;this.head=0;this.sinceAdv=0;this.R=mulberry(o.seed);
    this.p=new Float32Array(N*4);this.life=new Float32Array(N);this.age=new Float32Array(N);this.zt=new Float32Array(N);this.gen=new Uint16Array(N);this.live=new Uint8Array(N);
    this.buf=new Float32Array(N*4);this.kind=new Uint8Array(N);this.free=[[],[]];this.spawned=[0,0];this.missed=0;
    const rest=N-o.amb,half=rest>>1;for(let i=0;i<N;i++){this.kind[i]=i<o.amb?0:i<o.amb+half?1:2;if(this.kind[i])this.free[this.kind[i]-1].push(i)}
    for(const f of this.free)f.reverse();
    for(const s of this.st)s.ad=s.au=0;
    for(let i=0;i<o.amb;i++){this.born(i);this.age[i]=this.R()*this.life[i]}
    const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.hist);const z=new Float32Array(N*4);for(let k=0;k<o.layers;k++)gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,k,this.PW,this.PH,1,gl.RGBA,gl.FLOAT,z);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.acc.f);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT)}
  born(i){const R=this.R,p=this.p,j=i*4;p[j]=-1.15+R()*2.35;p[j+1]=-.95+R()*2.15;this.zt[i]=.012+R()*R()*.10;p[j+2]=this.zt[i];this.life[i]=9+R()*16;this.age[i]=0;this.gen[i]=(this.gen[i]+1)%1000;this.live[i]=1}
  emit(k,s){const f=this.free[k-1];if(!f.length){this.missed++;return}const i=f.pop(),R=this.R,j=i*4,r=.012*Math.sqrt(-2*Math.log(1-R()*.999)),a=R()*2*PI;
    this.p[j]=s.x+r*Math.cos(a);this.p[j+1]=s.y+r*Math.sin(a);this.p[j+2]=.004;this.zt[i]=.018+R()*.05;this.life[i]=26+R()*10;this.age[i]=0;this.gen[i]=(this.gen[i]+1)%1000;this.live[i]=1;this.spawned[k-1]++}
  step(dt=this.o.dt){
    const o=this.o,w=[0,0,0],h=this.h,p=this.p,gl=this.gl;
    // stations: one streak for every o.mwh turned down (wind) or up (gas)
    const sp=Math.floor(h*2+1e-6);
    if(h>=0&&sp<this.D.N)for(const s of this.st){
      if(s.d){s.ad+=(s.d[sp]||0)*dt*2;while(s.ad>=o.mwh){s.ad-=o.mwh;this.emit(1,s)}}
      if(s.u){s.au+=(s.u[sp]||0)*dt*2;while(s.au>=o.mwh){s.au-=o.mwh;this.emit(2,s)}}}
    const prev=this.prev||(this.prev=new Float32Array(this.N*4));let na=0;const ab=this.ab;
    for(let i=0;i<this.N;i++){
      const j=i*4;if(!this.live[i]){this.buf[j+3]=0;continue}
      const x=p[j],y=p[j+1];this.uv(h,x,y,w);const mx=x+w[0]*dt*.5,my=y+w[1]*dt*.5,g=w[2];this.uv(h+dt*.5,mx,my,w);
      const nx=x+w[0]*dt,ny=y+w[1]*dt;this.age[i]+=dt;p[j]=nx;p[j+1]=ny;
      const k=this.kind[i];if(k){p[j+2]+=(this.zt[i]-p[j+2])*Math.min(1,dt*.35);
        ab[na*5]=x;ab[na*5+1]=y;ab[na*5+2]=nx;ab[na*5+3]=ny;ab[na*5+4]=k-1;na++}
      const out=nx<GX0+.02||nx>GX1-.02||ny<GY1+.02||ny>GY0-.02;
      if(out||this.age[i]>this.life[i]){if(k){this.live[i]=0;this.free[k-1].unshift(i)}else this.born(i)}
      let f=1;if(k)f=Math.min(1,(this.life[i]-this.age[i])/8);else{f=Math.min(1,this.age[i]/2.5,(this.life[i]-this.age[i])/2.5)}
      this.buf[j]=p[j];this.buf[j+1]=p[j+1];this.buf[j+2]=p[j+2];
      // life number, how bright (0..15) and speed packed together
      this.buf[j+3]=this.live[i]?(this.gen[i]+1)*1024+Math.round(Math.max(0,f)*15)*64+Math.min(63,g):0}
    this.sinceAdv+=dt;if(this.sinceAdv>=o.every*.0625-1e-6){this.sinceAdv=0;this.head=(this.head+1)%o.layers}
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.hist);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,this.head,this.PW,this.PH,1,gl.RGBA,gl.FLOAT,this.buf);
    // long exposure: every metre travelled by turned-down and turned-up power is added to a map
    if(na){gl.bindFramebuffer(gl.FRAMEBUFFER,this.acc.f);gl.viewport(0,0,this.acc.w,this.acc.h);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.useProgram(this.pAcc);gl.bindVertexArray(this.vAcc);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.bAcc);gl.bufferSubData(gl.ARRAY_BUFFER,0,ab.subarray(0,na*5));
      gl.uniform4f(this.u(this.pAcc,'ext'),GX0,GY1,GX1-GX0,GY0-GY1);gl.uniform1f(this.u(this.pAcc,'k'),o.mwh/10);gl.uniform1f(this.u(this.pAcc,'px'),1.5/this.acc.w);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,na)}
    this.alive=na;this.h+=dt;this.frame++}
  u(p,n){const m=p.__u||(p.__u={});return n in m?m[n]:(m[n]=this.gl.getUniformLocation(p,n))}
  prog(v,f){const gl=this.gl,p=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){const x=gl.createShader(t);gl.shaderSource(x,'#version 300 es\nprecision highp float;precision highp sampler2DArray;\n'+s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x)+s);gl.attachShader(p,x)}gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));return p}
  fbo(w,h){const gl=this.gl,t=gl.createTexture(),f=gl.createFramebuffer();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,null);
    for(const k of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);for(const k of[gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);return{t,f,w,h}}
  build(){
    const gl=this.gl,o=this.o;this.PW=128;this.PH=Math.ceil((o.amb+o.pool*256)/128);
    this.hist=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.hist);gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA32F,this.PW,this.PH,o.layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    const tex=(img,mip)=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(mip){gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);const e=gl.getExtension('EXT_texture_filter_anisotropic');if(e)gl.texParameterf(gl.TEXTURE_2D,e.TEXTURE_MAX_ANISOTROPY_EXT,8)}else gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);return t};
    this.tG=tex(this.A.ground,true);this.tH=tex(this.A.height,false);this.acc=this.fbo(o.acc||2048,o.acc||2048);
    // ground mesh
    const M=o.mesh||420,v=new Float32Array((M+1)*(M+1)*2);let n=0;for(let j=0;j<=M;j++)for(let i=0;i<=M;i++){v[n++]=i/M;v[n++]=j/M}
    const ix=new Uint32Array(M*M*6);n=0;for(let j=0;j<M;j++)for(let i=0;i<M;i++){const a=j*(M+1)+i;ix.set([a,a+1,a+M+1,a+1,a+M+2,a+M+1],n);n+=6}
    this.vG=gl.createVertexArray();gl.bindVertexArray(this.vG);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,v,gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,ix,gl.STATIC_DRAW);this.nG=ix.length;
    const EXT='uniform vec4 ext;';
    this.pG=this.prog(`layout(location=0)in vec2 a;uniform mat4 M;${EXT}uniform sampler2D H;uniform float hz;out vec2 uv;void main(){uv=a;float h=texture(H,a).r;gl_Position=M*vec4(ext.x+a.x*ext.z,ext.y+ext.w*(1.-a.y),h*hz,1.);}`,
    `in vec2 uv;out vec4 c;uniform sampler2D G,Ac;uniform float lit,expo;void main(){vec3 g=pow(texture(G,uv).rgb,vec3(1.6))*lit;vec2 q=vec2(uv.x,1.-uv.y);vec2 a=texture(Ac,q).rg*expo;
      vec2 b=1.-exp(-a*.55);b=pow(b,vec2(.85));vec3 r=mix(vec3(1.1,.02,.10),vec3(1.7,.50,.52),b.x*b.x*b.x)*b.x*1.25;vec3 y=mix(vec3(1.0,.34,.01),vec3(1.6,1.0,.36),b.y*b.y*b.y)*b.y*1.1;
      float e=smoothstep(0.,.06,uv.x)*smoothstep(1.,.94,uv.x)*smoothstep(0.,.08,uv.y)*smoothstep(1.,.92,uv.y);c=vec4((g*(1.-.55*max(b.x,b.y))+r+y)*e,1.);}`);
    this.vE=gl.createVertexArray();
    const SEG=`uniform sampler2DArray H;uniform int K,PW,PH,head,amb,half_;uniform mat4 M;uniform vec2 res;uniform vec3 wid;uniform vec3 br;out vec4 col;out float side;
    void main(){int n=gl_InstanceID/(K-1),s=gl_InstanceID%(K-1);ivec2 q=ivec2(n%PW,n/PW);
      vec4 a=texelFetch(H,ivec3(q,(head-s+K)%K),0),b=texelFetch(H,ivec3(q,(head-s-1+K)%K),0);
      float ga=floor(a.w/1024.),gb=floor(b.w/1024.);if(a.w<1024.||ga!=gb||length(a.xy-b.xy)>.3){gl_Position=vec4(2.,2.,2.,1.);return;}
      float t=float(gl_VertexID>>1),sd=float(gl_VertexID&1)*2.-1.;vec4 A=M*vec4(a.xyz,1.),B=M*vec4(b.xyz,1.);if(A.w<.03||B.w<.03){gl_Position=vec4(2.,2.,2.,1.);return;}
      vec2 d=(A.xy/A.w-B.xy/B.w)*res;float L=length(d);d=L>1e-4?d/L:vec2(1.,0.);vec2 m=vec2(-d.y,d.x);vec4 P=mix(A,B,t);
      float age=(float(s)+t)/float(K-1),sp=mod(a.w,64.),f=floor(mod(a.w,1024.)/64.)/15.;int k=n<amb?0:n<amb+half_?1:2;
      float tap=pow(1.-age,1.35),w=(k==0?wid.x:wid.y)*(.45+.55*tap)*wid.z;
      P.xy+=m*sd*(w+1.)/res*P.w;side=sd*(w+1.);
      vec3 c;if(k==0){float q=smoothstep(3.,27.,sp);c=mix(vec3(.05,.30,.36),vec3(.30,.86,.90),smoothstep(0.,.55,q));c=mix(c,vec3(1.,1.02,1.),smoothstep(.5,1.,q));c*=br.x*(.10+1.15*q*q+.25*q)*f;}
      else if(k==1)c=mix(vec3(1.5,.02,.13),vec3(2.0,.42,.46),pow(tap,7.))*br.y*f;else c=mix(vec3(1.25,.40,.01),vec3(1.9,1.05,.32),pow(tap,7.))*br.z*f;
      col=vec4(c*tap,w);gl_Position=P;}`;
    this.pS=this.prog(SEG,`in vec4 col;in float side;out vec4 c;void main(){float a=clamp(col.a+.5-abs(side),0.,1.);c=vec4(col.rgb*a,1.);}`);
    // stations: soft discs and rings lying on the map
    this.pD=this.prog(`layout(location=0)in vec4 a;layout(location=1)in vec4 b;uniform mat4 M;out vec2 q;out vec4 v;void main(){q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;v=b;float r=a.w;gl_Position=M*vec4(a.xy+q*r,a.z,1.);}`,
    `in vec2 q;in vec4 v;out vec4 c;void main(){float d=length(q);if(d>1.)discard;float k=v.a;float g;if(k<.5)g=pow(1.-d,2.2)+smoothstep(.16,.10,d)*1.3;else g=smoothstep(.06,.0,abs(d-.9))*.9+pow(1.-d,3.)*.9;c=vec4(v.rgb*g,1.);}`);
    this.bD=gl.createBuffer();this.vD=gl.createVertexArray();gl.bindVertexArray(this.vD);gl.bindBuffer(gl.ARRAY_BUFFER,this.bD);this.dd=new Float32Array(900*8);gl.bufferData(gl.ARRAY_BUFFER,this.dd.byteLength,gl.DYNAMIC_DRAW);for(const i of[0,1]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,i*16);gl.vertexAttribDivisor(i,1)}
    this.pAcc=this.prog(`layout(location=0)in vec4 a;layout(location=1)in float k;uniform vec4 ext;uniform float px;out vec2 t;out float s;void main(){vec2 A=(a.xy-ext.xy)/ext.zw,B=(a.zw-ext.xy)/ext.zw,d=B-A;d=length(d)>1e-7?normalize(d):vec2(1.,0.);float e=float(gl_VertexID>>1);s=float(gl_VertexID&1)*2.-1.;vec2 p=mix(A,B,e)+vec2(-d.y,d.x)*s*px;t=k<.5?vec2(1.,0.):vec2(0.,1.);gl_Position=vec4(p*2.-1.,0.,1.);}`,`in vec2 t;in float s;uniform float k;out vec4 c;void main(){c=vec4(t*k*.14*(1.-abs(s)*.8),0.,1.);}`);
    this.ab=new Float32Array((this.PW*this.PH)*5);this.bAcc=gl.createBuffer();this.vAcc=gl.createVertexArray();gl.bindVertexArray(this.vAcc);gl.bindBuffer(gl.ARRAY_BUFFER,this.bAcc);gl.bufferData(gl.ARRAY_BUFFER,this.ab.byteLength,gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,4,gl.FLOAT,false,20,0);gl.vertexAttribDivisor(0,1);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,1,gl.FLOAT,false,20,16);gl.vertexAttribDivisor(1,1);
    const FS='out vec2 uv;void main(){uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(uv*2.-1.,0.,1.);}';
    this.pB=this.prog(FS,'in vec2 uv;out vec4 c;uniform sampler2D T;uniform vec2 d;uniform float th;void main(){vec3 s=texture(T,uv).rgb*.227;float w[4]=float[4](.1946,.1216,.054,.0162);for(int i=1;i<5;i++)s+=(texture(T,uv+d*float(i)).rgb+texture(T,uv-d*float(i)).rgb)*w[i-1];c=vec4(max(s-th,0.),1.);}');
    this.pC=this.prog(FS,`in vec2 uv;out vec4 c;uniform sampler2D T,B1,B2;uniform float fade,t;uniform vec2 bl;float r(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){vec3 x=texture(T,uv).rgb+texture(B1,uv).rgb*bl.x+texture(B2,uv).rgb*bl.y;x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);x=pow(clamp(x,0.,1.),vec3(1./2.2));vec2 q=uv-.5;x*=1.-dot(q,q)*.55;x+=(r(uv*999.+t)-.5)/160.;c=vec4(x*fade,1.);}`)}
  size(w,h){if(this.w===w&&this.hh===h)return;const gl=this.gl;for(const k of['s','b1','b1t','b2','b2t'])if(this[k]){gl.deleteTexture(this[k].t);gl.deleteFramebuffer(this[k].f)}
    this.w=w;this.hh=h;this.cv.width=w;this.cv.height=h;this.s=this.fbo(w,h);const a=[w>>2,h>>2],b=[w>>4,h>>4];this.b1=this.fbo(...a);this.b1t=this.fbo(...a);this.b2=this.fbo(...b);this.b2t=this.fbo(...b)}
  // L: lit, expo, wind, red, amber, stations, fade
  draw(cam,L){
    const gl=this.gl,o=this.o,w=this.w,h=this.hh,M=this.M=camMat(cam,w/h),T=(u,t,i,k=gl.TEXTURE_2D)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(k,t);gl.uniform1i(u,i)};
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.s.f);gl.viewport(0,0,w,h);gl.clearColor(.002,.006,.008,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
    let p=this.pG;gl.useProgram(p);gl.uniformMatrix4fv(this.u(p,'M'),false,M);gl.uniform4f(this.u(p,'ext'),GX0,GY1,GX1-GX0,GY0-GY1);gl.uniform1f(this.u(p,'hz'),HZ);gl.uniform1f(this.u(p,'lit'),L.lit);gl.uniform1f(this.u(p,'expo'),L.expo);
    T(this.u(p,'H'),this.tH,1);T(this.u(p,'G'),this.tG,2);T(this.u(p,'Ac'),L.ac||this.acc.t,3);gl.bindVertexArray(this.vG);gl.drawElements(gl.TRIANGLES,this.nG,gl.UNSIGNED_INT,0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
    // stations
    const d=this.dd;let n=0;const add=(x,y,z,r,c,k)=>{if(n<900){d.set([x,y,z,r,...c,k],n*8);n++}},R=mw=>.0026*Math.sqrt(Math.max(0,mw)),hh=this.h,q=L.st;
    if(q>0)for(const s of this.st){const g=this.at(s.g,hh)*2,x=this.at(s.d,hh)*2,u=this.at(s.u,hh)*2;
      if(g>4)add(s.x,s.y,.004,R(g),[.25*q,.95*q,.78*q],0);
      if(x>4&&L.ring!==0){const k=q*(L.ring??1);add(s.x,s.y,.005,R(x+Math.max(0,g)),[1.5*k,.09*k,.22*k],1)}
      if(u>4)add(s.x,s.y,.004,R(u),[1.35*q,.62*q,.10*q],0)}
    if(n){p=this.pD;gl.useProgram(p);gl.uniformMatrix4fv(this.u(p,'M'),false,M);gl.bindVertexArray(this.vD);gl.bindBuffer(gl.ARRAY_BUFFER,this.bD);gl.bufferSubData(gl.ARRAY_BUFFER,0,d.subarray(0,n*8));gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n)}
    // streaks
    if(L.wind+L.red+L.amber>0){p=this.pS;gl.useProgram(p);T(this.u(p,'H'),this.hist,0,gl.TEXTURE_2D_ARRAY);gl.uniformMatrix4fv(this.u(p,'M'),false,M);const i=(k,v)=>gl.uniform1i(this.u(p,k),v);i('K',o.layers);i('PW',this.PW);i('PH',this.PH);i('head',this.head);i('amb',o.amb);i('half_',(this.N-o.amb)>>1);
      const px=Math.min(w,h*.8)/1080;gl.uniform2f(this.u(p,'res'),w/2,h/2);gl.uniform3f(this.u(p,'wid'),.75,1.15,px);gl.uniform3f(this.u(p,'br'),L.wind,L.red,L.amber);gl.bindVertexArray(this.vE);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.N*(o.layers-1))}
    gl.disable(gl.BLEND);gl.bindVertexArray(this.vE);
    const blur=(src,dst,dx,dy,th)=>{gl.bindFramebuffer(gl.FRAMEBUFFER,dst.f);gl.viewport(0,0,dst.w,dst.h);gl.useProgram(this.pB);T(this.u(this.pB,'T'),src.t,0);gl.uniform2f(this.u(this.pB,'d'),dx/dst.w,dy/dst.h);gl.uniform1f(this.u(this.pB,'th'),th);gl.drawArrays(gl.TRIANGLES,0,3)};
    blur(this.s,this.b1t,1,0,.12);blur(this.b1t,this.b1,0,1,0);blur(this.b1,this.b2t,1.3,0,0);blur(this.b2t,this.b2,0,1.3,0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);p=this.pC;gl.useProgram(p);T(this.u(p,'T'),this.s.t,0);T(this.u(p,'B1'),this.b1.t,1);T(this.u(p,'B2'),this.b2.t,2);gl.uniform2f(this.u(p,'bl'),.28,.30);gl.uniform1f(this.u(p,'fade'),L.fade);gl.uniform1f(this.u(p,'t'),this.frame%97);gl.drawArrays(gl.TRIANGLES,0,3)}
  // the whole week's long exposure, kept as a picture (8 bits a channel)
  exposure(img){const gl=this.gl,c=document.createElement('canvas'),n=c.width=c.height=img.width,x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0);const d=x.getImageData(0,0,n,n).data,f=new Float32Array(n*n*4);for(let i=0;i<n*n;i++)for(let k=0;k<2;k++)f[i*4+k]=-Math.log(1-d[i*4+k]/256)*50;
    const a=this.fbo(n,n);gl.bindTexture(gl.TEXTURE_2D,a.t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,n,n,0,gl.RGBA,gl.FLOAT,f);return a.t}
  // where a place on the map is on the screen, 0..1
  project(x,y,z=0){const M=this.M,w=M[3]*x+M[7]*y+M[11]*z+M[15];return[(M[0]*x+M[4]*y+M[8]*z+M[12])/w*.5+.5,.5-(M[1]*x+M[5]*y+M[9]*z+M[13])/w*.5]}
}
(async()=>{const $=i=>document.getElementById(i),cl=(x,a,b)=>Math.max(a,Math.min(b,x));let A,E,ex;
const im=u=>new Promise((r,j)=>{const i=new Image;i.onload=()=>r(i);i.onerror=j;i.src=u});
try{const S={wind:'wind.bin',data:'data.json',ground:'ground.jpg',height:'height.png',exposure:'exposure.png'};for(const k in S)S[k]='wind-week/'+S[k];
  const buf=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(u+' '+r.status);return new Uint8Array(await r.arrayBuffer())};
  const[w,d,g,h,x]=await Promise.all([buf(S.wind),buf(S.data),im(S.ground),im(S.height),im(S.exposure)]);A={wind:new Int8Array(w.buffer),data:JSON.parse(new TextDecoder().decode(d)),ground:g,height:h};
  const small=Math.min(innerWidth,innerHeight)<600;E=new Engine($('c'),A,{amb:small?5000:11000,layers:small?13:16,mesh:small?220:420,acc:64});ex=E.exposure(x);
}catch(e){console.error(e);$('msg').textContent=document.createElement('canvas').getContext('webgl2')?'The week did not load. Reload the page to try again.':'This picture needs a browser with WebGL 2. Try a recent Chrome, Edge, Safari or Firefox.';return}
const V0=()=>innerWidth<innerHeight?{x:.1,y:.12,d:2.7,tilt:.55,rot:.03,sy:-.02}:{x:.08,y:.1,d:2.25,tilt:.62,rot:.03,sy:-.02};let V=V0(),G={...V},play=!matchMedia('(prefers-reduced-motion: reduce)').matches,whole=false,wf=0,on={w:1,r:1,y:1},f={w:1,r:1,y:1},dpr=Math.min(devicePixelRatio||1,1.75),slow=0;
const HPS=2.6;
function seek(h){E.reset(h-24);while(E.h<h-3)E.step(.25);while(E.h<h-.01)E.step(.0625)}
function clock(h){const u=new Date(Date.UTC(2026,9,21,23)+h*36e5),l=new Date(+u+(h<74?36e5:0)),p=n=>String(n).padStart(2,'0');return l.toUTCString().slice(0,3)+' '+l.getUTCDate()+' Oct, '+p(l.getUTCHours())+':'+(l.getUTCMinutes()<30?'00':'30')}
function spark(h){const c=$('sp'),r=c.getBoundingClientRect(),q=Math.min(2,devicePixelRatio||1),W=Math.round(r.width*q),H=Math.round(r.height*q);if(c.width!==W||c.height!==H){c.width=W;c.height=H}const x=c.getContext('2d'),D=A.data.tot,mid=H/2,k=mid/4300,X=i=>i/338*W;x.clearRect(0,0,W,H);
  for(const a of[.3,1]){x.save();x.beginPath();x.rect(0,0,a===1?cl(h/169,0,1)*W:W,H);x.clip();x.globalAlpha=a;for(const[s,c2,g]of[[D.u,'#ffb63c',-q],[D.d,'#ff4468',q]]){x.fillStyle=c2;x.beginPath();x.moveTo(0,mid+g);for(let i=0;i<338;i++){x.lineTo(X(i),mid+g+g/q*s[i]*k);x.lineTo(X(i+1),mid+g+g/q*s[i]*k)}x.lineTo(W,mid+g);x.fill()}x.restore()}
  x.fillStyle='#fff';x.fillRect(cl(h/169,0,1)*W-1.5*q,0,3*q,H)}
let hov=null;const ov=$('ov');
function label(h){const w=innerWidth,H=innerHeight,q=Math.min(2,devicePixelRatio||1);if(ov.width!==Math.round(w*q)||ov.height!==Math.round(H*q)){ov.width=Math.round(w*q);ov.height=Math.round(H*q)}const x=ov.getContext('2d');x.setTransform(q,0,0,q,0,0);x.clearRect(0,0,w,H);if(!hov||whole)return;
  let b=null,bd=26;for(const s of E.st){const p=E.project(s.x,s.y,.005),d=Math.hypot(p[0]*w-hov[0],p[1]*H-hov[1]);if(d<bd){bd=d;b=[s,p]}}if(!b)return;const[s,p]=b,mw=k=>Math.round(E.at(s[k],h)*2/5)*5,L=[s.n];if(s.g)L.push(mw('g').toLocaleString('en-GB')+' MW made');if(s.d)L.push(mw('d').toLocaleString('en-GB')+' MW turned down');if(s.u)L.push(mw('u').toLocaleString('en-GB')+' MW turned up');
  x.font='600 15px In,sans-serif';const tw=Math.max(...L.map(l=>x.measureText(l).width))+24,th=L.length*20+14,X=cl(p[0]*w+16,8,w-tw-8),Y=cl(p[1]*H-th/2,8,H-th-8);x.strokeStyle='#fff';x.lineWidth=2;x.beginPath();x.arc(p[0]*w,p[1]*H,9,0,7);x.stroke();x.fillStyle='#02090ce6';x.beginPath();x.roundRect(X,Y,tw,th,10);x.fill();x.textBaseline='middle';L.forEach((l,i)=>{x.font=(i?'500':'600')+' 15px In,sans-serif';x.fillStyle=i?'#cfe2e2':'#fff';x.fillText(l,X+12,Y+17+i*20)})}
// drag to turn, two fingers or wheel to zoom, shift-drag to move
const pt=new Map();let pin=0;const c=$('c');
c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);pt.set(e.pointerId,[e.clientX,e.clientY]);pin=0};
c.onpointermove=e=>{hov=[e.clientX,e.clientY];const p=pt.get(e.pointerId);if(!p)return;const dx=e.clientX-p[0],dy=e.clientY-p[1];pt.set(e.pointerId,[e.clientX,e.clientY]);
  if(pt.size===1&&!e.shiftKey){G.rot+=dx*.004;G.tilt=cl(G.tilt-dy*.004,0,1.2)}else{const k=G.d/innerHeight*.62/Math.max(1,pt.size);const sr=Math.sin(G.rot),cr=Math.cos(G.rot);G.x=cl(G.x-(dx*cr-dy*sr)*k,-.9,.9);G.y=cl(G.y+(dy*cr+dx*sr)*k,-.8,.9);if(pt.size===2){const[a,b]=[...pt.values()],D=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pin)G.d=cl(G.d*pin/D,.7,3.4);pin=D}}};
c.onpointerup=c.onpointercancel=e=>{pt.delete(e.pointerId);pin=0};c.onpointerleave=()=>hov=null;
c.addEventListener('wheel',e=>{e.preventDefault();G.d=cl(G.d*Math.exp(e.deltaY*.0012),.7,3.4)},{passive:false});
c.onkeydown=e=>{const k={ArrowLeft:()=>G.rot-=.12,ArrowRight:()=>G.rot+=.12,ArrowUp:()=>G.tilt=cl(G.tilt-.08,0,1.2),ArrowDown:()=>G.tilt=cl(G.tilt+.08,0,1.2),'+':()=>G.d=cl(G.d*.88,.7,3.4),'=':()=>G.d=cl(G.d*.88,.7,3.4),'-':()=>G.d=cl(G.d/.88,.7,3.4),' ':()=>$('play').click()}[e.key];if(k){e.preventDefault();k()}};
const tog=(b,k)=>$(b).onclick=()=>{on[k]^=1;$(b).setAttribute('aria-pressed',!!on[k])};tog('bw','w');tog('br','r');tog('by','y');
$('bx').onclick=()=>{whole=!whole;$('bx').setAttribute('aria-pressed',whole);$('lede').textContent=whole?'Every coloured streak’s path, all seven days together. Red: 671 GWh of wind turned down. Amber: 647 GWh of gas turned up.':'22 to 28 October 2026. Every streak moves at the wind’s own speed. Each coloured streak is 20 MWh.';G=whole?{...V0(),tilt:.08,d:innerWidth<innerHeight?3.1:2.5,rot:0}:V0()};
const setPlay=v=>{play=v;$('play').textContent=v?'Pause':'Play'};$('play').onclick=()=>{if(!play&&E.h>=168.9){seek(0)}setPlay(!play)};$('home').onclick=()=>{G=V0();if(whole)$('bx').click()};
let sk=null;$('seek').oninput=e=>{sk=+e.target.value};$('seek').onchange=()=>{if(sk!=null){seek(sk);sk=null}if(whole)$('bx').click()};
seek(22);setPlay(play);$('msg').remove();let last=performance.now(),tick=0;
(function loop(now){requestAnimationFrame(loop);const ms=now-last;last=now;if(document.hidden||!(ms>=0))return;const dt=Math.min(.08,ms/1e3);
  slow=slow*.95+ms*.05;if(++tick>90&&slow>34&&dpr>.6){dpr=Math.max(.6,dpr*.8);tick=0;slow=20}
  for(const k in V)V[k]+=(G[k]-V[k])*Math.min(1,dt*6);for(const k in f)f[k]+=(on[k]-f[k])*Math.min(1,dt*6);wf+=((whole?1:0)-wf)*Math.min(1,dt*2.5);
  if(play&&sk==null&&!whole&&E.h<169){E.step(HPS*dt);if(E.h>=169)setPlay(false)}
  const w=Math.round(innerWidth*dpr),h=Math.round(innerHeight*dpr);E.size(w,h);const o=1-wf;
  E.draw(V,{lit:1.2-.35*wf,expo:.011*wf,ac:ex,wind:.42*f.w*o,red:.42*f.r*o,amber:.32*f.y*o,st:.7*o,ring:f.r,fade:1});
  const hh=whole?168.99:cl(sk??E.h,0,168.99);$('clock').innerHTML=whole?'Seven days<small>22 to 28 October</small>':clock(hh)+'<small>London time</small>';$('fd').innerHTML=Math.round(E.total('d',whole?169:hh)/1e3)+' GWh<small>wind turned down so far</small>'.replace(whole?' so far':'~','');$('fu').innerHTML=Math.round(E.total('u',whole?169:hh)/1e3)+' GWh<small>gas turned up so far</small>'.replace(whole?' so far':'~','');
  if(document.activeElement!==$('seek')||play)if(sk==null)$('seek').value=hh;$('seek').setAttribute('aria-valuetext',clock(hh));spark(hh);label(hh)})(last);
})()
