/**
 * Functionality: checks a Navisworks exchange XML with viewpoints against the rules of Autodesk's nw-exchange-12.0.xsd: which
 * elements, in which order, with which attributes and values. Only the part about viewpoints is here.
 * Parameters: a parsed XML document.
 * Outputs: one line of text for each difference. None means that the file follows the schema.
 * Fallback: a file about something else, such as options or clashes, gives one line that says so.
 */

const POINT = { x: 'float', y: 'float', z: 'float' }, BOOL = ['0', '1'], REDLINE = { thickness: 'count', pattern: 'count' }, NAMED = { name: 'text', guid: 'text' };
const holds = (...content) => ({ content }), LINE = { attributes: REDLINE, content: ['colour', 'start', 'end'] };

// content lists the child elements in their order; ? marks one that may be missing. any: these, in any order and number.
const RULES = {
  exchange: { attributes: { units: ['m', 'cm', 'mm', 'ft', 'in', 'yrd', 'km', 'mi', 'um', 'mils', 'uin'], filename: 'text', filepath: 'text' }, content: ['viewpoints?'] },
  viewpoints: { any: ['view', 'viewfolder', 'animation', 'cutview'] },
  viewfolder: { attributes: NAMED, any: ['comments', 'view', 'viewfolder', 'animation', 'cutview', 'selectionset'] },
  animation: { attributes: NAMED, any: ['comments', 'view', 'viewfolder', 'animation', 'cutview'] },
  cutview: { attributes: NAMED, content: ['comments?', 'delay'] },
  view: { attributes: NAMED, content: ['viewpoint', 'clipplaneset?', 'comments?', 'redlines?'] },
  viewpoint: { attributes: { tool: 'text', render: ['textured', 'preview', 'shaded', 'wireframe', 'hiddenline'], lighting: ['none', 'user', 'headlight', 'full'], linear: 'float', angular: 'float', focal: 'float', fov: 'float' }, content: ['camera', 'viewer?', 'primitives?', 'up?', 'tilt?'] },
  camera: { attributes: { projection: ['persp', 'ortho'], near: 'float', far: 'float', aspect: 'float', height: 'float' }, content: ['position', 'rotation'] },
  viewer: { attributes: { radius: 'float', height: 'float', actual_height: 'float', eye_height: 'float', avatar: 'text', camera_mode: ['first', 'third'], first_to_third_angle: 'float', first_to_third_distance: 'float', first_to_third_param: 'float', first_to_third_correction: BOOL, collision_detection: BOOL, auto_crouch: BOOL, gravity: BOOL, gravity_value: 'float', terminal_velocity: 'float' } },
  primitives: { attributes: { polygons: BOOL, lines: BOOL, points: BOOL, snappoints: BOOL, text: BOOL } },
  tilt: { attributes: { min: 'float', max: 'float' } },
  rotation: holds('quaternion'), quaternion: { attributes: { a: 'float', b: 'float', c: 'float', d: 'float' } },
  position: holds('pos3f'), min: holds('pos3f'), max: holds('pos3f'), pos3d: holds('pos3f'), pos3f: { attributes: POINT },
  up: holds('vec3f'), vec3f: { attributes: POINT },
  clipplaneset: { attributes: { linked: BOOL, current: 'count', mode: ['planes', 'box'], enabled: BOOL }, content: ['range', 'clipplanes', 'box?', 'box-rotation?'] },
  range: holds('box3f'), box: holds('box3f'), bounds: holds('box3f'), box3f: holds('min', 'max'), 'box-rotation': holds('rotation'),
  clipplanes: { any: ['clipplane'] }, plane: { attributes: { distance: 'float' }, content: ['vec3f'] },
  clipplane: { attributes: { state: ['default', 'disabled', 'enabled'], distance: 'float', alignment: ['none', 'view', 'back', 'front', 'left', 'right', 'top', 'bottom', 'surface', 'line', 'custom'] }, content: ['plane'] },
  comments: { any: ['comment'] }, createddate: holds('date'),
  comment: { attributes: { id: 'count', status: ['new', 'active', 'approved', 'resolved'] }, content: ['user', 'body', 'createddate'] },
  date: { attributes: { year: 'positive', month: 'positive', day: 'positive', hour: 'count', minute: 'count', second: 'count' } },
  redlines: { any: ['rlline', 'rltext', 'rltag', 'rlellipse', 'rlcloud', 'rlarrow'] },
  rltag: { attributes: { ...REDLINE, id: 'count', commentid: 'count' }, content: ['colour', 'pos1', 'pos2', 'pos3d?', 'bounds?'] },
  rlline: LINE, rlarrow: LINE, rlellipse: LINE, rltext: { attributes: REDLINE, content: ['colour', 'pos', 'text'] }, rlcloud: { attributes: REDLINE, content: ['colour', 'points'] }, points: { any: ['pos2f'] },
  colour: { attributes: { red: 'float', green: 'float', blue: 'float' } },
  pos1: holds('pos2f'), pos2: holds('pos2f'), pos: holds('pos2f'), start: holds('pos2f'), end: holds('pos2f'), pos2f: { attributes: { x: 'float', y: 'float' } },
};
const VALUES = { text: () => true, float: (v) => v.trim() !== '' && Number.isFinite(Number(v)), count: (v) => /^\s*\+?\d+\s*$/.test(v), positive: (v) => /^\s*\+?\d+\s*$/.test(v) && Number(v) > 0 };

export function navisSchemaDifferences(doc) {
  const root = doc.documentElement, found = [];
  if (root.localName !== 'exchange') return [`starts with ${root.localName} instead of exchange`];
  if (root.firstElementChild && root.firstElementChild.localName !== 'viewpoints') return [`holds ${root.firstElementChild.localName}, not viewpoints`];
  check(root, '', found);
  return found;
}

function check(element, path, found) {
  const name = element.localName, rule = RULES[name], where = path ? `${path}/${name}` : name, children = [...element.children];
  if (!rule) return; // Holds text only, or belongs to the parts of the schema that are not here.
  for (const { name: key, value, namespaceURI } of element.attributes) {
    const type = rule.attributes?.[key];
    if (namespaceURI) continue;
    if (!type) found.push(`${where}: attribute ${key} is not allowed`);
    else if (Array.isArray(type) ? !type.includes(value) : !VALUES[type](value)) found.push(`${where}: ${key} cannot be "${value}"`);
  }
  if (rule.any) for (const child of children) if (!rule.any.includes(child.localName)) found.push(`${where}: ${child.localName} is not allowed`);
  if (!rule.any) checkOrder(children, rule.content || [], where, found);
  const names = children.map((child) => child.localName);
  children.forEach((child, i) => check(child, names.indexOf(child.localName) === names.lastIndexOf(child.localName) ? where : `${where}[${i + 1}]`, found));
}

function checkOrder(children, content, where, found) {
  let next = 0;
  for (const step of content) {
    const wanted = step.replace('?', '');
    if (children[next]?.localName === wanted) next += 1;
    else if (wanted === step) found.push(`${where}: ${wanted} is missing${children[next] ? ` before ${children[next].localName}` : ''}`);
  }
  for (const child of children.slice(next)) found.push(`${where}: ${child.localName} is not expected here`);
}
