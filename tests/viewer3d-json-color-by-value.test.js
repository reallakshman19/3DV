// Color By with a size, a class or a design condition: ranges, order, and grey for what is not stated.
import assert from 'node:assert/strict';
import { buildStageColoring } from '../stage/render/StageColorBy.js';
import { sizesFromUxml } from '../stage/render/StageColorByValue.js';

const bores = [600, 15, 20, 25, 40, 50, 80, 100, 50];
const nodes = [
  { id: 'b', name: '/L/B1', kind: 'BRANCH', attributes: {} },
  ...bores.map((bore, i) => ({ id: `n${i}`, parentId: 'b', kind: 'VALV', attributes: { ABORE: String(bore), SPRE: i ? '/CLASS-B/GATE' : '/CLASS-A/GATE' }, enrichedAttributes: { designPressureMpa: i < 2 ? 1.5 : null, designTemperatureC: i * 10 } })),
  { id: 's', parentId: 'b', kind: 'SUPPORT', attributes: { SPRE: '/STANDARD/GUIDE' } },
];
const shapes = nodes.map((node, i) => ({ id: `p${i}`, nodeId: node.id })), model = { hierarchy: { nodes }, components: [], primitives: shapes };
const plan = { entries: shapes.map((shape) => ({ id: `e-${shape.id}`, primitiveId: shape.id, nodeId: shape.nodeId })) };
const legend = (mode, uxml) => { const { groups, colors } = buildStageColoring(model, plan, mode, {}, uxml); return { groups, colors, rows: groups.map((group) => `${group.label}: ${group.refs.length}`) }; };

// The pipe in the branch takes its size from the UXML, by its shape.
const uxml = { anchors: [], ports: [], components: [], supports: [], sources: [{ items: [{ id: 'tube', attributes: { SOURCE_SHAPE_IDS: 'p0 p99' } }] }], segments: [{ diameter: 114.3, meta: { sourceStageNodeId: 'tube' } }, { bore: 80, diameter: 114.3, meta: { sourceStageNodeId: 'other' } }, { diameter: 117, meta: { sourceStageNodeId: 'odd' } }] };
assert.deepEqual([...sizesFromUxml(uxml)], [['tube', 100], ['p0', 100], ['p99', 100], ['other', 80]], 'a stated bore comes before the diameter, and a diameter that is no pipe size gives none');

const size = legend('size', uxml);
assert.deepEqual(size.rows, ['DN 15 to 20: 2', 'DN 25: 1', 'DN 40: 1', 'DN 50 to 80: 3', 'DN 100: 2', 'DN 600: 1', 'No size stated: 1']);
assert.equal(size.colors.get('e-p7'), size.colors.get('e-p6'), 'two sizes of one range share its colour');
assert.equal(new Set(size.groups.map((group) => group.color)).size, size.groups.length);
const light = size.groups.slice(0, -1).map(({ color }) => (color >> 16) + ((color >> 8) & 255) + (color & 255));
assert.deepEqual(light, [...light].sort((a, b) => a - b), 'the larger the pipe, the lighter it is');

assert.deepEqual(legend('pipingClass').rows, ['CLASS-A: 1', 'CLASS-B: 8', 'No class stated: 2'], 'the standard of a support is no piping class');
assert.deepEqual(legend('designPressure').rows, ['1.5 MPa: 2', 'Not stated: 9']);
assert.equal(legend('designTemperature').rows[0], '0 to 10 °C: 2');
assert.deepEqual(legend('componentType').rows, ['Pipe: 1', 'Valve: 9', 'Support: 1']);
assert.equal(buildStageColoring(model, plan, 'default', {}), null);
console.log('viewer3d-json-color-by-value: all passed');
