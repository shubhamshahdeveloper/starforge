import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  checkGhostPlacementValidity,
  resolveFirstPersonMove,
} from '../../engine/firstPersonPhysics';
import { ZONE_META } from '../../engine/rulesEngine';
import {
  runBodyClearanceCheck,
  sampleCrewAvatarsAtHour,
} from '../../engine/simulations';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { Vec3 } from '../../types/habitat';
import { FirstPersonHUD } from './FirstPersonHUD';
import {
  buildGhostPreviewGroup,
  buildHatchGroup,
  buildModuleGroup,
  buildNoiseFieldOverlay,
  buildZoneGroup,
  createRealisticEarthGroup,
  createSolarPanelTexture,
  createStarfield,
  detectSoftwareWebGL,
  disposeObject3D,
  getZoneSeverityMap,
} from './habitatThreeBuilder';
import { createInteriorKitAssets, type InteriorKitAssets } from './interiorKit';

interface ProjectedLabel {
  id: string;
  text: string;
  subtext?: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
}

const _projVec = new THREE.Vector3();
const _targetVec = new THREE.Vector3();
const _camGoalVec = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _dragHit = new THREE.Vector3();
const _fpForward = new THREE.Vector3();
const _fpRight = new THREE.Vector3();
const _fpUp = new THREE.Vector3();
const _fpAccel = new THREE.Vector3();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _fpRayOrigin = new THREE.Vector3();
const _fpRayDir = new THREE.Vector3();

export const Habitat3DViewport: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [heldInvalidReason, setHeldInvalidReason] = useState<string | null>(null);

  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const hoveredId = useHabiForgeStore((s) => s.hoveredId);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);
  const cameraPreset = useHabiForgeStore((s) => s.cameraPreset);
  const cameraPresetNonce = useHabiForgeStore((s) => s.cameraPresetNonce);
  const cameraFocusTarget = useHabiForgeStore((s) => s.cameraFocusTarget);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const explodedView = useHabiForgeStore((s) => s.explodedView);
  const noiseHeatmap = useHabiForgeStore((s) => s.noiseHeatmap);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const flyInTrigger = useHabiForgeStore((s) => s.flyInTrigger);
  const optimizationCandidates = useHabiForgeStore((s) => s.optimizationCandidates);
  const previewCandidateId = useHabiForgeStore((s) => s.previewCandidateId);

  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const fpWalkMode = useHabiForgeStore((s) => s.fpWalkMode);
  const fpHeldZoneId = useHabiForgeStore((s) => s.fpHeldZoneId);
  const snapEnabled = useHabiForgeStore((s) => s.snapEnabled);

  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const crewDayPlaying = useHabiForgeStore((s) => s.crewDayPlaying);
  const spofHighlightHatchIds = useHabiForgeStore((s) => s.spofHighlightHatchIds);
  const emergencyDrill = useHabiForgeStore((s) => s.emergencyDrill);
  const toggleDrillRoute = useHabiForgeStore((s) => s.toggleDrillRoute);
  const stopEmergencyDrill = useHabiForgeStore((s) => s.stopEmergencyDrill);
  const bodyClearanceConfig = useHabiForgeStore((s) => s.bodyClearanceConfig);

  const editorTool = useHabiForgeStore((s) => s.editorTool);

  const [drillElapsedSec, setDrillElapsedSec] = useState(0);

  // Refs synced to latest Zustand state for imperative Three.js loop
  const stateRef = useRef({
    layout,
    validation,
    selectedId,
    hoveredId,
    showLabels,
    showMeasurements,
    explodedView,
    emergencyMode,
    reduceMotion,
    firstPersonMode,
    fpWalkMode,
    fpHeldZoneId,
    snapEnabled,
    activeSimTool,
    crewDayHour,
    crewDayPlaying,
    emergencyDrill,
    editorTool,
  });
  stateRef.current = {
    layout,
    validation,
    selectedId,
    hoveredId,
    showLabels,
    showMeasurements,
    explodedView,
    emergencyMode,
    reduceMotion,
    firstPersonMode,
    fpWalkMode,
    fpHeldZoneId,
    snapEnabled,
    activeSimTool,
    crewDayHour,
    crewDayPlaying,
    emergencyDrill,
    editorTool,
  };

  const sceneRefs = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    perspCam?: THREE.PerspectiveCamera;
    orthoCam?: THREE.OrthographicCamera;
    activeCam?: THREE.Camera;
    controls?: OrbitControls;
    stationRoot?: THREE.Group;
    modulesGroup?: THREE.Group;
    zonesGroup?: THREE.Group;
    hatchesGroup?: THREE.Group;
    overlayGroup?: THREE.Group;
    fpGhostGroup?: THREE.Group;
    gridHelper?: THREE.GridHelper;
    ambientLight?: THREE.HemisphereLight;
    emergencyParticles?: THREE.InstancedMesh;
    crewAvatarsMesh?: THREE.InstancedMesh;
    solarTex?: THREE.CanvasTexture;
    kitAssets?: InteriorKitAssets;
    glideActive?: boolean;
    glideCamPos?: THREE.Vector3;
    glideTarget?: THREE.Vector3;
    flyInProgress?: number;
    explodedFactor?: number;
    fpState?: {
      flyInPhase: number;
      flyStart: THREE.Vector3;
      flyHatch: THREE.Vector3;
      flyEnd: THREE.Vector3;
      yaw: number;
      pitch: number;
      roll: number;
      velocity: THREE.Vector3;
      heldRotY: number;
      heldPreviewPos: Vec3;
      heldValid: boolean;
      heldModuleId: string;
      lastHudSync: number;
      lastRaycastSync: number;
    };
    requestRebuild?: () => void;
  }>({});

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser context. Use the 2D Plan view.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 600;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context paused. Switching or restoring...');
    };
    const handleContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141413);
    scene.fog = new THREE.FogExp2(0x141413, 0.004);

    // Studio environment reflection (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const perspCam = new THREE.PerspectiveCamera(45, width / height, 0.1, 400);
    perspCam.position.set(12, 11, 17);

    const aspect = width / height;
    const frustum = 15;
    const orthoCam = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      0.1,
      400
    );
    orthoCam.position.set(12, 14, 17);

    const activeCam: THREE.Camera = perspCam;

    const controls = new OrbitControls(perspCam, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4;
    controls.maxDistance = 60;
    controls.target.set(0, 0, 0);

    controls.addEventListener('start', () => {
      sceneRefs.current.glideActive = false;
    });

    // Soft Neutral Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xeceae4, 0x1c1c1a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.45);
    keyLight.position.set(18, 22, 16);
    keyLight.castShadow = !isSoftwareGl;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x98958c, 0.55);
    rimLight.position.set(-16, -6, -18);
    scene.add(rimLight);

    // Subtle Starfield on near-black CAD space
    const stars = createStarfield(520);
    scene.add(stars);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const sunDir = keyLight.position.clone().normalize();
    const earthRig = createRealisticEarthGroup(maxAniso, sunDir, 18.5);
    earthRig.group.position.set(-34, -24, -46);
    scene.add(earthRig.group);

    const solarTex = createSolarPanelTexture(maxAniso);
    const kitAssets = createInteriorKitAssets(maxAniso);

    // Neutral CAD Grid Helper (hidden by default)
    const gridHelper = new THREE.GridHelper(32, 32, 0x2e2e2b, 0x1c1c1a);
    gridHelper.position.y = -2.5;
    gridHelper.visible = useHabiForgeStore.getState().showGrid;
    scene.add(gridHelper);

    // Station Groups
    const stationRoot = new THREE.Group();
    const modulesGroup = new THREE.Group();
    const zonesGroup = new THREE.Group();
    const hatchesGroup = new THREE.Group();
    const overlayGroup = new THREE.Group();
    const fpGhostGroup = new THREE.Group();
    fpGhostGroup.visible = false;
    stationRoot.add(modulesGroup, zonesGroup, hatchesGroup, overlayGroup, fpGhostGroup);
    scene.add(stationRoot);

    // Emergency BFS flow particles (InstancedMesh)
    const particleCount = 72;
    const pGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const pMat = new THREE.MeshBasicMaterial({ color: 0x8a9a6b });
    const emergencyParticles = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    emergencyParticles.visible = false;
    emergencyParticles.frustumCulled = false;
    scene.add(emergencyParticles);

    // Stage 3 Crew Day simulation avatars (InstancedMesh up to 24 crew)
    const crewGeo = new THREE.CapsuleGeometry(0.14, 0.42, 6, 10);
    const crewMat = new THREE.MeshStandardMaterial({
      color: 0xc8b88a,
      emissive: 0x6e6243,
      emissiveIntensity: 0.18,
      roughness: 0.42,
      metalness: 0.15,
    });
    const crewAvatarsMesh = new THREE.InstancedMesh(crewGeo, crewMat, 24);
    crewAvatarsMesh.visible = false;
    crewAvatarsMesh.frustumCulled = false;
    scene.add(crewAvatarsMesh);

    const fpState = {
      flyInPhase: 1,
      flyStart: new THREE.Vector3(12, 11, 17),
      flyHatch: new THREE.Vector3(0, 0, -2),
      flyEnd: new THREE.Vector3(0, 0, 0),
      yaw: -Math.PI / 2,
      pitch: 0,
      roll: 0,
      velocity: new THREE.Vector3(),
      heldRotY: 0,
      heldPreviewPos: [0, 0, 0] as Vec3,
      heldValid: true,
      heldModuleId: '',
      lastHudSync: 0,
      lastRaycastSync: 0,
    };

    sceneRefs.current = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      activeCam,
      controls,
      stationRoot,
      modulesGroup,
      zonesGroup,
      hatchesGroup,
      overlayGroup,
      fpGhostGroup,
      gridHelper,
      ambientLight: hemiLight,
      emergencyParticles,
      crewAvatarsMesh,
      solarTex,
      kitAssets,
      glideActive: false,
      glideCamPos: new THREE.Vector3(),
      glideTarget: new THREE.Vector3(),
      flyInProgress: 1,
      explodedFactor: 0,
      fpState,
    };

    // First-person keyboard & mouse look state
    const keysPressed = new Set<string>();
    let fpDragLookActive = false;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.tagName === 'SELECT')
      ) {
        return;
      }

      const st = stateRef.current;
      if (!st.firstPersonMode) return;

      keysPressed.add(e.code);
      if (e.code === 'Space') e.preventDefault();

      const store = useHabiForgeStore.getState();

      if (e.code === 'Escape') {
        if (store.fpHeldZoneId) {
          store.setFpHeldZoneId(null);
          fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        } else {
          if (document.pointerLockElement === renderer.domElement) {
            document.exitPointerLock?.();
          }
          store.exitHabitat();
        }
        return;
      }

      if (e.code === 'KeyF') {
        if (store.fpHeldZoneId) {
          const heldId = store.fpHeldZoneId;
          store.moveZone(
            heldId,
            fpState.heldPreviewPos,
            fpState.heldModuleId || undefined,
            true
          );
          store.updateZone(heldId, { rotation: [0, fpState.heldRotY, 0] }, false);
          store.setFpHeldZoneId(null);
          fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        } else if (store.fpCrosshairTarget?.kind === 'zone') {
          const z = store.layout.zones.find((item) => item.id === store.fpCrosshairTarget!.id);
          if (z) {
            fpState.heldRotY = z.rotation[1] || 0;
            store.setFpHeldZoneId(z.id);
            store.selectItem(z.id, 'zone');
          }
        }
        return;
      }

      if (e.code === 'KeyR') {
        if (store.fpHeldZoneId) {
          fpState.heldRotY = Number(((fpState.heldRotY + Math.PI / 2) % (Math.PI * 2)).toFixed(3));
        } else if (store.fpCrosshairTarget?.kind === 'zone') {
          const z = store.layout.zones.find((item) => item.id === store.fpCrosshairTarget!.id);
          if (z) {
            store.updateZone(z.id, {
              rotation: [
                0,
                Number((((z.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
                0,
              ],
            });
          }
        }
        return;
      }

      if (e.code === 'Delete' || e.code === 'Backspace') {
        const targetId =
          store.fpHeldZoneId ||
          (store.fpCrosshairTarget?.kind === 'zone' ? store.fpCrosshairTarget.id : null);
        if (targetId) {
          store.deleteZone(targetId);
          store.setFpHeldZoneId(null);
          fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };

    // Raycasting & Direct Dragging on Horizontal Plane
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let draggingZoneId: string | null = null;
    let dragOffset = new THREE.Vector3();
    let pointerDownMoved = false;

    const updatePointerNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (stateRef.current.firstPersonMode) {
        fpDragLookActive = true;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        try {
          if (document.pointerLockElement !== renderer.domElement) {
            const p = renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch {
          // Pointer lock optional; drag look still works seamlessly
        }
        return;
      }
      if (e.button !== 0) return;
      updatePointerNdc(e);
      const cam = sceneRefs.current.activeCam!;
      raycaster.setFromCamera(pointerNdc, cam);
      const hits = raycaster.intersectObjects(zonesGroup.children, true);
      pointerDownMoved = false;

      if (hits.length > 0) {
        const hitZoneId = hits[0].object.userData?.itemId as string | undefined;
        if (hitZoneId) {
          const store = useHabiForgeStore.getState();
          const zone = store.layout.zones.find((z) => z.id === hitZoneId);
          if (zone) {
            store.selectItem(hitZoneId, 'zone');
            if (stateRef.current.editorTool === 'rotate') {
              store.updateZone(zone.id, {
                rotation: [
                  0,
                  Number((((zone.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
                  0,
                ],
              });
              return;
            }
            store.pushHistorySnapshot();
            draggingZoneId = hitZoneId;
            controls.enabled = false;
            _dragPlane.constant = -zone.position[1];
            if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
              dragOffset.set(
                zone.position[0] - _dragHit.x,
                0,
                zone.position[2] - _dragHit.z
              );
            }
            renderer.domElement.style.cursor = 'grabbing';
            return;
          }
        }
      }

      // Check hatch click
      const hatchHits = raycaster.intersectObjects(hatchesGroup.children, true);
      if (hatchHits.length > 0) {
        const hid = hatchHits[0].object.userData?.itemId as string | undefined;
        if (hid) {
          useHabiForgeStore.getState().selectItem(hid, 'hatch');
        }
      }
    };

    let lastHoverTime = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (stateRef.current.firstPersonMode) {
        const locked = document.pointerLockElement === renderer.domElement;
        if (locked || fpDragLookActive) {
          const dx = locked ? e.movementX : e.clientX - lastMouseX;
          const dy = locked ? e.movementY : e.clientY - lastMouseY;
          lastMouseX = e.clientX;
          lastMouseY = e.clientY;
          fpState.yaw -= dx * 0.0024;
          fpState.pitch = Math.max(-1.42, Math.min(1.42, fpState.pitch - dy * 0.0024));
        }
        return;
      }

      updatePointerNdc(e);
      const cam = sceneRefs.current.activeCam!;

      if (draggingZoneId) {
        pointerDownMoved = true;
        raycaster.setFromCamera(pointerNdc, cam);
        if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
          const store = useHabiForgeStore.getState();
          const current = store.layout.zones.find((z) => z.id === draggingZoneId);
          if (current) {
            const nextPos: Vec3 = [
              _dragHit.x + dragOffset.x,
              current.position[1],
              _dragHit.z + dragOffset.z,
            ];
            store.moveZone(draggingZoneId, nextPos, undefined, false);
          }
        }
        return;
      }

      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;

      raycaster.setFromCamera(pointerNdc, cam);
      const hits = raycaster.intersectObjects(zonesGroup.children, true);
      const nextHover = hits[0]?.object.userData?.itemId || null;
      if (nextHover !== useHabiForgeStore.getState().hoveredId) {
        useHabiForgeStore.getState().setHoveredId(nextHover);
      }
      renderer.domElement.style.cursor = nextHover
        ? stateRef.current.editorTool === 'rotate'
          ? 'pointer'
          : stateRef.current.editorTool === 'move'
          ? 'move'
          : 'grab'
        : 'default';
    };

    const onPointerUp = () => {
      fpDragLookActive = false;
      if (stateRef.current.firstPersonMode) return;
      if (draggingZoneId) {
        draggingZoneId = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'default';
      } else if (!pointerDownMoved) {
        raycaster.setFromCamera(pointerNdc, sceneRefs.current.activeCam!);
        const zHits = raycaster.intersectObjects(zonesGroup.children, true);
        const hHits = raycaster.intersectObjects(hatchesGroup.children, true);
        if (zHits.length === 0 && hHits.length === 0) {
          useHabiForgeStore.getState().selectItem(null, null);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // Resize observer
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 600;
      const asp = w / h;
      perspCam.aspect = asp;
      perspCam.updateProjectionMatrix();
      orthoCam.left = (-frustum * asp) / 2;
      orthoCam.right = (frustum * asp) / 2;
      orthoCam.top = frustum / 2;
      orthoCam.bottom = -frustum / 2;
      orthoCam.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    // Animation loop with software WebGL pacing
    let frameId = 0;
    let lastTime = performance.now();
    let lastLabelSync = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = now / 1000;
      const st = stateRef.current;

      // Slowly rotate realistic Earth surface & upper cloud layer
      if (!st.reduceMotion) {
        earthRig.surfaceMesh.rotation.y += dt * 0.012;
        earthRig.cloudsMesh.rotation.y += dt * 0.017;
      }

      // Camera control: First-person interior navigation OR Orbit glide
      const cam = sceneRefs.current.activeCam!;
      if (st.firstPersonMode) {
        sceneRefs.current.activeCam = perspCam;
        controls.enabled = false;

        if (fpState.flyInPhase < 1) {
          fpState.flyInPhase = st.reduceMotion
            ? 1
            : Math.min(1, fpState.flyInPhase + dt * 0.95);
          const p = fpState.flyInPhase;
          if (p < 0.5) {
            const sub = p * 2;
            const e = 1 - Math.pow(1 - sub, 3);
            perspCam.position.lerpVectors(fpState.flyStart, fpState.flyHatch, e);
          } else {
            const sub = (p - 0.5) * 2;
            const e = 1 - Math.pow(1 - sub, 3);
            perspCam.position.lerpVectors(fpState.flyHatch, fpState.flyEnd, e);
          }
          perspCam.lookAt(fpState.flyEnd.x - 2.5, fpState.flyEnd.y, fpState.flyEnd.z);
        } else {
          // 6-DOF Microgravity movement & optional Walk mode
          if (st.fpWalkMode) {
            fpState.roll = THREE.MathUtils.damp(fpState.roll, 0, 10, dt);
          } else {
            const rollInput = (keysPressed.has('KeyQ') ? 1 : 0) - (keysPressed.has('KeyE') ? 1 : 0);
            fpState.roll += rollInput * dt * 1.45;
          }

          _fpEuler.set(fpState.pitch, fpState.yaw, fpState.roll, 'YXZ');
          perspCam.quaternion.setFromEuler(_fpEuler);

          _fpForward.set(0, 0, -1).applyQuaternion(perspCam.quaternion);
          _fpRight.set(1, 0, 0).applyQuaternion(perspCam.quaternion);
          _fpUp.set(0, 1, 0).applyQuaternion(perspCam.quaternion);

          if (st.fpWalkMode) {
            _fpForward.y = 0;
            if (_fpForward.lengthSq() > 1e-5) _fpForward.normalize();
            _fpRight.y = 0;
            if (_fpRight.lengthSq() > 1e-5) _fpRight.normalize();
            _fpUp.set(0, 1, 0);
          }

          const fwd = (keysPressed.has('KeyW') ? 1 : 0) - (keysPressed.has('KeyS') ? 1 : 0);
          const strafe = (keysPressed.has('KeyD') ? 1 : 0) - (keysPressed.has('KeyA') ? 1 : 0);
          const vert =
            (keysPressed.has('Space') ? 1 : 0) - (keysPressed.has('KeyC') ? 1 : 0);

          _fpAccel.set(0, 0, 0);
          _fpAccel.addScaledVector(_fpForward, fwd);
          _fpAccel.addScaledVector(_fpRight, strafe);
          _fpAccel.addScaledVector(_fpUp, vert);
          if (_fpAccel.lengthSq() > 1e-5) {
            _fpAccel.normalize().multiplyScalar(st.fpWalkMode ? 12.0 : 8.2);
            fpState.velocity.addScaledVector(_fpAccel, dt);
          }

          // Gentle microgravity damping
          const dampK = st.fpWalkMode ? 7.5 : 2.5;
          const dampFactor = Math.exp(-dampK * dt);
          fpState.velocity.multiplyScalar(dampFactor);

          const curPos: Vec3 = [perspCam.position.x, perspCam.position.y, perspCam.position.z];
          let propY = curPos[1] + fpState.velocity.y * dt;
          if (st.fpWalkMode && Math.abs(vert) < 0.01) {
            propY = THREE.MathUtils.damp(propY, -0.18, 6, dt);
          }
          const proposed: Vec3 = [
            curPos[0] + fpState.velocity.x * dt,
            propY,
            curPos[2] + fpState.velocity.z * dt,
          ];

          const drillLayout =
            st.emergencyDrill.active && st.emergencyDrill.blockedHatchIds.length > 0
              ? {
                  ...st.layout,
                  hatches: st.layout.hatches.map((h) =>
                    st.emergencyDrill.blockedHatchIds.includes(h.id) ? { ...h, blocked: true } : h
                  ),
                }
              : st.layout;

          const resolved = resolveFirstPersonMove(
            curPos,
            proposed,
            drillLayout,
            0.26,
            st.fpHeldZoneId
          );
          if (Math.abs(resolved[0] - curPos[0]) < 1e-4) fpState.velocity.x *= 0.2;
          if (Math.abs(resolved[1] - curPos[1]) < 1e-4) fpState.velocity.y *= 0.2;
          if (Math.abs(resolved[2] - curPos[2]) < 1e-4) fpState.velocity.z *= 0.2;
          perspCam.position.set(resolved[0], resolved[1], resolved[2]);

          // Emergency drill arrival check against active unblocked green exit hatches
          if (st.emergencyDrill.active && st.emergencyDrill.completedSec === null) {
            for (const h of drillLayout.hatches) {
              if (!h.isExit || h.blocked) continue;
              const d = Math.hypot(
                resolved[0] - h.position[0],
                resolved[1] - h.position[1],
                resolved[2] - h.position[2]
              );
              if (d <= 1.25) {
                const sec = Number(
                  ((Date.now() - st.emergencyDrill.startedAtMs) / 1000).toFixed(1)
                );
                useHabiForgeStore.getState().completeEmergencyDrill(sec);
                break;
              }
            }
          }

          // Crosshair raycast & live held ghost preview
          if (now - fpState.lastRaycastSync > 65) {
            fpState.lastRaycastSync = now;
            if (st.fpHeldZoneId) {
              const heldZ = st.layout.zones.find((z) => z.id === st.fpHeldZoneId);
              if (heldZ) {
                _fpRayDir.set(0, 0, -1).applyQuaternion(perspCam.quaternion).normalize();
                const snap = st.snapEnabled ? 0.25 : 0.05;
                const rawX = perspCam.position.x + _fpRayDir.x * 2.1;
                const rawZ = perspCam.position.z + _fpRayDir.z * 2.1;
                const snapPos: Vec3 = [
                  Number((Math.round(rawX / snap) * snap).toFixed(2)),
                  0,
                  Number((Math.round(rawZ / snap) * snap).toFixed(2)),
                ];
                const check = checkGhostPlacementValidity(
                  heldZ,
                  snapPos,
                  fpState.heldRotY,
                  st.layout
                );
                fpState.heldPreviewPos = snapPos;
                fpState.heldValid = check.valid;
                fpState.heldModuleId = check.moduleId;
                setHeldInvalidReason(check.valid ? null : check.reason || 'Invalid placement');

                fpGhostGroup.visible = true;
                fpGhostGroup.position.set(snapPos[0], snapPos[1], snapPos[2]);
                fpGhostGroup.rotation.set(0, fpState.heldRotY, 0);
                fpGhostGroup.scale.set(
                  heldZ.dimensions[0],
                  heldZ.dimensions[1],
                  heldZ.dimensions[2]
                );
                const gMesh = fpGhostGroup.children[0] as THREE.Mesh | undefined;
                if (gMesh) {
                  (gMesh.material as THREE.MeshBasicMaterial).color.setHex(
                    check.valid ? 0xc8b88a : 0xd0675a
                  );
                }
              }
            } else {
              fpGhostGroup.visible = false;
              setHeldInvalidReason(null);
              _fpRayOrigin.copy(perspCam.position);
              _fpRayDir.set(0, 0, -1).applyQuaternion(perspCam.quaternion).normalize();
              raycaster.set(_fpRayOrigin, _fpRayDir);
              raycaster.far = 6.5;
              const hits = raycaster.intersectObjects(
                [...zonesGroup.children, ...hatchesGroup.children],
                true
              );
              raycaster.far = Infinity;
              const hit = hits[0]?.object;
              const itemId = hit?.userData?.itemId as string | undefined;
              const itemType = hit?.userData?.itemType as 'zone' | 'hatch' | undefined;
              if (itemId && itemType === 'zone') {
                const z = st.layout.zones.find((item) => item.id === itemId);
                useHabiForgeStore
                  .getState()
                  .setFpCrosshairTarget(z ? { id: z.id, kind: 'zone', label: z.name } : null);
              } else if (itemId && itemType === 'hatch') {
                const h = st.layout.hatches.find((item) => item.id === itemId);
                useHabiForgeStore
                  .getState()
                  .setFpCrosshairTarget(h ? { id: h.id, kind: 'hatch', label: h.label } : null);
              } else {
                useHabiForgeStore.getState().setFpCrosshairTarget(null);
              }
            }
          }

          // Sync HUD pose & mini-map at ~12 Hz
          if (now - fpState.lastHudSync > 85) {
            fpState.lastHudSync = now;
            useHabiForgeStore.getState().setFpPlayerPose({
              position: [
                Number(perspCam.position.x.toFixed(2)),
                Number(perspCam.position.y.toFixed(2)),
                Number(perspCam.position.z.toFixed(2)),
              ],
              yaw: fpState.yaw,
            });
          }
        }
      } else if (
        sceneRefs.current.glideActive &&
        sceneRefs.current.glideCamPos &&
        sceneRefs.current.glideTarget
      ) {
        const dampLambda = st.reduceMotion ? 100 : 6.5;
        cam.position.x = THREE.MathUtils.damp(cam.position.x, sceneRefs.current.glideCamPos.x, dampLambda, dt);
        cam.position.y = THREE.MathUtils.damp(cam.position.y, sceneRefs.current.glideCamPos.y, dampLambda, dt);
        cam.position.z = THREE.MathUtils.damp(cam.position.z, sceneRefs.current.glideCamPos.z, dampLambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, sceneRefs.current.glideTarget.x, dampLambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, sceneRefs.current.glideTarget.y, dampLambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, sceneRefs.current.glideTarget.z, dampLambda, dt);
        if (cam.position.distanceTo(sceneRefs.current.glideCamPos) < 0.06) {
          sceneRefs.current.glideActive = false;
        }
      }

      // Fly-in docking animation & Exploded view damping
      const targetExplode = st.explodedView ? 1 : 0;
      sceneRefs.current.explodedFactor = THREE.MathUtils.damp(
        sceneRefs.current.explodedFactor || 0,
        targetExplode,
        st.reduceMotion ? 100 : 7,
        dt
      );
      if ((sceneRefs.current.flyInProgress ?? 1) < 1) {
        sceneRefs.current.flyInProgress = st.reduceMotion
          ? 1
          : Math.min(1, (sceneRefs.current.flyInProgress || 0) + dt * 0.9);
      }
      const flyP = sceneRefs.current.flyInProgress ?? 1;
      const expF = sceneRefs.current.explodedFactor || 0;

      modulesGroup.children.forEach((modObj, idx) => {
        const basePos = modObj.userData?.basePos as Vec3 | undefined;
        if (!basePos) return;
        const stagger = Math.max(0, Math.min(1, (flyP - idx * 0.1) / 0.55));
        const ease = 1 - Math.pow(1 - stagger, 3);
        const flyOffsetY = (1 - ease) * 9;
        const explodeDirX = Math.sign(basePos[0]) * expF * 2.2;
        const explodeDirZ = Math.sign(basePos[2]) * expF * 2.2;
        modObj.position.set(
          basePos[0] + explodeDirX,
          basePos[1] + flyOffsetY,
          basePos[2] + explodeDirZ
        );
      });

      // Subtle critical & warning tint on zones (no glow)
      const sevMap = getZoneSeverityMap(st.validation);
      zonesGroup.traverse((child) => {
        if (child.userData?.isPulseTarget) {
          const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
          const zId = child.userData.itemId as string;
          const sev = sevMap.get(zId);
          if (sev === 'critical') {
            mat.emissive.setHex(0xd0675a);
            mat.emissiveIntensity = st.reduceMotion ? 0.2 : 0.16 + 0.08 * Math.sin(elapsed * 4.0);
          } else if (sev === 'warning') {
            mat.emissive.setHex(0xc99a4b);
            mat.emissiveIntensity = st.reduceMotion ? 0.15 : 0.12 + 0.06 * Math.sin(elapsed * 2.5);
          }
        }
      });

      // Stage 3 Crew Day 24-hour animated crew avatars
      if (st.activeSimTool === 'crew_day') {
        const store = useHabiForgeStore.getState();
        let simHour = store.crewDayHour;
        if (store.crewDayPlaying) {
          simHour = (simHour + dt * 1.4) % 24;
          store.setCrewDayHour(simHour);
        }
        const avatars = sampleCrewAvatarsAtHour(st.layout, simHour);
        const count = Math.min(24, avatars.length);
        crewAvatarsMesh.visible = count > 0;
        crewAvatarsMesh.count = count;
        for (let i = 0; i < count; i++) {
          const av = avatars[i];
          _dummy.position.set(av.position[0], av.position[1], av.position[2]);
          _dummy.rotation.set(av.inSleep ? Math.PI / 2 : 0, 0, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          crewAvatarsMesh.setMatrixAt(i, _dummy.matrix);
        }
        crewAvatarsMesh.instanceMatrix.needsUpdate = true;
      } else {
        crewAvatarsMesh.visible = false;
      }

      // Emergency mode ambient alert & flowing BFS egress particles
      if (st.emergencyMode || st.emergencyDrill.active) {
        hemiLight.color.setHex(0xd0675a);
        hemiLight.groundColor.setHex(0x281816);
        hemiLight.intensity = st.reduceMotion ? 0.9 : 0.78 + 0.2 * Math.sin(elapsed * 4.0);

        const reachable = st.validation.exitPaths.filter((ep) => ep.reachable && ep.pathPoints.length >= 2);
        if (reachable.length > 0) {
          emergencyParticles.visible = true;
          for (let i = 0; i < particleCount; i++) {
            const ep = reachable[i % reachable.length];
            const pts = ep.pathPoints;
            const tRaw = ((elapsed * (st.reduceMotion ? 0.15 : 0.55) + (i / particleCount) * 2.5) % 1);
            const segFloat = tRaw * (pts.length - 1);
            const segIdx = Math.min(pts.length - 2, Math.floor(segFloat));
            const alpha = segFloat - segIdx;
            const pA = pts[segIdx];
            const pB = pts[segIdx + 1];
            _dummy.position.set(
              THREE.MathUtils.lerp(pA[0], pB[0], alpha),
              THREE.MathUtils.lerp(pA[1], pB[1], alpha) + 0.15,
              THREE.MathUtils.lerp(pA[2], pB[2], alpha)
            );
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            emergencyParticles.setMatrixAt(i, _dummy.matrix);
          }
          emergencyParticles.instanceMatrix.needsUpdate = true;
        } else {
          emergencyParticles.visible = false;
        }
      } else {
        hemiLight.color.setHex(0xeceae4);
        hemiLight.groundColor.setHex(0x1c1c1a);
        hemiLight.intensity = 0.85;
        emergencyParticles.visible = false;
      }

      if (!st.firstPersonMode) {
        controls.update();
      }
      renderer.render(scene, sceneRefs.current.activeCam!);

      // Show 3D labels ONLY for hovered / selected zone + nearby zones, de-overlapped in screen space
      if (!st.firstPersonMode && (st.showLabels || st.showMeasurements) && now - lastLabelSync > 70) {
        lastLabelSync = now;
        const w = container.clientWidth || 960;
        const h = container.clientHeight || 600;
        const nextLabels: ProjectedLabel[] = [];

        if (st.showLabels) {
          const selectedZone = st.layout.zones.find((z) => z.id === st.selectedId);
          const candidateZones: { z: (typeof st.layout.zones)[number]; priority: number }[] = [];

          if (selectedZone) {
            candidateZones.push({ z: selectedZone, priority: 0 });
            const nearby = st.layout.zones
              .filter((z) => z.id !== selectedZone.id)
              .map((z) => {
                const dx = z.position[0] - selectedZone.position[0];
                const dy = z.position[1] - selectedZone.position[1];
                const dz = z.position[2] - selectedZone.position[2];
                return { z, dist: Math.hypot(dx, dy, dz) };
              })
              .filter((entry) => entry.dist <= 4.2)
              .sort((a, b) => a.dist - b.dist)
              .slice(0, 3);
            for (const entry of nearby) {
              candidateZones.push({ z: entry.z, priority: 2 + entry.dist });
            }
          }

          if (st.hoveredId && st.hoveredId !== st.selectedId) {
            const hz = st.layout.zones.find((z) => z.id === st.hoveredId);
            if (hz && !candidateZones.some((c) => c.z.id === hz.id)) {
              candidateZones.push({ z: hz, priority: 1 });
            }
          }

          candidateZones.sort((a, b) => a.priority - b.priority);

          for (const { z } of candidateZones) {
            _projVec.set(z.position[0], z.position[1] + z.dimensions[1] * 0.55, z.position[2]);
            _projVec.project(cam);
            const visible = _projVec.z < 1 && _projVec.z > -1;
            if (!visible) continue;
            const px = ((_projVec.x + 1) / 2) * w;
            const py = (-(_projVec.y - 1) / 2) * h;

            // Skip labels that would collide/pile up on screen
            const overlapsExisting = nextLabels.some(
              (existing) => Math.abs(existing.x - px) < 126 && Math.abs(existing.y - py) < 42
            );
            if (overlapsExisting) continue;

            const meta = ZONE_META[z.type];
            nextLabels.push({
              id: z.id,
              text: meta.shortLabel,
              subtext: `${meta.ncLabel} · ${z.volume.toFixed(1)} m³`,
              color: meta.color,
              x: px,
              y: py,
              visible: true,
            });
          }
        }
        if (st.showMeasurements) {
          for (const m of st.layout.modules) {
            if (st.selectedId && m.id !== st.selectedId && !st.showMeasurements) continue;
            _projVec.set(m.position[0], m.position[1] - m.radius - 0.35, m.position[2]);
            _projVec.project(cam);
            const visible = _projVec.z < 1 && _projVec.z > -1;
            nextLabels.push({
              id: `dim-${m.id}`,
              text: `${m.length.toFixed(1)}m × Ø${(m.radius * 2).toFixed(1)}m`,
              color: '#C8B88A',
              x: ((_projVec.x + 1) / 2) * w,
              y: (-(_projVec.y - 1) / 2) * h,
              visible,
            });
          }
        }
        setLabels(nextLabels);
      } else if (st.firstPersonMode || (!st.showLabels && !st.showMeasurements)) {
        setLabels((prev) => (prev.length > 0 ? [] : prev));
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    // Populate first-person ghost preview unit cube
    const fpGhostBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xc8b88a,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    const fpGhostWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xeceae4 })
    );
    fpGhostGroup.add(fpGhostBox, fpGhostWire);

    tick();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      earthRig.dispose();
      solarTex.dispose();
      kitAssets.dispose();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, []);

  // Rebuild station meshes whenever layout, validation, visibility, preview, or interior view changes
  useEffect(() => {
    const { modulesGroup, zonesGroup, hatchesGroup, overlayGroup, solarTex, kitAssets } =
      sceneRefs.current;
    if (!modulesGroup || !zonesGroup || !hatchesGroup || !overlayGroup || !solarTex) return;

    // Clear previous meshes cleanly
    [modulesGroup, zonesGroup, hatchesGroup, overlayGroup].forEach((grp) => {
      while (grp.children.length > 0) {
        const c = grp.children[0];
        grp.remove(c);
        disposeObject3D(c);
      }
    });

    for (const mod of layout.modules) {
      modulesGroup.add(
        buildModuleGroup(mod, solarTex, selectedId === mod.id, kitAssets, firstPersonMode)
      );
    }

    const sevMap = getZoneSeverityMap(validation);
    for (const z of layout.zones) {
      if (hiddenZoneTypes[z.type]) continue;
      const status = sevMap.get(z.id) || 'normal';
      zonesGroup.add(buildZoneGroup(z, status, selectedId === z.id, hoveredId === z.id, kitAssets));
    }

    for (const h of layout.hatches) {
      const effectiveHatch =
        emergencyDrill.active && emergencyDrill.blockedHatchIds.includes(h.id)
          ? { ...h, blocked: true }
          : h;
      hatchesGroup.add(buildHatchGroup(effectiveHatch, selectedId === h.id, kitAssets));
    }

    if (noiseHeatmap) {
      overlayGroup.add(buildNoiseFieldOverlay(layout));
    }

    // Stage 3: SPOF hatch failure highlight rings
    if (spofHighlightHatchIds.length > 0) {
      for (const h of layout.hatches) {
        if (!spofHighlightHatchIds.includes(h.id)) continue;
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.72, 0.045, 10, 28),
          new THREE.MeshBasicMaterial({ color: 0xd0675a })
        );
        halo.rotation.y = Math.PI / 2;
        halo.position.set(h.position[0], h.position[1], h.position[2]);
        overlayGroup.add(halo);
      }
    }

    // Stage 3: Emergency Drill computed 3D egress route ribbon (when requested)
    if (
      emergencyDrill.active &&
      emergencyDrill.showRoute &&
      emergencyDrill.routePoints.length >= 2
    ) {
      const curvePts = emergencyDrill.routePoints.map(
        (p) => new THREE.Vector3(p[0], p[1] - 0.35, p[2])
      );
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.15);
      const routeTube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(16, curvePts.length * 10), 0.045, 8, false),
        new THREE.MeshStandardMaterial({
          color: 0x8a9a6b,
          emissive: 0x8a9a6b,
          emissiveIntensity: 0.35,
        })
      );
      overlayGroup.add(routeTube);
    }

    // Stage 3: Body Clearance swept route corridors & pinch markers
    if (bodyClearanceConfig.active) {
      const clearance = runBodyClearanceCheck(layout, {
        label: 'Astronaut Envelope',
        widthM: bodyClearanceConfig.widthM,
        depthM: bodyClearanceConfig.depthM,
        heightM: bodyClearanceConfig.heightM,
      });
      for (const seg of clearance.sweptRouteSegments) {
        if (seg.length < 2) continue;
        const pts = seg.map((p) => new THREE.Vector3(p[0], p[1] - 0.15, p[2]));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ color: 0xc8b88a, transparent: true, opacity: 0.75 })
        );
        overlayGroup.add(line);
      }
      for (const pinch of clearance.pinchPoints) {
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.24, 14, 14),
          new THREE.MeshStandardMaterial({
            color: 0xd0675a,
            emissive: 0xd0675a,
            emissiveIntensity: 0.25,
            transparent: true,
            opacity: 0.85,
          })
        );
        marker.position.set(pinch.position[0], pinch.position[1], pinch.position[2]);
        overlayGroup.add(marker);
      }
    }

    if (previewCandidateId) {
      const cand = optimizationCandidates.find((c) => c.id === previewCandidateId);
      if (cand) {
        overlayGroup.add(buildGhostPreviewGroup(cand.proposedLayout, cand.changedZoneIds));
      }
    }
  }, [
    layout,
    validation,
    selectedId,
    hoveredId,
    hiddenZoneTypes,
    noiseHeatmap,
    previewCandidateId,
    optimizationCandidates,
    firstPersonMode,
    spofHighlightHatchIds,
    emergencyDrill,
    bodyClearanceConfig,
  ]);

  // Grid visibility
  useEffect(() => {
    if (sceneRefs.current.gridHelper) {
      sceneRefs.current.gridHelper.visible = showGrid;
    }
  }, [showGrid]);

  // Fly-in trigger on generation
  useEffect(() => {
    if (flyInTrigger > 0) {
      sceneRefs.current.flyInProgress = reduceMotion ? 1 : 0;
    }
  }, [flyInTrigger, reduceMotion]);

  // Camera presets (Perspective / Orthographic / Top / Reset)
  useEffect(() => {
    const { perspCam, orthoCam, controls } = sceneRefs.current;
    if (!perspCam || !orthoCam || !controls) return;

    if (cameraPreset === 'orthographic') {
      orthoCam.position.copy(perspCam.position);
      orthoCam.lookAt(controls.target);
      sceneRefs.current.activeCam = orthoCam;
      controls.object = orthoCam;
    } else {
      sceneRefs.current.activeCam = perspCam;
      controls.object = perspCam;
    }

    if (cameraPreset === 'top') {
      sceneRefs.current.glideTarget = _targetVec.set(0, 0, 0).clone();
      sceneRefs.current.glideCamPos = _camGoalVec.set(0, 24, 0.01).clone();
      sceneRefs.current.glideActive = true;
    } else if (cameraPreset === 'reset' || cameraPreset === 'perspective') {
      sceneRefs.current.glideTarget = _targetVec.set(0, 0, 0).clone();
      sceneRefs.current.glideCamPos = _camGoalVec.set(12, 11, 17).clone();
      sceneRefs.current.glideActive = true;
    }
    controls.update();
  }, [cameraPreset, cameraPresetNonce]);

  // Camera glide when user clicks an issue
  useEffect(() => {
    if (!cameraFocusTarget) return;
    const [tx, ty, tz] = cameraFocusTarget.position;
    sceneRefs.current.glideTarget = new THREE.Vector3(tx, ty, tz);
    sceneRefs.current.glideCamPos = new THREE.Vector3(tx + 5.5, ty + 5.2, tz + 7.5);
    sceneRefs.current.glideActive = true;
  }, [cameraFocusTarget]);

  // Enter / Exit First-Person Habitat Mode (fly-in through hatch)
  useEffect(() => {
    const { perspCam, controls, fpState, fpGhostGroup } = sceneRefs.current;
    if (!perspCam || !controls || !fpState) return;

    if (firstPersonMode) {
      const store = useHabiForgeStore.getState();
      const entryHatch =
        store.layout.hatches.find((h) => !h.blocked && h.isExit) ||
        store.layout.hatches.find((h) => !h.blocked) ||
        store.layout.hatches[0];
      const spawn = store.fpPlayerPose.position;

      fpState.flyStart.copy(perspCam.position);
      if (entryHatch) {
        fpState.flyHatch.set(entryHatch.position[0], entryHatch.position[1], entryHatch.position[2]);
      } else {
        fpState.flyHatch.set(spawn[0], spawn[1], spawn[2] - 2.5);
      }
      fpState.flyEnd.set(spawn[0], spawn[1], spawn[2]);
      fpState.flyInPhase = reduceMotion ? 1 : 0;
      fpState.velocity.set(0, 0, 0);
      fpState.yaw = Math.PI / 2; // Look down -X into habitation module
      fpState.pitch = 0;
      fpState.roll = 0;
      sceneRefs.current.activeCam = perspCam;
      controls.enabled = false;
      if (reduceMotion) {
        perspCam.position.copy(fpState.flyEnd);
      }
    } else {
      if (fpGhostGroup) fpGhostGroup.visible = false;
      setHeldInvalidReason(null);
      controls.enabled = true;
      sceneRefs.current.glideTarget = new THREE.Vector3(0, 0, 0);
      sceneRefs.current.glideCamPos = new THREE.Vector3(12, 11, 17);
      sceneRefs.current.glideActive = true;
    }
  }, [firstPersonMode, reduceMotion]);

  // Emergency drill stopwatch tick (updates HUD timer at ~5 Hz while active)
  useEffect(() => {
    if (!emergencyDrill.active || emergencyDrill.completedSec !== null) return;
    setDrillElapsedSec(0);
    const id = window.setInterval(() => {
      setDrillElapsedSec((Date.now() - emergencyDrill.startedAtMs) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [emergencyDrill.active, emergencyDrill.startedAtMs, emergencyDrill.completedSec]);

  if (webglError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg)] text-[var(--text)] p-8 text-center">
        <p className="text-[16px] font-medium text-[var(--text)] mb-2">3D Viewport Unavailable</p>
        <p className="text-[13px] text-[var(--muted)] max-w-md">{webglError}</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[var(--bg)]">
      <div ref={mountRef} className="w-full h-full" />

      {firstPersonMode && (
        <FirstPersonHUD
          heldInvalidReason={heldInvalidReason}
          routeOverlayPoints={
            emergencyDrill.active && emergencyDrill.showRoute
              ? emergencyDrill.routePoints
              : undefined
          }
          drillStatus={
            emergencyDrill.active
              ? {
                  active: true,
                  elapsedSec: drillElapsedSec,
                  blockedModuleName: emergencyDrill.blockedModuleName,
                  showRoute: emergencyDrill.showRoute,
                  completedSec: emergencyDrill.completedSec,
                  onToggleRoute: toggleDrillRoute,
                  onStopDrill: stopEmergencyDrill,
                }
              : null
          }
        />
      )}

      {/* Hover / Selection Only 3D Floating Label */}
      {!firstPersonMode && (showLabels || showMeasurements) && labels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {labels.map(
            (lbl) =>
              lbl.visible && (
                <div
                  key={lbl.id}
                  style={{
                    transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -100%)`,
                  }}
                  className="absolute top-0 left-0 px-2 py-2 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[12px] leading-tight whitespace-nowrap"
                >
                  <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                    <span
                      className="inline-block w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: lbl.color }}
                    />
                    <span>{lbl.text}</span>
                  </div>
                  {lbl.subtext && (
                    <div className="text-[12px] font-mono tabular-nums text-[var(--muted)] mt-1">
                      {lbl.subtext}
                    </div>
                  )}
                </div>
              )
          )}
        </div>
      )}
    </div>
  );
};
