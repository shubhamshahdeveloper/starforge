import * as THREE from 'three';
import { EXIT_HATCH_COLOR, ZONE_META } from '../../engine/rulesEngine';
import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  ValidationResult,
} from '../../types/habitat';
import {
  buildDetailedZoneEquipment,
  buildModuleInteriorFittings,
  type InteriorKitAssets,
} from './interiorKit';

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3(x: number, y: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

export interface RealisticEarthRig {
  group: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudsMesh: THREE.Mesh;
  dispose: () => void;
}

export function createRealisticEarthGroup(
  maxAnisotropy: number,
  sunDirection: THREE.Vector3,
  radius = 18.5
): RealisticEarthRig {
  const width = 512;
  const height = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const albedoImg = albedoCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = width;
  cloudCanvas.height = height;
  const cloudCtx = cloudCanvas.getContext('2d')!;
  const cloudImg = cloudCtx.createImageData(width, height);

  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;
  const cData = cloudImg.data;

  for (let py = 0; py < height; py++) {
    const v = py / (height - 1);
    const lat = (0.5 - v) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const absLat = Math.abs(sinLat);

    for (let px = 0; px < width; px++) {
      const u = px / width;
      const lon = u * Math.PI * 2;
      const nx = cosLat * Math.cos(lon);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lon);

      // 3D tectonic elevation with domain-warped coastlines
      const warpX = fbm3(nx * 1.9 + 3.1, ny * 1.9, nz * 1.9, 2) * 0.45;
      const warpZ = fbm3(nx * 1.9, ny * 1.9 + 7.4, nz * 1.9, 2) * 0.45;
      const elevation = fbm3(
        (nx + warpX) * 2.15 + 1.4,
        ny * 2.15 + 0.8,
        (nz + warpZ) * 2.15 + 2.7,
        5
      );
      const ridge = 1.0 - Math.abs(fbm3(nx * 6.5 + 5.2, ny * 6.5, nz * 6.5, 3) * 2.0 - 1.0);
      const moisture = fbm3(nx * 3.1 + 9.2, ny * 3.1 + 1.3, nz * 3.1 + 4.8, 3);

      const idx = (py * width + px) * 4;
      const seaLevel = 0.515;

      // Polar ice cap threshold modulated by noise
      const iceThreshold = 0.86 - (elevation - 0.5) * 0.14;
      const isIce = absLat > iceThreshold;

      let r = 10;
      let g = 22;
      let b = 36;
      let bumpVal = 40;
      let roughVal = 82; // Ocean specular (0.32)

      if (isIce) {
        r = 216;
        g = 219;
        b = 218;
        bumpVal = 140;
        roughVal = 205;
      } else if (elevation < seaLevel) {
        // Bathymetry: deep abyssal navy-slate to shallow coastal shelf
        const depth = Math.max(0, (seaLevel - elevation) / 0.25);
        const shelf = Math.exp(-depth * 4.2);
        r = Math.round(10 + shelf * 18);
        g = Math.round(22 + shelf * 36);
        b = Math.round(35 + shelf * 44);
        bumpVal = 30;
        roughVal = Math.round(78 + shelf * 14);
      } else {
        // Land biomes by elevation, latitude & moisture
        const hNorm = Math.min(1, (elevation - seaLevel) / 0.28);
        const mtn = Math.pow(ridge, 2.2) * hNorm;
        const desertBelt = Math.exp(-Math.pow((absLat - 0.36) / 0.2, 2)) * (1 - moisture * 0.85);

        // Temperate / boreal forest base
        let lr = 44 + moisture * 14;
        let lg = 62 + moisture * 18;
        let lb = 42 + moisture * 8;

        // Blend desert / arid steppe
        lr = lr * (1 - desertBelt) + 128 * desertBelt;
        lg = lg * (1 - desertBelt) + 109 * desertBelt;
        lb = lb * (1 - desertBelt) + 79 * desertBelt;

        // High altitude rock & alpine snow peaks
        const alpine = Math.min(1, hNorm * 1.45 + mtn * 0.9);
        lr = lr * (1 - alpine * 0.65) + 110 * (alpine * 0.65);
        lg = lg * (1 - alpine * 0.65) + 106 * (alpine * 0.65);
        lb = lb * (1 - alpine * 0.65) + 98 * (alpine * 0.65);

        if (alpine > 0.84) {
          lr = 205;
          lg = 206;
          lb = 202;
        }

        r = Math.min(255, Math.max(0, Math.round(lr)));
        g = Math.min(255, Math.max(0, Math.round(lg)));
        b = Math.min(255, Math.max(0, Math.round(lb)));
        bumpVal = Math.min(255, Math.round(90 + hNorm * 110 + mtn * 55));
        roughVal = 224; // Matte continents (0.88)
      }

      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;

      // Swirling mid-latitude & tropical cloud systems via 3D domain warp
      const cwX = fbm3(nx * 2.8 + 11.1, ny * 2.8, nz * 2.8, 2) * 0.7;
      const cwZ = fbm3(nx * 2.8, ny * 2.8 + 6.3, nz * 2.8 + 2.2, 2) * 0.7;
      const cloudDensity = fbm3(
        (nx + cwX) * 3.6 + 2.4,
        ny * 5.2,
        (nz + cwZ) * 3.6 + 8.1,
        4
      );
      const cloudAlpha = Math.max(0, Math.min(255, Math.round(((cloudDensity - 0.51) / 0.24) * 230)));
      cData[idx] = 236;
      cData[idx + 1] = 234;
      cData[idx + 2] = 228;
      cData[idx + 3] = cloudAlpha;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  cloudCtx.putImageData(cloudImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.anisotropy = maxAnisotropy;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.colorSpace = THREE.NoColorSpace;
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.anisotropy = maxAnisotropy;

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.colorSpace = THREE.NoColorSpace;
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.anisotropy = maxAnisotropy;

  const cloudTex = new THREE.CanvasTexture(cloudCanvas);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  cloudTex.wrapS = THREE.RepeatWrapping;
  cloudTex.anisotropy = maxAnisotropy;

  const group = new THREE.Group();
  // Axial obliquity (~23.4 deg)
  group.rotation.z = 0.41;

  const surfaceGeo = new THREE.SphereGeometry(radius, 64, 48);
  const surfaceMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    bumpMap: bumpTex,
    bumpScale: 0.14,
    roughnessMap: roughTex,
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 0.16,
    fog: false,
  });
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.rotation.y = 1.9;
  group.add(surfaceMesh);

  const cloudsGeo = new THREE.SphereGeometry(radius * 1.008, 64, 48);
  const cloudsMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.44,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.14,
    depthWrite: false,
    fog: false,
  });
  const cloudsMesh = new THREE.Mesh(cloudsGeo, cloudsMat);
  cloudsMesh.rotation.y = 2.4;
  group.add(cloudsMesh);

  // Subtle front-facing surface horizon scattering (aerial perspective near the limb)
  const hazeGeo = new THREE.SphereGeometry(radius * 1.0095, 64, 48);
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = max(0.0, dot(vWorldNormal, viewDir));
        float fresnel = pow(1.0 - ndotv, 3.8);
        float sunDot = dot(vWorldNormal, normalize(uSunDir));
        float dayMask = smoothstep(-0.18, 0.45, sunDot);
        float terminator = smoothstep(-0.18, 0.08, sunDot) * (1.0 - smoothstep(0.08, 0.45, sunDot));
        vec3 rayleigh = vec3(0.42, 0.62, 0.88);
        vec3 twilight = vec3(0.82, 0.54, 0.36);
        vec3 col = mix(rayleigh, twilight, terminator * 0.42);
        float alpha = fresnel * dayMask * 0.38;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    side: THREE.FrontSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  group.add(hazeMesh);

  // Outer Rayleigh atmospheric limb (brightest at horizon, fading smoothly to zero in vacuum)
  const atmoGeo = new THREE.SphereGeometry(radius * 1.036, 64, 48);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // BackSide normal faces away from camera near the horizon; peak at surface rim and fade to 0 at outer shell
        float limb = pow(clamp(-dot(vWorldNormal, viewDir) * 3.8, 0.0, 1.0), 2.2);
        float sunDot = dot(vWorldNormal, normalize(uSunDir));
        float dayMask = smoothstep(-0.20, 0.45, sunDot);
        float terminator = smoothstep(-0.20, 0.08, sunDot) * (1.0 - smoothstep(0.08, 0.45, sunDot));
        vec3 rayleigh = vec3(0.40, 0.60, 0.86);
        vec3 twilight = vec3(0.78, 0.54, 0.38);
        vec3 col = mix(rayleigh, twilight, terminator * 0.45);
        float alpha = limb * dayMask * 0.52;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmoMesh);

  return {
    group,
    surfaceMesh,
    cloudsMesh,
    dispose: () => {
      albedoTex.dispose();
      bumpTex.dispose();
      roughTex.dispose();
      cloudTex.dispose();
      surfaceGeo.dispose();
      surfaceMat.dispose();
      cloudsGeo.dispose();
      cloudsMat.dispose();
      hazeGeo.dispose();
      hazeMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
    },
  };
}

export function createSolarPanelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1C1C1A';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#5C5A52';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createStarfield(count = 1600): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const r = 85 + Math.random() * 140;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = 0.65 + Math.random() * 0.25;
    colors[i * 3] = tint;
    colors[i * 3 + 1] = tint * 0.99;
    colors[i * 3 + 2] = tint * 0.96;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.45,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    sizeAttenuation: true,
  });

  return new THREE.Points(geo, mat);
}

/**
 * Builds composite multi-part cylindrical / node / docking / life-support module Group
 * with THREE.LOD (high detail < 18 m, simplified proxy >= 18 m) and interior fittings.
 */
export function buildModuleGroup(
  mod: HabitatModule,
  solarTexture: THREE.Texture,
  isSelected: boolean,
  kitAssets?: InteriorKitAssets,
  interiorFullEnclosure = false,
  solidHull = false
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(mod.position[0], mod.position[1], mod.position[2]);
  group.rotation.set(mod.rotation[0], mod.rotation[1], mod.rotation[2]);
  group.userData = { itemType: 'module', itemId: mod.id, basePos: [...mod.position] };

  const metalMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xc8b88a : 0x98958c,
    metalness: 0.72,
    roughness: 0.34,
  });

  const deckMat = kitAssets
    ? kitAssets.deckCompositeMat
    : new THREE.MeshStandardMaterial({
        color: 0x2e2e2b,
        metalness: 0.22,
        roughness: 0.75,
      });

  const hullCutawayMat = solidHull
    ? new THREE.MeshStandardMaterial({
        color: isSelected ? 0xd9cdb0 : 0xd8d5cc,
        metalness: 0.42,
        roughness: 0.36,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xeceae4,
        metalness: 0.08,
        roughness: 0.26,
        transparent: true,
        opacity: interiorFullEnclosure ? 0.04 : 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

  const lowerShellMat = new THREE.MeshStandardMaterial({
    color: 0x3b3a36,
    metalness: 0.45,
    roughness: 0.48,
    side: THREE.DoubleSide,
  });

  const lod = new THREE.LOD();
  const highDetail = new THREE.Group();
  const lowDetail = new THREE.Group();

  if (mod.shape === 'node') {
    const hubGeo = new THREE.BoxGeometry(mod.length, mod.radius * 1.75, mod.length);
    const hubGlass = new THREE.Mesh(hubGeo, hullCutawayMat);
    hubGlass.renderOrder = 3;
    hubGlass.layers.enable(1);
    hubGlass.userData = { itemType: 'module', itemId: mod.id };
    highDetail.add(hubGlass);

    const frameEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(hubGeo),
      new THREE.LineBasicMaterial({ color: isSelected ? 0xc8b88a : 0x5c5a53 })
    );
    highDetail.add(frameEdges);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(mod.length - 0.12, 0.08, mod.length - 0.12),
      deckMat
    );
    floor.position.y = -mod.radius * 0.75;
    floor.receiveShadow = true;
    highDetail.add(floor);

    const cupolaRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.08, 12, 24),
      metalMat
    );
    cupolaRing.rotation.x = Math.PI / 2;
    cupolaRing.position.y = mod.radius * 0.88;
    highDetail.add(cupolaRing);

    if (kitAssets) {
      highDetail.add(buildModuleInteriorFittings(mod, kitAssets, interiorFullEnclosure));
    }

    // Low-detail distant proxy for node
    const proxyBox = new THREE.Mesh(hubGeo, lowerShellMat);
    lowDetail.add(proxyBox);

    lod.addLevel(highDetail, 0);
    lod.addLevel(lowDetail, 22);
    group.add(lod);
    return group;
  }

  // Cylinder-axis modules (cylinder, docking_port, life_support) aligned along X
  const shellGeo = new THREE.CylinderGeometry(mod.radius, mod.radius, mod.length, 32, 1, true);
  shellGeo.rotateZ(Math.PI / 2);
  const shellMesh = new THREE.Mesh(shellGeo, hullCutawayMat);
  shellMesh.renderOrder = 3;
  shellMesh.layers.enable(1);
  shellMesh.userData = { itemType: 'module', itemId: mod.id };
  highDetail.add(shellMesh);

  const cradleGeo = new THREE.CylinderGeometry(
    mod.radius * 0.99,
    mod.radius * 0.99,
    mod.length,
    28,
    1,
    true,
    Math.PI * 0.68,
    Math.PI * 0.64
  );
  cradleGeo.rotateZ(Math.PI / 2);
  const cradleMesh = new THREE.Mesh(cradleGeo, lowerShellMat);
  cradleMesh.layers.enable(1);
  cradleMesh.userData = { itemType: 'module', itemId: mod.id };
  highDetail.add(cradleMesh);

  // Instanced structural pressure rib rings along X
  const ribCount = Math.max(3, Math.round(mod.length / 1.8) + 1);
  const ribGeo = new THREE.TorusGeometry(mod.radius + 0.03, 0.055, 8, 32);
  ribGeo.rotateY(Math.PI / 2);
  const ribInst = new THREE.InstancedMesh(ribGeo, metalMat, ribCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ribCount; i++) {
    const t = ribCount === 1 ? 0 : i / (ribCount - 1) - 0.5;
    dummy.position.set(t * mod.length, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    ribInst.setMatrixAt(i, dummy.matrix);
  }
  ribInst.instanceMatrix.needsUpdate = true;
  ribInst.computeBoundingSphere();
  highDetail.add(ribInst);

  // Internal floor deck
  const floorWidth = mod.radius * 1.55;
  const floorDeck = new THREE.Mesh(
    new THREE.BoxGeometry(mod.length - 0.14, 0.06, floorWidth),
    deckMat
  );
  floorDeck.position.y = -mod.radius * 0.52;
  floorDeck.receiveShadow = true;
  highDetail.add(floorDeck);

  // Docking collar flanges on both ends
  [-mod.length / 2, mod.length / 2].forEach((endX) => {
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(mod.radius * 0.62, 0.07, 10, 24),
      metalMat
    );
    collar.rotation.y = Math.PI / 2;
    collar.position.x = endX;
    highDetail.add(collar);
  });

  if (kitAssets && (mod.shape === 'cylinder' || mod.shape === 'life_support')) {
    highDetail.add(buildModuleInteriorFittings(mod, kitAssets, interiorFullEnclosure));
  }

  // Specialized external details for life_support & docking_port
  if (mod.shape === 'life_support') {
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0xeceae4,
      metalness: 0.42,
      roughness: 0.36,
    });
    [-0.55, 0.55].forEach((tz) => {
      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.8, 8, 12), tankMat);
      tank.rotation.z = Math.PI / 2;
      tank.position.set(0, mod.radius + 0.32, tz);
      highDetail.add(tank);
    });

    const solarMat = new THREE.MeshStandardMaterial({
      map: solarTexture,
      metalness: 0.45,
      roughness: 0.28,
      side: THREE.DoubleSide,
    });
    [-1, 1].forEach((side) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), metalMat);
      mast.rotation.x = Math.PI / 2;
      mast.position.set(0, 0, side * (mod.radius + 0.55));
      highDetail.add(mast);

      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 4.6), solarMat);
      wing.position.set(0, 0, side * (mod.radius + 3.2));
      highDetail.add(wing);
    });
  }

  if (mod.shape === 'docking_port') {
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x98958c,
      metalness: 0.82,
      roughness: 0.25,
    });
    const guideRing = new THREE.Mesh(
      new THREE.TorusGeometry(mod.radius * 0.78, 0.09, 12, 24),
      ringMat
    );
    guideRing.rotation.y = Math.PI / 2;
    guideRing.position.x = mod.length * 0.35;
    highDetail.add(guideRing);
  }

  // Low-detail LOD proxy for distant modules (>= 22 m)
  const lowShellGeo = new THREE.CylinderGeometry(mod.radius, mod.radius, mod.length, 14, 1, false);
  lowShellGeo.rotateZ(Math.PI / 2);
  const lowHullMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xc8b88a : 0x7c7a74,
    metalness: 0.45,
    roughness: 0.48,
  });
  const lowShell = new THREE.Mesh(lowShellGeo, lowHullMat);
  lowDetail.add(lowShell);

  lod.addLevel(highDetail, 0);
  lod.addLevel(lowDetail, 24);
  group.add(lod);

  return group;
}

/**
 * Builds functional zone Group with raycast envelope, thin zone accent frame,
 * and LOD switching between high-detail procedural interior kit and simple proxy block.
 */
export function buildZoneGroup(
  zone: HabitatZone,
  status: 'normal' | 'warning' | 'critical',
  isSelected: boolean,
  isHovered: boolean,
  kitAssets?: InteriorKitAssets
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(zone.position[0], zone.position[1], zone.position[2]);
  group.rotation.set(zone.rotation[0], zone.rotation[1], zone.rotation[2]);
  group.userData = { itemType: 'zone', itemId: zone.id };

  const meta = ZONE_META[zone.type];
  const baseColor = new THREE.Color(meta.color);
  const [lx, ly, lz] = zone.dimensions;

  const boxGeo = new THREE.BoxGeometry(lx, ly, lz);
  const emissiveColor =
    status === 'critical'
      ? new THREE.Color(0xd0675a)
      : status === 'warning'
      ? new THREE.Color(0xc99a4b)
      : new THREE.Color(0x000000);

  // Very subtle bounding tint so realistic neutral interior racks dominate
  const boxMat = new THREE.MeshStandardMaterial({
    color: isSelected || isHovered ? baseColor : new THREE.Color(0x3a3935),
    emissive: emissiveColor,
    emissiveIntensity: status === 'critical' ? 0.18 : status === 'warning' ? 0.14 : 0,
    transparent: true,
    opacity: isSelected || isHovered ? 0.16 : 0.04,
    roughness: 0.55,
    metalness: 0.1,
    depthWrite: false,
  });

  const boxMesh = new THREE.Mesh(boxGeo, boxMat);
  boxMesh.userData = { itemType: 'zone', itemId: zone.id, isPulseTarget: true };
  boxMesh.layers.enable(1); // Raycast layer 1
  boxMesh.renderOrder = 2;
  group.add(boxMesh);

  const edgeColor =
    status === 'critical'
      ? 0xd0675a
      : status === 'warning'
      ? 0xc99a4b
      : isSelected
      ? 0xeceae4
      : baseColor.getHex();
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeo),
    new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: isSelected ? 0.95 : 0.45,
    })
  );
  group.add(edges);

  // LOD for zone interior equipment
  const lod = new THREE.LOD();
  const detailedEquip = kitAssets
    ? buildDetailedZoneEquipment(zone.type, zone.dimensions, kitAssets)
    : new THREE.Group();

  const proxyEquip = new THREE.Mesh(
    new THREE.BoxGeometry(lx * 0.82, ly * 0.78, lz * 0.78),
    kitAssets
      ? kitAssets.wallPanelMat
      : new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 0.6 })
  );

  lod.addLevel(detailedEquip, 0);
  lod.addLevel(proxyEquip, 16);
  group.add(lod);

  return group;
}

export function buildHatchGroup(
  hatch: HabitatHatch,
  isSelected: boolean,
  kitAssets?: InteriorKitAssets
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(hatch.position[0], hatch.position[1], hatch.position[2]);
  group.userData = { itemType: 'hatch', itemId: hatch.id };

  const statusHex = hatch.blocked
    ? 0xd0675a
    : hatch.isExit
    ? new THREE.Color(EXIT_HATCH_COLOR).getHex()
    : 0x98958c;

  const collarMat = kitAssets
    ? kitAssets.brushedMetalMat
    : new THREE.MeshStandardMaterial({ color: 0x98958c, metalness: 0.82, roughness: 0.28 });

  // Neutral metallic CBM bulkhead ring flange
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.065, 10, 24), collarMat);
  collar.rotation.y = Math.PI / 2;
  collar.layers.enable(1);
  collar.userData = { itemType: 'hatch', itemId: hatch.id };
  group.add(collar);

  // Thin matte status ring (no glow)
  const statusMat = new THREE.MeshStandardMaterial({
    color: statusHex,
    emissive: statusHex,
    emissiveIntensity: hatch.isExit || hatch.blocked ? 0.28 : 0.08,
    metalness: 0.35,
    roughness: 0.38,
  });
  const statusRing = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.02, 8, 24), statusMat);
  statusRing.rotation.y = Math.PI / 2;
  statusRing.layers.enable(1);
  statusRing.userData = { itemType: 'hatch', itemId: hatch.id };
  group.add(statusRing);

  // Mechanical latch bar + dogging handle
  const latchBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.34), collarMat);
  latchBar.position.set(0, 0.42, 0);
  group.add(latchBar);

  // If blocked or external exit, show pressurized hatch door plate with circular viewport
  if (hatch.blocked || hatch.isExit) {
    const doorMat = kitAssets
      ? kitAssets.wallPanelMat
      : new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 0.5 });
    const doorPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 20), doorMat);
    doorPlate.rotation.z = Math.PI / 2;
    doorPlate.layers.enable(1);
    doorPlate.userData = { itemType: 'hatch', itemId: hatch.id };
    group.add(doorPlate);

    const viewport = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.05, 14),
      new THREE.MeshStandardMaterial({
        color: statusHex,
        emissive: statusHex,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.72,
      })
    );
    viewport.rotation.z = Math.PI / 2;
    group.add(viewport);
  }

  if (isSelected) {
    const selRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.025, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xc8b88a })
    );
    selRing.rotation.y = Math.PI / 2;
    group.add(selRing);
  }

  return group;
}

export function buildNoiseFieldOverlay(layout: HabitatLayout): THREE.Group {
  const group = new THREE.Group();
  for (const z of layout.zones) {
    if (z.noiseClass === 'quiet') continue;
    const isVeryLoud = z.type === 'exercise';
    const maxR = isVeryLoud ? 3.2 : 2.3;
    const color = isVeryLoud ? 0xb06a72 : 0xc99a4b;

    [0.45, 0.72, 1.0].forEach((scale, idx) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(maxR * scale - 0.14, maxR * scale, 36),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.34 - idx * 0.09,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(z.position[0], -1.05 + idx * 0.01, z.position[2]);
      group.add(ring);
    });
  }
  return group;
}

export function buildGhostPreviewGroup(
  proposed: HabitatLayout,
  changedZoneIds: string[]
): THREE.Group {
  const group = new THREE.Group();
  for (const z of proposed.zones) {
    if (!changedZoneIds.includes(z.id)) continue;
    const geo = new THREE.BoxGeometry(
      z.dimensions[0],
      z.dimensions[1],
      z.dimensions[2]
    );
    const ghost = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0xc8b88a,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      })
    );
    ghost.position.set(z.position[0], z.position[1], z.position[2]);
    ghost.rotation.set(z.rotation[0], z.rotation[1], z.rotation[2]);
    group.add(ghost);

    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0xc8b88a })
    );
    wire.position.copy(ghost.position);
    wire.rotation.copy(ghost.rotation);
    group.add(wire);
  }
  return group;
}

export function getZoneSeverityMap(
  validation: ValidationResult
): Map<string, 'critical' | 'warning'> {
  const map = new Map<string, 'critical' | 'warning'>();
  for (const issue of validation.issues) {
    if (issue.severity === 'pass') continue;
    for (const id of issue.affectedIds) {
      const prev = map.get(id);
      if (issue.severity === 'critical' || !prev) {
        map.set(id, issue.severity);
      }
    }
  }
  return map;
}

export function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => {
          if (!m.userData?.sharedKit) m.dispose();
        });
      } else if (!mesh.material.userData?.sharedKit) {
        mesh.material.dispose();
      }
    }
  });
}
