// Source topology only. Render meshes, bbox and schematic bore defaults are not engineering ports.
export const TYPE_MAP = Object.freeze({ PIPE:'PIPE', TUBI:'PIPE', ELBO:'ELBOW', ELBOW:'ELBOW', BEND:'ELBOW', TEE:'TEE',
  FLAN:'FLANGE', FLANGE:'FLANGE', FBLI:'FLANGE', VALV:'VALVE', VALVE:'VALVE', GASK:'GASKET', GASKET:'GASKET',
  REDU:'REDUCER', REDUCER:'REDUCER', OLET:'OLET', WELDOLET:'OLET', SOCKOLET:'OLET', RIGID:'RIGID', INST:'RIGID', PCOM:'RIGID',
  ATTA:'SUPPORT', SUPPORT:'SUPPORT' });
export const text = value => String(value ?? '').trim();
export const upper = value => text(value).toUpperCase();
export function numeric(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  if (typeof value === 'string') {
    const m = value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(?:mm)?$/i);
    if (!m) return null;
    value = Number(m[1]);
  }
  if(typeof value!=='number')return null;
  const n = value;
  return Number.isFinite(n) ? n : null;
}
export function sourcePoint(value) {
  if (typeof value === 'string') {
    try { value=JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object') return null;
  const p=Array.isArray(value) ? value : [value.x ?? value.X, value.y ?? value.Y, value.z ?? value.Z];
  const nums=p.map(numeric);
  return nums.length===3 && nums.every(n=>n!==null) ? nums : null;
}
export const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function unit(a){const n=Math.hypot(...a);return n>0?mul(a,1/n):null;}
export function sourceAxes(model) {
  const u=upper(model?.source?.units), basis=text(model?.source?.coordinateBasis);
  const scale={MM:1,M:1000,CM:10,IN:25.4,FT:304.8}[u];
  // ATT stage builder explicitly uses Cartesian millimetres with source E/N/U
  // (Z up). Other sources must state the up axis; never guess from a rendered view.
  const up=model?.source?.axes?.up ?? model?.source?.upAxis ?? (basis==='att-managed-hierarchy'?'+Z':null);
  if (!scale || !['+Z','+Y'].includes(up)) throw Error('UXML export requires known source coordinate units and up axis. Load a topology-bearing managed/ATT Stage JSON (or explicitly state source.axes.up).');
  if (basis==='att-managed-hierarchy' && u!=='MM') throw Error('ATT-managed hierarchy source coordinates must be mm.');
  const transform=p=>p && (up==='+Z' ? p.map(v=>v*scale):[p[0]*scale,-p[2]*scale,p[1]*scale]);
  return {transform, axes:{version:'uxml-axes/1',stored:{id:'PSI116_XYZ_MM',up:'+Z',unit:'mm'},source:{format:basis||'3DV Stage JSON',up,map:up==='+Z'?'X,Y,Z':'X,-Z,Y',plantNorth:null}}};
}
export function sectionFromAttributes(attrs) {
  const first=(keys)=>{for(const key of keys){const val=numeric(attrs[key]);if(val!==null)return val;}return null;};
  const od=first(['OUTSIDE_DIAMETER_MM','OD_MM','DIAMETER_MM']) ?? (/mm\s*$/i.test(text(attrs.OUTSIDE_DIAMETER))?numeric(attrs.OUTSIDE_DIAMETER):null);
  const wall=first(['WALL_THICKNESS_MM','WALL_MM']) ?? (/mm\s*$/i.test(text(attrs.WALL_THICK))?numeric(attrs.WALL_THICK):null);
  const nominalBore=first(['ABORE','BORE','LBORE','HBOR']);
  const diameter=od>0?od:null;
  const thickness=diameter && wall>0 && 2*wall<diameter?wall:null;
  const material=text(attrs['MATERIAL-NAME']??attrs.MATERIAL_NAME??attrs.MATERIAL)||null;
  return {diameter,thickness,material,nominalBore:nominalBore>0?nominalBore:null,
    sectionUnavailable:diameter===null||thickness===null, schedule:text(attrs.SCHEDULE)||null};
}
// A circle tangent to APOS->POS and POS->LPOS is only asserted where the two
// measured tangent takeouts agree and the reconstructed endpoint agrees.
export function circularElbow(start,corner,end,tolerance=0.01) {
  if (!corner) return null;
  const l1=distance(start,corner),l2=distance(corner,end);
  if (l1<0.001||l2<0.001||Math.abs(l1-l2)>Math.max(tolerance,Math.max(l1,l2)*1e-6)) return null;
  const a=unit(sub(corner,start)),b=unit(sub(end,corner)),n=unit(cross(a,b));
  const sweep=Math.acos(Math.max(-1,Math.min(1,dot(a,b))));
  if (!n||sweep<0.001||Math.PI-sweep<0.001) return null;
  const radius=(l1+l2)/2/Math.tan(sweep/2),center=add(start,mul(cross(n,a),radius));
  if (!(radius>0)||!Number.isFinite(radius)||Math.abs(distance(center,end)-radius)>2*tolerance) return null;
  return {bendRadiusMm:radius,arc:{centerMm:center,normal:n,sweepRad:sweep},sourceCornerMm:corner};
}
export function pointOnStraight(p,a,b) {
  const ab=sub(b,a), len2=dot(ab,ab);
  if (!(len2>0)) return null;
  const t=dot(sub(p,a),ab)/len2;
  return t>0&&t<1&&distance(p,add(a,mul(ab,t)))<=0.001 ? t : null;
}
