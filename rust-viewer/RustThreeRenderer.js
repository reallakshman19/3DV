import * as THREE from 'three';

const VIEW_PRESETS = Object.freeze({
  iso: { yaw: Math.PI / 4, pitch: Math.PI / 6 },
  top: { yaw: 0, pitch: Math.PI / 2 - 1e-4 },
  front: { yaw: 0, pitch: 0 },
  side: { yaw: Math.PI / 2, pitch: 0 },
  ne: { yaw: (3 * Math.PI) / 4, pitch: Math.PI / 6 },
  nw: { yaw: (-3 * Math.PI) / 4, pitch: Math.PI / 6 },
  sw: { yaw: -Math.PI / 4, pitch: Math.PI / 6 },
});

const SELECTED_COLOR = 0x22c55e;
const SELECTED_EMISSIVE = 0x0f5a2b;
const SEE_THROUGH_OPACITY = 0.22;
const HISTORY_MAX = 32;

export class RustThreeRenderer {
  constructor(canvasHost, callbacks = {}) {
    this.canvasHost = canvasHost;
    this.callbacks = callbacks;
    this.disposed = false;
    this.pausedStageCanvas = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020617);

    const width = Math.max(canvasHost.clientWidth || 1, 1);
    const height = Math.max(canvasHost.clientHeight || 1, 1);
    this.perspCamera = new THREE.PerspectiveCamera(45, width / height, 0.01, 100000);
    this.orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100000);
    this.projectionMode = 'perspective';
    this.camera = this.perspCamera;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      logarithmicDepthBuffer: true,
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    const existing = canvasHost.querySelector('.json-viewer-webgl-canvas');
    if (existing && !existing.dataset.rustCadCanvas) {
      existing.classList.remove('json-viewer-webgl-canvas');
      existing.dataset.rustPausedStageCanvas = 'true';
      existing.style.display = 'none';
      this.pausedStageCanvas = existing;
    } else if (existing) {
      existing.remove();
    }

    this.renderer.domElement.className = 'json-viewer-webgl-canvas';
    this.renderer.domElement.dataset.rustCadCanvas = 'true';
    canvasHost.appendChild(this.renderer.domElement);

    this.modelGroup = new THREE.Group();
    this.selectionGroup = new THREE.Group();
    this.scene.add(
      this.modelGroup,
      this.selectionGroup,
      new THREE.AmbientLight(0xffffff, 0.72),
      new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.45)
    );
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(5, 8, 6);
    const fillLight = new THREE.DirectionalLight(0xbfdbfe, 0.4);
    fillLight.position.set(-6, -4, -5);
    this.scene.add(keyLight, fillLight);

    this.chunkGeometries = [];
    this.baseMaterials = [];
    this.faintMaterials = [];
    this.highlightMaterials = new Map();
    this.defaultMaterial = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.15,
      roughness: 0.6,
    });
    this.faintDefaultMaterial = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.1,
      roughness: 0.7,
      transparent: true,
      opacity: SEE_THROUGH_OPACITY,
      depthWrite: false,
    });

    this.meshesByNode = new Map();
    this.allMeshes = [];
    this.sceneBox = new THREE.Box3();
    this.selectedNodeIds = new Set();
    this.hiddenNodeIds = new Set();
    this.seeThroughActive = false;
    this.explodeFactor = 0;
    this.explodeAxis = 'radial';

    this.controls = {
      yaw: VIEW_PRESETS.iso.yaw,
      pitch: VIEW_PRESETS.iso.pitch,
      target: new THREE.Vector3(),
      radius: 10,
      mode: 'select',
      pointers: new Map(),
      action: '',
      moved: false,
      startX: 0,
      startY: 0,
      history: [],
      historyIndex: -1,
    };

    this._rafPending = false;
    this._resizeRaf = 0;
    this._hoverRaf = false;
    this._hoverCoords = null;
    this._bindEvents();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed || this._resizeRaf) return;
      this._resizeRaf = requestAnimationFrame(() => {
        this._resizeRaf = 0;
        this._resize();
      });
    });
    this.resizeObserver.observe(canvasHost);
    this._syncCamera(false);
    this.requestRender();
  }

  loadPackedScene(packed) {
    this._clearSceneObjects();

    this.chunkGeometries = packed.chunks.map((c) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
      if (c.normals && c.normals.length === c.positions.length) {
        geo.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3));
      }
      if (c.uvs && c.uvs.length > 0) {
        geo.setAttribute('uv', new THREE.BufferAttribute(c.uvs, 2));
      }
      geo.setIndex(new THREE.BufferAttribute(c.indices, 1));
      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    });

    this.baseMaterials = packed.materials.map((m) => {
      const rgba = Array.isArray(m.base_color) ? m.base_color : [0.75, 0.78, 0.82, 1.0];
      const opacity = Number.isFinite(rgba[3]) ? rgba[3] : 1.0;
      const isBlend = m.alpha_mode === 'Blend' || opacity < 0.99;
      const isMask = m.alpha_mode === 'Mask';
      const color = new THREE.Color(rgba[0] ?? 0.75, rgba[1] ?? 0.78, rgba[2] ?? 0.82);
      const std = new THREE.MeshStandardMaterial({
        color,
        metalness: Number.isFinite(m.metallic) ? m.metallic : 0.15,
        roughness: Number.isFinite(m.roughness) ? m.roughness : 0.6,
        side: m.double_sided ? THREE.DoubleSide : THREE.FrontSide,
        transparent: isBlend,
        opacity,
        alphaTest: isMask ? 0.5 : 0,
        depthWrite: !isBlend,
      });
      return std;
    });

    this.faintMaterials = this.baseMaterials.map((mat) => {
      const faint = mat.clone();
      faint.transparent = true;
      faint.opacity = SEE_THROUGH_OPACITY;
      faint.depthWrite = false;
      return faint;
    });

    const box = new THREE.Box3();
    const mat4 = new THREE.Matrix4();

    for (const inst of packed.instances) {
      const geo = this.chunkGeometries[inst.chunk_index];
      if (!geo) continue;
      const matIdx =
        inst.material_index !== null && inst.material_index !== undefined
          ? inst.material_index
          : packed.chunksMeta?.[inst.chunk_index]?.material_index ?? null;
      const baseMat =
        matIdx !== null && this.baseMaterials[matIdx]
          ? this.baseMaterials[matIdx]
          : this.defaultMaterial;
      const faintMat =
        matIdx !== null && this.faintMaterials[matIdx]
          ? this.faintMaterials[matIdx]
          : this.faintDefaultMaterial;

      const mesh = new THREE.Mesh(geo, baseMat);
      mat4.fromArray(inst.world_matrix);
      // A composed CAD transform may include shear; decomposing into TRS loses it.
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(mat4);
      mesh.position.setFromMatrixPosition(mat4);
      mesh.updateMatrixWorld(true);

      const meshBox = new THREE.Box3().setFromObject(mesh);
      if (!meshBox.isEmpty()) box.union(meshBox);

      mesh.userData = {
        nodeId: inst.node_id,
        chunkIndex: inst.chunk_index,
        materialIndex: matIdx,
        baseMaterial: baseMat,
        faintMaterial: faintMat,
        originalPosition: mesh.position.clone(),
        meshBox,
      };

      this.modelGroup.add(mesh);
      this.allMeshes.push(mesh);
      if (!this.meshesByNode.has(inst.node_id)) {
        this.meshesByNode.set(inst.node_id, []);
      }
      this.meshesByNode.get(inst.node_id).push(mesh);
    }

    this.sceneBox = box.isEmpty()
      ? new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1))
      : box;
    this.selectedNodeIds.clear();
    this.hiddenNodeIds.clear();
    this.seeThroughActive = false;
    this.explodeFactor = 0;
    this.controls.history = [];
    this.controls.historyIndex = -1;

    this.fitAll('iso');
  }

  setToolMode(mode) {
    this.controls.mode = ['orbit', 'pan', 'select'].includes(mode) ? mode : 'select';
    const canvas = this.renderer.domElement;
    canvas.classList.toggle('mode-orbit', this.controls.mode === 'orbit');
    canvas.classList.toggle('mode-pan', this.controls.mode === 'pan');
  }

  setProjection(mode) {
    this.projectionMode = mode === 'orthographic' ? 'orthographic' : 'perspective';
    this.camera =
      this.projectionMode === 'orthographic' ? this.orthoCamera : this.perspCamera;
    this._syncCamera(false);
    this.requestRender();
    this.callbacks.onCameraUpdate?.(this.camera);
  }

  setViewPreset(preset) {
    const view = VIEW_PRESETS[preset];
    if (!view) return;
    this.fitBox(this._visibleBounds(), view);
  }

  fitAll(presetName = null) {
    const view = presetName ? VIEW_PRESETS[presetName] : null;
    this.fitBox(this._visibleBounds(), view);
  }

  fitSelection() {
    if (!this.selectedNodeIds.size) {
      this.fitAll();
      return false;
    }
    const box = new THREE.Box3();
    for (const nid of this.selectedNodeIds) {
      for (const mesh of this.meshesByNode.get(nid) || []) {
        if (mesh.visible) box.union(new THREE.Box3().setFromObject(mesh));
      }
    }
    if (box.isEmpty()) return false;
    this.fitBox(box, null);
    return true;
  }

  fitBox(box, view = null) {
    const b =
      box && !box.isEmpty()
        ? box
        : new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    if (view) {
      this.controls.yaw = view.yaw;
      this.controls.pitch = view.pitch;
    }
    const center = b.getCenter(new THREE.Vector3());
    const sphere = b.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius, 0.05);
    const fovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const tanHalf = Math.tan(fovRad / 2);
    const aspect = Math.max(this.perspCamera.aspect, 0.1);
    const dist =
      Math.max(radius / tanHalf, radius / (tanHalf * aspect)) * 1.15;

    this.controls.target.copy(center);
    this.controls.radius = Math.max(dist, 0.05);
    this._recordHistory();
    this._syncCamera(false);
    this.requestRender();
    this.callbacks.onCameraUpdate?.(this.camera);
  }

  stepHistory(dir) {
    const nextIdx = this.controls.historyIndex + (dir === 'prev' ? -1 : 1);
    if (nextIdx < 0 || nextIdx >= this.controls.history.length) return false;
    this.controls.historyIndex = nextIdx;
    const entry = this.controls.history[nextIdx];
    this.controls.yaw = entry.yaw;
    this.controls.pitch = entry.pitch;
    this.controls.radius = entry.radius;
    this.controls.target.copy(entry.target);
    this._syncCamera(false);
    this.requestRender();
    this.callbacks.onCameraUpdate?.(this.camera);
    return true;
  }

  setSelection(nodeIds) {
    this.selectedNodeIds = new Set(nodeIds);
    this._applyAppearance();
    this.requestRender();
  }

  setHiddenNodes(hiddenSet) {
    this.hiddenNodeIds = new Set(hiddenSet);
    this._applyAppearance();
    this.requestRender();
  }

  setSeeThrough(enabled) {
    this.seeThroughActive = Boolean(enabled);
    this._applyAppearance();
    this.requestRender();
  }

  setExplode(factor, axis = this.explodeAxis) {
    this.explodeFactor = Number(factor) || 0;
    this.explodeAxis = axis || 'radial';
    const center = this.sceneBox.getCenter(new THREE.Vector3());
    const size = this.sceneBox.getSize(new THREE.Vector3());
    const scale = Math.max(size.length() / 4, 1);

    for (const mesh of this.allMeshes) {
      const orig = mesh.userData.originalPosition;
      if (!orig) continue;
      if (this.explodeFactor === 0) {
        mesh.position.copy(orig);
      } else {
        const meshCenter = mesh.userData.meshBox
          ? mesh.userData.meshBox.getCenter(new THREE.Vector3())
          : orig;
        const dir = new THREE.Vector3().subVectors(meshCenter, center);
        if (this.explodeAxis === 'x') dir.set(dir.x, 0, 0);
        else if (this.explodeAxis === 'y') dir.set(0, dir.y, 0);
        else if (this.explodeAxis === 'z') dir.set(0, 0, dir.z);
        if (dir.lengthSq() > 1e-10) {
          mesh.position
            .copy(orig)
            .addScaledVector(dir.normalize(), this.explodeFactor * 0.01 * scale);
        }
      }
      mesh.matrix.setPosition(mesh.position);
      mesh.updateMatrixWorld(true);
    }
    this._rebuildSelectionBoxes();
    this.requestRender();
  }

  activeViewName() {
    const near = (a, b) =>
      Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-3;
    for (const [name, p] of Object.entries(VIEW_PRESETS)) {
      if (near(this.controls.yaw, p.yaw) && near(this.controls.pitch, p.pitch)) {
        return name;
      }
    }
    return '';
  }

  visibilityCounts() {
    let visible = 0;
    for (const mesh of this.allMeshes) {
      if (mesh.visible) visible += 1;
    }
    return {
      total: this.allMeshes.length,
      visible,
      hidden: this.allMeshes.length - visible,
    };
  }

  nodeBounds(nodeId) {
    const box = new THREE.Box3();
    for (const mesh of this.meshesByNode.get(nodeId) || []) {
      box.union(new THREE.Box3().setFromObject(mesh));
    }
    return box.isEmpty() ? null : box;
  }

  captureSnapshotDataUrl() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  requestRender() {
    if (this.disposed || this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      if (this.disposed) return;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._unbindEvents();
    this.resizeObserver?.disconnect();
    if (this._resizeRaf) {
      cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = 0;
    }
    this._clearSceneObjects();
    this.defaultMaterial.dispose();
    this.faintDefaultMaterial.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    if (this.pausedStageCanvas && this.pausedStageCanvas.isConnected) {
      delete this.pausedStageCanvas.dataset.rustPausedStageCanvas;
      this.pausedStageCanvas.classList.add('json-viewer-webgl-canvas');
      this.pausedStageCanvas.style.display = '';
      this.pausedStageCanvas = null;
    }
  }

  _applyAppearance() {
    const hasSel = this.selectedNodeIds.size > 0;
    for (const mesh of this.allMeshes) {
      const nid = mesh.userData.nodeId;
      const isHidden = this.hiddenNodeIds.has(nid);
      mesh.visible = !isHidden;
      if (!mesh.visible) continue;

      const isSelected = this.selectedNodeIds.has(nid);
      if (isSelected) {
        mesh.material = this._getHighlightMaterial(mesh.userData.baseMaterial);
      } else if (this.seeThroughActive && hasSel) {
        mesh.material = mesh.userData.faintMaterial;
      } else {
        mesh.material = mesh.userData.baseMaterial;
      }
    }
    this._rebuildSelectionBoxes();
  }

  _getHighlightMaterial(base) {
    let hi = this.highlightMaterials.get(base);
    if (!hi) {
      hi = base.clone();
      hi.color.setHex(SELECTED_COLOR);
      hi.emissive?.setHex(SELECTED_EMISSIVE);
      this.highlightMaterials.set(base, hi);
    }
    return hi;
  }

  _rebuildSelectionBoxes() {
    while (this.selectionGroup.children.length) {
      const c = this.selectionGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
    if (!this.selectedNodeIds.size || this.selectedNodeIds.size > 50) return;

    for (const nid of this.selectedNodeIds) {
      const box = new THREE.Box3();
      for (const mesh of this.meshesByNode.get(nid) || []) {
        if (mesh.visible) box.union(new THREE.Box3().setFromObject(mesh));
      }
      if (box.isEmpty()) continue;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const outlineBox = new THREE.BoxGeometry(
          Math.max(size.x, 1e-4),
          Math.max(size.y, 1e-4),
          Math.max(size.z, 1e-4)
      );
      const edges = new THREE.EdgesGeometry(outlineBox);
      outlineBox.dispose();
      const wire = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: SELECTED_COLOR, depthTest: false })
      );
      wire.position.copy(center);
      wire.renderOrder = 2;
      this.selectionGroup.add(wire);
    }
  }

  _clearSceneObjects() {
    while (this.modelGroup.children.length) {
      this.modelGroup.children.pop();
    }
    while (this.selectionGroup.children.length) {
      const c = this.selectionGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
    for (const g of this.chunkGeometries) g.dispose();
    for (const m of this.baseMaterials) m.dispose();
    for (const m of this.faintMaterials) m.dispose();
    this.chunkGeometries = [];
    this.baseMaterials = [];
    this.faintMaterials = [];
    for (const m of this.highlightMaterials.values()) m.dispose();
    this.highlightMaterials.clear();
    this.meshesByNode.clear();
    this.allMeshes = [];
  }

  _visibleBounds() {
    const box = new THREE.Box3();
    for (const mesh of this.allMeshes) {
      if (mesh.visible) box.union(new THREE.Box3().setFromObject(mesh));
    }
    return box.isEmpty() ? this.sceneBox : box;
  }

  _axes() {
    const { yaw, pitch } = this.controls;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const right = new THREE.Vector3(cy, 0, -sy);
    const up = new THREE.Vector3(-sp * sy, cp, -sp * cy);
    const back = new THREE.Vector3(cp * sy, sp, cp * cy);
    return { right, up, back };
  }

  _syncCamera(notify = true) {
    const { right, up, back } = this._axes();
    const basis = new THREE.Matrix4().makeBasis(right, up, back);
    const quat = new THREE.Quaternion().setFromRotationMatrix(basis);

    this.perspCamera.quaternion.copy(quat);
    this.perspCamera.position
      .copy(this.controls.target)
      .addScaledVector(back, this.controls.radius);
    this.perspCamera.up.copy(up);
    const modelRadius = Math.max(
      this.sceneBox.isEmpty() ? 10 : this.sceneBox.getBoundingSphere(new THREE.Sphere()).radius,
      1
    );
    this.perspCamera.near = Math.max(this.controls.radius * 1e-4, 0.005);
    this.perspCamera.far = Math.max(this.controls.radius + modelRadius * 10, 10000);
    this.perspCamera.updateProjectionMatrix();
    this.perspCamera.updateMatrixWorld();

    const halfH =
      this.controls.radius *
      Math.tan(THREE.MathUtils.degToRad(this.perspCamera.fov) / 2);
    const halfW = halfH * this.perspCamera.aspect;
    const reach = this.controls.radius + modelRadius * 2;
    Object.assign(this.orthoCamera, {
      left: -halfW,
      right: halfW,
      top: halfH,
      bottom: -halfH,
      near: 0.01,
      far: reach * 4,
    });
    this.orthoCamera.quaternion.copy(quat);
    this.orthoCamera.position
      .copy(this.controls.target)
      .addScaledVector(back, reach);
    this.orthoCamera.up.copy(up);
    this.orthoCamera.updateProjectionMatrix();
    this.orthoCamera.updateMatrixWorld();

    if (notify) this.callbacks.onCameraUpdate?.(this.camera);
  }

  _resize() {
    if (this.disposed) return;
    const width = Math.max(this.canvasHost.clientWidth || 1, 1);
    const height = Math.max(this.canvasHost.clientHeight || 1, 1);
    this.perspCamera.aspect = width / height;
    this._syncCamera(false);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
  }

  _recordHistory() {
    const { history, historyIndex, yaw, pitch, radius, target } = this.controls;
    const trimmed = history.slice(0, historyIndex + 1);
    trimmed.push({ yaw, pitch, radius, target: target.clone() });
    if (trimmed.length > HISTORY_MAX) trimmed.shift();
    this.controls.history = trimmed;
    this.controls.historyIndex = trimmed.length - 1;
  }

  _raycast(clientX, clientY) {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - bounds.left) / Math.max(bounds.width, 1)) * 2 - 1,
      -(((clientY - bounds.top) / Math.max(bounds.height, 1)) * 2 - 1)
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, this.camera);
    const visible = this.allMeshes.filter((m) => m.visible);
    const hits = raycaster.intersectObjects(visible, false);
    return hits[0] || null;
  }

  _bindEvents() {
    const canvas = this.renderer.domElement;
    this._onPointerDown = (e) => {
      const action =
        e.button === 1
          ? 'pan'
          : e.button === 2
          ? 'orbit'
          : this.controls.mode;
      this.controls.startX = e.clientX;
      this.controls.startY = e.clientY;
      this.controls.moved = false;
      this.controls.action = action;
      this.controls.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (action !== 'select') {
        e.preventDefault();
        canvas.setPointerCapture?.(e.pointerId);
      }
    };

    this._onPointerMove = (e) => {
      const ptr = this.controls.pointers.get(e.pointerId);
      if (ptr) {
        const dx = e.clientX - ptr.x;
        const dy = e.clientY - ptr.y;
        ptr.x = e.clientX;
        ptr.y = e.clientY;
        if (Math.hypot(e.clientX - this.controls.startX, e.clientY - this.controls.startY) > 4) {
          this.controls.moved = true;
        }
        const h = Math.max(canvas.clientHeight || 1, 1);
        if (this.controls.action === 'orbit') {
          const perPx = (2 * Math.PI) / h;
          this.controls.yaw -= dx * perPx;
          this.controls.pitch = Math.min(
            Math.max(this.controls.pitch + dy * perPx, -Math.PI / 2 + 1e-4),
            Math.PI / 2 - 1e-4
          );
          this._syncCamera(true);
          this.requestRender();
        } else if (this.controls.action === 'pan') {
          const unit =
            (2 *
              this.controls.radius *
              Math.tan(THREE.MathUtils.degToRad(this.perspCamera.fov) / 2)) /
            h;
          const { right, up } = this._axes();
          this.controls.target
            .addScaledVector(right, -dx * unit)
            .addScaledVector(up, dy * unit);
          this._syncCamera(true);
          this.requestRender();
        }
        return;
      }

      if (e.target !== canvas) {
        if (this._hoverCoords) this.callbacks.onHover?.(null);
        this._hoverCoords = null;
        return;
      }
      this._hoverCoords = { x: e.clientX, y: e.clientY };
      if (!this._hoverRaf) {
        this._hoverRaf = true;
        requestAnimationFrame(() => {
          this._hoverRaf = false;
          if (this.disposed || !this._hoverCoords) return;
          const hit = this._raycast(this._hoverCoords.x, this._hoverCoords.y);
          this.callbacks.onHover?.(hit ? hit.point : null);
        });
      }
    };

    this._onPointerUp = (e) => {
      const hadPtr = this.controls.pointers.delete(e.pointerId);
      if (hadPtr && this.controls.moved && this.controls.action !== 'select') {
        this._recordHistory();
      }
      if (
        hadPtr && this.controls.action === 'select' && e.type !== 'pointercancel' && e.button === 0 &&
        !this.controls.moved &&
        Math.hypot(e.clientX - this.controls.startX, e.clientY - this.controls.startY) <= 5
      ) {
        const hit = this._raycast(e.clientX, e.clientY);
        const nodeId = hit?.object?.userData?.nodeId ?? null;
        this.callbacks.onSelect?.(nodeId, e.ctrlKey || e.metaKey || e.shiftKey);
      }
      if (hadPtr) this.controls.moved = false;
    };

    this._onWheel = (e) => {
      e.preventDefault();
      const factor = Math.exp(Math.min(Math.max(e.deltaY, -300), 300) * 0.0012);
      this.controls.radius = Math.min(Math.max(this.controls.radius * factor, 0.01), 1e7);
      this._syncCamera(true);
      this.requestRender();
    };

    this._onContextMenu = (e) => e.preventDefault();
    this._onMouseDown = (e) => {
      if (e.button === 1) e.preventDefault();
    };

    canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    canvas.addEventListener('wheel', this._onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this._onContextMenu);
    canvas.addEventListener('mousedown', this._onMouseDown);
  }

  _unbindEvents() {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    canvas.removeEventListener('wheel', this._onWheel);
    canvas.removeEventListener('contextmenu', this._onContextMenu);
    canvas.removeEventListener('mousedown', this._onMouseDown);
  }
}
