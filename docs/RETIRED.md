# To be retired

UXML is the only exchange format from now on. XML code and the two hidden tabs are **to be retired**. Nothing listed
here is deleted yet; deleting needs the owner's OK. Do not add new code that imports these files.
Made by `node tests/uxml/retire-list.mjs .`; run it again after a change.

| Group | Size |
| --- | --- |
| All code, without tests | 638 files, 149850 lines |
| Used by the 3D Json Viewer tab (stays) | 126 files, 22076 lines |
| Used only by the two hidden tabs | 196 files, 60297 lines |
| Reached by no tab in this scan | 310 files, 66134 lines |
| XML code, by file or folder name | 21 files, 5851 lines |

The scan follows fixed import texts only. A file "reached by no tab" may still be loaded by a computed name.

## XML code the 3D Json Viewer tab still uses

None. The eight files it used are now in `enrichment/line-rules/`.

## XML code that other code still uses

It goes when the hidden tabs and the code that imports it go.

- `converters/inputxml-basic-glb/InputXmlBasicGeometry.js`
- `converters/inputxml-glb/CaesarRestraintClassifier.js`
- `converters/inputxml-glb/InputXmlBendMetadata.js`
- `converters/inputxml-rvm/RvmxCaesarRestraintClassifier.js`
- `converters/inputxml-rvm/RvmxInputXmlBendMetadata.js`
- `converters/inputxml-rvm/RvmxLineNoMetadata.js`
- `converters/xml-cii2019-core/dtxr-resolver.js`
- `converters/xml-cii2019-core/master-context.js`
- `converters/xml-cii2019-core/pipe-component-data-adapter.js`
- `converters/xml-cii2019-core/support-mapping.js`
- `converters/xml-cii2019-core/support-pcf-row-matcher.js`
- `js/pcf2glb/glb/BakedRestraintGlyphBmCiiInputXmlBasicMap.js`
- `js/pcf2glb/import/NativeXmlDirectBuilder.js`
- `overlays/nodes/NodeMarkerXmlCiiTableMapper.js`
- `parser/sections/xml-elements.js`
- `parser/xml-graph-builder.js`
- `parser/xml-support-builder.js`
- `tabs/viewer3d-xml-compare-panel.js`
- `xml-compare/InputXmlImportRouter.js`
- `xml-compare/InputXmlImportRoutes.js`
- `xml-compare/InputXmlRouteReport.js`

## XML code that nothing else uses

These can be deleted together, after the owner's OK.

None. The 126 files listed here before are deleted; git history has them, and so has the repository `3D_Converters` (12 of them in another version).

## Used only by the hidden tabs "3D Viewer" and "3D RVM Viewer"

- `RvmSourceKindPolicy.js`
- `contracts/viewer-commands.js`
- `converters/BrowserConverterExecutor.js`
- `converters/inputxml-basic-glb/InputXmlBasicGeometry.js`
- `converters/invocation-builder.js`
- `converters/py-worker.js`
- `converters/rvm-cache-store.js`
- `converters/rvm-github-bridge.js`
- `converters/rvm-helper-bridge.js`
- `converters/worker-contract.js`
- `core/settings.js`
- `enrichment/SelectedGeometryEnrichmentDetails.js`
- `enrichment/SelectedGeometryEnrichmentPanel.js`
- `enrichment/SelectedGeometryEnrichmentPopupRenderer.js`
- `enrichment/selected-geometry-diagnostics.js`
- `enrichment/selected-geometry-enrichment.js`
- `enrichment/selected-geometry-package.js`
- `enrichment/selected-geometry-scope.js`
- `geometry-workspace/GeometryExportWorkspaceBridge.js`
- `geometry-workspace/GeometryImportHierarchyModel.js`
- `geometry-workspace/GeometryMappingEngine.js`
- `geometry-workspace/GeometryMappingProfileBridge.js`
- `geometry-workspace/GeometryMappingProfiles.js`
- `geometry-workspace/RenderedGeometryFieldDiscovery.js`
- `geometry-workspace/RenderedGeometrySnapshotBuilder.js`
- `js/pcf2glb/glb/BakedRestraintGlyphBmCiiOdContactCorrected.js`
- `js/pcf2glb/glb/GeometryLayerMetadata.js`
- `js/pcf2glb/glb/GeometryTraceMetadata.js`
- `js/pcf2glb/glb/RestraintOdGapPlacementPolicy.js`
- `js/pcf2glb/glb/RestraintVisualProfile.js`
- `js/pcf2glb/glb/SupportRecordNormalizer.js`
- `js/pcf2glb/glb/applyEngineeringPalette.js`
- `js/pcf2glb/glb/buildComponentObject.js`
- `js/pcf2glb/glb/buildExportScene.js`
- `js/pcf2glb/glb/buildNodeLabelObject.js`
- `js/pcf2glb/glb/buildPipeMesh.js`
- `js/pcf2glb/glb/engineeringPalette.js`
- `js/pcf2glb/glb/enhanceLocalizedBendProxy.js`
- `js/pcf2glb/glb/enhanceSupportDirectionProxyReferenceV2.js`
- `js/pcf2glb/glb/enhanceTeeBodyProxy.js`
- `js/pcf2glb/glb/hideGlbLabelAnchorMarkers.js`
- `js/pcf2glb/import/ImportFromRawParser.js`
- `js/pcf2glb/import/NativeXmlDirectBuilder.js`
- `js/pcf2glb/pcf/normalizePcfModel.js`
- `js/pcf2glb/pcf/parsePcfText.js`
- `js/pcf2glb/pcf/splitPcfBlocks.js`
- `parser/accdb-mdb.js`
- `parser/caesar-parser.js`
- `parser/pdf-parser.js`
- `parser/sections/bends.js`
- `parser/sections/elements.js`
- `parser/sections/forces.js`
- `parser/sections/restraints.js`
- `parser/sections/units.js`
- `parser/sections/xml-elements.js`
- `parser/stp-support-parser.js`
- `parser/validator.js`
- `parser/xml-graph-builder.js`
- `parser/xml-support-builder.js`
- `pcf-builder/3DV_PCFSerializer.js`
- `pcfx/Pcfx_Core.js`
- `pcfx/Pcfx_GlbAdapter.js`
- `pcfx/Pcfx_PcfAdapter.js`
- `rvm-viewer/RvmProgressiveModelRootPatch.js`
- `rvm-viewer/RvmProgressiveModelRootPatchV4.js`
- `rvm-viewer/RvmProgressiveModelRootPatchV5.js`
- `rvm-viewer/RvmSectioning.js`
- `rvm-viewer/RvmSelectionAdapter.js`
- `rvm-viewer/RvmSupportIndexAttributeBridge.js`
- `rvm-viewer/RvmSupportMapper.js`
- `rvm-viewer/RvmSupportSymbols.js`
- `rvm-viewer/RvmViewer3D.js`
- `rvm-viewer/RvmVisibilityController.js`
- `rvm/AvevaJsonAutoConnectOverride.js`
- `rvm/AvevaJsonLoader.js`
- `rvm/AvevaJsonVisibleFallbackPatch.js`
- `rvm/BrowserRvmAttEnricher.js`
- `rvm/BrowserRvmAttParser.js`
- `rvm/BrowserRvmCivilFallbackPolicyBridge.js`
- `rvm/BrowserRvmCppMat3x4WorkerPatch.js`
- `rvm/BrowserRvmDishTessellationRuntimePatch.js`
- `rvm/BrowserRvmGeometricFallbackPolicyBridge.js`
- `rvm/BrowserRvmHierarchyParser.js`
- `rvm/BrowserRvmHierarchyTransformParser.js`
- `rvm/BrowserRvmInstructionFilterV2.js`
- `rvm/BrowserRvmLoadBridge.js`
- `rvm/BrowserRvmNativeContainerHierarchy.js`
- `rvm/BrowserRvmNativeFacetGhostPanelPatch.js`
- `rvm/BrowserRvmNativeFacetGroupPrimary.js`
- `rvm/BrowserRvmNativeTessellationRuntimePatch.js`
- `rvm/BrowserRvmParser.js`
- `rvm/BrowserRvmPickDiagnosticsBridge.js`
- `rvm/BrowserRvmRemainingPrimitiveRuntimePatch.js`
- `rvm/BrowserRvmRenderContractAdapter.js`
- `rvm/BrowserRvmRenderPolicyBridge.js`
- `rvm/BrowserRvmRenderSceneBuilder.js`
- `rvm/BrowserRvmSmartCivilFacetPolicy.js`
- `rvm/BrowserRvmSnoutParityRuntimePatch.js`
- `rvm/BrowserRvmTorusParityRuntimePatch.js`
- `rvm/BrowserRvmTransformParser.js`
- `rvm/RevLocalLoader.js`
- `rvm/RvmBundleManifest.js`
- `rvm/RvmDiagnostics.js`
- `rvm/RvmFileLoadedBridge.js`
- `rvm/RvmIdentityMap.js`
- `rvm/RvmLoadPipeline.js`
- `rvm/RvmPrimitiveCapabilityRegistry.js`
- `rvm/RvmStaticBundleLoader.js`
- `rvm/UxmlToAvevaJsonAdapter.js`
- `rvm/browser-rvm-worker.js`
- `tabs/RvmBottomDiagnosticsDrawerBridge.js`
- `tabs/RvmCanvasSelectionSinglePickGuardBridge.js`
- `tabs/RvmDeepSourcePathRecoveryBridge.js`
- `tabs/RvmDeferredBridgeLoader.js`
- `tabs/RvmDiagnosticPanelCollapseBridge.js`
- `tabs/RvmFormatNeutralExactSelectionBridge.js`
- `tabs/RvmFormatNeutralHierarchy.js`
- `tabs/RvmGroupedToolbarPointerBridge.js`
- `tabs/RvmHierarchyCheckboxMultiSelectBridge.js`
- `tabs/RvmHierarchyModelBuilder.js`
- `tabs/RvmHierarchyMultiSelectActionBridge.js`
- `tabs/RvmHierarchyProviderContract.js`
- `tabs/RvmHierarchyProviderDebugBridge.js`
- `tabs/RvmHierarchyProviderDiagnosticsExportBridge.js`
- `tabs/RvmHierarchyProviderHealthBridge.js`
- `tabs/RvmHierarchyProviderParityAuditBridge.js`
- `tabs/RvmHierarchyProviderSelectionParityBridge.js`
- `tabs/RvmHierarchyProviderValidationRecipeBridge.js`
- `tabs/RvmHierarchySelectionBridge.js`
- `tabs/RvmHierarchySmartGridBridge.js`
- `tabs/RvmLabelPerformanceBridge.js`
- `tabs/RvmLeafCanvasPickBridge.js`
- `tabs/RvmLeafSelectionIdentityBridge.js`
- `tabs/RvmLeftPanelResizeCollapseBridge.js`
- `tabs/RvmMaterialModeBridge.js`
- `tabs/RvmMeasureBridge.js`
- `tabs/RvmNativeHierarchyProviderAdapter.js`
- `tabs/RvmNativeHierarchyProviderRuntimeBridge.js`
- `tabs/RvmNavigationModeArbiterBridge.js`
- `tabs/RvmNavisHierarchyBridge.js`
- `tabs/RvmPolicyInfoBridge.js`
- `tabs/RvmPropertyPanelCollapseAuditBridge.js`
- `tabs/RvmRetiredSupportToolsPurgeBridge.js`
- `tabs/RvmRightPanelTabsBridge.js`
- `tabs/RvmSectionBoxBridge.js`
- `tabs/RvmSelectionDetailsInspectorBridge.js`
- `tabs/RvmSelectionTreeSyncBridge.js`
- `tabs/RvmStagedJsonLoadAdapterBridge.js`
- `tabs/RvmTabStartupHelpers.js`
- `tabs/RvmTagToolsBridge.js`
- `tabs/RvmToolbarCompactBridge.js`
- `tabs/RvmToolbarOverflowController.js`
- `tabs/RvmUiEventSafetyBridge.js`
- `tabs/RvmUiInteractionPanelPatch.js`
- `tabs/RvmViewerInteractionPatch.js`
- `tabs/RvmVisibilityToolbarBridge.js`
- `tabs/RvmVisualQualityControlsBridge.js`
- `tabs/RvmZoneDensitySelectorBridgeV5.js`
- `tabs/RvmZoneLodContextBridge.js`
- `tabs/RvmZoneLodLabelBridge.js`
- `tabs/config-tab.js`
- `tabs/rvm-viewer-module-contract.js`
- `tabs/viewer3d-rvm-file-dialog-singleton.js`
- `tabs/viewer3d-rvm-tab-renderer.js`
- `tabs/viewer3d-rvm-tab.js`
- `tabs/viewer3d-rvm-uxml-import-addon.js`
- `tabs/viewer3d-tab.js`
- `tabs/viewer3d-xml-compare-panel.js`
- `utils/accdb-to-pcf.js`
- `utils/formatter.js`
- `utils/line-no-metadata.js`
- `uxml/UxmlConstants.js`
- `uxml/UxmlFaceModelBuilder.js`
- `uxml/UxmlInputXmlSchemaMapper.js`
- `uxml/UxmlNormalizer.js`
- `uxml/UxmlPackageProfileMapper.js`
- `uxml/UxmlPcfStandardXmlBridge.js`
- `uxml/UxmlProfileDetector.js`
- `uxml/UxmlRayTopoGraphBuilder.js`
- `uxml/UxmlSourceIntakeBridge.js`
- `uxml/UxmlStandardXmlSchemaMapper.js`
- `uxml/UxmlTopoGraphComparator.js`
- `uxml/UxmlTopologyDecisionGate.js`
- `uxml/UxmlTypes.js`
- `uxml/UxmlUniversalTopoGraphBuilder.js`
- `uxml/UxmlValidationGate.js`
- `vendor/from-uxml-xml.js`
- `viewer-3d-config.js`
- `viewer-3d.js`
- `viewer-actions.js`
- `viewer3d/component-panel-model.js`
- `xml-compare/InputXmlImportRouter.js`
- `xml-compare/InputXmlImportRoutes.js`
- `xml-compare/InputXmlRouteReport.js`
- `xml-compare/InputXmlUxmlRoundTripRoute.js`
- `xml-compare/InputXmlUxmlToViewerComponents.js`
