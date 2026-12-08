import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  MousePointer2,
  Move,
  Plus,
  Redo2,
  RotateCw,
  ShieldAlert,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { ALL_ZONE_TYPES, EXIT_HATCH_COLOR, ZONE_META } from '../../engine/rulesEngine';
import { type AppScreen, useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { HabitatZone, IssueSeverity, ValidationIssue } from '../../types/habitat';
import { Habitat2DPlan } from '../viewport/Habitat2DPlan';
import { Habitat3DViewport } from '../viewport/Habitat3DViewport';
import { SimulationChecksDrawer } from '../viewport/SimulationChecksDrawer';

interface RuleGroup {
  ruleName: string;
  severity: IssueSeverity;
  category: string;
  items: ValidationIssue[];
}

const EDITOR_NAV_TABS: { id: AppScreen; label: string }[] = [
  { id: 'landing', label: 'Overview' },
  { id: 'mission', label: 'Mission' },
  { id: 'generate', label: 'Generate' },
  { id: 'editor', label: 'Editor' },
  { id: 'compare', label: 'Compare' },
  { id: 'report', label: 'Report' },
  { id: 'references', label: 'References' },
];

export const EditorWorkspace: React.FC = () => {
  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const history = useHabiForgeStore((s) => s.history);
  const future = useHabiForgeStore((s) => s.future);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const selectedKind = useHabiForgeStore((s) => s.selectedKind);
  const viewMode = useHabiForgeStore((s) => s.viewMode);
  const editorTool = useHabiForgeStore((s) => s.editorTool);
  const cameraPreset = useHabiForgeStore((s) => s.cameraPreset);

  const snapEnabled = useHabiForgeStore((s) => s.snapEnabled);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const explodedView = useHabiForgeStore((s) => s.explodedView);
  const noiseHeatmap = useHabiForgeStore((s) => s.noiseHeatmap);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);

  const optimizerOpen = useHabiForgeStore((s) => s.optimizerOpen);
  const optimizationCandidates = useHabiForgeStore((s) => s.optimizationCandidates);
  const previewCandidateId = useHabiForgeStore((s) => s.previewCandidateId);
  const scoreAnimation = useHabiForgeStore((s) => s.scoreAnimation);
  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);

  const setViewMode = useHabiForgeStore((s) => s.setViewMode);
  const setEditorTool = useHabiForgeStore((s) => s.setEditorTool);
  const setActiveSimTool = useHabiForgeStore((s) => s.setActiveSimTool);
  const enterHabitat = useHabiForgeStore((s) => s.enterHabitat);
  const exitHabitat = useHabiForgeStore((s) => s.exitHabitat);
  const setCameraPreset = useHabiForgeStore((s) => s.setCameraPreset);
  const focusPosition = useHabiForgeStore((s) => s.focusPosition);
  const toggleSnap = useHabiForgeStore((s) => s.toggleSnap);
  const toggleGrid = useHabiForgeStore((s) => s.toggleGrid);
  const toggleLabels = useHabiForgeStore((s) => s.toggleLabels);
  const toggleMeasurements = useHabiForgeStore((s) => s.toggleMeasurements);
  const toggleExplodedView = useHabiForgeStore((s) => s.toggleExplodedView);
  const toggleNoiseHeatmap = useHabiForgeStore((s) => s.toggleNoiseHeatmap);
  const toggleEmergencyMode = useHabiForgeStore((s) => s.toggleEmergencyMode);
  const toggleReduceMotion = useHabiForgeStore((s) => s.toggleReduceMotion);
  const toggleZoneVisibility = useHabiForgeStore((s) => s.toggleZoneVisibility);

  const updateZone = useHabiForgeStore((s) => s.updateZone);
  const addZone = useHabiForgeStore((s) => s.addZone);
  const deleteZone = useHabiForgeStore((s) => s.deleteZone);
  const addModule = useHabiForgeStore((s) => s.addModule);
  const toggleHatchBlocked = useHabiForgeStore((s) => s.toggleHatchBlocked);
  const toggleHatchExit = useHabiForgeStore((s) => s.toggleHatchExit);
  const undo = useHabiForgeStore((s) => s.undo);
  const redo = useHabiForgeStore((s) => s.redo);

  const runOptimizer = useHabiForgeStore((s) => s.runOptimizer);
  const closeOptimizer = useHabiForgeStore((s) => s.closeOptimizer);
  const setPreviewCandidate = useHabiForgeStore((s) => s.setPreviewCandidate);
  const acceptOptimization = useHabiForgeStore((s) => s.acceptOptimization);
  const saveCurrentLayout = useHabiForgeStore((s) => s.saveCurrentLayout);
  const setScreen = useHabiForgeStore((s) => s.setScreen);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [issueFilter, setIssueFilter] = useState<'all' | 'critical' | 'warning' | 'pass'>('all');
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [openMenu, setOpenMenu] = useState<'add' | 'view' | 'simulate' | null>(null);
  const [displayedScore, setDisplayedScore] = useState(validation.totalScore);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');

  const addMenuRef = useRef<HTMLDivElement>(null);
  const stripMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      const inAdd = addMenuRef.current?.contains(t);
      const inStrip = stripMenuRef.current?.contains(t);
      if (!inAdd && !inStrip) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (!scoreAnimation || reduceMotion) {
      setDisplayedScore(validation.totalScore);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const duration = 600;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayedScore(
        Math.round(scoreAnimation.from + (scoreAnimation.to - scoreAnimation.from) * eased)
      );
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [scoreAnimation, validation.totalScore, reduceMotion]);

  const selectedZone =
    selectedKind === 'zone' ? layout.zones.find((z) => z.id === selectedId) : undefined;
  const selectedModule =
    selectedKind === 'module' ? layout.modules.find((m) => m.id === selectedId) : undefined;
  const selectedHatch =
    selectedKind === 'hatch' ? layout.hatches.find((h) => h.id === selectedId) : undefined;

  const groupedIssues = useMemo(() => {
    const filtered = validation.issues.filter((i) =>
      issueFilter === 'all' ? true : i.severity === issueFilter
    );
    const map = new Map<string, RuleGroup>();
    for (const item of filtered) {
      const key = `${item.severity}::${item.ruleName}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(key, {
          ruleName: item.ruleName,
          severity: item.severity,
          category: item.category,
          items: [item],
        });
      }
    }
    const rank: Record<IssueSeverity, number> = { critical: 0, warning: 1, pass: 2 };
    return Array.from(map.values()).sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [validation.issues, issueFilter]);

  const toggleRuleGroup = (ruleKey: string) => {
    setExpandedRules((prev) => ({ ...prev, [ruleKey]: !prev[ruleKey] }));
  };

  const handleIssueClick = (affectedIds: string[]) => {
    const z = layout.zones.find((item) => affectedIds.includes(item.id));
    if (z) {
      focusPosition(z.position, [z.id]);
      return;
    }
    const m = layout.modules.find((item) => affectedIds.includes(item.id));
    if (m) {
      focusPosition(m.position, [m.id]);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ layout, validation }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${layout.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setOpenMenu(null);
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveCurrentLayout(saveName || `${layout.name} (v${(layout.version || 1) + 1})`);
    setSaveDialogOpen(false);
    setSaveName('');
  };

  const handleDimensionChange = (zone: HabitatZone, axisIdx: 0 | 1 | 2, val: number) => {
    const nextDims: [number, number, number] = [...zone.dimensions] as [number, number, number];
    nextDims[axisIdx] = Math.max(0.5, Math.min(8, Number(val.toFixed(2))));
    updateZone(zone.id, { dimensions: nextDims });
  };

  const handlePositionChange = (zone: HabitatZone, axisIdx: 0 | 1 | 2, val: number) => {
    const nextPos: [number, number, number] = [...zone.position] as [number, number, number];
    nextPos[axisIdx] = Number(val.toFixed(2));
    updateZone(zone.id, { position: nextPos });
  };

  const handleRotateSelectedZone = () => {
    setEditorTool('rotate');
    if (selectedZone) {
      updateZone(selectedZone.id, {
        rotation: [
          0,
          Number((((selectedZone.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
          0,
        ],
      });
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      {/* 44px CAD Top Bar: logo, page tabs, mission name, Save */}
      <header className="no-print h-[44px] px-4 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-6 min-w-0">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="text-[16px] font-semibold tracking-tight text-[var(--text)] hover:text-[var(--accent)] transition-colors whitespace-nowrap shrink-0"
          >
            HabiForge
          </button>

          <nav className="flex items-center gap-4 min-w-0">
            {EDITOR_NAV_TABS.map((tab) => {
              const isActive = tab.id === 'editor';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScreen(tab.id)}
                  className={`h-[44px] flex items-center border-b-2 text-[13px] transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[var(--accent)] text-[var(--text)] font-medium'
                      : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <span
            title={layout.name}
            className="text-[13px] text-[var(--muted)] truncate max-w-[220px]"
          >
            {layout.name}
          </span>
          <button
            type="button"
            onClick={() => {
              setSaveName(`${layout.name} v${(layout.version || 1) + 1}`);
              setSaveDialogOpen(true);
            }}
            className="px-4 py-1 h-7 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] text-[12px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            Save
          </button>
        </div>
      </header>

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar (220px): Zone List + "Add" Menu for Modules */}
        {leftOpen && (
          <aside className="w-[220px] bg-[var(--panel)] border-r border-[var(--line)] flex flex-col overflow-y-auto overflow-x-hidden shrink-0">
            <div
              ref={addMenuRef}
              className="px-4 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2 relative"
            >
              <span className="text-[13px] font-semibold text-[var(--text)]">Zones</span>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(openMenu === 'add' ? null : 'add')}
                  title="Add habitat module"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border text-[12px] transition-colors ${
                    openMenu === 'add'
                      ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                  }`}
                >
                  <span>Add</span>
                  <ChevronDown className="w-3 h-3" />
                </button>

                {openMenu === 'add' && (
                  <div className="absolute right-0 mt-1 w-44 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40">
                    <div className="px-2 py-1 text-[12px] text-[var(--muted)]">Add Module</div>
                    {(
                      [
                        { shape: 'cylinder', label: 'Cylinder' },
                        { shape: 'node', label: 'Hub Node' },
                        { shape: 'docking_port', label: 'Dock Exit' },
                        { shape: 'life_support', label: 'ECLSS Unit' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.shape}
                        type="button"
                        onClick={() => {
                          addModule(m.shape);
                          setOpenMenu(null);
                        }}
                        className="w-full px-2 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                      >
                        <span>{m.label}</span>
                        <Plus className="w-3.5 h-3.5 text-[var(--muted)]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="divide-y divide-[var(--line)]">
              {ALL_ZONE_TYPES.map((zt) => {
                const meta = ZONE_META[zt];
                const hidden = hiddenZoneTypes[zt];
                return (
                  <div
                    key={zt}
                    className="px-4 py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => addZone(zt)}
                      title={`Add ${meta.label} (${meta.ncLabel})`}
                      className="flex items-center gap-2 text-left flex-1 min-w-0 hover:text-[var(--accent)] text-[var(--text)] transition-colors"
                    >
                      <span
                        className="w-2 h-2 rounded-[2px] shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="text-[13px] truncate">{meta.shortLabel}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
                        {meta.ncLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => addZone(zt)}
                        title={`Add ${meta.shortLabel}`}
                        className="p-1 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--bg)]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleZoneVisibility(zt)}
                        title={hidden ? `Show ${meta.shortLabel}` : `Hide ${meta.shortLabel}`}
                        className="p-1 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--bg)]"
                      >
                        {hidden ? (
                          <EyeOff className="w-3.5 h-3.5 opacity-50" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="px-4 py-2 flex items-center justify-between gap-2 text-[var(--muted)]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: EXIT_HATCH_COLOR }}
                  />
                  <span className="text-[13px] truncate">Exits</span>
                </div>
                <span className="text-[12px] shrink-0">Egress</span>
              </div>
            </div>

            <div className="mt-auto p-4 border-t border-[var(--line)] text-[12px] text-[var(--muted)] leading-relaxed">
              Baselines only, not certification. Reference{' '}
              <span className="font-mono tabular-nums text-[var(--text)]">25 m³</span>/crew from
              a 6-crew DRM study.
            </div>
          </aside>
        )}

        {/* Center Viewport + Floating Tool Strip + Bottom Issues Bar */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          <div className="flex-1 min-h-0 relative flex">
            {viewMode === '3d' && <Habitat3DViewport />}
            {viewMode === '2d' && <Habitat2DPlan />}
            {viewMode === 'split' && (
              <div className="w-full h-full grid grid-cols-2 divide-x divide-[var(--line)]">
                <div className="min-w-0 min-h-0">
                  <Habitat3DViewport />
                </div>
                <div className="min-w-0 min-h-0">
                  <Habitat2DPlan />
                </div>
              </div>
            )}

            {/* Small Floating Tool Strip: Select, Move, Rotate, Undo, Redo + View & Simulate Menus */}
            {!firstPersonMode && (
              <div
                ref={stripMenuRef}
                className="absolute top-2 left-2 z-20 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-1 flex items-center gap-1"
              >
                <button
                  type="button"
                  onClick={() => setEditorTool('select')}
                  title="Select tool"
                  className={`p-1.5 rounded-[3px] transition-colors ${
                    editorTool === 'select'
                      ? 'bg-[var(--bg)] text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTool('move')}
                  title="Move zone (drag on deck)"
                  className={`p-1.5 rounded-[3px] transition-colors ${
                    editorTool === 'move'
                      ? 'bg-[var(--bg)] text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRotateSelectedZone}
                  title="Rotate 90° (click zone)"
                  className={`p-1.5 rounded-[3px] transition-colors ${
                    editorTool === 'rotate'
                      ? 'bg-[var(--bg)] text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>

                <span className="h-4 w-[1px] bg-[var(--line)] mx-1" />

                <button
                  type="button"
                  onClick={undo}
                  disabled={history.length === 0}
                  title="Undo"
                  className="p-1.5 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-35 transition-colors"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={redo}
                  disabled={future.length === 0}
                  title="Redo"
                  className="p-1.5 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-35 transition-colors"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>

                <span className="h-4 w-[1px] bg-[var(--line)] mx-1" />

                {/* View Menu */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[12px] transition-colors whitespace-nowrap ${
                      openMenu === 'view'
                        ? 'bg-[var(--bg)] text-[var(--accent)]'
                        : 'text-[var(--text)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    <span>View</span>
                    <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
                  </button>

                  {openMenu === 'view' && (
                    <div className="absolute left-0 mt-2 w-56 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40">
                      <div className="px-4 py-1 text-[12px] text-[var(--muted)]">Viewport</div>
                      {(
                        [
                          { id: '3d', label: '3D View' },
                          { id: 'split', label: 'Split 3D / 2D' },
                          { id: '2d', label: '2D Plan' },
                        ] as const
                      ).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setViewMode(v.id);
                            setOpenMenu(null);
                          }}
                          className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>{v.label}</span>
                          {viewMode === v.id && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                        </button>
                      ))}

                      <div className="my-1 border-t border-[var(--line)]" />
                      <div className="px-4 py-1 text-[12px] text-[var(--muted)]">Camera</div>
                      {(
                        [
                          { id: 'perspective', label: 'Perspective' },
                          { id: 'orthographic', label: 'Orthographic' },
                          { id: 'top', label: 'Top View' },
                          { id: 'reset', label: 'Reset Camera' },
                        ] as const
                      ).map((cam) => (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => {
                            setCameraPreset(cam.id);
                            setOpenMenu(null);
                          }}
                          className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>{cam.label}</span>
                          {cameraPreset === cam.id && cam.id !== 'reset' && (
                            <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          if (firstPersonMode) exitHabitat();
                          else enterHabitat();
                        }}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--accent)] hover:bg-[var(--bg)] flex items-center justify-between"
                      >
                        <span>{firstPersonMode ? 'Exit Habitat' : 'Enter Habitat (Walk / 6-DOF)'}</span>
                      </button>

                      <div className="my-1 border-t border-[var(--line)]" />
                      <div className="px-4 py-1 text-[12px] text-[var(--muted)]">Display &amp; Panels</div>

                      {[
                        { label: 'Snap 0.25 m', active: snapEnabled, onClick: toggleSnap },
                        { label: 'Viewport Grid', active: showGrid, onClick: toggleGrid },
                        { label: 'Hover Labels', active: showLabels, onClick: toggleLabels },
                        { label: 'Dimensions', active: showMeasurements, onClick: toggleMeasurements },
                        { label: 'Exploded View', active: explodedView, onClick: toggleExplodedView },
                        { label: 'Reduce Motion', active: reduceMotion, onClick: toggleReduceMotion },
                        {
                          label: 'Zones Panel',
                          active: leftOpen,
                          onClick: () => setLeftOpen((v) => !v),
                        },
                        {
                          label: 'Inspector Panel',
                          active: rightOpen,
                          onClick: () => setRightOpen((v) => !v),
                        },
                      ].map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={item.onClick}
                          className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>{item.label}</span>
                          {item.active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Simulate Menu */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu(openMenu === 'simulate' ? null : 'simulate')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[12px] transition-colors whitespace-nowrap ${
                      openMenu === 'simulate' || noiseHeatmap || emergencyMode || activeSimTool
                        ? 'bg-[var(--bg)] text-[var(--accent)]'
                        : 'text-[var(--text)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    <span>Simulate</span>
                    <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
                  </button>

                  {openMenu === 'simulate' && (
                    <div className="absolute left-0 mt-2 w-60 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40">
                      <div className="px-4 py-1 text-[12px] text-[var(--muted)]">Checks</div>
                      {(
                        [
                          { id: 'hatch_failure', label: 'Hatch failure test' },
                          { id: 'crew_day', label: 'Crew day simulation' },
                          { id: 'emergency_drill', label: 'Emergency drill' },
                          { id: 'stress_test', label: 'Mission stress test' },
                          { id: 'body_clearance', label: 'Body clearance check' },
                        ] as const
                      ).map((tool) => (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => {
                            setActiveSimTool(activeSimTool === tool.id ? null : tool.id);
                            setOpenMenu(null);
                          }}
                          className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>{tool.label}</span>
                          {activeSimTool === tool.id && (
                            <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                      ))}
                      <div className="my-1 border-t border-[var(--line)]" />
                      <button
                        type="button"
                        onClick={toggleNoiseHeatmap}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                      >
                        <span>Acoustic noise map</span>
                        {noiseHeatmap && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                      </button>
                      <button
                        type="button"
                        onClick={toggleEmergencyMode}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                      >
                        <span>Emergency egress flow</span>
                        {emergencyMode && <Check className="w-3.5 h-3.5 text-[var(--danger)]" />}
                      </button>
                      <div className="my-1 border-t border-[var(--line)]" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          runOptimizer();
                        }}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--accent)] hover:bg-[var(--bg)]"
                      >
                        Fix issues
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                      >
                        Export JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          setScreen('report');
                        }}
                        className="w-full px-4 py-2 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                      >
                        Engineering report
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Stage 3 Preliminary Simulation Drawer */}
            {!firstPersonMode && activeSimTool && !optimizerOpen && (
              <div className="absolute top-2 right-2 z-20 flex max-h-[calc(100%-16px)]">
                <SimulationChecksDrawer />
              </div>
            )}

            {/* Fix Issues Drawer */}
            {optimizerOpen && (
              <div className="absolute top-2 right-2 z-20 w-[280px] max-w-[calc(100%-16px)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden">
                <div className="px-4 py-2 border-b border-[var(--line)] flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-[var(--text)]">Fix issues</h3>
                  <button
                    type="button"
                    onClick={closeOptimizer}
                    title="Close"
                    className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="divide-y divide-[var(--line)] max-h-[60vh] overflow-y-auto">
                  {optimizationCandidates.length === 0 ? (
                    <div className="p-4 text-[12px] text-[var(--muted)]">
                      No higher-scoring valid swaps or moves found. Score:{' '}
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {validation.totalScore}/100
                      </span>
                    </div>
                  ) : (
                    optimizationCandidates.map((cand) => {
                      const isPreview = previewCandidateId === cand.id;
                      return (
                        <div
                          key={cand.id}
                          onMouseEnter={() => setPreviewCandidate(cand.id)}
                          onClick={() => setPreviewCandidate(cand.id)}
                          className={`p-4 cursor-pointer transition-colors ${
                            isPreview ? 'bg-[var(--bg)]' : 'hover:bg-[var(--bg)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[13px] font-medium text-[var(--text)]">
                              {cand.title}
                            </span>
                            <span className="text-[12px] font-mono tabular-nums text-[var(--accent)] shrink-0">
                              {cand.previousScore} → {cand.newScore}
                            </span>
                          </div>
                          <p className="text-[12px] text-[var(--muted)] mt-2 leading-relaxed">
                            {cand.reason}
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                acceptOptimization(cand.id);
                              }}
                              className="flex-1 py-1.5 bg-[var(--accent)] text-[var(--bg)] font-semibold text-[12px] rounded-[3px] hover:opacity-90"
                            >
                              Apply
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                closeOptimizer();
                              }}
                              className="px-3 py-1.5 bg-[var(--bg)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-[12px] rounded-[3px]"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Collapsed Issues Bar -> Compact Table Grouped by Rule */}
          <div className="bg-[var(--panel)] border-t border-[var(--line)] shrink-0">
            <div className="h-8 px-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <button
                  type="button"
                  onClick={() => setIssuesOpen(!issuesOpen)}
                  className="inline-flex items-center gap-2 text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] whitespace-nowrap"
                >
                  {issuesOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                  <span>Issues</span>
                </button>
                <span className="text-[12px] text-[var(--muted)] whitespace-nowrap">
                  <span className="font-mono tabular-nums text-[var(--danger)]">
                    {validation.criticalCount}
                  </span>{' '}
                  critical ·{' '}
                  <span className="font-mono tabular-nums text-[var(--warning)]">
                    {validation.warningCount}
                  </span>{' '}
                  warning ·{' '}
                  <span className="font-mono tabular-nums text-[var(--text)]">
                    {validation.passedCount}
                  </span>{' '}
                  passed
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {(['all', 'critical', 'warning', 'pass'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setIssueFilter(f);
                      setIssuesOpen(true);
                    }}
                    className={`px-2 py-1 text-[12px] rounded-[3px] capitalize whitespace-nowrap ${
                      issueFilter === f
                        ? 'bg-[var(--bg)] text-[var(--accent)] border border-[var(--line)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {f === 'pass' ? 'Passed' : f}
                  </button>
                ))}
              </div>
            </div>

            {issuesOpen && (
              <div className="max-h-48 overflow-y-auto border-t border-[var(--line)]">
                {groupedIssues.length === 0 ? (
                  <div className="px-4 py-4 text-[12px] text-[var(--muted)]">
                    No checks match the selected filter.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="bg-[var(--bg)] border-b border-[var(--line)] text-[var(--muted)] sticky top-0">
                      <tr>
                        <th className="py-1.5 px-4 font-medium">Rule</th>
                        <th className="py-1.5 px-4 font-medium w-32">Category</th>
                        <th className="py-1.5 px-4 font-medium text-right w-20">Count</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {groupedIssues.map((group) => {
                        const groupKey = `${group.severity}::${group.ruleName}`;
                        const isExpanded = Boolean(expandedRules[groupKey]);
                        return (
                          <React.Fragment key={groupKey}>
                            <tr
                              onClick={() => toggleRuleGroup(groupKey)}
                              className="cursor-pointer hover:bg-[var(--bg)] transition-colors"
                            >
                              <td className="py-2 px-4">
                                <div className="flex items-center gap-2 min-w-0">
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                  )}
                                  {group.severity === 'critical' ? (
                                    <ShieldAlert className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />
                                  ) : group.severity === 'warning' ? (
                                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                  )}
                                  <span className="font-medium text-[var(--text)] truncate">
                                    {group.ruleName}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2 px-4 text-[var(--muted)] capitalize">
                                {group.category}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-[var(--text)]">
                                {group.items.length}
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr>
                                <td colSpan={3} className="p-0 bg-[var(--bg)]">
                                  <div className="divide-y divide-[var(--line)]">
                                    {group.items.map((issue) => (
                                      <button
                                        key={issue.id}
                                        type="button"
                                        onClick={() => handleIssueClick(issue.affectedIds)}
                                        className="w-full text-left pl-10 pr-4 py-2 hover:bg-[var(--panel)] transition-colors flex items-start justify-between gap-4"
                                      >
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <p className="text-[12px] text-[var(--text)]">
                                            {issue.reason}
                                          </p>
                                          {issue.severity !== 'pass' && (
                                            <p className="text-[12px] text-[var(--accent)]">
                                              Fix: {issue.suggestedFix}
                                            </p>
                                          )}
                                        </div>
                                        <div className="text-right font-mono tabular-nums text-[12px] shrink-0">
                                          <div className="text-[var(--text)]">
                                            {issue.measuredValue}
                                          </div>
                                          <div className="text-[var(--muted)]">{issue.limit}</div>
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar (280px): Score + Categories + Properties */}
        {rightOpen && (
          <aside className="w-[280px] bg-[var(--panel)] border-l border-[var(--line)] flex flex-col overflow-y-auto overflow-x-hidden shrink-0">
            {/* Score & Categories */}
            <div className="p-4 border-b border-[var(--line)] space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)]">Layout Score</span>
                  {(validation.criticalCount > 0 || validation.warningCount > 0) && (
                    <button
                      type="button"
                      onClick={runOptimizer}
                      className="text-[12px] text-[var(--accent)] hover:underline"
                    >
                      Fix issues
                    </button>
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-2 flex-wrap">
                  <span
                    className={`text-[28px] leading-none font-mono font-semibold tabular-nums ${
                      validation.cappedByCriticalSafety
                        ? 'text-[var(--danger)]'
                        : validation.warningCount > 0 && displayedScore < 75
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {displayedScore}
                  </span>
                  <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
                    / 100
                  </span>
                  {validation.cappedByCriticalSafety && (
                    <span className="text-[12px] text-[var(--danger)]">Capped at 50</span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                {(
                  [
                    { label: 'Safety', val: validation.categoryScores.safety, max: 35 },
                    {
                      label: 'Space Efficiency',
                      val: validation.categoryScores.spaceEfficiency,
                      max: 25,
                    },
                    { label: 'Crew Comfort', val: validation.categoryScores.crewComfort, max: 20 },
                    {
                      label: 'Accessibility',
                      val: validation.categoryScores.accessibility,
                      max: 10,
                    },
                    {
                      label: 'Functional Flow',
                      val: validation.categoryScores.functionalArrangement,
                      max: 10,
                    },
                  ] as const
                ).map((cat) => (
                  <div key={cat.label} className="space-y-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[var(--text)]">{cat.label}</span>
                      <span className="font-mono tabular-nums text-[var(--muted)]">
                        {cat.val}/{cat.max}
                      </span>
                    </div>
                    <div className="h-1 bg-[var(--line)] rounded-[3px] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${(cat.val / cat.max) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-[12px]">
                <span className="text-[var(--muted)]">NHV / Crew</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {validation.volumeStats.volumePerCrew.toFixed(1)} /{' '}
                  {validation.volumeStats.targetVolumePerCrew.toFixed(1)} m³
                </span>
              </div>
            </div>

            {/* Properties Inspector */}
            <div className="p-4 flex-1 space-y-4">
              <div className="text-[13px] font-semibold text-[var(--text)]">Properties</div>

              {selectedZone ? (
                <div className="space-y-4 text-[12px]">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-[2px] shrink-0"
                        style={{ backgroundColor: ZONE_META[selectedZone.type].color }}
                      />
                      <span className="text-[13px] font-medium text-[var(--text)] truncate">
                        {selectedZone.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteZone(selectedZone.id)}
                      title="Delete Zone"
                      className="p-1 text-[var(--muted)] hover:text-[var(--danger)] shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div>
                    <label className="block text-[12px] text-[var(--muted)] mb-2">
                      Parent Module
                    </label>
                    <select
                      value={selectedZone.moduleId}
                      onChange={(e) => {
                        const mod = layout.modules.find((m) => m.id === e.target.value);
                        if (mod) {
                          updateZone(selectedZone.id, {
                            moduleId: mod.id,
                            position: [
                              mod.position[0],
                              mod.position[1],
                              mod.position[2] + mod.radius * 0.5,
                            ],
                            rotation: [0, mod.rotation[1] || 0, 0],
                          });
                        }
                      }}
                      className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                    >
                      {layout.modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="text-[12px] text-[var(--muted)] mb-2">Position (m)</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <label key={axis} className="block">
                          <span className="text-[12px] text-[var(--muted)]">{axis}</span>
                          <input
                            type="number"
                            step={snapEnabled ? 0.25 : 0.1}
                            value={selectedZone.position[idx as 0 | 1 | 2]}
                            onChange={(e) =>
                              handlePositionChange(
                                selectedZone,
                                idx as 0 | 1 | 2,
                                parseFloat(e.target.value || '0')
                              )
                            }
                            className="w-full mt-1 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[12px] text-[var(--muted)] mb-2">
                      Dimensions L × H × W (m)
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['L', 'H', 'W'] as const).map((dimLabel, idx) => (
                        <label key={dimLabel} className="block">
                          <span className="text-[12px] text-[var(--muted)]">{dimLabel}</span>
                          <input
                            type="number"
                            min={0.5}
                            max={8}
                            step={0.1}
                            value={selectedZone.dimensions[idx as 0 | 1 | 2]}
                            onChange={(e) =>
                              handleDimensionChange(
                                selectedZone,
                                idx as 0 | 1 | 2,
                                parseFloat(e.target.value || '1')
                              )
                            }
                            className="w-full mt-1 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
                    <span className="text-[var(--muted)]">Volume &amp; Noise</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {selectedZone.volume.toFixed(2)} m³ · {ZONE_META[selectedZone.type].ncLabel}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateZone(selectedZone.id, {
                        rotation: [
                          0,
                          Number(
                            (
                              ((selectedZone.rotation[1] || 0) + Math.PI / 2) %
                              (Math.PI * 2)
                            ).toFixed(3)
                          ),
                          0,
                        ],
                      })
                    }
                    className="w-full py-1.5 bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] rounded-[3px] text-[12px] font-medium text-[var(--text)] transition-colors"
                  >
                    Rotate 90°
                  </button>
                </div>
              ) : selectedModule ? (
                <div className="space-y-2 text-[12px]">
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    {selectedModule.name}
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[var(--line)]">
                    <span className="text-[var(--muted)]">Shape</span>
                    <span className="text-[var(--text)]">{selectedModule.shape}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--muted)]">Dimensions</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {selectedModule.length.toFixed(1)}m × R{selectedModule.radius.toFixed(2)}m
                    </span>
                  </div>
                </div>
              ) : selectedHatch ? (
                <div className="space-y-4 text-[12px]">
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    {selectedHatch.label}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
                    <span className="text-[var(--muted)]">Exit Hatch</span>
                    <button
                      type="button"
                      onClick={() => toggleHatchExit(selectedHatch.id)}
                      className="px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[12px] text-[var(--text)] hover:border-[var(--muted)]"
                    >
                      {selectedHatch.isExit ? 'Active Exit' : 'Internal'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">BFS Blockage</span>
                    <button
                      type="button"
                      onClick={() => toggleHatchBlocked(selectedHatch.id)}
                      className={`px-2 py-1 rounded-[3px] border text-[12px] ${
                        selectedHatch.blocked
                          ? 'bg-[var(--bg)] border-[var(--danger)] text-[var(--danger)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)]'
                      }`}
                    >
                      {selectedHatch.blocked ? 'Blocked' : 'Open'}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-[var(--muted)] leading-relaxed">
                  Select a zone, module, or hatch in the viewport to inspect and edit its
                  properties.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Save Snapshot Modal */}
      {saveDialogOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickSave}
            className="w-full max-w-md bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-4 space-y-4"
          >
            <h3 className="text-[16px] font-semibold text-[var(--text)]">Save Layout Snapshot</h3>
            <p className="text-[12px] text-[var(--muted)]">
              Saves current layout (
              <span className="font-mono tabular-nums text-[var(--text)]">
                {validation.totalScore}/100
              </span>
              ) for comparison.
            </p>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-2">Version Name</label>
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                autoFocus
                className="w-full px-2 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
              <button
                type="button"
                onClick={() => setSaveDialogOpen(false)}
                className="px-4 py-1.5 text-[12px] text-[var(--muted)] bg-[var(--bg)] border border-[var(--line)] rounded-[3px] hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-[12px] font-semibold bg-[var(--accent)] text-[var(--bg)] rounded-[3px] hover:opacity-90"
              >
                Save Snapshot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
