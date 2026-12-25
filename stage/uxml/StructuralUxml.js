/**
 * Functionality: shows the steel of a SteelSections model. Its own form is uxml-topology-v2.1, which states members, anchors and segments
 * as v1 does, and sections, grid, connections and drawings besides.
 * Parameters: a document of a version other than v1, with its ends known.
 * Outputs: withMemberAttributes gives section, material, roll and mark as attributes of the member, where Properties and Find look.
 * steelNotes says how steel is shown and which sections of the file are not.
 * Fallback: what a member does not state is left out.
 */

export const STRUCTURAL_VERSION = 'uxml-topology-v2.1';
const WORDS = Object.freeze({ Connections: 'connections', Supports: 'supports', GridSystem: 'the grid', DrawingContract: 'the drawing sheets' }), NOT_SHAPES = new Set(['SectionCatalog', 'Nodes', 'ConnectionTemplates', 'HoldLedger']);

export function withMemberAttributes(doc) {
  const { SectionCatalog } = doc.otherSections, sections = new Map((Array.isArray(SectionCatalog) ? SectionCatalog : []).map((section) => [section.sectionId, section]));
  const components = doc.components.map((component) => {
    const { sectionRef, material, localFrame, draftingRole, orientation } = component, stated = { MATERIAL: material, 'STEEL-SECTION': sectionRef, 'STEEL-CATALOGUE': sections.get(sectionRef)?.catalogueRef, 'STEEL-MASS-KG-PER-M': sections.get(sectionRef)?.massKgPerM, 'STEEL-ROLL-DEG': localFrame?.rollDeg, 'STEEL-INSERTION-POINT': localFrame?.insertionPoint, 'STEEL-MARK': draftingRole?.memberMark, ORIENTATION: orientation };
    return { ...component, name: component.name || draftingRole?.memberMark || component.id, rawAttributes: { ...Object.fromEntries(Object.entries(stated).filter(([, value]) => value !== undefined && value !== null && value !== '')), ...component.rawAttributes } };
  });
  // Steel supports state a detail, not what they hold, so they are no pipe supports.
  const held = (support) => Boolean(support.restraint || support.supportAnchorId || support.point), rest = doc.supports.filter((support) => !held(support));
  return { ...doc, components, supports: doc.supports.filter(held), otherSections: rest.length ? { ...doc.otherSections, Supports: rest } : doc.otherSections };
}

export function steelNotes(doc) {
  const steel = doc.components.filter(({ type }) => type === 'STEEL-MEMBER' || type === 'CABLE-TRAY').length, notes = [];
  if (steel) notes.push(`${steel} steel members or cable trays are drawn as thin round bars along their axis. Their section is in Properties`);
  const rest = doc.savedText ? Object.keys(doc.otherSections).filter((tag) => !NOT_SHAPES.has(tag) && [].concat(doc.otherSections[tag] || []).length).map((tag) => WORDS[tag] || tag) : [];
  if (rest.length) notes.push(`Not drawn: ${rest.join(', ')}. Save UXML keeps them, because it gives the text of the file back`);
  return notes;
}
