import * as THREE from 'three';

export type IdleEffectType = 'sakura' | 'incense';

export interface IdleEffectHandle {
  type: IdleEffectType;
  object: THREE.Object3D;
  update: (dt: number, elapsed: number, intensity: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();

function createSakuraPetalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Classic notched cherry blossom petal silhouette
  ctx.beginPath();
  ctx.moveTo(64, 114);
  ctx.bezierCurveTo(22, 92, 16, 44, 42, 18);
  ctx.lineTo(64, 34); // characteristic sakura tip notch
  ctx.lineTo(86, 18);
  ctx.bezierCurveTo(112, 44, 106, 92, 64, 114);
  ctx.closePath();

  const grad = ctx.createLinearGradient(64, 18, 64, 114);
  grad.addColorStop(0, 'rgba(255, 240, 246, 0.96)');
  grad.addColorStop(0.55, 'rgba(250, 198, 216, 0.92)');
  grad.addColorStop(1, 'rgba(232, 146, 174, 0.88)');
  ctx.fillStyle = grad;
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createIncenseSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(236, 232, 224, 0.55)');
  grad.addColorStop(0.45, 'rgba(218, 212, 204, 0.24)');
  grad.addColorStop(1, 'rgba(200, 195, 188, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a traditional celadon-and-bronze Kōro (香炉) incense burner resting on
 * a dark cedar coaster beside the Shogi-ban.
 */
export function createIncenseBurnerProp(
  position: THREE.Vector3 = new THREE.Vector3(2.22, 0, -2.35),
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'KoroIncenseBurner';
  group.position.copy(position);

  const standMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#27180f'),
    roughness: 0.65,
    metalness: 0.04,
  });
  const celadonMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7f9482'),
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#785c36'),
    roughness: 0.34,
    metalness: 0.78,
  });

  const coaster = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.26, 0.032, 20),
    standMat,
  );
  coaster.position.y = 0.016;
  coaster.castShadow = true;
  coaster.receiveShadow = true;
  group.add(coaster);

  const potPts = [
    new THREE.Vector2(0.0, 0.03),
    new THREE.Vector2(0.11, 0.03),
    new THREE.Vector2(0.18, 0.14),
    new THREE.Vector2(0.19, 0.24),
    new THREE.Vector2(0.14, 0.31),
    new THREE.Vector2(0.0, 0.31),
  ];
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potPts, 24), celadonMat);
  pot.castShadow = true;
  pot.receiveShadow = true;
  group.add(pot);

  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
    bronzeMat,
  );
  lid.position.y = 0.305;
  lid.castShadow = true;
  group.add(lid);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), bronzeMat);
  finial.position.y = 0.44;
  group.add(finial);

  return group;
}

/**
 * Dynamically creates and attaches falling cherry blossom particles or curling
 * incense smoke effects into the Three.js scene for idle atmosphere enhancement.
 */
export function createIdleAtmosphereEffect(
  scene: THREE.Scene,
  type: IdleEffectType,
  origin: THREE.Vector3 = new THREE.Vector3(2.22, 0.43, -2.35),
): IdleEffectHandle {
  if (type === 'sakura') {
    const count = 48;
    const tex = createSakuraPetalTexture();

    // Gently cupped 3D petal quad so tumbling catches room light naturally
    const geo = new THREE.PlaneGeometry(0.088, 0.072, 2, 2);
    const gPos = geo.attributes.position;
    for (let i = 0; i < gPos.count; i++) {
      const x = gPos.getX(i);
      const y = gPos.getY(i);
      gPos.setZ(i, (x * x + y * y) * 3.8);
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.name = 'IdleSakuraPetals';
    mesh.frustumCulled = false;

    const states = Array.from({ length: count }, (_, i) => ({
      x: (Math.random() - 0.5) * 9.5,
      y: 0.2 + ((i / count) * 5.8 + Math.random() * 0.5) % 5.8,
      z: -6.8 + Math.random() * 10.5,
      fallSpeed: 0.26 + Math.random() * 0.22,
      swayAmp: 0.24 + Math.random() * 0.28,
      swayFreq: 0.75 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      spinX: (Math.random() - 0.5) * 1.8,
      spinY: (Math.random() - 0.5) * 1.4,
      spinZ: (Math.random() - 0.5) * 1.6,
      scale: 0.72 + Math.random() * 0.52,
    }));

    scene.add(mesh);

    return {
      type: 'sakura',
      object: mesh,
      update: (dt, elapsed, intensity) => {
        mat.opacity = intensity * 0.82;
        mesh.visible = intensity > 0.01;
        if (!mesh.visible) return;

        for (let i = 0; i < count; i++) {
          const p = states[i];
          p.y -= p.fallSpeed * dt;
          if (p.y < 0.04) {
            p.y = 6.1 + Math.random() * 0.7;
            p.x = (Math.random() - 0.5) * 9.5;
            p.z = -6.8 + Math.random() * 10.5;
          }

          const sx = Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp;
          const sz = Math.cos(elapsed * p.swayFreq * 0.8 + p.phase) * p.swayAmp * 0.7;

          _dummy.position.set(p.x + sx, p.y, p.z + sz);
          _dummy.rotation.set(
            elapsed * p.spinX + p.phase,
            elapsed * p.spinY,
            elapsed * p.spinZ + p.phase * 0.5,
          );
          _dummy.scale.setScalar(p.scale * (0.65 + 0.35 * intensity));
          _dummy.updateMatrix();
          mesh.setMatrixAt(i, _dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      },
      dispose: () => {
        scene.remove(mesh);
        geo.dispose();
        mat.dispose();
        tex.dispose();
      },
    };
  }

  // Incense smoke wisps curling gently upward from the Kōro
  const count = 34;
  const tex = createIncenseSmokeTexture();
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    map: tex,
    color: new THREE.Color('#eae5dc'),
    size: 0.24,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'IdleIncenseSmoke';
  points.frustumCulled = false;

  const progress = new Float32Array(count);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    progress[i] = i / count;
    phases[i] = i * 0.48;
  }

  scene.add(points);

  return {
    type: 'incense',
    object: points,
    update: (dt, elapsed, intensity) => {
      mat.opacity = intensity * 0.36;
      points.visible = intensity > 0.01;
      if (!points.visible) return;

      const attr = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        progress[i] += dt * 0.16;
        if (progress[i] >= 1) progress[i] -= 1;

        const t = progress[i];
        const rise = t * 2.65;
        const curlRadius = 0.04 + t * 0.22;
        const swirl = elapsed * 1.15 - t * 4.5 + phases[i];

        const px = origin.x + Math.sin(swirl) * curlRadius - t * 0.18;
        const py = origin.y + rise;
        const pz = origin.z + Math.cos(swirl * 0.85) * curlRadius * 0.8;

        attr.setXYZ(i, px, py, pz);
      }
      attr.needsUpdate = true;
    },
    dispose: () => {
      scene.remove(points);
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
