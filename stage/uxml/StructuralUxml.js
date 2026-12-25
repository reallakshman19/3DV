/**
 * Functionality: shows the steel of a SteelSections model. Its own form is uxml-topology-v2.1, which states members, anchors and segments
 * as v1 does, and sections, grid, connections and drawings besides.
 * Parameters: a document as parseUxml reads it, and the text it was read from.
 * Outputs: structuralAsV1 gives the members in the v1 form that the rest of the viewer reads, with section, material, roll and mark as
 * attributes. The text is kept in savedText, so Save UXML gives the file back as it was. steelNotes says how steel is shown.
 * Fallback: coordinates of a left-handed or unknown system are refused, like in v1.
 */

export const STRUCTURAL_VERSION = 'uxml-topology-v2.1';
const REST = Object.freeze({ Connections: 'connections', Supports: 'supports', GridSystem: 'the grid', DrawingContract: 'the drawing sheets' });

export function structuralAsV1(doc, text) {
  const axes = doc.header?.axes, { handedness, ...stored } = axes?.stored || {}, v1 = axes?.version === 'uxml-axes/2.1' && handedness === 'RIGHT_HANDED';
  const sections = new Map((doc.otherSections.SectionCatalog || []).map((section) => [section.sectionId, section]));
  const components = doc.components.map((component) => {
    const { sectionRef, material, localFrame, draftingRole, orientation } = component, stated = { MATERIAL: material, 'STEEL-SECTION': sectionRef, 'STEEL-CATALOGUE': sections.get(sectionRef)?.catalogueRef, 'STEEL-MASS-KG-PER-M': sections.get(sectionRef)?.massKgPerM, 'STEEL-ROLL-DEG': localFrame?.rollDeg, 'STEEL-INSERTION-POINT': localFrame?.insertionPoint, 'STEEL-MARK': draftingRole?.memberMark, ORIENTATION: orientation };
    return { ...component, name: component.name || draftingRole?.memberMark || component.id, rawAttributes: { ...Object.fromEntries(Object.entries(stated).filter(([, value]) => value !== undefined && value !== null && value !== '')), ...component.rawAttributes } };
  });
  return { ...doc, header: axes ? { ...doc.header, axes: { ...axes, stored: v1 ? stored : axes.stored, version: v1 ? 'uxml-axes/1' : axes.version } } : doc.header, components, supports: [], otherSections: { ...doc.otherSections, Supports: doc.supports }, savedText: text };
}

export function steelNotes(doc) {
  const steel = doc.components.filter(({ type }) => type === 'STEEL-MEMBER' || type === 'CABLE-TRAY').length, notes = [];
  if (steel) notes.push(`${steel} steel members or cable trays are drawn as thin round bars along their axis. Their section is in Properties`);
  const rest = doc.savedText ? Object.entries(REST).filter(([tag]) => [].concat(doc.otherSections[tag] || []).length).map(([, word]) => word) : [];
  if (rest.length) notes.push(`Not drawn: ${rest.join(', ')}. Save UXML keeps them, because it gives the text of the file back`);
  return notes;
}
