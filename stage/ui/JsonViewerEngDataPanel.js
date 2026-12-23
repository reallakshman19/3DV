const ENG_KEYS = [
  'lineNumber', 'line_no', 'lineNo', 'LINE_NO',
  'pipeClass', 'pipe_class', 'insulationClass',
  'fluidCode', 'fluid_code', 'service',
  'pidRef', 'pid_ref', 'P&ID',
  'operatingPressure', 'operatingTemperature',
  'nominalDiameter', 'schedule',
  'material', 'materialCode',
  'area', 'zone', 'unit',
];

function findSelectedItem(model, selectedRef) {
  if (!model || !selectedRef) return null;
  if (selectedRef.type === 'node') return model.hierarchy?.nodes?.find((node) => node.id === selectedRef.id) || null;
  if (selectedRef.type === 'component') return model.components?.find((component) => component.id === selectedRef.id) || null;
  if (selectedRef.type === 'primitive') {
    const primitive = model.primitives?.find((item) => item.id === selectedRef.id) || null;
    if (!primitive || primitive.enrichedAttributes) return primitive;
    const node = model.hierarchy?.nodes?.find((item) => item.id === primitive.nodeId);
    return node?.enrichedAttributes ? { ...primitive, enrichedAttributes: node.enrichedAttributes } : primitive;
  }
  return null;
}

export function renderEngDataPanel(target, model, selectedRef) {
  target.replaceChildren();
  const item = findSelectedItem(model, selectedRef);
  if (!item) { renderEmpty(target, 'Select a component to view Engineering Data'); return; }

  const title = document.createElement('h2');
  title.className = 'json-viewer-panel-title';
  title.textContent = 'Engineering Data';
  target.appendChild(title);

  const enriched = item.enrichedAttributes;

  if (enriched) {
    const processRows = [
      ['Line Number', enriched.lineNo],
      ['Fluid Service', enriched.fluidService],
      ['Fluid Phase', enriched.fluidPhase],
      ['Fluid Density', enriched.fluidDensityKgM3 != null ? `${enriched.fluidDensityKgM3} kg/m³` : null],
      ['Fluid Density OPE', enriched.fluidDensityOpeKgM3 != null ? `${enriched.fluidDensityOpeKgM3} kg/m³` : null],
      ['Fluid Density HYD', enriched.fluidDensityHydKgM3 != null ? `${enriched.fluidDensityHydKgM3} kg/m³` : null],
      ['Design Pressure', designPressureText(enriched)],
      ['Design Temp (T1)', enriched.designTemperatureC != null ? `${enriched.designTemperatureC} °C` : null],
      ['Operating Temp', enriched.operatingTemperatureC != null ? `${enriched.operatingTemperatureC} °C` : null],
      ['Minimum Temp', enriched.minimumTemperatureC != null ? `${enriched.minimumTemperatureC} °C` : null],
    ].filter(r => r[1] != null && r[1] !== '');
    if (processRows.length > 0) target.appendChild(renderGroup('Process Conditions', processRows));

    const specRows = [
      ['Piping Class', enriched.pipingClass],
      ['Pressure Rating', enriched.pressureRating],
      ['Nominal Bore', enriched.nominalBoreMm != null ? `${enriched.nominalBoreMm} mm` : null],
      ['Pipe OD', enriched.pipeOdMm != null ? `${enriched.pipeOdMm} mm` : null],
      ['Schedule', enriched.schedule],
      ['Wall Thickness', enriched.wallThicknessMm != null ? `${enriched.wallThicknessMm} mm` : null],
      ['Corrosion Allowance', enriched.corrosionAllowanceMm != null ? `${enriched.corrosionAllowanceMm} mm` : null],
      ['Insulation Thickness', enriched.insulationThicknessMm != null ? `${enriched.insulationThicknessMm} mm` : null],
    ].filter(r => r[1] != null && r[1] !== '');
    if (specRows.length > 0) target.appendChild(renderGroup('Piping Specification', specRows));

    const matRows = [
      ['Material Name', enriched.material],
      ['Material Code', enriched.materialCode],
    ].filter(r => r[1] != null && r[1] !== '');
    if (matRows.length > 0) target.appendChild(renderGroup('Material', matRows));

    const weightRows = [
      ['Component Weight', componentWeightText(enriched)],
      ['Pipe Weight (per m)', enriched.pipeWeightKgPerM != null ? `${enriched.pipeWeightKgPerM} kg/m` : null],
      ['Fluid Weight OPE (per m)', enriched.fluidWeightOpeKgPerM != null ? `${enriched.fluidWeightOpeKgPerM} kg/m` : null],
      ['Fluid Weight HYD (per m)', enriched.fluidWeightHydKgPerM != null ? `${enriched.fluidWeightHydKgPerM} kg/m` : null],
      ['Insulation Weight (per m)', enriched.insulationWeightKgPerM != null ? `${enriched.insulationWeightKgPerM} kg/m` : null],
    ].filter(r => r[1] != null && r[1] !== '');
    if (weightRows.length > 0) target.appendChild(renderGroup('Weight', weightRows));

    const auditRows = [
      ['Status', enriched.status || enriched.enrichmentConfidence],
      ['Needs Review', enriched.needsReview === true ? 'YES' : 'NO'],
      ['Missing', Array.isArray(enriched.missing) ? enriched.missing.join(', ') : null],
      ['Conflicts', Array.isArray(enriched.conflicts) ? enriched.conflicts.join('. ') : null],
    ].filter((row) => row[1] != null && row[1] !== '');
    if (auditRows.length) target.appendChild(renderGroup('Data Health', auditRows));
    const diagnosticRows = diagnosticsFor(item, enriched).map((diagnostic) => [diagnostic.ui?.badge || diagnostic.field || diagnostic.category, `${diagnostic.severity || 'INFO'}: ${diagnostic.message || ''}`]);
    if (diagnosticRows.length) target.appendChild(renderGroup(`Issues (${diagnosticRows.length})`, diagnosticRows));
    
    if (processRows.length === 0 && specRows.length === 0 && matRows.length === 0 && weightRows.length === 0) {
       renderEmpty(target, 'No enriched attributes available.');
    }
  } else {
    // Fallback to raw attributes if not enriched
    const attrs = { ...(item.attributes || {}), ...(item.sourceAttributes || {}) };
    const engRows = [];
    for (const key of ['LINE_NO', 'PIPING_CLASS', 'SPEC', 'NOMINAL_SIZE', 'BORE', 'RATING', 'MATERIAL', 'WEIGHT']) {
      if (attrs[key]) engRows.push([key, attrs[key]]);
    }
    if (engRows.length > 0) {
      target.appendChild(renderGroup('Raw Attributes (Not Enriched)', engRows));
    } else {
      renderEmpty(target, 'No engineering attributes found. Try running Enrichment.');
    }
  }
}

// Files enriched elsewhere may carry only the MPa value.
function designPressureText({ designPressure, designPressureUnit, designPressureMpa }) {
  const mpa = designPressureMpa == null ? '' : `${designPressureMpa} MPa`;
  if (!designPressure) return mpa || null;
  if (!designPressureUnit) return mpa || `${designPressure} (unit not stated)`;
  const stated = /[a-z]/i.test(designPressure) ? designPressure : `${designPressure} ${designPressureUnit}`;
  return designPressureUnit === 'MPa' ? stated : `${stated} (${mpa})`;
}

// 'master' is a row for this bore, rating and length; every other method is an estimate.
function componentWeightText({ componentWeightKg, componentWeightMethod }) {
  if (componentWeightKg == null) return null;
  const estimated = componentWeightMethod && componentWeightMethod !== 'master';
  return `${componentWeightKg} kg${estimated ? ` (estimate: ${componentWeightMethod})` : ''}`;
}

function diagnosticsFor(item, enriched) {
  const rows = [...(Array.isArray(item?.diagnostics) ? item.diagnostics : []), ...(Array.isArray(enriched?.diagnostics) ? enriched.diagnostics : [])];
  return [...new Map(rows.map((row) => [row?.id || JSON.stringify(row), row])).values()];
}

function renderGroup(title, rows) {
  const section = document.createElement('section');
  section.className = 'json-viewer-property-section';
  const h3 = document.createElement('h3');
  h3.className = 'json-viewer-property-subtitle';
  h3.textContent = title;
  section.appendChild(h3);

  const table = document.createElement('table');
  table.className = 'json-viewer-property-table';
  const body = document.createElement('tbody');
  for (const [key, value] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row'; th.textContent = key;
    const td = document.createElement('td');
    td.textContent = displayValue(value);
    tr.append(th, td);
    body.appendChild(tr);
  }
  table.appendChild(body);
  section.appendChild(table);
  return section;
}

function renderEmpty(target, text) {
  const empty = document.createElement('div');
  empty.className = 'json-viewer-empty-state';
  empty.textContent = text;
  target.appendChild(empty);
}

function displayValue(value) {
  if (Array.isArray(value)) return value.length > 6 ? `${value.length} items` : value.join(', ');
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${displayValue(item)}`).join('; ') || '-';
  return value === undefined || value === null || value === '' ? '-' : String(value);
}
