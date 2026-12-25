import { dnForOutsideDiameter } from '../parser/PipeSizes.js';

/**
 * Functionality: names to read for the parts of a UXML whose only name is an id code, such as "route:0811cb79-...:seg:d1018202-...".
 * Parameters: all names in the file, then per part its name, its type in the tree and its size as { bore, od } in mm.
 * Outputs: { name, attributes }: "Elbow 1, DN 200", counted per type over the file, with the code itself in UXML_NAME.
 * Fallback: a name without such a code stays as it is. A part without a pipe size gets no size in its name.
 *
 * The number is only counted, so the next issue of a file may give it to another part. What has to find a part again, such as a
 * review, uses UXML_NAME.
 */

const ID_CODE = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i;
const WORDS = Object.freeze({ PIPE: 'Pipe', ELBO: 'Elbow', TEE: 'Tee', FLAN: 'Flange', VALV: 'Valve', GASK: 'Gasket', REDU: 'Reducer', OLET: 'Olet', SUPPORT: 'Support' });

export function partNamer(taken) {
  const counts = new Map(), used = new Set(taken);
  return (name, type, { bore = null, od = null } = {}) => {
    if (!ID_CODE.test(name)) return { name, attributes: {} };
    const word = WORDS[type] || 'Part', size = bore > 0 ? bore : dnForOutsideDiameter(od), behind = size ? `, DN ${size}` : '';
    let number = counts.get(word) || 0, found;
    do { number += 1; found = `${word} ${number}${behind}`; } while (used.has(found));
    counts.set(word, number);
    return { name: found, attributes: { UXML_NAME: name } };
  };
}
