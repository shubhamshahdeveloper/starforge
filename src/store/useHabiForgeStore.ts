import { create } from 'zustand';
import {
  DEFAULT_SAMPLE_MISSION,
  generateLayoutVariant,
  generateThreeLayouts,
} from '../engine/generator';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  moduleLocalToWorld,
  zonesOverlap,
} from '../engine/geometry';
import { optimizeHabitatLayout } from '../engine/optimizer';
import {
  ALL_ZONE_TYPES,
  HABITAT_RULES,
  validateHabitatLayout,
  ZONE_META,
} from '../engine/rulesEngine';
import { prepareEmergencyDrill } from '../engine/simulations';
import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  MissionConfig,
  OptimizationCandidate,
  SavedLayoutRecord,
  ValidationResult,
  Vec3,
  ZoneType,
} from '../types/habitat';

export type AppScreen =
  | 'landing'
  | 'mission'
  | 'generate'
  | 'editor'
  | 'compare'
  | 'report'
  | 'references';

export type ViewMode = '3d' | 'split' | '2d';
export type CameraPreset = 'perspective' | 'orthographic' | 'top' | 'reset';
export type EditorTool = 'select' | 'move' | 'rotate';
export type SimToolId =
  | 'hatch_failure'
  | 'crew_day'
  | 'emergency_drill'
  | 'stress_test'
  | 'body_clearance';

export interface EmergencyDrillState {
  active: boolean;
  blockedModuleId: string;
  blockedModuleName: string;
  blockedHatchIds: string[];
  targetExitHatchId: string | null;
  targetExitLabel: string;
  routePoints: Vec3[];
  showRoute: boolean;
  startedAtMs: number;
  completedSec: number | null;
}

const LOCAL_STORAGE_KEY = 'habiforge_saved_layouts_v1';

let _uidCounter = 1;
function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(_uidCounter++).toString(36)}`;
}

function cloneLayout(layout: HabitatLayout): HabitatLayout {
  return JSON.parse(JSON.stringify(layout)) as HabitatLayout;
}

function sanitizeLayoutZones(layout: HabitatLayout): HabitatLayout {
  const clean = cloneLayout(layout);
  const seen = new Set<string>();
  clean.zones = clean.zones.filter((z) => {
    if (!z || !z.id || seen.has(z.id)) return false;
    seen.add(z.id);
    return true;
  });
  return clean;
}

function readBrowserSavedLayouts(): SavedLayoutRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBrowserSavedLayouts(records: SavedLayoutRecord[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

const initialLayout = generateLayoutVariant(DEFAULT_SAMPLE_MISSION, 'crew_comfort');
const initialValidation = validateHabitatLayout(initialLayout);
const initialVariants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION).map((layout) => ({
  layout,
  validation: validateHabitatLayout(layout),
}));

const prefersReducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface HabiForgeState {
  activeScreen: AppScreen;
  mission: MissionConfig;
  generatedVariants: { layout: HabitatLayout; validation: ValidationResult }[];
  layout: HabitatLayout;
  validation: ValidationResult;
  history: HabitatLayout[];
  future: HabitatLayout[];

  selectedId: string | null;
  selectedKind: 'zone' | 'module' | 'hatch' | null;
  hoveredId: string | null;

  viewMode: ViewMode;
  editorTool: EditorTool;
  cameraPreset: CameraPreset;
  cameraPresetNonce: number;
  cameraFocusTarget: { position: Vec3; nonce: number } | null;

  snapEnabled: boolean;
  showGrid: boolean;
  showLabels: boolean;
  showMeasurements: boolean;
  explodedView: boolean;
  noiseHeatmap: boolean;
  emergencyMode: boolean;
  reduceMotion: boolean;
  flyInTrigger: number;

  hiddenZoneTypes: Record<ZoneType, boolean>;

  optimizerOpen: boolean;
  optimizationCandidates: OptimizationCandidate[];
  previewCandidateId: string | null;
  scoreAnimation: { from: number; to: number; nonce: number } | null;

  savedLayouts: SavedLayoutRecord[];
  compareIds: string[];
  storageStatus: 'mongodb' | 'server_local' | 'browser_local';
  toastMessage: string | null;

  // First-person interior navigation (Stage 1)
  firstPersonMode: boolean;
  fpWalkMode: boolean;
  fpPlayerPose: { position: Vec3; yaw: number };
  fpCrosshairTarget: { id: string; kind: 'zone' | 'hatch'; label: string } | null;
  fpHeldZoneId: string | null;

  // Stage 3 Engineering Simulation & Preliminary Checks
  activeSimTool: SimToolId | null;
  crewDayHour: number;
  crewDayPlaying: boolean;
  spofHighlightHatchIds: string[];
  emergencyDrill: EmergencyDrillState;
  bodyClearanceConfig: { active: boolean; widthM: number; depthM: number; heightM: number };

  // Navigation & Mission
  setScreen: (screen: AppScreen) => void;
  setMission: (mission: MissionConfig) => void;
  generateVariants: (mission?: MissionConfig) => Promise<void>;
  loadSampleDemo: () => void;
  selectGeneratedLayout: (layout: HabitatLayout) => void;

  // First-person actions
  enterHabitat: (spawnPos?: Vec3) => void;
  exitHabitat: () => void;
  toggleFpWalkMode: () => void;
  setFpPlayerPose: (pose: { position: Vec3; yaw: number }) => void;
  setFpCrosshairTarget: (target: { id: string; kind: 'zone' | 'hatch'; label: string } | null) => void;
  setFpHeldZoneId: (id: string | null) => void;

  // Stage 3 actions
  setActiveSimTool: (tool: SimToolId | null) => void;
  setCrewDayHour: (hour: number) => void;
  setCrewDayPlaying: (playing: boolean) => void;
  setSpofHighlightHatchIds: (ids: string[]) => void;
  startEmergencyDrill: (blockedModuleId: string) => void;
  toggleDrillRoute: () => void;
  completeEmergencyDrill: (sec: number) => void;
  stopEmergencyDrill: () => void;
  setBodyClearanceConfig: (cfg: { active: boolean; widthM: number; depthM: number; heightM: number }) => void;

  // Selection & View
  selectItem: (id: string | null, kind: 'zone' | 'module' | 'hatch' | null) => void;
  setHoveredId: (id: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setEditorTool: (tool: EditorTool) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  focusPosition: (position: Vec3, selectIds?: string[]) => void;

  // Toggles
  toggleSnap: () => void;
  toggleGrid: () => void;
  toggleLabels: () => void;
  toggleMeasurements: () => void;
  toggleExplodedView: () => void;
  toggleNoiseHeatmap: () => void;
  toggleEmergencyMode: () => void;
  toggleReduceMotion: () => void;
  toggleZoneVisibility: (type: ZoneType) => void;

  // Direct Layout Editing
  pushHistorySnapshot: () => void;
  updateZone: (zoneId: string, patch: Partial<HabitatZone>, recordHistory?: boolean) => void;
  moveZone: (zoneId: string, position: Vec3, moduleId?: string, recordHistory?: boolean) => void;
  addZone: (type: ZoneType, moduleId?: string, position?: Vec3) => void;
  deleteZone: (zoneId: string) => void;
  addModule: (shape: HabitatModule['shape']) => void;
  toggleHatchBlocked: (hatchId: string) => void;
  toggleHatchExit: (hatchId: string) => void;
  undo: () => void;
  redo: () => void;

  // Optimizer
  runOptimizer: () => void;
  closeOptimizer: () => void;
  setPreviewCandidate: (id: string | null) => void;
  acceptOptimization: (candidateId: string) => void;

  // Persistence & Compare
  loadSavedLayouts: () => Promise<void>;
  saveCurrentLayout: (customName?: string) => Promise<SavedLayoutRecord>;
  loadSavedIntoEditor: (record: SavedLayoutRecord) => void;
  deleteSavedLayout: (id: string) => Promise<void>;
  toggleCompareId: (id: string) => void;
  importLayoutJson: (jsonText: string) => { ok: boolean; error?: string };
  clearToast: () => void;
}

function findNearestModuleForPoint(modules: HabitatModule[], point: Vec3, fallbackId: string): string {
  let bestId = fallbackId;
  let bestDist = Infinity;
  for (const mod of modules) {
    if (mod.shape === 'docking_port' || mod.shape === 'life_support') continue;
    const dx = point[0] - mod.position[0];
    const dz = point[2] - mod.position[2];
    const d = Math.hypot(dx, dz);
    const reach = Math.max(mod.length / 2, mod.radius) + 0.6;
    if (d <= reach && d < bestDist) {
      bestDist = d;
      bestId = mod.id;
    }
  }
  return bestId;
}

export const useHabiForgeStore = create<HabiForgeState>((set, get) => ({
  activeScreen: 'landing',
  mission: DEFAULT_SAMPLE_MISSION,
  generatedVariants: initialVariants,
  layout: initialLayout,
  validation: initialValidation,
  history: [],
  future: [],

  selectedId: null,
  selectedKind: null,
  hoveredId: null,

  viewMode: '3d',
  editorTool: 'select',
  cameraPreset: 'perspective',
  cameraPresetNonce: 0,
  cameraFocusTarget: null,

  snapEnabled: true,
  showGrid: false,
  showLabels: true,
  showMeasurements: false,
  explodedView: false,
  noiseHeatmap: false,
  emergencyMode: false,
  reduceMotion: Boolean(prefersReducedMotion),
  flyInTrigger: 1,

  hiddenZoneTypes: ALL_ZONE_TYPES.reduce(
    (acc, t) => ({ ...acc, [t]: false }),
    {} as Record<ZoneType, boolean>
  ),

  optimizerOpen: false,
  optimizationCandidates: [],
  previewCandidateId: null,
  scoreAnimation: null,

  savedLayouts: initialVariants.map((v) => ({
    id: v.layout.id,
    name: v.layout.name,
    layout: v.layout,
    validation: v.validation,
    savedAt: v.layout.createdAt,
    storageSource: 'browser_local',
  })),
  compareIds: initialVariants.slice(0, 2).map((v) => v.layout.id),
  storageStatus: 'server_local',
  toastMessage: null,

  firstPersonMode: false,
  fpWalkMode: false,
  fpPlayerPose: { position: [0, 0, 0], yaw: 0 },
  fpCrosshairTarget: null,
  fpHeldZoneId: null,

  activeSimTool: null,
  crewDayHour: 9.0,
  crewDayPlaying: false,
  spofHighlightHatchIds: [],
  emergencyDrill: {
    active: false,
    blockedModuleId: '',
    blockedModuleName: '',
    blockedHatchIds: [],
    targetExitHatchId: null,
    targetExitLabel: '',
    routePoints: [],
    showRoute: false,
    startedAtMs: 0,
    completedSec: null,
  },
  bodyClearanceConfig: { active: false, widthM: 0.62, depthM: 0.48, heightM: 1.78 },

  setScreen: (screen) =>
    set({
      activeScreen: screen,
      firstPersonMode: false,
      fpHeldZoneId: null,
      crewDayPlaying: false,
    }),

  enterHabitat: (spawnPos) => {
    const s = get();
    const targetMod =
      s.layout.modules.find((m) => m.shape === 'node') ||
      s.layout.modules.find((m) => m.shape === 'cylinder') ||
      s.layout.modules[0];
    const pos: Vec3 = spawnPos || (targetMod ? [...targetMod.position] : [0, 0, 0]);
    set({
      viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      firstPersonMode: true,
      fpPlayerPose: { position: pos, yaw: 0 },
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
    });
  },

  exitHabitat: () =>
    set((s) => ({
      firstPersonMode: false,
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
    })),

  toggleFpWalkMode: () => set((s) => ({ fpWalkMode: !s.fpWalkMode })),
  setFpPlayerPose: (fpPlayerPose) => set({ fpPlayerPose }),
  setFpCrosshairTarget: (fpCrosshairTarget) => set({ fpCrosshairTarget }),
  setFpHeldZoneId: (fpHeldZoneId) => set({ fpHeldZoneId }),

  setActiveSimTool: (tool) =>
    set((s) => ({
      activeSimTool: tool,
      crewDayPlaying: tool === 'crew_day' ? s.crewDayPlaying : false,
      spofHighlightHatchIds: tool === 'hatch_failure' ? s.spofHighlightHatchIds : [],
      bodyClearanceConfig: {
        ...s.bodyClearanceConfig,
        active: tool === 'body_clearance',
      },
    })),
  setCrewDayHour: (hour) => set({ crewDayHour: ((hour % 24) + 24) % 24 }),
  setCrewDayPlaying: (crewDayPlaying) => set({ crewDayPlaying }),
  setSpofHighlightHatchIds: (spofHighlightHatchIds) => set({ spofHighlightHatchIds }),

  startEmergencyDrill: (blockedModuleId) => {
    const s = get();
    const drill = prepareEmergencyDrill(s.layout, blockedModuleId);
    set({
      activeSimTool: 'emergency_drill',
      viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      firstPersonMode: true,
      fpPlayerPose: { position: drill.spawnPos, yaw: 0 },
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
      emergencyDrill: {
        active: true,
        blockedModuleId: drill.blockedModuleId,
        blockedModuleName: drill.blockedModuleName,
        blockedHatchIds: drill.blockedHatchIds,
        targetExitHatchId: drill.targetExitHatchId,
        targetExitLabel: drill.targetExitLabel,
        routePoints: drill.routePoints,
        showRoute: false,
        startedAtMs: Date.now(),
        completedSec: null,
      },
    });
  },
  toggleDrillRoute: () =>
    set((s) => ({
      emergencyDrill: {
        ...s.emergencyDrill,
        showRoute: !s.emergencyDrill.showRoute,
      },
    })),
  completeEmergencyDrill: (sec) =>
    set((s) => ({
      emergencyDrill: {
        ...s.emergencyDrill,
        completedSec: s.emergencyDrill.completedSec ?? sec,
      },
    })),
  stopEmergencyDrill: () =>
    set((s) => ({
      firstPersonMode: false,
      emergencyDrill: {
        ...s.emergencyDrill,
        active: false,
      },
    })),
  setBodyClearanceConfig: (bodyClearanceConfig) => set({ bodyClearanceConfig }),

  setMission: (mission) => set({ mission }),

  generateVariants: async (missionOverride) => {
    const mission = missionOverride || get().mission;
    try {
      const resp = await fetch('/api/habitats/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mission),
      });
      if (resp.ok) {
        const data = await resp.json();
        set({
          mission: data.mission,
          generatedVariants: data.variants,
          activeScreen: 'generate',
        });
        return;
      }
    } catch {
      // Fallback to client-side deterministic engine if offline
    }
    const variants = generateThreeLayouts(mission).map((layout) => ({
      layout,
      validation: validateHabitatLayout(layout),
    }));
    set({ mission, generatedVariants: variants, activeScreen: 'generate' });
  },

  loadSampleDemo: () => {
    const variants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION).map((layout) => ({
      layout,
      validation: validateHabitatLayout(layout),
    }));
    const comfort = variants[1];
    set({
      mission: DEFAULT_SAMPLE_MISSION,
      generatedVariants: variants,
      layout: comfort.layout,
      validation: comfort.validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      activeScreen: 'editor',
      flyInTrigger: get().flyInTrigger + 1,
      toastMessage: 'Loaded 4-crew 180-day Orbital Outpost sample layout.',
    });
  },

  selectGeneratedLayout: (layout) => {
    const clean = sanitizeLayoutZones(layout);
    const validation = validateHabitatLayout(clean);
    set({
      layout: clean,
      validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeScreen: 'editor',
      flyInTrigger: get().flyInTrigger + 1,
    });
  },

  selectItem: (id, kind) => set({ selectedId: id, selectedKind: kind }),
  setHoveredId: (id) => set({ hoveredId: id }),
  setViewMode: (viewMode) => set({ viewMode }),
  setEditorTool: (editorTool) => set({ editorTool }),
  setCameraPreset: (cameraPreset) =>
    set((s) => ({ cameraPreset, cameraPresetNonce: s.cameraPresetNonce + 1 })),

  focusPosition: (position, selectIds) =>
    set((s) => ({
      cameraFocusTarget: { position, nonce: Date.now() },
      selectedId: selectIds && selectIds.length > 0 ? selectIds[0] : s.selectedId,
      selectedKind: selectIds && selectIds.length > 0 ? 'zone' : s.selectedKind,
    })),

  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
  toggleMeasurements: () => set((s) => ({ showMeasurements: !s.showMeasurements })),
  toggleExplodedView: () => set((s) => ({ explodedView: !s.explodedView })),
  toggleNoiseHeatmap: () => set((s) => ({ noiseHeatmap: !s.noiseHeatmap })),
  toggleEmergencyMode: () => set((s) => ({ emergencyMode: !s.emergencyMode })),
  toggleReduceMotion: () => set((s) => ({ reduceMotion: !s.reduceMotion })),
  toggleZoneVisibility: (type) =>
    set((s) => ({
      hiddenZoneTypes: {
        ...s.hiddenZoneTypes,
        [type]: !s.hiddenZoneTypes[type],
      },
    })),

  pushHistorySnapshot: () => {
    const s = get();
    set({
      history: [...s.history.slice(-24), cloneLayout(s.layout)],
      future: [],
    });
  },

  updateZone: (zoneId, patch, recordHistory = true) => {
    const s = get();
    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const idx = nextLayout.zones.findIndex((z) => z.id === zoneId);
    if (idx === -1) return;

    const current = nextLayout.zones[idx];
    const updated: HabitatZone = {
      ...current,
      ...patch,
    };
    if (patch.dimensions) {
      updated.volume = Number(
        (patch.dimensions[0] * patch.dimensions[1] * patch.dimensions[2]).toFixed(2)
      );
    }
    if (patch.type && !patch.name) {
      updated.name = ZONE_META[patch.type].label;
      updated.noiseClass = ZONE_META[patch.type].noiseClass;
    }
    nextLayout.zones[idx] = updated;
    nextLayout.updatedAt = new Date().toISOString();

    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  moveZone: (zoneId, position, moduleId, recordHistory = false) => {
    const s = get();
    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const idx = nextLayout.zones.findIndex((z) => z.id === zoneId);
    if (idx === -1) return;

    const snap = s.snapEnabled ? 0.25 : 0.05;
    const snappedPos: Vec3 = [
      Number((Math.round(position[0] / snap) * snap).toFixed(2)),
      Number((Math.round(position[1] / snap) * snap).toFixed(2)),
      Number((Math.round(position[2] / snap) * snap).toFixed(2)),
    ];

    const resolvedModId =
      moduleId ||
      findNearestModuleForPoint(
        nextLayout.modules,
        snappedPos,
        nextLayout.zones[idx].moduleId
      );

    nextLayout.zones[idx] = {
      ...nextLayout.zones[idx],
      position: snappedPos,
      moduleId: resolvedModId,
    };
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);

    set({
      layout: nextLayout,
      validation,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  addZone: (type, moduleId, position) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const preferredMod =
      nextLayout.modules.find((m) => m.id === moduleId) ||
      nextLayout.modules.find((m) => m.shape === 'cylinder') ||
      nextLayout.modules[0];
    if (!preferredMod) return;

    const meta = ZONE_META[type];
    const baseDims: Vec3 = [...meta.defaultDimensions];

    let chosenMod = preferredMod;
    let chosenPos: Vec3 = position || [
      preferredMod.position[0],
      preferredMod.position[1],
      preferredMod.position[2] + preferredMod.radius * 0.55,
    ];
    let chosenDims: Vec3 = [...baseDims];

    if (!position) {
      const candidateMods = [
        preferredMod,
        ...nextLayout.modules.filter(
          (m) =>
            m.id !== preferredMod.id &&
            m.shape !== 'docking_port' &&
            m.shape !== 'life_support'
        ),
      ];

      let placed = false;
      for (const mod of candidateMods) {
        if (placed) break;
        const maxLen = Math.max(0.7, mod.length * 0.34);
        const maxH = Math.max(0.7, mod.radius * 0.68);
        const maxW = Math.max(0.7, mod.radius * 0.5);
        const dims: Vec3 = [
          Number(Math.min(baseDims[0], maxLen).toFixed(2)),
          Number(Math.min(baseDims[1], maxH).toFixed(2)),
          Number(Math.min(baseDims[2], maxW).toFixed(2)),
        ];
        const xSteps =
          mod.shape === 'node'
            ? [-1.05, 1.05]
            : [-mod.length * 0.28, 0, mod.length * 0.28];
        const zOff = mod.shape === 'node' ? 1.0 : mod.radius * 0.56;
        const zSteps = mod.shape === 'node' ? [zOff] : [-zOff, zOff];

        for (const lx of xSteps) {
          if (placed) break;
          for (const lz of zSteps) {
            const worldPos = moduleLocalToWorld([lx, 0, lz], mod).map((n) =>
              Number(n.toFixed(2))
            ) as Vec3;
            const probe: HabitatZone = {
              id: '__probe__',
              name: meta.label,
              type,
              moduleId: mod.id,
              position: worldPos,
              rotation: [0, mod.rotation[1] || 0, 0],
              dimensions: dims,
              volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
              noiseClass: meta.noiseClass,
            };
            const cyl = checkZoneWithinModuleCylinder(
              probe,
              mod,
              HABITAT_RULES.hullWallThicknessM
            );
            if (!cyl.inside) continue;
            const blk = checkCorridorAndHatchBlockage(
              probe,
              mod,
              nextLayout.hatches,
              HABITAT_RULES.minCorridorWidthM
            );
            if (blk.blocksCorridor || blk.blockedHatchIds.length > 0) continue;
            const overlapsAny = nextLayout.zones.some(
              (existing) => zonesOverlap(probe, existing).overlapping
            );
            if (!overlapsAny) {
              chosenMod = mod;
              chosenPos = worldPos;
              chosenDims = dims;
              placed = true;
              break;
            }
          }
        }
      }
    }

    const newZone: HabitatZone = {
      id: uid(`zone-${type}`),
      name: meta.label,
      type,
      moduleId: chosenMod.id,
      position: chosenPos,
      rotation: [0, chosenMod.rotation[1] || 0, 0],
      dimensions: chosenDims,
      volume: Number((chosenDims[0] * chosenDims[1] * chosenDims[2]).toFixed(2)),
      noiseClass: meta.noiseClass,
    };

    nextLayout.zones.push(newZone);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);

    set({
      layout: nextLayout,
      validation,
      selectedId: newZone.id,
      selectedKind: 'zone',
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  deleteZone: (zoneId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    nextLayout.zones = nextLayout.zones.filter((z) => z.id !== zoneId);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      selectedId: s.selectedId === zoneId ? null : s.selectedId,
      selectedKind: s.selectedId === zoneId ? null : s.selectedKind,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  addModule: (shape) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const anchor =
      nextLayout.modules.find((m) => m.shape === 'node') || nextLayout.modules[0];

    const newId = `mod-${shape}-${Date.now().toString(36).slice(-4)}`;
    const len = shape === 'cylinder' ? 6.5 : shape === 'node' ? 3.8 : 2.3;
    const rad = shape === 'cylinder' ? 2.15 : shape === 'node' ? 2.0 : 1.4;

    // Place on -Z or +Z branch if clear, else extend along +X
    const existingMaxX = Math.max(
      ...nextLayout.modules.map((m) => m.position[0] + m.length / 2)
    );
    const pos: Vec3 = [Number((existingMaxX + len / 2).toFixed(2)), 0, 0];

    const nearest = nextLayout.modules.reduce((best, m) => {
      const d = Math.hypot(m.position[0] - pos[0], m.position[2] - pos[2]);
      return d < best.d ? { m, d } : best;
    }, { m: anchor, d: Infinity }).m;

    const newMod: HabitatModule = {
      id: newId,
      name:
        shape === 'cylinder'
          ? 'Auxiliary Habitation Cylinder'
          : shape === 'node'
          ? 'Auxiliary Hub Node'
          : shape === 'docking_port'
          ? 'Auxiliary Docking Port'
          : 'Auxiliary Life-Support Unit',
      shape,
      position: pos,
      rotation: [0, 0, 0],
      length: len,
      radius: rad,
      connections: nearest ? [nearest.id] : [],
    };
    if (nearest) {
      nearest.connections.push(newId);
      const hatchPos: Vec3 = [
        Number((pos[0] - len / 2).toFixed(2)),
        0,
        0,
      ];
      nextLayout.hatches.push({
        id: `hatch-${Date.now().toString(36).slice(-4)}`,
        label: `${newMod.name} Hatch`,
        moduleAId: nearest.id,
        moduleBId: newId,
        position: hatchPos,
        isExit: false,
      });
    }
    if (shape === 'docking_port') {
      nextLayout.hatches.push({
        id: `hatch-exit-${Date.now().toString(36).slice(-4)}`,
        label: 'Auxiliary EVA Exit',
        moduleAId: newId,
        moduleBId: null,
        position: [Number((pos[0] + len / 2).toFixed(2)), 0, 0],
        isExit: true,
      });
    }

    nextLayout.modules.push(newMod);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      selectedId: newMod.id,
      selectedKind: 'module',
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  toggleHatchBlocked: (hatchId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const h = nextLayout.hatches.find((item) => item.id === hatchId);
    if (!h) return;
    h.blocked = !h.blocked;
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  toggleHatchExit: (hatchId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const h = nextLayout.hatches.find((item) => item.id === hatchId);
    if (!h) return;
    h.isExit = !h.isExit;
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  undo: () => {
    const s = get();
    if (s.history.length === 0) return;
    const prev = s.history[s.history.length - 1];
    const nextHistory = s.history.slice(0, -1);
    const validation = validateHabitatLayout(prev);
    set({
      layout: prev,
      validation,
      history: nextHistory,
      future: [cloneLayout(s.layout), ...s.future.slice(0, 24)],
    });
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return;
    const next = s.future[0];
    const nextFuture = s.future.slice(1);
    const validation = validateHabitatLayout(next);
    set({
      layout: next,
      validation,
      history: [...s.history.slice(-24), cloneLayout(s.layout)],
      future: nextFuture,
    });
  },

  runOptimizer: () => {
    const s = get();
    const candidates = optimizeHabitatLayout(s.layout);
    set({
      optimizerOpen: true,
      optimizationCandidates: candidates,
      previewCandidateId: candidates[0]?.id || null,
    });
  },

  closeOptimizer: () =>
    set({
      optimizerOpen: false,
      previewCandidateId: null,
    }),

  setPreviewCandidate: (id) => set({ previewCandidateId: id }),

  acceptOptimization: (candidateId) => {
    const s = get();
    const cand = s.optimizationCandidates.find((c) => c.id === candidateId);
    if (!cand) return;
    const prevScore = s.validation.totalScore;
    const prevSnapshot = cloneLayout(s.layout);
    const accepted = cloneLayout(cand.proposedLayout);
    accepted.version = (s.layout.version || 1) + 1;

    set({
      layout: accepted,
      validation: cand.validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      scoreAnimation: {
        from: prevScore,
        to: cand.validation.totalScore,
        nonce: Date.now(),
      },
      toastMessage: `Applied optimization: ${cand.title}`,
    });
  },

  loadSavedLayouts: async () => {
    const localRecords = readBrowserSavedLayouts();
    try {
      const resp = await fetch('/api/layouts');
      if (resp.ok) {
        const data = await resp.json();
        const serverRecords: SavedLayoutRecord[] = data.layouts || [];
        // Merge any browser-only records not yet on server
        const mergedMap = new Map<string, SavedLayoutRecord>();
        for (const r of serverRecords) mergedMap.set(r.id, r);
        for (const r of localRecords) {
          if (!mergedMap.has(r.id)) mergedMap.set(r.id, r);
        }
        const merged = Array.from(mergedMap.values());
        set((s) => ({
          savedLayouts: merged,
          storageStatus: data.source || 'server_local',
          compareIds:
            s.compareIds.length >= 2
              ? s.compareIds.filter((id) => merged.some((m) => m.id === id))
              : merged.slice(0, 2).map((m) => m.id),
        }));
        return;
      }
    } catch {
      // Fallback to browser localStorage
    }
    if (localRecords.length > 0) {
      set({ savedLayouts: localRecords, storageStatus: 'browser_local' });
    }
  },

  saveCurrentLayout: async (customName) => {
    const s = get();
    const now = new Date().toISOString();
    const versionNum = (s.layout.version || 1) + 1;
    const saveId = `layout-${Date.now().toString(36)}`;
    const snapshot: HabitatLayout = {
      ...cloneLayout(s.layout),
      id: saveId,
      name: customName?.trim() || `${s.layout.name} (v${versionNum})`,
      version: versionNum,
      parentVersionId: s.layout.id,
      updatedAt: now,
    };
    const validation = validateHabitatLayout(snapshot);

    let record: SavedLayoutRecord = {
      id: saveId,
      name: snapshot.name,
      layout: snapshot,
      validation,
      savedAt: now,
      storageSource: 'browser_local',
    };

    try {
      const resp = await fetch('/api/layouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: snapshot.name, layout: snapshot }),
      });
      if (resp.ok) {
        const data = await resp.json();
        record = data.record;
      }
    } catch {
      // Local fallback below
    }

    const updatedList = [record, ...s.savedLayouts.filter((r) => r.id !== record.id)];
    writeBrowserSavedLayouts(updatedList);
    set({
      layout: { ...s.layout, version: versionNum },
      savedLayouts: updatedList,
      storageStatus: record.storageSource,
      compareIds:
        s.compareIds.length < 2
          ? [record.id, ...s.compareIds].slice(0, 2)
          : [s.compareIds[0], record.id],
      toastMessage: `Saved "${record.name}" (${record.validation.totalScore}/100).`,
    });
    return record;
  },

  loadSavedIntoEditor: (record) => {
    const clean = sanitizeLayoutZones(record.layout);
    const validation = validateHabitatLayout(clean);
    set({
      mission: clean.mission,
      layout: clean,
      validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      activeScreen: 'editor',
      flyInTrigger: get().flyInTrigger + 1,
      toastMessage: `Loaded "${record.name}" into Editor.`,
    });
  },

  deleteSavedLayout: async (id) => {
    const s = get();
    try {
      await fetch(`/api/layouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Ignore network failure for local delete
    }
    const next = s.savedLayouts.filter((r) => r.id !== id);
    writeBrowserSavedLayouts(next);
    set({
      savedLayouts: next,
      compareIds: s.compareIds.filter((cid) => cid !== id),
    });
  },

  toggleCompareId: (id) =>
    set((s) => {
      if (s.compareIds.includes(id)) {
        return { compareIds: s.compareIds.filter((c) => c !== id) };
      }
      if (s.compareIds.length >= 3) {
        return { compareIds: [...s.compareIds.slice(1), id] };
      }
      return { compareIds: [...s.compareIds, id] };
    }),

  importLayoutJson: (jsonText) => {
    try {
      const parsed = JSON.parse(jsonText);
      const layoutCandidate = (parsed.layout ?? parsed) as HabitatLayout;
      if (
        !layoutCandidate ||
        typeof layoutCandidate.name !== 'string' ||
        !Array.isArray(layoutCandidate.modules) ||
        !Array.isArray(layoutCandidate.zones) ||
        !Array.isArray(layoutCandidate.hatches) ||
        !layoutCandidate.mission
      ) {
        return { ok: false, error: 'JSON does not match the HabiForge HabitatLayout schema.' };
      }
      const clean = sanitizeLayoutZones(layoutCandidate);
      const validation = validateHabitatLayout(clean);
      set({
        mission: clean.mission,
        layout: clean,
        validation,
        history: [],
        future: [],
        activeScreen: 'editor',
        toastMessage: `Imported "${clean.name}" (${validation.totalScore}/100).`,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON file.' };
    }
  },

  clearToast: () => set({ toastMessage: null }),
}));
