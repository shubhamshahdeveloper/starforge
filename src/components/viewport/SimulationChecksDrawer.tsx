import React, { useEffect, useMemo, useState } from 'react';
import { Play, Pause, X } from 'lucide-react';
import {
  compareCrewDayLayouts,
  PRELIMINARY_DISCLAIMER,
  runBodyClearanceCheck,
  runCrewDaySimulation,
  runHatchFailureTest,
  runMissionStressTest,
} from '../../engine/simulations';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';

export const SimulationChecksDrawer: React.FC = () => {
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const setActiveSimTool = useHabiForgeStore((s) => s.setActiveSimTool);
  const layout = useHabiForgeStore((s) => s.layout);
  const savedLayouts = useHabiForgeStore((s) => s.savedLayouts);
  const focusPosition = useHabiForgeStore((s) => s.focusPosition);

  // 1. Hatch failure SPOF highlight
  const setSpofHighlightHatchIds = useHabiForgeStore((s) => s.setSpofHighlightHatchIds);

  // 2. Crew day sim
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const crewDayPlaying = useHabiForgeStore((s) => s.crewDayPlaying);
  const setCrewDayHour = useHabiForgeStore((s) => s.setCrewDayHour);
  const setCrewDayPlaying = useHabiForgeStore((s) => s.setCrewDayPlaying);
  const [compareRecordId, setCompareRecordId] = useState<string>(
    () => savedLayouts.find((r) => r.layout.id !== layout.id)?.id || savedLayouts[0]?.id || ''
  );

  // 3. Emergency drill
  const [drillModuleId, setDrillModuleId] = useState<string>(
    () => layout.modules[0]?.id || ''
  );
  const startEmergencyDrill = useHabiForgeStore((s) => s.startEmergencyDrill);

  // 4. Mission stress test
  const [stressCrew, setStressCrew] = useState<number>(layout.mission.crewSize);
  const [stressDays, setStressDays] = useState<number>(layout.mission.missionDays);

  // 5. Body clearance check
  const bodyClearanceConfig = useHabiForgeStore((s) => s.bodyClearanceConfig);
  const setBodyClearanceConfig = useHabiForgeStore((s) => s.setBodyClearanceConfig);

  useEffect(() => {
    setStressCrew(layout.mission.crewSize);
    setStressDays(layout.mission.missionDays);
    if (!layout.modules.some((m) => m.id === drillModuleId)) {
      setDrillModuleId(layout.modules[0]?.id || '');
    }
  }, [layout, drillModuleId]);

  const hatchFailureRes = useMemo(
    () => (activeSimTool === 'hatch_failure' ? runHatchFailureTest(layout) : null),
    [activeSimTool, layout]
  );

  useEffect(() => {
    if (activeSimTool === 'hatch_failure' && hatchFailureRes) {
      setSpofHighlightHatchIds(
        hatchFailureRes.cases.filter((c) => c.isSpof).map((c) => c.hatchId)
      );
    }
  }, [activeSimTool, hatchFailureRes, setSpofHighlightHatchIds]);

  const crewDayRes = useMemo(
    () => (activeSimTool === 'crew_day' ? runCrewDaySimulation(layout) : null),
    [activeSimTool, layout]
  );

  const compareRecord = useMemo(
    () => savedLayouts.find((r) => r.id === compareRecordId) || savedLayouts[0],
    [savedLayouts, compareRecordId]
  );

  const crewComparison = useMemo(() => {
    if (activeSimTool !== 'crew_day' || !compareRecord) return null;
    return compareCrewDayLayouts(layout, compareRecord.layout);
  }, [activeSimTool, layout, compareRecord]);

  const stressRes = useMemo(
    () =>
      activeSimTool === 'stress_test'
        ? runMissionStressTest(layout, stressCrew, stressDays)
        : null,
    [activeSimTool, layout, stressCrew, stressDays]
  );

  const clearanceRes = useMemo(
    () =>
      activeSimTool === 'body_clearance'
        ? runBodyClearanceCheck(layout, {
            label: 'Envelope',
            widthM: bodyClearanceConfig.widthM,
            depthM: bodyClearanceConfig.depthM,
            heightM: bodyClearanceConfig.heightM,
          })
        : null,
    [activeSimTool, layout, bodyClearanceConfig]
  );

  if (!activeSimTool) return null;

  const titles = {
    hatch_failure: '1. Hatch Failure Test (SPOF)',
    crew_day: '2. Crew Day 24-Hour Simulation',
    emergency_drill: '3. First-Person Emergency Drill',
    stress_test: '4. Mission Stress Test',
    body_clearance: '5. Body Clearance Check',
  };

  return (
    <div className="w-[280px] max-w-[calc(100%-16px)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden flex flex-col max-h-[calc(100%-16px)]">
      {/* Header */}
      <div className="px-4 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
        <h3 className="text-[13px] font-semibold text-[var(--text)] truncate">{titles[activeSimTool]}</h3>
        <button
          type="button"
          onClick={() => setActiveSimTool(null)}
          title="Close Simulation"
          className="p-2 text-[var(--muted)] hover:text-[var(--text)] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Preliminary check notice */}
      <div className="px-4 py-2 bg-[var(--bg)] border-b border-[var(--line)] text-[12px] text-[var(--muted)]">
        Preliminary check · active geometry
      </div>

      <div className="overflow-y-auto divide-y divide-[var(--line)] text-[12px]">
        {/* 1. HATCH FAILURE TEST */}
        {activeSimTool === 'hatch_failure' && hatchFailureRes && (
          <>
            <div className="p-4 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[12px] text-[var(--muted)]">Tested</div>
                <div className="font-mono tabular-nums text-[var(--text)] font-semibold">
                  {hatchFailureRes.totalHatchesTested}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">SPOFs</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    hatchFailureRes.spofCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text)]'
                  }`}
                >
                  {hatchFailureRes.spofCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Stranded</div>
                <div className="font-mono tabular-nums text-[var(--text)] font-semibold">
                  {hatchFailureRes.maxZonesStranded}
                </div>
              </div>
            </div>

            <div className="divide-y divide-[var(--line)]">
              {hatchFailureRes.cases.map((c) => (
                <button
                  key={c.hatchId}
                  type="button"
                  onClick={() => {
                    setSpofHighlightHatchIds([c.hatchId]);
                    focusPosition(c.position, [c.hatchId]);
                  }}
                  className="w-full px-4 py-2 text-left hover:bg-[var(--bg)] transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text)] truncate">{c.label}</span>
                    <span
                      className={`font-mono tabular-nums text-[12px] shrink-0 ${
                        c.isSpof ? 'text-[var(--danger)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {c.isSpof ? `${c.strandedCount} stranded` : 'Redundant'}
                    </span>
                  </div>
                  {c.isSpof && (
                    <div className="text-[12px] text-[var(--danger)] truncate">
                      Isolated: {c.strandedZones.map((z) => z.name).join(', ')}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </>
        )}

        {/* 2. CREW DAY SIMULATION */}
        {activeSimTool === 'crew_day' && crewDayRes && (
          <>
            <div className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Mission Clock (24h)</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {String(Math.floor(crewDayHour)).padStart(2, '0')}:
                  {String(Math.floor((crewDayHour % 1) * 60)).padStart(2, '0')} UTC
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCrewDayPlaying(!crewDayPlaying)}
                  className="px-2 py-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] inline-flex items-center gap-2"
                >
                  {crewDayPlaying ? (
                    <>
                      <Pause className="w-3 h-3" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" /> Play
                    </>
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.25}
                  value={crewDayHour}
                  onChange={(e) => setCrewDayHour(parseFloat(e.target.value))}
                  className="flex-1 accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="p-4 grid grid-cols-2 gap-2">
              <div>
                <div className="text-[12px] text-[var(--muted)]">Total Travel</div>
                <div className="font-mono tabular-nums text-[var(--text)] font-semibold">
                  {crewDayRes.totalTravelDistanceM} m/d
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Avg / Crew</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {crewDayRes.avgPerCrewDistanceM} m/d
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Peak Load</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {crewDayRes.maxHatchPeakTransits}/hr
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Sleep Noise</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    crewDayRes.estimatedSleepNoiseDba >= 55 ? 'text-[var(--warning)]' : 'text-[var(--text)]'
                  }`}
                >
                  {crewDayRes.estimatedSleepNoiseDba} dBA
                </div>
              </div>
            </div>

            <div className="divide-y divide-[var(--line)]">
              <div className="px-4 py-2 text-[12px] text-[var(--muted)]">Hatch Crowding (Daily Transits)</div>
              {crewDayRes.hatchStats.slice(0, 5).map((hs) => (
                <div key={hs.hatchId} className="px-4 py-2 flex justify-between gap-2">
                  <span className="text-[var(--text)] truncate">{hs.label}</span>
                  <span className="font-mono tabular-nums text-[var(--muted)] shrink-0">
                    {hs.dailyTransits} ({hs.peakHourlyTransits}/h)
                  </span>
                </div>
              ))}
            </div>

            {savedLayouts.length > 0 && (
              <div className="p-4 space-y-2">
                <div className="text-[12px] text-[var(--muted)]">Compare Against Saved</div>
                <select
                  value={compareRecord?.id || ''}
                  onChange={(e) => setCompareRecordId(e.target.value)}
                  className="w-full px-2 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)]"
                >
                  {savedLayouts.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.validation.totalScore}/100)
                    </option>
                  ))}
                </select>
                {crewComparison && (
                  <div className="pt-2 space-y-2 text-[12px]">
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Travel Delta</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.travelDeltaM > 0 ? '+' : ''}
                        {crewComparison.travelDeltaM} m/d
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Max Crowding Delta</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.crowdingDelta > 0 ? '+' : ''}
                        {crewComparison.crowdingDelta}/hr
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Sleep Noise Conflict</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.simA.sleepNoiseConflictHours}h vs{' '}
                        {crewComparison.simB.sleepNoiseConflictHours}h
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* 3. FIRST-PERSON EMERGENCY DRILL */}
        {activeSimTool === 'emergency_drill' && (
          <div className="p-4 space-y-4">
            <div className="space-y-2">
              <label className="block text-[12px] text-[var(--muted)]">
                Select Isolated / Blocked Module
              </label>
              <select
                value={drillModuleId}
                onChange={(e) => setDrillModuleId(e.target.value)}
                className="w-full px-2 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)]"
              >
                {layout.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.shape})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[12px] text-[var(--muted)] leading-relaxed">
              Spawns inside the station with hatches leading to the selected hazard module sealed.
              Navigate through open corridors to an active exit hatch; toggle the computed route anytime.
            </p>
            <button
              type="button"
              onClick={() => startEmergencyDrill(drillModuleId)}
              className="w-full py-2 rounded-[3px] bg-[var(--bg)] border border-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)] text-[var(--text)] font-medium transition-colors"
            >
              Launch First-Person Drill
            </button>
          </div>
        )}

        {/* 4. MISSION STRESS TEST */}
        {activeSimTool === 'stress_test' && stressRes && (
          <>
            <div className="p-4 space-y-4">
              <div>
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-[var(--muted)]">Crew Size</span>
                  <span className="font-mono tabular-nums text-[var(--text)]">{stressCrew} crew</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={1}
                  value={stressCrew}
                  onChange={(e) => setStressCrew(parseInt(e.target.value, 10))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-[var(--muted)]">Mission Duration</span>
                  <span className="font-mono tabular-nums text-[var(--text)]">{stressDays} days</span>
                </div>
                <input
                  type="range"
                  min={7}
                  max={1000}
                  step={15}
                  value={stressDays}
                  onChange={(e) => setStressDays(parseInt(e.target.value, 10))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="p-4 grid grid-cols-2 gap-2">
              <div>
                <div className="text-[12px] text-[var(--muted)]">Stressed Score</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    stressRes.criticalCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text)]'
                  }`}
                >
                  {stressRes.stressedScore}/100 ({stressRes.scoreDelta >= 0 ? '+' : ''}
                  {stressRes.scoreDelta})
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Vol / Crew</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {stressRes.volumePerCrew.toFixed(1)} / {stressRes.targetVolumePerCrew.toFixed(1)} m³
                </div>
              </div>
            </div>

            <div className="divide-y divide-[var(--line)]">
              <div className="px-4 py-2 text-[12px] text-[var(--muted)]">
                Failing Rules ({stressRes.failingIssues.length}) · New ({stressRes.newlyFailingRules.length})
              </div>
              {stressRes.failingIssues.length === 0 ? (
                <div className="px-4 py-2 text-[12px] text-[var(--muted)]">
                  All baseline rules pass at {stressCrew} crew / {stressDays} days.
                </div>
              ) : (
                stressRes.failingIssues.map((iss) => {
                  const isNew = stressRes.newlyFailingRules.some(
                    (n) => n.ruleName === iss.ruleName
                  );
                  return (
                    <div key={iss.id} className="px-4 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-medium truncate ${
                            iss.severity === 'critical' ? 'text-[var(--danger)]' : 'text-[var(--warning)]'
                          }`}
                        >
                          {iss.ruleName}
                        </span>
                        <span className="font-mono tabular-nums text-[12px] text-[var(--muted)] shrink-0">
                          {isNew ? 'NEW' : iss.severity.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--muted)]">{iss.measuredValue}</div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* 5. BODY CLEARANCE CHECK */}
        {activeSimTool === 'body_clearance' && clearanceRes && (
          <>
            <div className="p-4 space-y-4">
              <div className="flex gap-2">
                {[
                  { label: 'IVA Crew', w: 0.56, d: 0.44, h: 1.75 },
                  { label: 'EVA Suit', w: 0.88, d: 0.72, h: 1.88 },
                  { label: 'Cargo Bag', w: 1.02, d: 0.86, h: 1.8 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setBodyClearanceConfig({
                        active: true,
                        widthM: preset.w,
                        depthM: preset.d,
                        heightM: preset.h,
                      })
                    }
                    className="flex-1 py-2 px-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[12px] text-[var(--text)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--muted)]">Envelope Width</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {bodyClearanceConfig.widthM.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1.4}
                    step={0.02}
                    value={bodyClearanceConfig.widthM}
                    onChange={(e) =>
                      setBodyClearanceConfig({
                        ...bodyClearanceConfig,
                        widthM: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--muted)]">Envelope Height</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {bodyClearanceConfig.heightM.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.4}
                    max={2.4}
                    step={0.02}
                    value={bodyClearanceConfig.heightM}
                    onChange={(e) =>
                      setBodyClearanceConfig({
                        ...bodyClearanceConfig,
                        heightM: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[12px] text-[var(--muted)]">Required</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {clearanceRes.requiredPassageM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Min Clear</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {clearanceRes.minMeasuredPassageM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--muted)]">Pinches</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    clearanceRes.pinchCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text)]'
                  }`}
                >
                  {clearanceRes.pinchCount}
                </div>
              </div>
            </div>

            {clearanceRes.pinchPoints.length === 0 ? (
              <div className="p-4 text-[12px] text-[var(--muted)]">
                All swept egress routes &amp; hatches clear the{' '}
                {clearanceRes.requiredPassageM.toFixed(2)} m envelope.
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {clearanceRes.pinchPoints.map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => focusPosition(pt.position)}
                    className="w-full px-4 py-2 text-left hover:bg-[var(--bg)] space-y-2"
                  >
                    <div className="text-[var(--text)] font-medium truncate">{pt.locationLabel}</div>
                    <div className="text-[12px] font-mono tabular-nums text-[var(--danger)]">
                      {pt.measuredWidthM.toFixed(2)} m &lt; {pt.requiredWidthM.toFixed(2)}{' '}
                      m (−{pt.deficitM.toFixed(2)} m)
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <div className="p-4 text-[12px] text-[var(--muted)] leading-relaxed">
          {PRELIMINARY_DISCLAIMER}
        </div>
      </div>
    </div>
  );
};
