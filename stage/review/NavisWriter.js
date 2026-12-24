import { metresPerUnit } from '../render/StageUnits.js';
import { FIELD_OF_VIEW, navisEye, redlinePoint } from './NavisCamera.js';
import { reviewStatus } from './ReviewItems.js';

/**
 * Functionality: writes a review as a Navisworks exchange XML: each item is a viewpoint with its camera, clip box and comments,
 * and a tag has its mark too. Order, names and values follow nw-exchange-12.0.xsd and a file that Navisworks saved.
 * Parameters: review items and { fileName, units, modelBox, clipBoxOf(view), partBoxOf(ref) }. Boxes are [minX..maxZ].
 * Outputs: XML text. Hidden parts, selection, colours and explode have no place in the format.
 * Fallback: an item without a camera gets one that looks at its point, or at the model, from the south-east.
 */

export const SEVERITY_COLOURS = Object.freeze({ info: [0, 0.45, 1], warning: [1, 0.75, 0], high: [0.85, 0, 0] }); // Pure red is what Navisworks gives every mark.
const VIEWER = { radius: 0.3, height: 1.8, actual_height: 1.8, eye_height: 0.15 }, UPRIGHT = { a: 0, b: 0, c: 0, d: 1 };

export function writeNavisReview(items, source) {
  let comments = 0;
  const views = items.map((item) => { const text = viewXml(item, source, comments + 1); comments += 1 + remarks(item).length; return text; });
  const units = metresPerUnit(source.units) ? ` units="${String(source.units).trim().toLowerCase()}"` : '';
  return `<?xml version="1.0" encoding="UTF-8" ?>

<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://download.autodesk.com/us/navisworks/schemas/nw-exchange-12.0.xsd"${units} filename="${esc(source.fileName)}">
  <viewpoints>
${views.join('\n')}
  </viewpoints>
</exchange>
`;
}

// The guid of an item, always the same for it, so that the item is known again in a file that comes back.
export function navisGuid(id) {
  const own = String(id).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)?.[0];
  if (own) return own.toLowerCase();
  const hex = [1, 2, 3, 4].map((seed) => { let hash = 2166136261 ^ seed; for (const char of String(id)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619); return (hash >>> 0).toString(16).padStart(8, '0'); }).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function viewXml(item, source, firstComment) {
  const { units, modelBox } = source, metre = 1 / (metresPerUnit(units) || 1), view = item.view || viewOf(item, modelBox, metre), { camera } = view, parallel = view.projection === 'orthographic';
  const { eye, rotation } = navisEye(camera), size = modelBox ? Math.hypot(modelBox[3] - modelBox[0], modelBox[4] - modelBox[1], modelBox[5] - modelBox[2]) : camera.radius;
  const far = Math.max(camera.radius * 2, Math.hypot(...eye.map((value, axis) => value - (modelBox ? (modelBox[axis] + modelBox[axis + 3]) / 2 : value))) + size), height = parallel ? 2 * camera.radius * Math.tan(FIELD_OF_VIEW / 2) : FIELD_OF_VIEW;
  const viewer = Object.entries(VIEWER).map(([name, metres]) => `${name}="${num(metres * metre)}"`).join(' ');
  return `    <view name="${esc(item.kind === 'tag' ? `Tag View ${item.no}` : item.text)}" guid="${navisGuid(item.id)}">
      <viewpoint tool="none" render="shaded" lighting="headlight" focal="${num(camera.radius)}" linear="${num(Math.max(size / 10, metre))}" angular="${num(Math.PI / 4)}">
        <camera projection="${parallel ? 'ortho' : 'persp'}" near="${num(far / 1000)}" far="${num(far)}" aspect="${num(view.aspect || 16 / 9)}" height="${num(height)}">
          <position>${pos3f(eye)}</position>
          ${rotationXml(rotation)}
        </camera>
        <viewer ${viewer} avatar="construction_worker" camera_mode="first" first_to_third_angle="0.0000000000" first_to_third_distance="${num(3 * metre)}" first_to_third_param="1.0000000000" first_to_third_correction="1" collision_detection="0" auto_crouch="0" gravity="0" gravity_value="${num(9.8 * metre)}" terminal_velocity="${num(50 * metre)}"/>
        <up><vec3f x="0.0000000000" y="0.0000000000" z="1.0000000000"/></up>
      </viewpoint>
${clipXml(source.clipBoxOf(view))}
      <comments>
${commentsXml(item, firstComment)}
      </comments>${item.kind === 'tag' ? `
      <redlines>
        ${tagXml(item, firstComment, eye, rotation, parallel, source.partBoxOf(item.ref) || around(item.anchor, 0.05 * metre))}
      </redlines>` : ''}
    </view>`;
}

// The title is the first comment. Every comment has the present status, because Navisworks keeps one for each of them.
function commentsXml(item, first) {
  return [item, ...remarks(item)].map(({ by, at, text }, i) => {
    const time = new Date(at), date = { year: time.getFullYear(), month: time.getMonth() + 1, day: time.getDate(), hour: time.getHours(), minute: time.getMinutes(), second: time.getSeconds() };
    return `        <comment id="${first + i}" status="${reviewStatus(item)}"><user>${esc(by)}</user><body>${esc(text)}</body><createddate><date ${Object.entries(date).map(([name, value]) => `${name}="${value}"`).join(' ')}/></createddate></comment>`;
  }).join('\n');
}

function tagXml(item, id, eye, rotation, parallel, box) {
  const [red, green, blue] = SEVERITY_COLOURS[item.severity] || SEVERITY_COLOURS.info, anchor = xyz(item.anchor), mark = (point) => { const { x, y } = redlinePoint(point, eye, rotation, parallel); return `<pos2f x="${num(x)}" y="${num(y)}"/>`; };
  return `<rltag thickness="3" pattern="65535" id="${id}" commentid="${id}"><colour red="${num(red)}" green="${num(green)}" blue="${num(blue)}"/><pos1>${mark(anchor)}</pos1><pos2>${mark(xyz(item.labelPoint || item.anchor))}</pos2><pos3d>${pos3f(anchor)}</pos3d><bounds>${boxXml(box)}</bounds></rltag>`;
}

// Navisworks writes a box that is inside out when there is none.
function clipXml(box) {
  const none = [1, 1, 1, 0, 0, 0], planes = ['top', 'bottom', 'front', 'back', 'left', 'right'].map((side) => `<clipplane state="default" distance="0.0000000000" alignment="${side}"><plane distance="0.0000000000"><vec3f x="0.0000000000" y="1.0000000000" z="0.0000000000"/></plane></clipplane>`).join('');
  return `      <clipplaneset linked="0" current="0" mode="${box ? 'box' : 'planes'}" enabled="${box ? 1 : 0}"><range>${boxXml(none)}</range><clipplanes>${planes}</clipplanes><box>${boxXml(box || none)}</box><box-rotation>${rotationXml(UPRIGHT)}</box-rotation></clipplaneset>`;
}

function viewOf(item, box, metre) {
  const target = item.anchor ? xyz(item.anchor) : box ? [0, 1, 2].map((axis) => (box[axis] + box[axis + 3]) / 2) : [0, 0, 0];
  return { camera: { yaw: -Math.PI / 4, pitch: Math.PI / 6, radius: 3 * metre, target }, projection: 'perspective', clip: { mode: 'off' } };
}
function remarks(item) { return item.comments.filter((comment) => comment.text); }
function around(anchor, reach) { return [...xyz(anchor).map((value) => value - reach), ...xyz(anchor).map((value) => value + reach)]; }
function xyz({ x, y, z }) { return [x, y, z]; }
function rotationXml({ a, b, c, d }) { return `<rotation><quaternion a="${num(a)}" b="${num(b)}" c="${num(c)}" d="${num(d)}"/></rotation>`; }
function boxXml(box) { return `<box3f><min>${pos3f(box.slice(0, 3))}</min><max>${pos3f(box.slice(3))}</max></box3f>`; }
function pos3f([x, y, z]) { return `<pos3f x="${num(x)}" y="${num(y)}" z="${num(z)}"/>`; }
function num(value) { return value.toFixed(10); }
// Line breaks are kept in attributes too, and signs that XML cannot hold are left out.
function esc(value) { return String(value ?? '').replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '&#10;'); }
