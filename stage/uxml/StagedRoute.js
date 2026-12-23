// Corrects two faults of the program that writes staged JSON. It makes a pipe between every two neighbouring parts, but
// (1) skips inline instruments, so it also lays a pipe through them, and (2) often gives the pipe no bore.
const at = (v) => (v && typeof v === 'object' ? [v.x, v.y, v.z].map(Number) : null);
const same = (a, b) => a && b && Math.hypot(...a.map((v, i) => v - b[i])) < 1;
const bore = (v) => { const n = Number.parseFloat(String(v ?? '')); return n > 0 ? v : null; };

const generated = (item) => String(item.attributes?.AUTO_GENERATED_PIPE) === 'true';
// A generated pipe with the same two ends as a real part of its branch is that part drawn twice.
export function isPipeThroughPart(pipe, items) {
  const a = at(pipe.attributes?.APOS), b = at(pipe.attributes?.LPOS), equal = (p, q) => p && q && Math.hypot(...p.map((v, i) => v - q[i])) < 0.01;
  return generated(pipe) && items.some((item) => {
    if (item.type === 'SUPPORT' || generated(item)) return false;
    const c = at(item.attributes?.APOS), d = at(item.attributes?.LPOS);
    return (equal(a, c) && equal(b, d)) || (equal(a, d) && equal(b, c));
  });
}

export function completeStagedTree(tree) {
  return tree.map((whole) => {
    const doubled = new Set((whole.children || []).filter((item) => item.type === 'PIPE' && isPipeThroughPart(item, whole.children)));
    const branch = doubled.size ? { ...whole, children: whole.children.filter((item) => !doubled.has(item)), attributes: { ...whole.attributes, PIPES_THROUGH_PARTS_REMOVED: String(doubled.size) } } : whole;
    const parts = (branch.children || []).filter((item) => item.type !== 'SUPPORT'), sizes = new Map(parts.map((item) => [item, [bore(item.attributes?.ABORE), bore(item.attributes?.LBORE ?? item.attributes?.ABORE)]]));
    const missing = () => parts.filter((item) => item.type === 'PIPE' && !sizes.get(item)[0]);
    for (let left = missing().length + 1; missing().length && missing().length < left;) {
      left = missing().length;
      parts.forEach((item, index) => {
        if (sizes.get(item)[0] || item.type !== 'PIPE') return;
        const before = parts[index - 1], after = parts[index + 1], a = at(item.attributes?.APOS), b = at(item.attributes?.LPOS);
        const found = (before && same(at(before.attributes?.LPOS), a) && sizes.get(before)[1]) || (after && same(at(after.attributes?.APOS), b) && sizes.get(after)[0]);
        if (found) sizes.set(item, [found, found]);
      });
    }
    return { ...branch, children: (branch.children || []).map((item) => (item.type === 'PIPE' && !bore(item.attributes?.ABORE) && sizes.get(item)?.[0] ? { ...item, attributes: { ...item.attributes, ABORE: sizes.get(item)[0], BORE_SOURCE: 'from the part it touches' } } : item)) };
  });
}
