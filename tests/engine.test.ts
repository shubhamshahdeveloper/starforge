import assert from 'node:assert/strict';
import {
  checkGhostPlacementValidity,
  computePlayerTelemetry,
  isPositionInsideHabitat,
  resolveFirstPersonMove,
} from '../src/engine/firstPersonPhysics';
import { DEFAULT_SAMPLE_MISSION, generateThreeLayouts } from '../src/engine/generator';
import {
  checkZoneWithinModuleCylinder,
  computeExitPathsBFS,
  zonesOverlap,
} from '../src/engine/geometry';
import { optimizeHabitatLayout } from '../src/engine/optimizer';
import { validateHabitatLayout } from '../src/engine/rulesEngine';
import {
  compareCrewDayLayouts,
  prepareEmergencyDrill,
  runBodyClearanceCheck,
  runCrewDaySimulation,
  runHatchFailureTest,
  runMissionStressTest,
} from '../src/engine/simulations';

function runTests() {
  console.log('Running HabiForge Engine Tests...');

  // 1. Generator creates 3 deterministic, valid layouts
  const variants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION);
  assert.equal(variants.length, 3, 'Should generate 3 layout variants');

  for (const layout of variants) {
    const res = validateHabitatLayout(layout);
    assert.equal(res.criticalCount, 0, `${layout.strategy} should have 0 critical issues`);
    assert.ok(res.totalScore >= 70, `${layout.strategy} should score >= 70 (got ${res.totalScore})`);
    assert.ok(
      res.exitPaths.every((ep) => ep.reachable),
      `${layout.strategy} should have 100% BFS exit reachability`
    );
  }
  console.log('✓ Generator & baseline validation passed for all 3 strategies');

  // 2. Cylinder geometry bounds & overlap checks
  const testLayout = JSON.parse(JSON.stringify(variants[1])); // crew_comfort
  const habMod = testLayout.modules.find((m: any) => m.id === 'mod-hab')!;
  const sleepZone = testLayout.zones.find((z: any) => z.type === 'sleep')!;
  const insideCheck = checkZoneWithinModuleCylinder(sleepZone, habMod);
  assert.equal(insideCheck.inside, true, 'Generated sleep zone must fit inside cylinder');

  // Move sleep outside cylinder wall -> must fail cylinder check & cap score at <= 50
  const oobLayout = JSON.parse(JSON.stringify(testLayout));
  oobLayout.zones.find((z: any) => z.type === 'sleep')!.position[2] = 4.5;
  const oobVal = validateHabitatLayout(oobLayout);
  assert.equal(oobVal.cappedByCriticalSafety, true, 'Out-of-bounds must cap score at 50');
  assert.ok(oobVal.totalScore <= 50, 'Total score must be <= 50 on safety failure');
  console.log('✓ Cylinder containment & 50-point critical safety cap passed');

  // 3. Overlap detection
  const overlapLayout = JSON.parse(JSON.stringify(testLayout));
  const z0 = overlapLayout.zones[0];
  const z1 = overlapLayout.zones[1];
  assert.equal(zonesOverlap(z0, z1).overlapping, false, 'Baseline zones must not overlap');
  z1.moduleId = z0.moduleId;
  z1.position = [...z0.position];
  assert.equal(zonesOverlap(z0, z1).overlapping, true, 'Co-located zones must overlap');
  console.log('✓ 3D overlap detection passed');

  // 4. BFS exit blockage check
  const blockedLayout = JSON.parse(JSON.stringify(testLayout));
  for (const h of blockedLayout.hatches) {
    if (h.isExit) h.blocked = true;
  }
  const blockedBfs = computeExitPathsBFS(
    blockedLayout.modules,
    blockedLayout.zones,
    blockedLayout.hatches
  );
  assert.ok(
    blockedBfs.every((p) => !p.reachable),
    'Blocking all exits must mark zones unreachable in BFS'
  );
  console.log('✓ BFS exit pathfinding & blockage detection passed');

  // 5. Demo conflict scenario: move Exercise beside Sleep -> validate -> optimize
  const conflictLayout = JSON.parse(JSON.stringify(variants[1]));
  const sleep = conflictLayout.zones.find((z: any) => z.type === 'sleep')!;
  const exercise = conflictLayout.zones.find((z: any) => z.type === 'exercise')!;
  // Place Exercise in the same forward habitation module next to Sleep
  exercise.moduleId = sleep.moduleId;
  exercise.position = [sleep.position[0] + 2.1, sleep.position[1], sleep.position[2]];
  exercise.rotation = [...sleep.rotation];

  const conflictVal = validateHabitatLayout(conflictLayout);
  assert.ok(
    conflictVal.issues.some(
      (i) => i.severity === 'critical' && i.ruleName.includes('Sleep–Exercise')
    ),
    'Placing Exercise next to Sleep must trigger Sleep–Exercise Acoustic violation'
  );

  const opts = optimizeHabitatLayout(conflictLayout);
  assert.ok(opts.length >= 1, 'Optimizer must propose at least 1 valid improvement');
  assert.ok(opts[0].scoreGain > 0, 'Top optimizer candidate must yield positive score gain');
  assert.equal(
    opts[0].validation.criticalCount,
    0,
    'Top optimizer candidate should resolve critical conflict'
  );
  // 6. Stage 0 Correctness Tests:
  //    a) Single-cylinder and multi-module configs (various lengths, radii, crew sizes, module counts)
  //       must generate ZERO overlaps and keep EVERY zone inside its parent module.
  const missionMatrix = [
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-single',
      habitatShape: 'single_cylinder' as const,
      moduleCount: 1,
      moduleLength: 10.0,
      moduleRadius: 2.3,
      crewSize: 4,
    },
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-compact',
      habitatShape: 'modular_station' as const,
      moduleCount: 2,
      moduleLength: 5.5,
      moduleRadius: 1.95,
      crewSize: 2,
    },
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-large',
      habitatShape: 'modular_station' as const,
      moduleCount: 6,
      moduleLength: 9.0,
      moduleRadius: 2.5,
      crewSize: 8,
    },
  ];

  for (const cfg of missionMatrix) {
    const generated = generateThreeLayouts(cfg);
    for (const layout of generated) {
      const modMap = new Map(layout.modules.map((m) => [m.id, m]));
      for (let i = 0; i < layout.zones.length; i++) {
        const za = layout.zones[i];
        const mod = modMap.get(za.moduleId);
        assert.ok(mod, `${cfg.id}/${layout.strategy}: zone ${za.id} must have valid parent module`);
        const bounds = checkZoneWithinModuleCylinder(za, mod!);
        assert.equal(
          bounds.inside,
          true,
          `${cfg.id}/${layout.strategy}: zone ${za.id} must be inside ${mod!.id}`
        );
        for (let j = i + 1; j < layout.zones.length; j++) {
          const zb = layout.zones[j];
          assert.equal(
            zonesOverlap(za, zb).overlapping,
            false,
            `${cfg.id}/${layout.strategy}: ${za.id} and ${zb.id} must not overlap`
          );
        }
      }
      const val = validateHabitatLayout(layout);
      const spatialIssues = val.issues.filter(
        (i) => i.ruleName === 'Zone Spatial Overlap' || i.ruleName.includes('Pressure Shell Breach')
      );
      assert.equal(
        spatialIssues.length,
        0,
        `${cfg.id}/${layout.strategy} must have 0 spatial/hull issues`
      );
    }
  }
  console.log('✓ Stage 0: All generated topologies/sizes have zero overlaps and 100% containment');

  //    b) Repeated validation replaces results & checks each zone pair strictly once
  const pairTestLayout = JSON.parse(JSON.stringify(variants[1]));
  pairTestLayout.zones[1].moduleId = pairTestLayout.zones[0].moduleId;
  pairTestLayout.zones[1].position = [...pairTestLayout.zones[0].position];
  const run1 = validateHabitatLayout(pairTestLayout);
  const run2 = validateHabitatLayout(pairTestLayout);
  assert.equal(run1.issues.length, run2.issues.length, 'Validation must replace results on each run');
  const overlapIssues = run2.issues.filter((i) => i.ruleName === 'Zone Spatial Overlap');
  assert.equal(overlapIssues.length, 1, 'Each overlapping zone pair must be reported strictly once');
  console.log('✓ Stage 0: Single-pair check & fresh result replacement passed');

  // 7. Stage 1 First-Person Physics, Collision, Hatch Traversal & Ghost Placement Tests
  const fpLayout = JSON.parse(JSON.stringify(variants[1])) as (typeof variants)[number];
  const nodeMod = fpLayout.modules.find((m) => m.shape === 'node') || fpLayout.modules[0];
  const spawn: [number, number, number] = [
    nodeMod.position[0],
    nodeMod.position[1],
    nodeMod.position[2],
  ];
  assert.equal(isPositionInsideHabitat(spawn, fpLayout), true, 'Node center must be inside habitat');

  // Trying to clip straight up through the pressure ceiling must stop inside hull
  const roofAttempt: [number, number, number] = [spawn[0], spawn[1] + 5.0, spawn[2]];
  const resolvedRoof = resolveFirstPersonMove(spawn, roofAttempt, fpLayout);
  assert.equal(
    isPositionInsideHabitat(resolvedRoof, fpLayout),
    true,
    'Resolved roof collision must remain inside pressure hull'
  );
  assert.ok(resolvedRoof[1] < spawn[1] + nodeMod.radius, 'Roof collision must stop ceiling clip');

  // Lateral wall clip inside cylindrical habitation module must stop within cylinder radius
  const cylMod = fpLayout.modules.find((m) => m.shape === 'cylinder')!;
  const cylSpawn: [number, number, number] = [
    cylMod.position[0],
    cylMod.position[1],
    cylMod.position[2],
  ];
  const wallAttempt: [number, number, number] = [cylSpawn[0], cylSpawn[1], cylSpawn[2] + 6.0];
  const resolvedWall = resolveFirstPersonMove(cylSpawn, wallAttempt, fpLayout);
  assert.equal(
    isPositionInsideHabitat(resolvedWall, fpLayout),
    true,
    'Resolved lateral collision must remain inside pressure hull'
  );
  assert.ok(resolvedWall[2] < cylSpawn[2] + cylMod.radius, 'Side wall collision must clamp Z inside hull');

  // Passing through an unblocked inter-module hatch must succeed
  const interHatch = fpLayout.hatches.find((h) => !h.blocked && h.moduleBId);
  if (interHatch) {
    assert.equal(
      isPositionInsideHabitat(interHatch.position, fpLayout),
      true,
      'Open inter-module hatch aperture must allow first-person pass-through'
    );
    // Blocking the hatch must block pass-through
    interHatch.blocked = true;
    assert.equal(
      isPositionInsideHabitat(interHatch.position, fpLayout),
      false,
      'Blocked inter-module hatch must prevent pass-through'
    );
    interHatch.blocked = false;
  }

  // Equipment OBB push-out collision: attempting to move into a zone rack center pushes player out
  const targetZone = fpLayout.zones[0];
  const beforeDist = Math.hypot(
    spawn[0] - targetZone.position[0],
    spawn[2] - targetZone.position[2]
  );
  const resolvedRack = resolveFirstPersonMove(
    spawn,
    [targetZone.position[0], targetZone.position[1], targetZone.position[2]],
    fpLayout
  );
  const insideRackAfter =
    Math.abs(resolvedRack[0] - targetZone.position[0]) < targetZone.dimensions[0] * 0.25 &&
    Math.abs(resolvedRack[2] - targetZone.position[2]) < targetZone.dimensions[2] * 0.25;
  assert.equal(insideRackAfter, false, `Player must not clip into ${targetZone.id} (from d=${beforeDist.toFixed(2)})`);

  // Telemetry & ghost placement validity checks
  const telemetry = computePlayerTelemetry(spawn, fpLayout);
  assert.ok(telemetry.moduleId, 'Telemetry must identify current module');
  assert.ok(telemetry.nearestExitDistanceM !== null, 'Telemetry must compute nearest active exit');

  const validGhost = checkGhostPlacementValidity(
    targetZone,
    targetZone.position,
    targetZone.rotation[1] || 0,
    fpLayout
  );
  assert.equal(validGhost.valid, true, 'Zone at its own valid bay must validate cleanly');

  const invalidGhost = checkGhostPlacementValidity(
    targetZone,
    [targetZone.position[0], targetZone.position[1], targetZone.position[2] + 5.0],
    0,
    fpLayout
  );
  assert.equal(invalidGhost.valid, false, 'Out-of-hull ghost preview must be flagged invalid');
  console.log('✓ Stage 1: First-person wall/equipment collision, hatch traversal & ghost placement passed');

  // 8. Stage 3 Unique Preliminary Engineering Checks
  const hatchFailure = runHatchFailureTest(variants[1]);
  assert.equal(
    hatchFailure.totalHatchesTested,
    variants[1].hatches.length,
    'Hatch failure test must evaluate every hatch individually'
  );
  assert.ok(
    hatchFailure.spofCount >= 1,
    'Modular station with single-corridor branches must detect SPOF hatches'
  );

  const crewSim = runCrewDaySimulation(variants[1]);
  assert.ok(crewSim.totalTravelDistanceM > 0, 'Crew day sim must compute real 3D travel distance');
  assert.equal(crewSim.hourlyActivities.length, 24, 'Crew day sim must cover 24 hours');
  const crewCmp = compareCrewDayLayouts(variants[0], variants[1]);
  assert.equal(
    typeof crewCmp.travelDeltaM,
    'number',
    'Crew day comparison must compute travel delta between two layouts'
  );

  const drillSetup = prepareEmergencyDrill(variants[1], variants[1].modules[0].id);
  assert.ok(drillSetup.blockedHatchIds.length >= 1, 'Emergency drill must isolate hazard module hatches');
  assert.ok(drillSetup.routePoints.length >= 2, 'Emergency drill must compute valid egress route');

  const stressMild = runMissionStressTest(variants[1], 4, 90);
  const stressExtreme = runMissionStressTest(variants[1], 14, 720);
  assert.ok(
    stressExtreme.stressedScore <= stressMild.stressedScore,
    'Higher crew/duration stress must tighten NHV and comfort rules'
  );
  assert.ok(
    stressExtreme.volumePerCrew < stressMild.volumePerCrew,
    'Volume per crew must drop proportionally under higher crew stress'
  );

  const clearanceSlim = runBodyClearanceCheck(variants[1], {
    label: 'IVA Crew',
    widthM: 0.54,
    depthM: 0.44,
    heightM: 1.72,
  });
  const clearanceWide = runBodyClearanceCheck(variants[1], {
    label: 'Wide Cargo',
    widthM: 1.25,
    depthM: 1.15,
    heightM: 2.2,
  });
  assert.ok(
    clearanceWide.pinchCount >= clearanceSlim.pinchCount && clearanceWide.pinchCount > 0,
    'Wider astronaut/cargo envelope must flag narrow hatch/corridor pinch points'
  );
  console.log('✓ Stage 3: Hatch failure SPOF, crew day sim, drill, stress test & body clearance passed');

  console.log('All tests passed!');
}

runTests();
