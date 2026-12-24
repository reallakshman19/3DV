# Code the app does not use

UXML is the only exchange format. The tabs "3D Viewer" and "3D RVM Viewer", the code only they used and nearly all XML
code are deleted; git history has them. The files below are left over: no part of the app loads them. Deleting them needs
the owner's OK.
Made by `node tests/uxml/retire-list.mjs .`; run it again after a change.

| Group | Size |
| --- | --- |
| All code, without tests | 343 files, 61254 lines |
| Used by the app | 144 files, 24017 lines |
| Not used by the app | 199 files, 37237 lines |
| Of those, used by a test | 19 files, 1516 lines |
| Code whose name says XML | 3 files, 396 lines |

The scan follows fixed import texts only. Scripts to run by hand, such as those in `scripts/`, are listed too.
`converters/scripts/` holds Python converters. The worker that ran them in the browser went with the two tabs.
`styles/debug.css`, `styles/print.css` and `styles/tables.css` are not loaded either.

## Code whose name says XML

- `converters/inputxml-rvm/RvmxCaesarRestraintClassifier.js`
- `converters/inputxml-rvm/RvmxInputXmlBendMetadata.js`
- `converters/inputxml-rvm/RvmxLineNoMetadata.js`

## Not used by the app

- `canonical/CanonicalAnnotation.js`
- `canonical/CanonicalAssembly.js`
- `canonical/CanonicalComponent.js`
- `canonical/CanonicalDiagnostics.js`
- `canonical/CanonicalNode.js`
- `canonical/CanonicalProject.js`
- `canonical/CanonicalSegment.js`
- `canonical/CanonicalSupport.js`
- `canonical/FidelityClass.js`
- `converters/inputxml-managed-stage/InputXmlDirectManagedStageUxmlSidecar.js`
- `converters/inputxml-rvm/RvmxCaesarRestraintClassifier.js`
- `converters/inputxml-rvm/RvmxInputXmlBendMetadata.js`
- `converters/inputxml-rvm/RvmxLineNoMetadata.js`
- `converters/inputxml-rvm/RvmxUxmlConstants.js`
- `converters/inputxml-rvm/RvmxUxmlInputXmlSchemaMapper.js`
- `converters/inputxml-rvm/RvmxUxmlToGlbModelAdapter.js`
- `converters/inputxml-rvm/RvmxUxmlTypes.js`
- `converters/rmss-attribute-parser.js`
- `converters/rvm-invocation-builder-rvm.js`
- `converters/rvm-scope-pattern.js`
- `converters/universal/adapters/att-adapter.js`
- `converters/universal/adapters/base-adapter.js`
- `converters/universal/adapters/json-adapter.js`
- `converters/universal/adapters/pcf-adapter.js`
- `converters/universal/adapters/psi-adapter.js`
- `converters/universal/adapters/rev-adapter.js`
- `converters/universal/canonical-merger.js`
- `converters/universal/index.js`
- `converters/universal/topo-builder.js`
- `converters/view/model-conv-preview-renderer.js`
- `core/linelist-store.js`
- `core/pat-modal.js`
- `data/report-data.js`
- `diagnostics/diagnostics-export.js`
- `geometry-workspace/GeometryCalculationCanvasBridge.js`
- `geometry-workspace/GeometryCalculationInputBridge.js`
- `geometry-workspace/GeometryCalculationInputResolver.js`
- `geometry-workspace/GeometryCalculationModuleRegistry.js`
- `geometry-workspace/GeometryEnrichedStagedJsonBridge.js`
- `geometry-workspace/GeometryEnrichedStagedJsonExporter.js`
- `geometry-workspace/GeometrySupportLoadAccessFixtureBatchValidator.js`
- `geometry-workspace/GeometrySupportLoadAccessFixtureCoverage.js`
- `geometry-workspace/GeometrySupportLoadAccessFixtureDiagnostics.js`
- `geometry-workspace/GeometrySupportLoadAccessFixtureIntakeCompletion.js`
- `geometry-workspace/GeometrySupportLoadAccessFixturePack.js`
- `geometry-workspace/GeometrySupportLoadAdvancedProfiles.js`
- `geometry-workspace/GeometrySupportLoadAutoSpanResolver.js`
- `geometry-workspace/GeometrySupportLoadBulkPackageBridge.js`
- `geometry-workspace/GeometrySupportLoadBulkPackageExporter.js`
- `geometry-workspace/GeometrySupportLoadCanvasOverlayBridge.js`
- `geometry-workspace/GeometrySupportLoadCanvasOverlayModel.js`
- `geometry-workspace/GeometrySupportLoadConflictBridge.js`
- `geometry-workspace/GeometrySupportLoadConflictResolver.js`
- `geometry-workspace/GeometrySupportLoadFormulaBridge.js`
- `geometry-workspace/GeometrySupportLoadFormulaEngine.js`
- `geometry-workspace/GeometrySupportLoadInputBridge.js`
- `geometry-workspace/GeometrySupportLoadInputModel.js`
- `geometry-workspace/GeometrySupportLoadInputOverrides.js`
- `geometry-workspace/GeometrySupportLoadInputReview.js`
- `geometry-workspace/GeometrySupportLoadMasterData.js`
- `geometry-workspace/GeometrySupportLoadMasterDataBridge.js`
- `geometry-workspace/GeometrySupportLoadQaDashboard.js`
- `geometry-workspace/GeometrySupportLoadQaDashboardBridge.js`
- `geometry-workspace/GeometrySupportLoadReportBridge.js`
- `geometry-workspace/GeometrySupportLoadReportExporter.js`
- `interchange/config/conversion-config-io.js`
- `js/diagnostics/notification-center.js`
- `js/pcf2glb/advanced/applyGlbSupportSymbols.js`
- `js/pcf2glb/advanced/createAxisHelper.js`
- `js/pcf2glb/advanced/createCameraController.js`
- `js/pcf2glb/advanced/createDebugPanel.js`
- `js/pcf2glb/advanced/createHeatmap.js`
- `js/pcf2glb/advanced/createMarqueeZoom.js`
- `js/pcf2glb/advanced/createRenderer.js`
- `js/pcf2glb/advanced/createSectionBox.js`
- `js/pcf2glb/advanced/createSelection.js`
- `js/pcf2glb/advanced/createToolbar.js`
- `js/pcf2glb/advanced/disposeRuntime.js`
- `js/pcf2glb/advanced/fitBounds.js`
- `js/pcf2glb/advanced/glbLabelOverlayCore.js`
- `js/pcf2glb/advanced/glbLabelOverlayProjection.js`
- `js/pcf2glb/advanced/metricsAdapter.js`
- `js/pcf2glb/advanced/sceneIndex.js`
- `js/pcf2glb/debug/logger.js`
- `js/pcf2glb/glb/caesar/CaesarAnnotationCore.js`
- `js/pcf2glb/glb/caesar/CaesarAnnotationGeometry.js`
- `js/pcf2glb/glb/caesar/CaesarAnnotationMaterials.js`
- `js/pcf2glb/glb/enhanceSupportDirectionProxy.js`
- `js/pcf2glb/pipeline/timeStep.js`
- `js/pcf2glb/pro-editor/core/commandStack.js`
- `js/pcf2glb/pro-editor/core/createEditorCameraController.js`
- `js/pcf2glb/pro-editor/core/createEditorSelection.js`
- `js/pcf2glb/pro-editor/core/dataStore.js`
- `js/pcf2glb/pro-editor/core/fitBounds.js`
- `js/pcf2glb/pro-editor/core/measureUtils.js`
- `js/pcf2glb/pro-editor/core/sceneIndex.js`
- `js/pcf2glb/pro-editor/ui/ProGlbEditorHudOverlay.js`
- `js/pcf2glb/pro-editor/ui/ProGlbEditorShortcutController.js`
- `js/pcf2glb/pro2-editor/core/PRO2EDITOR_commandStack.js`
- `js/pcf2glb/pro2-editor/core/PRO2EDITOR_dataStore.js`
- `js/pcf2glb/pro2-editor/core/PRO2EDITOR_measureUtils.js`
- `js/pcf2glb/pro2-editor/ui/PRO2EDITOR_HudOverlay.js`
- `js/pcf2glb/pro2-editor/ui/PRO2EDITOR_ShortcutController.js`
- `js/pcf2glb/ui/GlbLayerRegistry.js`
- `js/pcf2glb/ui/basicGlbPcfUiEnhancer.js`
- `main-rhbg-fitguard.js`
- `pcf-legacy/config/rvm-pcf-legacy-config.js`
- `pcf-legacy/pcf-engine/support-mapper.js`
- `pcf-legacy/services/bore-converter.js`
- `pcf-legacy/services/master-table-service.js`
- `pcf-legacy/services/rvm-pcf-legacy-data-manager.js`
- `pcf-legacy/ui/master-match-diagnostics-panel.js`
- `rvm-pcf-extract/RvmBoreConverter.js`
- `rvm-pcf-extract/RvmExtractHardening.js`
- `rvm-pcf-extract/RvmFinal2dCsvBuilder.js`
- `rvm-pcf-extract/RvmLineListMasterLogic.js`
- `rvm-pcf-extract/RvmMasterResolutionWorkflow.js`
- `rvm-pcf-extract/RvmPcfAcceptedTopologyHandoff.js`
- `rvm-pcf-extract/RvmPcfDownload.js`
- `rvm-pcf-extract/RvmPcfEmitter.js`
- `rvm-pcf-extract/RvmPcfExportGuard.js`
- `rvm-pcf-extract/RvmPcfReadinessGate.js`
- `rvm-pcf-extract/RvmPcfReadinessReport.js`
- `rvm-pcf-extract/RvmPcfTopologyModes.js`
- `rvm-pcf-extract/RvmPipelineRefResolver.js`
- `rvm-pcf-extract/RvmPipingClassMapper.js`
- `rvm-pcf-extract/RvmRemainingMastersMapper.js`
- `rvm-pcf-extract/RvmUxmlTopologyDiagnosticsPanel.js`
- `rvm-pcf-extract/RvmValveWeightMapper.js`
- `rvm-pcf-master-tabs/RvmPcfLegacyMasterPanel.js`
- `rvm-pcf-master-tabs/RvmPcfMasterTabs.js`
- `rvm-pcf-topology/RvmPcfGapOverlapResolver.js`
- `rvm-pcf-topology/RvmPcfRaySecondPass.js`
- `rvm-pcf-topology/RvmPcfTopoFromRowsAdapter.js`
- `rvm-pcf-topology/RvmPcfTopoGraphBuilder.js`
- `rvm-pcf-topology/RvmPcfTopoTypes.js`
- `rvm/BrowserRvmInstructionFilter.js`
- `rvm/RvmCapabilities.js`
- `rvm/RvmDtxrGeometryCoverageBridge.js`
- `rvm/RvmDtxrGeometryCoverageEngine.js`
- `rvm/RvmMetadataIndex.js`
- `rvm/RvmRenderedObjectInventory.js`
- `rvm/RvmSavedViews.js`
- `rvm/RvmSearchIndex.js`
- `rvm/RvmTreeModel.js`
- `scripts/bench-stage-worker-rvm-route.mjs`
- `stage/benchmark/RvmBenchmarkEvidenceGate.js` (a test uses it)
- `stage/benchmark/RvmEvidenceReportRunner.js` (a test uses it)
- `stage/parser/RvmBinaryStageParser.js` (a test uses it)
- `stage/parser/RvmCode4ElbowDecoder.js` (a test uses it)
- `stage/parser/RvmDiagnosticsScanner.js` (a test uses it)
- `stage/parser/RvmRecordReader.js` (a test uses it)
- `stage/samples/invalid-stage-fixtures.js` (a test uses it)
- `stage/samples/sample-code4-elbow-stage-model-v1.js` (a test uses it)
- `stage/samples/sample-geometry-chunk-stage-model-v1.js` (a test uses it)
- `stage/samples/sample-native-geometry-stage-model-v1.js` (a test uses it)
- `stage/samples/sample-rvm-code4-elbow-binary-v1.js` (a test uses it)
- `stage/samples/sample-rvm-diagnostics-binary-v1.js` (a test uses it)
- `stage/samples/sample-rvm-parser-code4-binary-v1.js` (a test uses it)
- `stage/samples/sample-rvm-parser-mvp-binary-v1.js` (a test uses it)
- `stage/samples/sample-stage-package-manifest-v1.js` (a test uses it)
- `stage/samples/sample-stage-worker-client-v1.js` (a test uses it)
- `stage/samples/sample-stage-worker-job-v1.js` (a test uses it)
- `stage/samples/sample-worker-acceptance-output-v1.js` (a test uses it)
- `stage/samples/stage-sample-index.js` (a test uses it)
- `tabs/RvmCanonicalZoneSelectorBridge.js`
- `tabs/RvmIntelligentSupportEngineBridge.js`
- `tabs/RvmRawSupportCylinderGuardBridge.js`
- `tabs/RvmSupportAssemblyBridge.js`
- `tabs/RvmSupportAssemblyMarkerModeBridge.js`
- `tabs/RvmSupportAttMappingBridge.js`
- `tabs/RvmSupportGeometryBridge.js`
- `tabs/RvmSupportSummaryBridge.js`
- `tabs/viewer3d-json-tab.js`
- `utils/table-toggle.js`
- `uxml/UxmlCl1PackageSnapshot.js`
- `uxml/UxmlCl1RoutePackage.js`
- `uxml/UxmlCl1SnapshotReplayValidator.js`
- `uxml/UxmlCl1WorkbenchSummary.js`
- `uxml/UxmlRouteHandoffPolicy.js`
- `validation/AnnotationValidator.js`
- `validation/CanonicalValidator.js`
- `validation/FidelityEvaluator.js`
- `validation/LossContractEvaluator.js`
- `validation/SupportValidator.js`
- `validators/glb-validation-report.js`
- `vendor/create-pipe-data-db.js`
- `vendor/graphic-mapping/components.js`
- `vendor/graphic-mapping/index.js`
- `vendor/graphic-mapping/model-bridge.js`
- `vendor/graphic-mapping/rvm-adapter.js`
- `vendor/graphic-mapping/svg-adapter.js`
- `vendor/uxml-axes/uxml-axes.test.mjs`
- `view/AnnotationRenderAdapter.js`
- `view/CanonicalPreviewBuilder.js`
- `view/RenderedPreviewBuilder.js`
- `view/SourcePreviewBuilder.js`
- `view/SupportRenderAdapter.js`
- `view/ViewStateController.js`
