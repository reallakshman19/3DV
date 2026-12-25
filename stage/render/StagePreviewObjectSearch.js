const MAX_RESULTS = 500;
// The attributes a user looks a part up by. The rest would only add chance hits.
const SEARCHED = ['TYPE', 'REF', 'UXML_NAME', 'SPRE', 'PSPE', 'DTXR', 'CMPSUPTYPE', 'MDSSUPPTYPE', 'STYP'];

export function buildJsonSearchIndex(model) {
  const entries = [];
  for (const node of model?.hierarchy?.nodes || []) {
    entries.push({ kind: 'NODE', id: node.id, label: node.name || node.id,
      searchText: normalize([node.id, node.name, node.path, node.kind, ...SEARCHED.map((key) => node.attributes?.[key])].filter(Boolean).join(' ')),
      ref: { type: 'node', id: node.id } });
  }
  for (const component of model?.components || []) {
    entries.push({ kind: component.semanticType || 'COMP', id: component.id,
      label: component.name || component.id,
      searchText: normalize(`${component.id} ${component.name} ${component.semanticType}`),
      ref: { type: 'component', id: component.id } });
  }
  return entries;
}

// typeFilter is 'all' or a ref type ('node', 'component'). total counts matches beyond the display limit.
export function searchJsonIndex(entries, query, typeFilter = 'all') {
  const matches = (entries || []).filter((entry) => matchesText(entry, query, typeFilter));
  return { results: matches.slice(0, MAX_RESULTS), total: matches.length };
}

export function matchesText(entry, query, typeFilter = 'all') {
  return entry.searchText.includes(normalize(query)) && (typeFilter === 'all' || entry.ref.type === typeFilter);
}

function normalize(v) { return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
