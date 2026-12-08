import * as THREE from 'three';
import { ZONE_META } from '../../engine/rulesEngine';
import type { HabitatModule, ZoneType } from '../../types/habitat';

export interface InteriorKitAssets {
  panelColorTex: THREE.CanvasTexture;
  panelBumpTex: THREE.CanvasTexture;
  fabricTex: THREE.CanvasTexture;
  aoFloorTex: THREE.CanvasTexture;
  wallPanelMat: THREE.MeshStandardMaterial;
  rackFrameMat: THREE.MeshStandardMaterial;
  deckCompositeMat: THREE.MeshStandardMaterial;
  darkPolymerMat: THREE.MeshStandardMaterial;
  lightPolymerMat: THREE.MeshStandardMaterial;
  brushedMetalMat: THREE.MeshStandardMaterial;
  handrailMat: THREE.MeshStandardMaterial;
  cableMat: THREE.MeshStandardMaterial;
  fabricMat: THREE.MeshPhysicalMaterial;
  stripLightMat: THREE.MeshStandardMaterial;
  screenEmissiveMat: THREE.MeshStandardMaterial;
  aoFloorMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function makePanelTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Neutral warm off-white bulkhead base
  ctx.fillStyle = '#ECEAE4';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle acoustic micro-speckle
  for (let i = 0; i < 1600; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(236,234,228,0.22)' : 'rgba(124,122,116,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Modular rack bay panel seams & corner fastener sockets
  ctx.strokeStyle = '#B8B4AA';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 512; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#7C7A74';
  for (let x = 12; x < 512; x += 128) {
    for (let y = 12; y < 512; y += 128) {
      ctx.fillRect(x, y, 4, 4);
      ctx.fillRect(x + 100, y, 4, 4);
    }
  }

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  // Matching bump map for panel grooves
  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bctx = b.getContext('2d')!;
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, 512, 512);
  bctx.strokeStyle = '#404040';
  bctx.lineWidth = 4;
  for (let x = 0; x <= 512; x += 128) {
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x, 512);
    bctx.stroke();
  }
  for (let y = 0; y <= 512; y += 128) {
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(512, y);
    bctx.stroke();
  }

  const bump = new THREE.CanvasTexture(b);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function makeFabricTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#D8D3C4';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle Nomex/ballistic weave diamond quilt
  ctx.strokeStyle = 'rgba(124, 122, 116, 0.25)';
  ctx.lineWidth = 1.5;
  for (let d = -256; d < 512; d += 24) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + 256, 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(d, 256);
    ctx.lineTo(d + 256, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeSoftAoFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(10, 10, 9, 0.16)';
  ctx.fillRect(8, 8, 112, 112);
  ctx.fillStyle = 'rgba(10, 10, 9, 0.24)';
  ctx.fillRect(22, 22, 84, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createInteriorKitAssets(maxAnisotropy: number): InteriorKitAssets {
  const { color: panelColorTex, bump: panelBumpTex } = makePanelTextures(maxAnisotropy);
  const fabricTex = makeFabricTexture(maxAnisotropy);
  const aoFloorTex = makeSoftAoFloorTexture();

  const wallPanelMat = new THREE.MeshStandardMaterial({
    map: panelColorTex,
    bumpMap: panelBumpTex,
    bumpScale: 0.015,
    color: 0xeceae4,
    roughness: 0.65,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const rackFrameMat = new THREE.MeshStandardMaterial({
    color: 0x98958c,
    metalness: 0.62,
    roughness: 0.38,
  });

  const deckCompositeMat = new THREE.MeshStandardMaterial({
    map: panelColorTex,
    bumpMap: panelBumpTex,
    bumpScale: 0.01,
    color: 0x2e2e2b,
    metalness: 0.22,
    roughness: 0.74,
  });

  const darkPolymerMat = new THREE.MeshStandardMaterial({
    color: 0x242422,
    metalness: 0.16,
    roughness: 0.7,
  });

  const lightPolymerMat = new THREE.MeshStandardMaterial({
    color: 0xd8d3c4,
    metalness: 0.06,
    roughness: 0.52,
  });

  const brushedMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8e8b82,
    metalness: 0.82,
    roughness: 0.3,
  });

  const handrailMat = new THREE.MeshStandardMaterial({
    color: 0xc8c4ba,
    metalness: 0.74,
    roughness: 0.32,
  });

  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1c1c1a,
    metalness: 0.14,
    roughness: 0.82,
  });

  const fabricMat = new THREE.MeshPhysicalMaterial({
    map: fabricTex,
    color: 0xd8d3c4,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xeceae4),
  });

  const stripLightMat = new THREE.MeshStandardMaterial({
    color: 0xeceae4,
    emissive: 0xeceae4,
    emissiveIntensity: 0.32,
    roughness: 0.25,
    metalness: 0.05,
  });

  const screenEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0x1c1c1a,
    emissive: 0x8a9a6b,
    emissiveIntensity: 0.28,
    roughness: 0.28,
    metalness: 0.1,
  });

  const aoFloorMat = new THREE.MeshBasicMaterial({
    map: aoFloorTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const sharedMats: THREE.Material[] = [
    wallPanelMat,
    rackFrameMat,
    deckCompositeMat,
    darkPolymerMat,
    lightPolymerMat,
    brushedMetalMat,
    handrailMat,
    cableMat,
    fabricMat,
    stripLightMat,
    screenEmissiveMat,
    aoFloorMat,
  ];
  for (const m of sharedMats) {
    m.userData.sharedKit = true;
  }

  return {
    panelColorTex,
    panelBumpTex,
    fabricTex,
    aoFloorTex,
    wallPanelMat,
    rackFrameMat,
    deckCompositeMat,
    darkPolymerMat,
    lightPolymerMat,
    brushedMetalMat,
    handrailMat,
    cableMat,
    fabricMat,
    stripLightMat,
    screenEmissiveMat,
    aoFloorMat,
    dispose: () => {
      panelColorTex.dispose();
      panelBumpTex.dispose();
      fabricTex.dispose();
      aoFloorTex.dispose();
      wallPanelMat.dispose();
      rackFrameMat.dispose();
      deckCompositeMat.dispose();
      darkPolymerMat.dispose();
      lightPolymerMat.dispose();
      brushedMetalMat.dispose();
      handrailMat.dispose();
      cableMat.dispose();
      fabricMat.dispose();
      stripLightMat.dispose();
      screenEmissiveMat.dispose();
      aoFloorMat.dispose();
    },
  };
}

/**
 * Adds instanced overhead strip lights, wall handrails + stanchions, and utility cable runs
 * inside cylindrical or node habitat modules. Uses InstancedMesh for repeated fittings.
 */
export function buildModuleInteriorFittings(
  mod: HabitatModule,
  assets: InteriorKitAssets,
  interiorFullEnclosure: boolean
): THREE.Group {
  const grp = new THREE.Group();
  const r = mod.radius;
  const len = mod.length;
  const dummy = new THREE.Object3D();

  if (mod.shape === 'node') {
    const innerHalf = len * 0.44;
    // Interior wall cladding plates along non-corridor corners & overhead ceiling spine
    const ceilingPlate = new THREE.Mesh(
      new THREE.BoxGeometry(len * 0.88, 0.05, len * 0.88),
      assets.wallPanelMat
    );
    ceilingPlate.position.y = r * 0.82;
    ceilingPlate.visible = interiorFullEnclosure;
    grp.add(ceilingPlate);

    // 4 instanced overhead strip lights in hub node
    const lightGeo = new THREE.BoxGeometry(len * 0.58, 0.03, 0.08);
    const lights = new THREE.InstancedMesh(lightGeo, assets.stripLightMat, 4);
    [-0.95, 0.95].forEach((off, i) => {
      dummy.position.set(0, r * 0.76, off);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      lights.setMatrixAt(i, dummy.matrix);

      dummy.position.set(off, r * 0.76, 0);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      lights.setMatrixAt(i + 2, dummy.matrix);
    });
    lights.instanceMatrix.needsUpdate = true;
    lights.computeBoundingSphere();
    grp.add(lights);

    // 4 corner handrails
    const railGeo = new THREE.CylinderGeometry(0.016, 0.016, len * 0.46, 8);
    const rails = new THREE.InstancedMesh(railGeo, assets.handrailMat, 4);
    const corners: [number, number][] = [
      [-innerHalf * 0.82, -innerHalf * 0.82],
      [innerHalf * 0.82, -innerHalf * 0.82],
      [-innerHalf * 0.82, innerHalf * 0.82],
      [innerHalf * 0.82, innerHalf * 0.82],
    ];
    corners.forEach(([cx, cz], idx) => {
      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      rails.setMatrixAt(idx, dummy.matrix);
    });
    rails.instanceMatrix.needsUpdate = true;
    rails.computeBoundingSphere();
    grp.add(rails);

    return grp;
  }

  // Cylinder-axis interior architecture
  // 1. Interior padded/ribbed bulkhead lining (full upper arch in first-person, lower/side liners in exterior cutaway)
  if (interiorFullEnclosure) {
    const innerLinerGeo = new THREE.CylinderGeometry(
      r * 0.96,
      r * 0.96,
      len - 0.12,
      32,
      1,
      true
    );
    innerLinerGeo.rotateZ(Math.PI / 2);
    const innerLiner = new THREE.Mesh(innerLinerGeo, assets.wallPanelMat);
    grp.add(innerLiner);
  } else {
    // Side acoustic wall panel bands (leaving top open for CAD inspection)
    [-1, 1].forEach((side) => {
      const arcStart = side > 0 ? Math.PI * 0.28 : Math.PI * 1.24;
      const bandGeo = new THREE.CylinderGeometry(
        r * 0.955,
        r * 0.955,
        len - 0.18,
        16,
        1,
        true,
        arcStart,
        Math.PI * 0.48
      );
      bandGeo.rotateZ(Math.PI / 2);
      const band = new THREE.Mesh(bandGeo, assets.wallPanelMat);
      grp.add(band);
    });
  }

  // 2. Instanced LED strip lights along upper spine (both sides of ceiling aisle)
  const bayCount = Math.max(2, Math.round(len / 1.55));
  const baySpan = (len - 0.5) / bayCount;
  const stripGeo = new THREE.BoxGeometry(baySpan * 0.72, 0.028, 0.075);
  const stripInst = new THREE.InstancedMesh(stripGeo, assets.stripLightMat, bayCount * 2);
  let stripIdx = 0;
  for (let b = 0; b < bayCount; b++) {
    const bx = -(len - 0.5) / 2 + baySpan * (b + 0.5);
    for (const sz of [-0.42, 0.42]) {
      dummy.position.set(bx, r * 0.78, sz);
      dummy.rotation.set(sz > 0 ? 0.28 : -0.28, 0, 0);
      dummy.updateMatrix();
      stripInst.setMatrixAt(stripIdx++, dummy.matrix);
    }
  }
  stripInst.instanceMatrix.needsUpdate = true;
  stripInst.computeBoundingSphere();
  grp.add(stripInst);

  // 3. Longitudinal crew translation handrails (left & right corridor walls) + instanced stanchions
  const railLen = len - 0.35;
  [-1, 1].forEach((side) => {
    const railGeo = new THREE.CylinderGeometry(0.017, 0.017, railLen, 8);
    railGeo.rotateZ(Math.PI / 2);
    const rail = new THREE.Mesh(railGeo, assets.handrailMat);
    rail.position.set(0, 0.18, side * (r * 0.56));
    grp.add(rail);

    // Overhead power/data cable run conduit along upper shoulder
    const cableGeo = new THREE.CylinderGeometry(0.022, 0.022, railLen, 8);
    cableGeo.rotateZ(Math.PI / 2);
    const cable = new THREE.Mesh(cableGeo, assets.cableMat);
    cable.position.set(0, r * 0.66, side * (r * 0.54));
    grp.add(cable);
  });

  // Instanced handrail stanchions + cable clamps
  const clampCount = bayCount * 2 * 2;
  const clampGeo = new THREE.BoxGeometry(0.035, 0.035, 0.09);
  const clamps = new THREE.InstancedMesh(clampGeo, assets.rackFrameMat, clampCount);
  let cIdx = 0;
  for (let b = 0; b < bayCount; b++) {
    const bx = -(len - 0.5) / 2 + baySpan * (b + 0.5);
    for (const side of [-1, 1]) {
      dummy.position.set(bx, 0.18, side * (r * 0.59));
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      clamps.setMatrixAt(cIdx++, dummy.matrix);

      dummy.position.set(bx, r * 0.67, side * (r * 0.57));
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      clamps.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  clamps.instanceMatrix.needsUpdate = true;
  clamps.computeBoundingSphere();
  grp.add(clamps);

  // 4. Soft grounded ambient occlusion strip down corridor deck
  const aoStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(len - 0.25, r * 1.15),
    assets.aoFloorMat
  );
  aoStrip.rotation.x = -Math.PI / 2;
  aoStrip.position.y = -r * 0.52 + 0.033;
  grp.add(aoStrip);

  return grp;
}

/**
 * High-detail interior zone equipment kit: neutral white/grey racks, quilted pods,
 * handrails, dual screens, CTB lockers — zone color restricted strictly to thin trim accent.
 */
export function buildDetailedZoneEquipment(
  type: ZoneType,
  dims: [number, number, number],
  assets: InteriorKitAssets
): THREE.Group {
  const equip = new THREE.Group();
  const [lx, ly, lz] = dims;

  const accentColor = new THREE.Color(ZONE_META[type].color);
  const accentTrimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.22,
    roughness: 0.4,
    metalness: 0.2,
  });

  // Neutral outer ISPR rack structural corner posts & top trim header
  const headerBar = new THREE.Mesh(
    new THREE.BoxGeometry(lx * 0.94, 0.035, lz * 0.94),
    assets.rackFrameMat
  );
  headerBar.position.set(0, ly * 0.46, 0);
  equip.add(headerBar);

  // Thin zone-color identification stripe along header edge
  const accentStrip = new THREE.Mesh(
    new THREE.BoxGeometry(lx * 0.92, 0.024, lz * 0.96),
    accentTrimMat
  );
  accentStrip.position.set(0, ly * 0.43, 0);
  equip.add(accentStrip);

  // Grounding soft AO footprint beneath rack
  const aoPad = new THREE.Mesh(new THREE.PlaneGeometry(lx * 0.95, lz * 0.95), assets.aoFloorMat);
  aoPad.rotation.x = -Math.PI / 2;
  aoPad.position.set(0, -ly * 0.48, 0);
  equip.add(aoPad);

  if (type === 'sleep') {
    // Crew Quarters Sleep Pod: quilted Nomex enclosure walls, bunk/restraint bag, personal console
    const podBack = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.9, ly * 0.82, 0.06),
      assets.wallPanelMat
    );
    podBack.position.set(0, 0, -lz * 0.42);
    equip.add(podBack);

    [-ly * 0.22, ly * 0.16].forEach((by) => {
      const bunkBase = new THREE.Mesh(
        new THREE.BoxGeometry(lx * 0.82, 0.09, lz * 0.72),
        assets.rackFrameMat
      );
      bunkBase.position.set(0, by - 0.03, 0);
      equip.add(bunkBase);

      const sleepBag = new THREE.Mesh(
        new THREE.BoxGeometry(lx * 0.74, 0.11, lz * 0.6),
        assets.fabricMat
      );
      sleepBag.position.set(0.04, by + 0.05, 0);
      equip.add(sleepBag);

      // Small personal reading LED strip
      const readLight = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.02, 0.03),
        assets.stripLightMat
      );
      readLight.position.set(-lx * 0.26, by + 0.18, -lz * 0.34);
      equip.add(readLight);
    });
  } else if (type === 'hygiene') {
    // Crew Hygiene / WHC Enclosed Partition + Basin Vanity
    const stallShell = new THREE.Mesh(
      new THREE.CylinderGeometry(
        Math.min(lx, lz) * 0.33,
        Math.min(lx, lz) * 0.33,
        ly * 0.8,
        20
      ),
      assets.lightPolymerMat
    );
    stallShell.position.set(-lx * 0.14, -ly * 0.03, 0);
    equip.add(stallShell);

    const doorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, ly * 0.76, lz * 0.44),
      assets.rackFrameMat
    );
    doorFrame.position.set(lx * 0.08, -ly * 0.03, lz * 0.18);
    equip.add(doorFrame);

    const vanity = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.28, ly * 0.48, lz * 0.62),
      assets.wallPanelMat
    );
    vanity.position.set(lx * 0.28, -ly * 0.18, 0);
    equip.add(vanity);

    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, ly * 0.26, lz * 0.44),
      assets.brushedMetalMat
    );
    mirror.position.set(lx * 0.39, ly * 0.14, 0);
    equip.add(mirror);
  } else if (type === 'food') {
    // Galley Rack (rehydration dispensers & warmer bays) + Foldable Wardroom Table
    const galleyCab = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.3, ly * 0.8, lz * 0.76),
      assets.wallPanelMat
    );
    galleyCab.position.set(lx * 0.28, -ly * 0.03, 0);
    equip.add(galleyCab);

    const ovenWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, ly * 0.22, lz * 0.46),
      assets.darkPolymerMat
    );
    ovenWindow.position.set(lx * 0.12, ly * 0.08, 0);
    equip.add(ovenWindow);

    const wardTable = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.5, 0.06, lz * 0.62),
      assets.lightPolymerMat
    );
    wardTable.position.set(-lx * 0.16, -ly * 0.06, 0);
    equip.add(wardTable);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.12, ly * 0.4, 12),
      assets.brushedMetalMat
    );
    pedestal.position.set(-lx * 0.16, -ly * 0.27, 0);
    equip.add(pedestal);
  } else if (type === 'exercise') {
    // T2 Vibration-Isolated Treadmill + ARED Resistance Rack
    const isoDeck = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.72, 0.14, lz * 0.64),
      assets.darkPolymerMat
    );
    isoDeck.position.set(-lx * 0.04, -ly * 0.34, 0);
    equip.add(isoDeck);

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.58, 0.03, lz * 0.46),
      assets.cableMat
    );
    belt.position.set(-lx * 0.04, -ly * 0.26, 0);
    equip.add(belt);

    // ARED twin vacuum canisters & upright frame
    [-lz * 0.22, lz * 0.22].forEach((cz) => {
      const piston = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, ly * 0.66, 12),
        assets.brushedMetalMat
      );
      piston.position.set(lx * 0.28, -ly * 0.06, cz);
      equip.add(piston);
    });

    const crossBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, lz * 0.68, 10),
      assets.handrailMat
    );
    crossBar.rotation.x = Math.PI / 2;
    crossBar.position.set(lx * 0.22, ly * 0.1, 0);
    equip.add(crossBar);
  } else if (type === 'work') {
    // ISPR Science / Command Rack + Dual Telemetry Monitors + Keyboard Tray
    const rackBody = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.82, ly * 0.74, lz * 0.32),
      assets.wallPanelMat
    );
    rackBody.position.set(0, -ly * 0.05, -lz * 0.24);
    equip.add(rackBody);

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.8, 0.06, lz * 0.42),
      assets.darkPolymerMat
    );
    bench.position.set(0, -ly * 0.14, lz * 0.1);
    equip.add(bench);

    [-lx * 0.2, lx * 0.2].forEach((mx) => {
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.24, 0.035),
        assets.darkPolymerMat
      );
      bezel.position.set(mx, ly * 0.12, -lz * 0.05);
      equip.add(bezel);

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.2),
        assets.screenEmissiveMat
      );
      screen.position.set(mx, ly * 0.12, -lz * 0.031);
      equip.add(screen);
    });
  } else if (type === 'medical') {
    // Crew Medical Restraint Litter + Diagnostic Bio-Scanner Arch + Supply Drawers
    const baseRack = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.78, ly * 0.28, lz * 0.56),
      assets.wallPanelMat
    );
    baseRack.position.set(0, -ly * 0.28, 0);
    equip.add(baseRack);

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.76, 0.1, lz * 0.52),
      assets.fabricMat
    );
    mattress.position.set(0, -ly * 0.1, 0);
    equip.add(mattress);

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(lz * 0.34, 0.045, 10, 20, Math.PI),
      assets.rackFrameMat
    );
    arch.rotation.y = Math.PI / 2;
    arch.position.set(-lx * 0.12, -ly * 0.02, 0);
    equip.add(arch);

    const bioScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.24, 0.32),
      assets.screenEmissiveMat
    );
    bioScreen.position.set(lx * 0.3, ly * 0.12, -lz * 0.18);
    equip.add(bioScreen);
  } else {
    // Storage: ISPR Frame + Stacked Cargo Transfer Bags (CTBs)
    const shelfCount = 3;
    const bagCount = shelfCount * 2;
    const bagGeo = new THREE.BoxGeometry(lx * 0.34, ly * 0.21, lz * 0.62);
    const bags = new THREE.InstancedMesh(bagGeo, assets.fabricMat, bagCount);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = -1; r <= 1; r++) {
      const shelfPlate = new THREE.Mesh(
        new THREE.BoxGeometry(lx * 0.82, 0.035, lz * 0.68),
        assets.rackFrameMat
      );
      shelfPlate.position.set(0, r * (ly * 0.26) - ly * 0.12, 0);
      equip.add(shelfPlate);

      for (const sx of [-lx * 0.2, lx * 0.2]) {
        dummy.position.set(sx, r * (ly * 0.26), 0);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bags.setMatrixAt(idx++, dummy.matrix);
      }
    }
    bags.instanceMatrix.needsUpdate = true;
    bags.computeBoundingSphere();
    equip.add(bags);
  }

  return equip;
}
