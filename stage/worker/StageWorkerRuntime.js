import {
  createStagePackageManifest,
  createStageWorkerError,
  createStageWorkerMessage,
  createStageWorkerProgress,
  validateRvmStageModel,
  validateStageWorkerOutput,
} from '../contracts/RvmStageModelContract.js';
import { buildStageRenderPlan } from '../render/StageRenderPlan.js';
import { createRvmBinaryPreflightReport } from './StageRvmBinaryPreflight.js';
import { classifyStageJsonInput } from './StageJsonInputClassifier.js';
import { runStageRvmEvidencePipeline } from './StageRvmEvidencePipeline.js';
import { openStagedTree, openUxmlText, uxmlFromRvm } from '../uxml/UxmlPipeline.js';
import { isUxmlText } from '../uxml/UxmlFile.js';

export function createStageWorkerRuntime(options = {}) {
  return {
    initialized: options.initialized !== false,
    onMessage: typeof options.onMessage === 'function' ? options.onMessage : null,
  };
}

export async function runStageWorkerJob(runtime, job) {
  const messages = [];
  if (runtime?.initialized) emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_READY', { phase: 'idle' }));
  emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_START', startPayload(job)));
  if (job?.kind === 'stage-json') return runStageJsonJob(runtime, messages, job);
  if (job?.kind === 'rvm-binary') return runRvmBinaryJob(runtime, messages, job);
  return fail(runtime, messages, `Unsupported stage worker job kind: ${job?.kind}`, 'STAGE_WORKER_UNSUPPORTED_JOB_KIND', { jobId: job?.jobId || '', kind: job?.kind || '' });
}

export function createStageWorkerResult(payload) {
  return { ok: true, ...payload };
}

export function createStageWorkerFailure(error, context = {}) {
  return {
    ok: false,
    error: {
      message: error?.message || String(error || 'Stage worker job failed'),
      code: error?.code || 'STAGE_WORKER_JOB_FAILED',
      context,
    },
  };
}

async function runStageJsonJob(runtime, messages, job) {
  emit(runtime, messages, createStageWorkerProgress('reading-file', { loaded: 1, total: 3, percent: 33, message: 'Reading stage JSON job text' }));
  const opened = openStageText(job);
  if (!opened.ok) return fail(runtime, messages, opened.error.message, opened.error.code, opened.error.context);
  const { stageModel, uxml = null, uxmlKind = 'staged-json', uxmlNotes = [] } = opened;

  const modelResult = validateRvmStageModel(stageModel);
  if (!modelResult.valid) return invalidModel(runtime, messages, modelResult.errors, job);

  emit(runtime, messages, createStageWorkerProgress('building-diagnostics', { loaded: 2, total: 3, percent: 67, message: 'Collecting staged diagnostics' }));
  const manifest = createManifestForJob(job, stageModel);
  const renderPlan = buildDryRunRenderPlan(stageModel, 'full');
  emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_STAGE_READY', { schema: stageModel.schema, primitiveCount: stageModel.primitives.length }));
  emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_PACKAGE_READY', { schema: manifest.schema, artifactCount: manifest.artifacts.length }));
  return acceptedOutput(runtime, messages, stageModel, manifest, renderPlan, job, { uxml, uxmlKind, uxmlNotes });
}

// The text is a UXML file, a staged JSON tree, or a saved StageModel. The first two are shown from a UXML document.
function openStageText(job) {
  const context = { fileName: job?.fileName || '', fileSize: job?.fileSize, fileHash: job?.fileHash };
  if (isUxmlText(job?.text)) {
    try { return { ok: true, ...openUxmlText(job.text, context) }; } catch (error) { return { ok: false, error: { message: error?.message || String(error), code: error?.code || 'UXML_OPEN_FAILED', context: { fileName: context.fileName } } }; }
  }
  const parsed = parseStageJson(job);
  if (parsed.ok && classifyStageJsonInput(parsed.stageModel).kind === 'att-managed-hierarchy') return { ok: true, ...openStagedTree(parsed.stageModel, context) };
  return parsed;
}

function runRvmBinaryJob(runtime, messages, job) {
  emit(runtime, messages, createStageWorkerProgress('reading-file', { loaded: 1, total: 6, percent: 17, message: 'Reading RVM binary job envelope' }));
  emit(runtime, messages, createStageWorkerProgress('hashing-source', { loaded: 2, total: 6, percent: 33, message: 'Validating RVM binary source identity' }));
  const preflight = createRvmBinaryPreflightReport(job);
  if (!preflight.valid) return fail(runtime, messages, 'RVM binary preflight failed.', 'STAGE_RVM_PREFLIGHT_FAILED', { preflight });
  emit(runtime, messages, createStageWorkerProgress('parsing-records', { loaded: 3, total: 6, percent: 50, message: 'Reading wide-tag RVM native records' }));
  emit(runtime, messages, createStageWorkerProgress('building-hierarchy', { loaded: 4, total: 6, percent: 67, message: 'Building native RVM record ledger' }));
  emit(runtime, messages, createStageWorkerProgress('decoding-primitives', { loaded: 5, total: 6, percent: 83, message: 'Decoding native primitive evidence' }));
  const pipeline = runStageRvmEvidencePipeline(job);
  emit(runtime, messages, createStageWorkerProgress('building-diagnostics', { loaded: 6, total: 6, percent: 100, message: 'Building RVM evidence StageModel diagnostics' }));
  if (!pipeline.ok) return fail(runtime, messages, pipeline.message, pipeline.code, { preflightSummary: preflight.summary, validationErrors: pipeline.validationErrors || [], readerReport: pipeline.readerReport, nativeRecordLedger: pipeline.nativeRecordLedger, primitiveDecodeReport: pipeline.primitiveDecodeReport });
  const manifest = createManifestForJob(job, pipeline.stageModel);
  const renderPlan = buildDryRunRenderPlan(pipeline.stageModel, 'full');
  emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_STAGE_READY', { schema: pipeline.stageModel.schema, primitiveCount: pipeline.stageModel.primitives.length }));
  emit(runtime, messages, createStageWorkerMessage('STAGE_WORKER_PACKAGE_READY', { schema: manifest.schema, artifactCount: manifest.artifacts.length }));
  return acceptedOutput(runtime, messages, pipeline.stageModel, manifest, renderPlan, job, { preflightSummary: preflight.summary, readerReport: pipeline.readerReport, nativeRecordLedger: pipeline.nativeRecordLedger, primitiveDecodeReport: pipeline.primitiveDecodeReport, rvmEvidenceValidation: pipeline.validation, attributeJoin: pipeline.attributeJoin, ...uxmlFromRvm(pipeline.stageModel, job?.fileName || 'model.rvm') });
}

function acceptedOutput(runtime, messages, stageModel, manifest, renderPlan, job, extra = {}) {
  const output = {
    source: sourceFromJobAndModel(job, stageModel),
    messages,
    manifest,
    stageModel,
    diagnostics: stageModel.diagnostics,
    renderPlan,
    ...extra,
  };
  const acceptance = validateStageWorkerOutput(output);
  if (!acceptance.valid) return fail(runtime, messages, 'Stage worker acceptance failed.', 'STAGE_WORKER_ACCEPTANCE_FAILED', { errors: acceptance.errors });
  return createStageWorkerResult({ messages, stageModel, manifest, renderPlan, diagnostics: stageModel.diagnostics, acceptance, ...extra });
}

function parseStageJson(job) {
  try {
    return { ok: true, stageModel: JSON.parse(String(job?.text || '')) };
  } catch (error) {
    return { ok: false, error: { message: error?.message || 'Malformed stage JSON.', code: 'STAGE_JSON_PARSE_FAILED', context: { jobId: job?.jobId || '', fileName: job?.fileName || '' } } };
  }
}

function invalidModel(runtime, messages, validationErrors, job) {
  return fail(runtime, messages, 'Stage JSON does not validate as RvmStageModel.v1.', 'STAGE_MODEL_VALIDATION_FAILED', { jobId: job?.jobId || '', validationErrors });
}

function fail(runtime, messages, message, code, context) {
  const protocolError = createStageWorkerError({ message, code }, context);
  emit(runtime, messages, protocolError);
  const failure = createStageWorkerFailure({ message, code }, context);
  return { ...failure, messages, validationErrors: context?.validationErrors || context?.errors || [] };
}

function createManifestForJob(job, stageModel) {
  return createStagePackageManifest({ source: sourceFromJobAndModel(job, stageModel), converterVersion: 'stage-worker-rvm-evidence-v1', artifacts: [stageModelArtifact()], chunks: [], diagnostics: { href: 'diagnostics.json', schema: 'RvmStageDiagnostics.v1', required: true } });
}

function buildDryRunRenderPlan(model, quality) { return buildStageRenderPlan(model, quality); }
function stageModelArtifact() { return { id: 'artifact-stage-model', kind: 'stage-model-json', href: 'stage-model.json', schema: 'RvmStageModel.v1', byteLength: 0, required: true }; }
function sourceFromJobAndModel(job, stageModel) { return { fileName: job?.fileName || stageModel?.source?.fileName || '', fileSize: Number(job?.fileSize ?? stageModel?.source?.fileSize) || 0, fileHash: stageModel?.source?.fileHash || job?.fileHash || '', units: stageModel?.source?.units || 'm', coordinateBasis: stageModel?.source?.coordinateBasis || 'rvm-native' }; }
function startPayload(job) { return { jobId: job?.jobId || '', kind: job?.kind || '', fileName: job?.fileName || '', fileSize: Number(job?.fileSize) || 0, fileHash: job?.fileHash || '' }; }
function emit(runtime, messages, message) { messages.push(message); if (runtime?.onMessage) runtime.onMessage(message); }
