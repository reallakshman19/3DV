// Writes four RVM files the way AVEVA does: matrices scaled 0.001, so world coordinates are metres. args: folder
// shapes.rvm = one of every shape, extra-record.rvm = the same with an INSU record before the last pipe,
// known.rvm = a short 114.3 mm line: 3 pipes, elbow, tee, valve, reducer and a support
// e3d-forms.rvm = the ways of writing seen in real E3D exports: elbows held twice, gaskets as empty items, parts and
// supports named by their tag, a blind drawn as faces, and names that fill their last word with text behind them
import {writeFileSync} from 'node:fs';
const folder=process.argv.at(-1);let chunks=[];
const te=new TextEncoder();const cat=a=>{const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){o.set(x,i);i+=x.length}return o};
const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b},f32=x=>{const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,x);return b};
const wstr=s=>{const a=[...te.encode(s),0];while(a.length%4)a.push(0);return cat([u32(a.length/4),Uint8Array.from(a)])};
const tag=t=>{t=(t+'    ').slice(0,4);const o=new Uint8Array(16);for(let i=0;i<4;i++)o[i*4+3]=t.charCodeAt(i);return o};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,s)=>a.map(v=>v*s),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=a=>Math.hypot(...a),nrm=a=>mul(a,1/len(a));
const frame=z=>{z=nrm(z);const r=Math.abs(z[1])<.9?[0,1,0]:[1,0,0],x=nrm(cross(r,z));return[x,cross(z,x),z]};
let origin=0; // 100000 is the bytes 'G', 0xC3, 'P', 0: a reader that runs past the end of a name shows that G
const full=s=>{const a=[...te.encode(s)];return a.length%4?wstr(s):cat([u32(a.length/4),Uint8Array.from(a)])};
const open=n=>chunks.push(['CNTB',cat([u32(2),origin?full(n):wstr(n),...[origin,0,0].map(f32),u32(1)])]),close=()=>chunks.push(['CNTE',u32(1)]);
const K=.001;const prim=(k,ax,c,bb,p)=>chunks.push(['PRIM',cat([u32(1),u32(k),...ax.flat().map(v=>f32(v*K)),...c.map(v=>f32(v*K)),...bb.map(f32),...p.map(f32)])]);
const cyl=(a,b,r)=>{const d=sub(b,a),L=len(d);prim(8,frame(d),mul(add(a,b),.5),[-r,-r,-L/2,r,r,L/2],[r,L])};
const snout=(a,b,r1,r2)=>{const d=sub(b,a),h=len(d),m=Math.max(r1,r2);prim(7,frame(d),mul(add(a,b),.5),[-m,-m,-h/2,m,m,h/2],[r1,r2,h,0,0,0,0,0,0])};
const torus=(s,corner,e,r)=>{const u=nrm(sub(corner,s)),v=nrm(sub(e,corner)),be=Math.acos(dot(u,v)),R=len(sub(corner,s))/Math.tan(be/2),bis=nrm(sub(v,u)),O=add(corner,mul(bis,R/Math.cos(be/2))),X=nrm(sub(s,O)),er=nrm(sub(e,O)),Z=nrm(cross(X,er));prim(4,[X,cross(Z,X),Z],O,[-(R+r),-(R+r),-r,R+r,R+r,r],[R,r,be])};
const file=(name,fill)=>{chunks=[['HEAD',cat([u32(2),wstr('AVEVA'),wstr(''),wstr('d'),wstr('u'),wstr('UTF-8')])],['MODL',cat([u32(1),wstr('P'),wstr('M')])]];fill();chunks.push(['END:',cat([u32(1)])]);let pos=0;const parts=[];for(const[t,b]of chunks){pos+=24+b.length;parts.push(tag(t),u32(pos),u32(1),b)}writeFileSync(`${folder}/${name}`,cat(parts));console.log(name,pos,'bytes')};
function line(){
const OD=114.3,r=OD/2,B='/LINE-1/B1';
open('/SITE');open('/ZONE');open('/LINE-1');open(B);
cyl([0,0,1000],[1000,0,1000],r);cyl([1152,152,1000],[1152,1000,1000],r);cyl([1152,1210,1000],[1152,2000,1000],r);           // implied tube, in the branch itself
open('ELBOW 1 of BRANCH '+B);torus([1000,0,1000],[1152,0,1000],[1152,152,1000],r);close();
open('TEE 1 of BRANCH '+B);cyl([1152,1000,1000],[1152,1210,1000],r);cyl([1152,1105,1000],[1152,1105,1105],r);close();
open('VALVE 1 of BRANCH '+B);snout([1152,2000,1000],[1152,2150,1000],r,20);snout([1152,2150,1000],[1152,2300,1000],20,r);cyl([1152,2150,1000],[1152,2150,1300],15);close();
open('REDUCER 1 of BRANCH '+B);snout([1152,2300,1000],[1152,2402,1000],r,44.45);close();
open('ATTACHMENT 1 of BRANCH '+B);prim(2,frame([0,0,1]),[500,0,900],[-50,-50,-40,50,50,40],[100,100,80]);close();
close();close();close();close();
}
function e3dForms(){
origin=100000;const r=57.15,B='/LINE-2/B1',C='/LINE-2/B2',at=y=>[1152,y,1000],part=(name,fill=()=>{})=>{open(name);fill();close()};
const flange=(rim,face,weld)=>{cyl(at(rim),at(face),110);snout(at(rim),at(weld),70,r)};
const box=(a,b,h)=>{const q=[[-h,a,-h],[h,a,-h],[h,b,-h],[-h,b,-h],[-h,a,h],[h,a,h],[h,b,h],[-h,b,h]],faces=[[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];chunks.push(['PRIM',cat([u32(1),u32(11),...frame([0,0,1]).flat().map(v=>f32(v*K)),...[1152,0,1000].map(v=>f32(v*K)),...[-h,a,-h,h,b,h].map(f32),u32(6),...faces.flatMap(f=>[u32(1),u32(4),...f.flatMap(i=>[...q[i],0,0,1].map(f32))])])])};
open('/SITE');open('/LINE-2');open(B);
cyl([0,0,1000],[500,0,1000],r);cyl([500,0,1000],[1000,0,1000],r);cyl(at(563),at(900),r);
part('/S-1',()=>{cyl([500,0,1000],[501,0,1000],100)});
part('ELBOW 1 of BRANCH '+B,()=>{for(let i=0;i<2;i++)torus([1000,0,1000],[1152,0,1000],at(152),r)});
part('FLANGE 1 of BRANCH '+B,()=>flange(204,228,152));part('GASKET 1 of BRANCH '+B);
part('/VALVE-12',()=>{cyl(at(231),at(255),110);cyl(at(255),at(437),60);cyl(at(437),at(461),110);cyl(at(346),[1152,346,1600],20)});
part('GASKET 2 of BRANCH '+B);part('PCOMPONENT 1 of BRANCH '+B,()=>box(464,484,90));part('GASKET 3 of BRANCH '+B);
part('FLANGE 2 of BRANCH '+B,()=>flange(511,487,563));
part('WELD 1 of BRANCH '+B,()=>{cyl([1052,700,900],[1252,700,1100],.5);cyl([1052,700,1100],[1252,700,900],.5)});
part('FLANGE 3 of BRANCH '+B,()=>flange(952,976,900));
close();open(C);
cyl(at(1055),at(1500),r);
part('GASKET 1 of BRANCH '+C);part('FLANGE 1 of BRANCH '+C,()=>flange(1003,979,1055));
part('FLANGE 2 of BRANCH '+C,()=>flange(1552,1576,1500));part('GASKET 2 of BRANCH '+C);
close();close();close();origin=0;
}
function shapes(extra){
open('/SITE');let n=0;const at=()=>[2000*n++,0,1000];const Zax=frame([0,0,1]);
const g=(name,f)=>{open(name);f(at());close()};
g('1 PYRAMID',c=>prim(1,Zax,c,[-200,-200,-150,200,200,150],[400,400,200,200,0,0,300]));
g('2 BOX tilted',c=>prim(2,frame([1,0,1]),c,[-100,-150,-200,100,150,200],[200,300,400]));
g('3 RECT TORUS',c=>prim(3,Zax,c,[0,0,-50,300,300,50],[200,300,100,Math.PI/2]));
g('4 ELBOW',c=>prim(4,Zax,c,[0,0,-57.15,209.15,209.15,57.15],[152,57.15,Math.PI/2]));
g('5 ELLIPTICAL DISH',c=>prim(5,Zax,c,[-200,-200,0,200,200,100],[200,100]));
g('6 SPHERICAL DISH',c=>prim(6,Zax,c,[-200,-200,0,200,200,80],[200,80]));
g('7 CONCENTRIC REDUCER',c=>prim(7,Zax,c,[-84,-84,-70,84,84,70],[84.15,57.15,140,0,0,0,0,0,0]));
g('7 ECCENTRIC REDUCER',c=>prim(7,Zax,c,[-97,-84,-70,97,84,70],[84.15,57.15,140,27,0,0,0,0,0]));
g('7 MITRED END',c=>prim(7,Zax,c,[-57,-57,-150,57,57,150],[57.15,57.15,200,0,0,0,0,Math.PI/8,0]));
g('8 PIPE sloped',c=>prim(8,frame([1,1,.2]),c,[-57.15,-57.15,-300,57.15,57.15,300],[57.15,600]));
g('9 SPHERE',c=>prim(9,Zax,c,[-100,-100,-100,100,100,100],[200]));
g('10 LINE',c=>prim(10,Zax,c,[-300,0,0,300,0,0],[-300,300]));
const sq=(r,rev)=>{const p=[[-r,-r],[r,-r],[r,r],[-r,r]];return rev?p.reverse():p};
g('11 PLATE WITH HOLE',c=>{chunks.push(['PRIM',cat([u32(1),u32(11),...Zax.flat().map(v=>f32(v*K)),...c.map(v=>f32(v*K)),...[-200,-200,0,200,200,0].map(f32),u32(1),u32(2),...[sq(200),sq(100,true)].flatMap(l=>[u32(4),...l.flatMap(([x,y])=>[x,y,0,0,0,1].map(f32))])])])});
if(extra)chunks.push([extra,cat([u32(1),u32(8),...Zax.flat().map(v=>f32(v*K)),...at().map(v=>f32(v*K)),...[-90,-90,-300,90,90,300].map(f32),...[90,600].map(f32)])]);
g('8 PIPE after',c=>prim(8,Zax,c,[-50,-50,-300,50,50,300],[50,600]));
close();
}
file('shapes.rvm',()=>shapes(''));file('extra-record.rvm',()=>shapes('INSU'));file('known.rvm',line);file('e3d-forms.rvm',e3dForms);
