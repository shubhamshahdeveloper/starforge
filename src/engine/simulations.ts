import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  ValidationIssue,
  Vec3,
  ZoneType,
} from '../types/habitat';
import { computeExitPathsBFS, distance3D, worldToModuleLocal } from './geometry';
import { HABITAT_RULES, validateHabitatLayout, ZONE_META } from './rulesEngine';

export const PRELIMINARY_DISCLAIMER =
  'Preliminary design check only — derived from simplified layout geometry and nominal rule thresholds; not flight certification.';

/* -------------------------------------------------------------------------- */
/* 1. HATCH FAILURE TEST (SINGLE POINTS OF FAILURE)                           */
/* -------------------------------------------------------------------------- */

export interface HatchFailureCase {
  hatchId: string;
  label: string;
  isExit: boolean;
  position: Vec3;
  strandedZones: { id: string; name: string; moduleId: string }[];
  strandedCount: number;
  isSpof: boolean;
}

export interface HatchFailureTestResult {
  totalHatchesTested: number;
  baselineReachableCount: number;
  spofCount: number;
  maxZonesStranded: number;
  cases: HatchFailureCase[];
}

export function runHatchFailureTest(layout: HabitatLayout): HatchFailureTestResult {
  const baseline = computeExitPathsBFS(layout.modules, layout.zones, layout.hatches);
  const baselineReachableIds = new Set(
    baseline.filter((ep) => ep.reachable).map((ep) => ep.zoneId)
  );
  const zoneMap = new Map(layout.zones.map((z) => [z.id, z]));

  const cases: HatchFailureCase[] = layout.hatches.map((h) => {
    const simulatedHatches: HabitatHatch[] = layout.hatches.map((item) =>
      item.id === h.id ? { ...item, blocked: true } : item
    );
    const paths = computeExitPathsBFS(layout.modules, layout.zones, simulatedHatches);
    const strandedZones = paths
      .filter((p) => baselineReachableIds.has(p.zoneId) && !p.reachable)
      .map((p) => {
        const z = zoneMap.get(p.zoneId);
        return {
          id: p.zoneId,
          name: z ? z.name : p.zoneId,
          moduleId: z ? z.moduleId : '',
        };
      });

    return {
      hatchId: h.id,
      label: h.label,
      isExit: h.isExit,
      position: [...h.position] as Vec3,
      strandedZones,
      strandedCount: strandedZones.length,
      isSpof: strandedZones.length > 0,
    };
  });

  cases.sort((a, b) => b.strandedCount - a.strandedCount);

  return {
    totalHatchesTested: cases.length,
    baselineReachableCount: baselineReachableIds.size,
    spofCount: cases.filter((c) => c.isSpof).length,
    maxZonesStranded: cases.reduce((m, c) => Math.max(m, c.strandedCount), 0),
    cases,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. CREW DAY 24-HOUR SIMULATION & LAYOUT COMPARISON                         */
/* -------------------------------------------------------------------------- */

interface ScheduleSlot {
  startHour: number;
  endHour: number;
  activity: string;
  targetType: ZoneType;
}

export interface CrewAvatarSample {
  crewIndex: number;
  label: string;
  activity: string;
  position: Vec3;
  moduleId: string;
  inSleep: boolean;
}

export interface HatchCrowdingStat {
  hatchId: string;
  label: string;
  dailyTransits: number;
  peakHourlyTransits: number;
  peakHour: number;
}

export interface CrewDaySimResult {
  crewCount: number;
  totalTravelDistanceM: number;
  avgPerCrewDistanceM: number;
  maxHatchPeakTransits: number;
  busiestHatchLabel: string;
  sleepNoiseConflictHours: number;
  estimatedSleepNoiseDba: number;
  hatchStats: HatchCrowdingStat[];
  hourlyActivities: { hour: number; activeCrew: number; sleepingCrew: number; transits: number }[];
}

export interface CrewDayComparisonResult {
  layoutAName: string;
  layoutBName: string;
  simA: CrewDaySimResult;
  simB: CrewDaySimResult;
  scoreA: number;
  scoreB: number;
  travelDeltaM: number;
  crowdingDelta: number;
  sleepNoiseDeltaHrs: number;
}

function buildCrewSchedule(crewIdx: number): ScheduleSlot[] {
  // Stagger hygiene/meal/exercise offsets slightly across crew to reflect realistic shifts
  const shiftOffset = (crewIdx % 2) * 0.5;
  return [
    { startHour: 0, endHour: 6.5, activity: 'Sleep', targetType: 'sleep' },
    { startHour: 6.5, endHour: 7.0 + shiftOffset * 0.5, activity: 'Hygiene', targetType: 'hygiene' },
    { startHour: 7.0 + shiftOffset * 0.5, endHour: 8.0, activity: 'Breakfast', targetType: 'food' },
    { startHour: 8.0, endHour: 11.5, activity: 'Payload Ops', targetType: 'work' },
    { startHour: 11.5, endHour: 13.0, activity: 'Exercise', targetType: 'exercise' },
    { startHour: 13.0, endHour: 14.0, activity: 'Lunch', targetType: 'food' },
    { startHour: 14.0, endHour: 18.0, activity: 'Systems Ops', targetType: 'work' },
    { startHour: 18.0, endHour: 18.5, activity: 'Stowage', targetType: 'storage' },
    { startHour: 18.5, endHour: 20.0, activity: 'Dinner', targetType: 'food' },
    { startHour: 20.0, endHour: 21.5, activity: 'Comm / Quiet', targetType: 'work' },
    { startHour: 21.5, endHour: 22.0, activity: 'Hygiene', targetType: 'hygiene' },
    { startHour: 22.0, endHour: 24.0, activity: 'Sleep', targetType: 'sleep' },
  ];
}

function findZoneForType(
  layout: HabitatLayout,
  type: ZoneType,
  crewIdx: number
): HabitatZone | null {
  const matches = layout.zones.filter((z) => z.type === type);
  if (matches.length > 0) return matches[crewIdx % matches.length];
  if (layout.zones.length > 0) return layout.zones[crewIdx % layout.zones.length];
  return null;
}

/**
 * Shortest module-to-module path via unblocked hatches, returning waypoints & traversed hatch IDs.
 */
function findShortestZonePath(
  layout: HabitatLayout,
  fromZone: HabitatZone | null,
  toZone: HabitatZone | null
): { distanceM: number; waypoints: Vec3[]; hatchIds: string[] } {
  if (!fromZone || !toZone) {
    return { distanceM: 0, waypoints: [], hatchIds: [] };
  }
  if (fromZone.moduleId === toZone.moduleId) {
    const d = distance3D(fromZone.position, toZone.position);
    return {
      distanceM: d,
      waypoints: [fromZone.position, toZone.position],
      hatchIds: [],
    };
  }

  const adj = new Map<string, { nextMod: string; hatch: HabitatHatch }[]>();
  for (const m of layout.modules) adj.set(m.id, []);
  for (const h of layout.hatches) {
    if (h.blocked || !h.moduleBId) continue;
    adj.get(h.moduleAId)?.push({ nextMod: h.moduleBId, hatch: h });
    adj.get(h.moduleBId)?.push({ nextMod: h.moduleAId, hatch: h });
  }

  const queue: string[] = [fromZone.moduleId];
  const parent = new Map<string, { prevMod: string; hatch: HabitatHatch }>();
  const visited = new Set<string>([fromZone.moduleId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toZone.moduleId) break;
    for (const edge of adj.get(cur) || []) {
      if (!visited.has(edge.nextMod)) {
        visited.add(edge.nextMod);
        parent.set(edge.nextMod, { prevMod: cur, hatch: edge.hatch });
        queue.push(edge.nextMod);
      }
    }
  }

  if (!visited.has(toZone.moduleId)) {
    const fallback = distance3D(fromZone.position, toZone.position);
    return { distanceM: fallback, waypoints: [fromZone.position, toZone.position], hatchIds: [] };
  }

  const modPoints: Vec3[] = [];
  const hatchIds: string[] = [];
  let cursor = toZone.moduleId;
  while (cursor !== fromZone.moduleId) {
    const link = parent.get(cursor);
    if (!link) break;
    modPoints.unshift(link.hatch.position);
    hatchIds.unshift(link.hatch.id);
    cursor = link.prevMod;
  }

  const waypoints: Vec3[] = [fromZone.position, ...modPoints, toZone.position];
  let distanceM = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    distanceM += distance3D(waypoints[i], waypoints[i + 1]);
  }
  return { distanceM, waypoints, hatchIds };
}

export function runCrewDaySimulation(layout: HabitatLayout): CrewDaySimResult {
  const crewCount = Math.max(1, layout.mission.crewSize);
  let totalTravelDistanceM = 0;

  const hatchDaily = new Map<string, number>();
  const hatchHourly = new Map<string, number[]>();
  for (const h of layout.hatches) {
    hatchDaily.set(h.id, 0);
    hatchHourly.set(h.id, new Array(24).fill(0));
  }

  const hourlyTransits = new Array(24).fill(0);

  for (let c = 0; c < crewCount; c++) {
    const sched = buildCrewSchedule(c);
    for (let s = 0; s < sched.length; s++) {
      const prev = sched[(s - 1 + sched.length) % sched.length];
      const curr = sched[s];
      const fromZ = findZoneForType(layout, prev.targetType, c);
      const toZ = findZoneForType(layout, curr.targetType, c);
      const leg = findShortestZonePath(layout, fromZ, toZ);
      totalTravelDistanceM += leg.distanceM;

      const hr = Math.min(23, Math.max(0, Math.floor(curr.startHour)));
      for (const hid of leg.hatchIds) {
        hatchDaily.set(hid, (hatchDaily.get(hid) || 0) + 1);
        const arr = hatchHourly.get(hid);
        if (arr) arr[hr] += 1;
        hourlyTransits[hr] += 1;
      }
    }
  }

  const hatchStats: HatchCrowdingStat[] = layout.hatches.map((h) => {
    const hourly = hatchHourly.get(h.id) || [];
    let peak = 0;
    let peakHour = 0;
    for (let hr = 0; hr < hourly.length; hr++) {
      if (hourly[hr] > peak) {
        peak = hourly[hr];
        peakHour = hr;
      }
    }
    return {
      hatchId: h.id,
      label: h.label,
      dailyTransits: hatchDaily.get(h.id) || 0,
      peakHourlyTransits: peak,
      peakHour,
    };
  });
  hatchStats.sort((a, b) => b.dailyTransits - a.dailyTransits);

  // Evaluate sleep-hour acoustic disturbance (22:00 - 06:30) based on layout proximity
  const sleepZones = layout.zones.filter((z) => z.type === 'sleep');
  const noisyZones = layout.zones.filter(
    (z) => z.noiseClass === 'loud' || z.noiseClass === 'moderate'
  );

  let worstNoiseDba = 42; // Quiet baseline NC-40
  let sleepNoiseConflictHours = 0;

  for (const sz of sleepZones) {
    for (const nz of noisyZones) {
      const d = distance3D(sz.position, nz.position);
      const sameMod = sz.moduleId === nz.moduleId;
      // Source acoustic power estimate minus bulkhead / distance attenuation
      const sourceDba = nz.type === 'exercise' ? 74 : nz.noiseClass === 'loud' ? 66 : 58;
      const bulkheadAtten = sameMod ? 0 : 11;
      const distAtten = 8 * Math.log10(Math.max(1, d));
      const rxDba = sourceDba - bulkheadAtten - distAtten;
      if (rxDba > worstNoiseDba) worstNoiseDba = rxDba;
      if (rxDba >= 52) {
        sleepNoiseConflictHours += sameMod ? 4 : 2;
      }
    }
  }

  const hourlyActivities = Array.from({ length: 24 }, (_, hr) => {
    let sleepingCrew = 0;
    for (let c = 0; c < crewCount; c++) {
      const slot = buildCrewSchedule(c).find((sl) => hr >= sl.startHour && hr < sl.endHour);
      if (slot?.targetType === 'sleep') sleepingCrew++;
    }
    return {
      hour: hr,
      activeCrew: crewCount - sleepingCrew,
      sleepingCrew,
      transits: hourlyTransits[hr],
    };
  });

  const busiest = hatchStats[0];
  return {
    crewCount,
    totalTravelDistanceM: Number(totalTravelDistanceM.toFixed(1)),
    avgPerCrewDistanceM: Number((totalTravelDistanceM / crewCount).toFixed(1)),
    maxHatchPeakTransits: busiest ? busiest.peakHourlyTransits : 0,
    busiestHatchLabel: busiest ? busiest.label : 'None',
    sleepNoiseConflictHours,
    estimatedSleepNoiseDba: Number(worstNoiseDba.toFixed(1)),
    hatchStats,
    hourlyActivities,
  };
}

export function sampleCrewAvatarsAtHour(
  layout: HabitatLayout,
  hour: number
): CrewAvatarSample[] {
  const crewCount = Math.max(1, layout.mission.crewSize);
  const h = ((hour % 24) + 24) % 24;
  const samples: CrewAvatarSample[] = [];

  for (let c = 0; c < crewCount; c++) {
    const sched = buildCrewSchedule(c);
    const idx = sched.findIndex((sl) => h >= sl.startHour && h < sl.endHour);
    const slot = idx >= 0 ? sched[idx] : sched[0];
    const prevSlot = sched[(idx - 1 + sched.length) % sched.length];
    const fromZ = findZoneForType(layout, prevSlot.targetType, c);
    const toZ = findZoneForType(layout, slot.targetType, c);

    const transitDuration = 0.22; // ~13 min transition window
    const elapsedInSlot = h - slot.startHour;
    let pos: Vec3 = toZ ? [...toZ.position] : [0, 0, 0];

    if (elapsedInSlot < transitDuration && fromZ && toZ) {
      const leg = findShortestZonePath(layout, fromZ, toZ);
      if (leg.waypoints.length >= 2) {
        const t = Math.max(0, Math.min(1, elapsedInSlot / transitDuration));
        const segFloat = t * (leg.waypoints.length - 1);
        const segIdx = Math.min(leg.waypoints.length - 2, Math.floor(segFloat));
        const alpha = segFloat - segIdx;
        const a = leg.waypoints[segIdx];
        const b = leg.waypoints[segIdx + 1];
        pos = [
          a[0] + (b[0] - a[0]) * alpha,
          a[1] + (b[1] - a[1]) * alpha,
          a[2] + (b[2] - a[2]) * alpha,
        ];
      }
    } else if (toZ) {
      // Slight lateral offset inside corridor edge of target zone so avatars don't stack
      const off = ((c % 3) - 1) * 0.22;
      pos = [toZ.position[0] + off, toZ.position[1] - 0.15, toZ.position[2] * 0.45];
    }

    samples.push({
      crewIndex: c,
      label: `Crew ${c + 1}`,
      activity: slot.activity,
      position: pos,
      moduleId: toZ?.moduleId || layout.modules[0]?.id || '',
      inSleep: slot.targetType === 'sleep',
    });
  }

  return samples;
}

export function compareCrewDayLayouts(
  layoutA: HabitatLayout,
  layoutB: HabitatLayout
): CrewDayComparisonResult {
  const simA = runCrewDaySimulation(layoutA);
  const simB = runCrewDaySimulation(layoutB);
  const valA = validateHabitatLayout(layoutA);
  const valB = validateHabitatLayout(layoutB);

  return {
    layoutAName: layoutA.name,
    layoutBName: layoutB.name,
    simA,
    simB,
    scoreA: valA.totalScore,
    scoreB: valB.totalScore,
    travelDeltaM: Number((simA.totalTravelDistanceM - simB.totalTravelDistanceM).toFixed(1)),
    crowdingDelta: simA.maxHatchPeakTransits - simB.maxHatchPeakTransits,
    sleepNoiseDeltaHrs: simA.sleepNoiseConflictHours - simB.sleepNoiseConflictHours,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. FIRST-PERSON EMERGENCY DRILL                                            */
/* -------------------------------------------------------------------------- */

export interface EmergencyDrillSetup {
  blockedModuleId: string;
  blockedModuleName: string;
  blockedHatchIds: string[];
  spawnPos: Vec3;
  spawnModuleId: string;
  targetExitHatchId: string | null;
  targetExitLabel: string;
  routePoints: Vec3[];
  reachable: boolean;
}

export function prepareEmergencyDrill(
  layout: HabitatLayout,
  blockedModuleId: string
): EmergencyDrillSetup {
  const blockedMod =
    layout.modules.find((m) => m.id === blockedModuleId) || layout.modules[0];

  // Pick spawn module furthest from or distinct from the hazard module
  const safeMods = layout.modules.filter(
    (m) => m.id !== blockedMod.id && m.shape !== 'docking_port' && m.shape !== 'life_support'
  );
  const spawnMod =
    safeMods.find((m) => m.shape === 'cylinder') || safeMods[0] || blockedMod;

  // Block all hatches touching the blocked module (unless station is single-module, then block first exit)
  const blockedHatchIds: string[] = [];
  const simHatches: HabitatHatch[] = layout.hatches.map((h) => {
    if (layout.modules.length > 1) {
      if (h.moduleAId === blockedMod.id || h.moduleBId === blockedMod.id) {
        blockedHatchIds.push(h.id);
        return { ...h, blocked: true };
      }
      return h;
    } else {
      if (h.isExit && blockedHatchIds.length === 0) {
        blockedHatchIds.push(h.id);
        return { ...h, blocked: true };
      }
      return h;
    }
  });

  // BFS from spawnMod to any remaining active green exit hatch
  const adj = new Map<string, { nextMod: string; hatch: HabitatHatch }[]>();
  for (const m of layout.modules) adj.set(m.id, []);
  for (const h of simHatches) {
    if (h.blocked || !h.moduleBId) continue;
    adj.get(h.moduleAId)?.push({ nextMod: h.moduleBId, hatch: h });
    adj.get(h.moduleBId)?.push({ nextMod: h.moduleAId, hatch: h });
  }

  const queue: string[] = [spawnMod.id];
  const visited = new Set<string>([spawnMod.id]);
  const parent = new Map<string, { prevMod: string; hatch: HabitatHatch }>();
  let foundExitMod: string | null = null;
  let foundExitHatch: HabitatHatch | null = null;

  while (queue.length > 0 && !foundExitHatch) {
    const cur = queue.shift()!;
    const exitHere = simHatches.find((h) => h.isExit && !h.blocked && h.moduleAId === cur);
    if (exitHere) {
      foundExitMod = cur;
      foundExitHatch = exitHere;
      break;
    }
    for (const edge of adj.get(cur) || []) {
      if (!visited.has(edge.nextMod)) {
        visited.add(edge.nextMod);
        parent.set(edge.nextMod, { prevMod: cur, hatch: edge.hatch });
        queue.push(edge.nextMod);
      }
    }
  }

  const routePoints: Vec3[] = [[...spawnMod.position]];
  if (foundExitHatch && foundExitMod) {
    const mid: Vec3[] = [];
    let cursor = foundExitMod;
    while (cursor !== spawnMod.id) {
      const link = parent.get(cursor);
      if (!link) break;
      mid.unshift(link.hatch.position);
      cursor = link.prevMod;
    }
    routePoints.push(...mid, foundExitHatch.position);
  }

  return {
    blockedModuleId: blockedMod.id,
    blockedModuleName: blockedMod.name,
    blockedHatchIds,
    spawnPos: [...spawnMod.position],
    spawnModuleId: spawnMod.id,
    targetExitHatchId: foundExitHatch?.id || null,
    targetExitLabel: foundExitHatch?.label || 'No active unblocked exit',
    routePoints,
    reachable: Boolean(foundExitHatch),
  };
}

/* -------------------------------------------------------------------------- */
/* 4. MISSION STRESS TEST                                                     */
/* -------------------------------------------------------------------------- */

export interface MissionStressResult {
  crewSize: number;
  durationDays: number;
  baselineScore: number;
  stressedScore: number;
  scoreDelta: number;
  volumePerCrew: number;
  targetVolumePerCrew: number;
  criticalCount: number;
  warningCount: number;
  newlyFailingRules: ValidationIssue[];
  failingIssues: ValidationIssue[];
}

export function runMissionStressTest(
  layout: HabitatLayout,
  testCrewSize: number,
  testDurationDays: number
): MissionStressResult {
  const baseline = validateHabitatLayout(layout);
  const stressedLayout: HabitatLayout = {
    ...layout,
    mission: {
      ...layout.mission,
      crewSize: Math.max(1, Math.round(testCrewSize)),
      missionDays: Math.max(1, Math.round(testDurationDays)),
    },
  };
  const stressed = validateHabitatLayout(stressedLayout);

  const baselineFailedRules = new Set(
    baseline.issues.filter((i) => i.severity !== 'pass').map((i) => i.ruleName)
  );
  const failingIssues = stressed.issues.filter((i) => i.severity !== 'pass');
  const newlyFailingRules = failingIssues.filter((i) => !baselineFailedRules.has(i.ruleName));

  return {
    crewSize: stressedLayout.mission.crewSize,
    durationDays: stressedLayout.mission.missionDays,
    baselineScore: baseline.totalScore,
    stressedScore: stressed.totalScore,
    scoreDelta: stressed.totalScore - baseline.totalScore,
    volumePerCrew: stressed.volumeStats.volumePerCrew,
    targetVolumePerCrew: stressed.volumeStats.targetVolumePerCrew,
    criticalCount: stressed.criticalCount,
    warningCount: stressed.warningCount,
    newlyFailingRules,
    failingIssues,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. BODY CLEARANCE CHECK                                                    */
/* -------------------------------------------------------------------------- */

export interface BodyEnvelopeConfig {
  label: string;
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface ClearancePinchPoint {
  id: string;
  locationLabel: string;
  position: Vec3;
  measuredWidthM: number;
  requiredWidthM: number;
  deficitM: number;
}

export interface BodyClearanceResult {
  envelope: BodyEnvelopeConfig;
  requiredPassageM: number;
  minMeasuredPassageM: number;
  routesSwept: number;
  pinchCount: number;
  pinchPoints: ClearancePinchPoint[];
  sweptRouteSegments: Vec3[][];
}

function measureCorridorClearWidthAtPoint(
  pos: Vec3,
  mod: HabitatModule,
  zonesInMod: HabitatZone[]
): number {
  const local = worldToModuleLocal(pos, mod);
  const wall = HABITAT_RULES.hullWallThicknessM;
  const maxSpan =
    mod.shape === 'node'
      ? Math.max(0.8, mod.length - wall * 2)
      : Math.max(0.8, 2 * Math.sqrt(Math.max(0.09, (mod.radius - wall) ** 2 - local[1] ** 2)));

  let posSideZ = maxSpan / 2;
  let negSideZ = -maxSpan / 2;

  for (const z of zonesInMod) {
    const zLocal = worldToModuleLocal(z.position, mod);
    const hx = z.dimensions[0] / 2;
    const hz = z.dimensions[2] / 2;
    // Check longitudinal overlap along module X
    if (Math.abs(local[0] - zLocal[0]) <= hx + 0.12) {
      if (zLocal[2] >= 0) {
        posSideZ = Math.min(posSideZ, zLocal[2] - hz);
      } else {
        negSideZ = Math.max(negSideZ, zLocal[2] + hz);
      }
    }
  }

  return Number(Math.max(0, posSideZ - negSideZ).toFixed(3));
}

export function runBodyClearanceCheck(
  layout: HabitatLayout,
  envelope: BodyEnvelopeConfig
): BodyClearanceResult {
  const requiredPassageM = Number(Math.max(envelope.widthM, envelope.depthM).toFixed(2));
  const hatchApertureM = 0.96; // 0.48 m radius circular hatch bulkhead opening
  const pinchPoints: ClearancePinchPoint[] = [];
  const sweptRouteSegments: Vec3[][] = [];
  let minMeasured = Infinity;

  // 1. Sweep all unblocked hatches
  for (const h of layout.hatches) {
    if (h.blocked) continue;
    minMeasured = Math.min(minMeasured, hatchApertureM);
    if (hatchApertureM < requiredPassageM) {
      pinchPoints.push({
        id: `pinch-hatch-${h.id}`,
        locationLabel: `Hatch ${h.label} (${hatchApertureM.toFixed(2)} m bore)`,
        position: [...h.position],
        measuredWidthM: hatchApertureM,
        requiredWidthM: requiredPassageM,
        deficitM: Number((requiredPassageM - hatchApertureM).toFixed(2)),
      });
    }
  }

  // 2. Sweep every zone egress route through its parent & transit modules
  const exitPaths = computeExitPathsBFS(layout.modules, layout.zones, layout.hatches);
  for (const ep of exitPaths) {
    if (ep.pathPoints.length < 2) continue;
    sweptRouteSegments.push(ep.pathPoints);

    for (let i = 0; i < ep.pathPoints.length - 1; i++) {
      const a = ep.pathPoints[i];
      const b = ep.pathPoints[i + 1];
      const segLen = distance3D(a, b);
      const steps = Math.max(2, Math.ceil(segLen / 0.45));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const p: Vec3 = [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
          a[2] + (b[2] - a[2]) * t,
        ];

        // Find containing module
        const mod = layout.modules.find((m) => {
          const loc = worldToModuleLocal(p, m);
          return Math.abs(loc[0]) <= m.length / 2 + 0.1 && Math.hypot(loc[1], loc[2]) <= m.radius;
        });
        if (!mod) continue;

        const zonesInMod = layout.zones.filter((z) => z.moduleId === mod.id);
        const clearW = measureCorridorClearWidthAtPoint(p, mod, zonesInMod);
        minMeasured = Math.min(minMeasured, clearW);

        // Check vertical envelope clearance against module interior height
        const vertClear = Number(((mod.radius - HABITAT_RULES.hullWallThicknessM) * 1.52).toFixed(2));
        const effectiveMin = Math.min(clearW, vertClear);
        minMeasured = Math.min(minMeasured, effectiveMin);

        if (clearW < requiredPassageM) {
          const nearExisting = pinchPoints.some((pt) => distance3D(pt.position, p) < 0.85);
          if (!nearExisting) {
            const zName = layout.zones.find((z) => z.id === ep.zoneId)?.name || ep.zoneId;
            pinchPoints.push({
              id: `pinch-${mod.id}-${pinchPoints.length + 1}`,
              locationLabel: `${mod.name} corridor (${zName} route)`,
              position: p,
              measuredWidthM: clearW,
              requiredWidthM: requiredPassageM,
              deficitM: Number((requiredPassageM - clearW).toFixed(2)),
            });
          }
        }
        if (vertClear < envelope.heightM) {
          const nearExisting = pinchPoints.some(
            (pt) => distance3D(pt.position, p) < 1.2 && pt.locationLabel.includes('headroom')
          );
          if (!nearExisting) {
            pinchPoints.push({
              id: `pinch-head-${mod.id}-${pinchPoints.length + 1}`,
              locationLabel: `${mod.name} headroom (${vertClear.toFixed(2)} m)`,
              position: p,
              measuredWidthM: vertClear,
              requiredWidthM: envelope.heightM,
              deficitM: Number((envelope.heightM - vertClear).toFixed(2)),
            });
          }
        }
      }
    }
  }

  return {
    envelope,
    requiredPassageM,
    minMeasuredPassageM: minMeasured === Infinity ? 0 : Number(minMeasured.toFixed(2)),
    routesSwept: sweptRouteSegments.length,
    pinchCount: pinchPoints.length,
    pinchPoints,
    sweptRouteSegments,
  };
}

export { ZONE_META };
