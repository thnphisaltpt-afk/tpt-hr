import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { eio, eout, lerp, ramp, seeded } from "./film-math";
import { BP_END, createBlueprints } from "./login-film-blueprint";

/**
 * Login film (v1.55): one 43-second loop, rendered live and fully decided by the time t.
 * Blueprint chapters (login-film-blueprint.ts, 0–28 s): equipment → a pickup truck → the car park → the document room → the warehouse
 * plan, diving into one rack whose lines turn solid. Then (28–43 s) a warehouse aisle where boxes slide onto the
 * shelves → the boxes fly up into a glowing data city whose towers are stock levels → they gather into "EM".
 * Below, `t` is the time inside that second part (0 until 23 s in, so the rack blueprint runs 23–28 s).
 */
export const FILM_LENGTH = 43;
export const FILM_CUTS = [5.5, 11, 16.5, 22, 28, 30.6, 33, 38.5];
const PRE = 23;

type Layout = { p: THREE.Vector3; s: THREE.Vector3 };
interface Box {
  hero: boolean;
  W: Layout;
  C: Layout;
  cW: THREE.Color;
  cC: THREE.Color;
  cL?: THREE.Color;
  cube?: THREE.Vector3;
  slide: number;
  side: number;
  morph: number;
  lDelay: number;
  sink: number;
}

/** `shift`: share of the width to move the picture left by (the sign-in card covers the right side). */
export function createLoginFilm(canvas: HTMLCanvasElement, { lite, shift = 0, font = "sans-serif" }: { lite: boolean; shift?: number; font?: string }) {
  const rnd = seeded(4242);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: "low-power" });
  renderer.setPixelRatio(lite ? 1 : Math.min(devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const BG_BLUE = new THREE.Color("#0a2148"), BG_NIGHT = new THREE.Color("#040914");
  const bg = BG_NIGHT.clone();
  scene.background = bg;
  const fog = new THREE.Fog(BG_NIGHT.clone(), 22, 60);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const composer = lite ? null : new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.55, 0.72);
  if (composer) {
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x0a0f1e, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(9, 16, 10);
  key.castShadow = !lite;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x3b82f6, 1.6);
  rim.position.set(-10, 6, -12);
  scene.add(rim);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: "#0b1426", roughness: 0.45, metalness: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(60, 60, "#5aa2ff", "#24579f");
  const gridMat = grid.material as THREE.Material;
  gridMat.transparent = true;
  grid.position.y = 0.002;
  scene.add(grid);

  /* layouts */
  const RX = [-9, -4.5, 0, 4.5, 9], RZ = [-6.6, -2.2, 2.2, 6.6], LV = [0.1, 0.85, 1.6], RW = 3.6, RD = 1.0;
  const racks = RZ.flatMap((z) => RX.map((x) => ({ x, z })));
  const HERO = racks.findIndex((r) => r.x === 0 && r.z === -2.2);
  const boxes: Box[] = [];
  racks.forEach((r, ri) => {
    for (let lv = 0; lv < 3; lv++)
      for (let b = 0; b < 2; b++) {
        const h = 0.3 + rnd() * 0.32;
        const accent = ri === HERO ? lv === 1 && b === 0 : rnd() < 0.12;
        const tone = ["#e8eef8", "#dbe5f4", "#f5f8fd"][Math.floor(rnd() * 3)];
        boxes.push({
          hero: ri === HERO,
          W: { p: new THREE.Vector3(r.x + (b ? 0.85 : -0.85), LV[lv] + 0.03 + h / 2, r.z), s: new THREE.Vector3(1.5, h, 0.8) },
          C: { p: new THREE.Vector3(), s: new THREE.Vector3() },
          cW: new THREE.Color(accent ? "#3b82f6" : tone),
          cC: new THREE.Color(),
          slide: ri === HERO ? -99 : 5.2 + ((r.x + 9) / 18) * 2.4 + lv * 0.06 + b * 0.04 + (Math.abs(r.z) > 4 ? 0.35 : 0),
          side: Math.sign(r.z) || 1,
          morph: 0,
          lDelay: 0,
          sink: 0,
        });
      }
  });
  const N = boxes.length;
  boxes.forEach((bx, i) => {
    const gx = i % 12, gz = Math.floor(i / 12), hc = 0.5 + Math.pow(rnd(), 1.5) * 7;
    bx.C = { p: new THREE.Vector3((gx - 5.5) * 1.5, hc / 2, (gz - 4.5) * 1.5), s: new THREE.Vector3(1.05, hc, 1.05) };
    bx.cC = new THREE.Color("#1e3a8a").lerp(new THREE.Color("#8ad8ff"), hc / 7.5);
    bx.morph = 10.15 + ((gx + gz) / 20) * 1.1;
  });
  // the towers nearest the centre become the letters "EM", built from blocks
  const LOGO = [
    [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [1, 2], [1, 0], [2, 0],
    [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [5, 3], [6, 2], [7, 3],
  ];
  const CUBE_C = new THREE.Vector3(1.7, 3.4, 0);
  boxes
    .map((b, i) => i)
    .sort((a, b) => boxes[a].C.p.lengthSq() - boxes[b].C.p.lengthSq())
    .forEach((i, k) => {
      const bx = boxes[i];
      if (k < LOGO.length) {
        const [cx, cy] = LOGO[k];
        bx.cube = new THREE.Vector3((cx - 4) * 1.08, (cy - 2) * 1.08, 0);
        bx.cL = new THREE.Color(cx < 3 ? "#ffffff" : "#6aa6ff");
        bx.lDelay = 15.6 + k * 0.04;
      } else bx.sink = 15.45 + rnd() * 0.3;
    });

  /* meshes */
  const boxMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.08, transparent: true, emissive: "#1d4ed8" });
  const boxMesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.06), boxMat, N);
  boxMesh.castShadow = boxMesh.receiveShadow = !lite;
  boxes.forEach((b, i) => boxMesh.setColorAt(i, b.cW));
  scene.add(boxMesh);
  const rackMat = new THREE.MeshStandardMaterial({ color: "#5d6f95", roughness: 0.45, metalness: 0.5, transparent: true });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 2.3, 0.07), rackMat, racks.length * 4);
  const boards = new THREE.InstancedMesh(new RoundedBoxGeometry(RW, 0.05, RD, 1, 0.02), rackMat, racks.length * 3);
  posts.castShadow = boards.castShadow = boards.receiveShadow = !lite;
  scene.add(posts, boards);

  // blueprint: the hero rack and its boxes as lines that draw themselves
  const bpPts: number[] = [];
  const addEdges = (geo: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const e = new THREE.EdgesGeometry(geo), a = e.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(m);
      bpPts.push(v.x, v.y, v.z);
    }
    e.dispose();
    geo.dispose();
  };
  const hr = racks[HERO], mm = new THREE.Matrix4();
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) =>
    addEdges(new THREE.BoxGeometry(0.07, 2.3, 0.07), mm.makeTranslation(hr.x + sx * (RW / 2 - 0.04), 1.15, hr.z + sz * (RD / 2 - 0.04))),
  );
  LV.forEach((y) => addEdges(new THREE.BoxGeometry(RW, 0.05, RD), mm.makeTranslation(hr.x, y, hr.z)));
  boxes.filter((b) => b.hero).forEach((b) => addEdges(new THREE.BoxGeometry(b.W.s.x, b.W.s.y, b.W.s.z), mm.makeTranslation(b.W.p.x, b.W.p.y, b.W.p.z)));
  const bpGeo = new THREE.BufferGeometry();
  bpGeo.setAttribute("position", new THREE.Float32BufferAttribute(bpPts, 3));
  const bpMat = new THREE.LineBasicMaterial({ color: "#9ad6ff", transparent: true, toneMapped: false });
  const bpLines = new THREE.LineSegments(bpGeo, bpMat);
  scene.add(bpLines);
  const BP_COUNT = bpPts.length / 3;

  const glow = (c: string) => new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const STRIPS = 48, LANES = [-0.55, 0.55, -4.4, 4.4];
  const strips = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 0.07), glow("#4f9bff"), STRIPS);
  scene.add(strips);
  const STREAKS = 16, TAIL = 12;
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8), glow("#a8deff"), STREAKS * TAIL);
  scene.add(dots);
  const streakPairs = Array.from({ length: STREAKS }, () => [Math.floor(rnd() * N), Math.floor(rnd() * N)]);
  const ring1 = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.28, 128), glow("#6fb1ff"));
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(6.3, 6.33, 128), glow("#3b82f6"));
  [ring1, ring2].forEach((r) => {
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.02;
    scene.add(r);
  });

  const blue = createBlueprints(scene, { font, racks, hero: HERO, RW, RD, LV });

  /* one frame at time t */
  const o = new THREE.Object3D(), qId = new THREE.Quaternion(), q = new THREE.Quaternion(), tmp = new THREE.Vector3(), col = new THREE.Color();
  const ZERO = new THREE.Vector3(0, 0, 0), ONE = new THREE.Vector3(1, 1, 1), sv = new THREE.Vector3(), tgt = new THREE.Vector3();
  const cubeQ = new THREE.Quaternion(), tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.12), UP = new THREE.Vector3(0, 1, 0);
  const bez = (a: THREE.Vector3, b: THREE.Vector3, h: number, s: number, out: THREE.Vector3) => {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = Math.max(a.y, b.y) + h, u = 1 - s;
    return out.set(u * u * a.x + 2 * u * s * mx + s * s * b.x, u * u * a.y + 2 * u * s * my + s * s * b.y, u * u * a.z + 2 * u * s * mz + s * s * b.z);
  };
  const tops = boxes.map((b) => new THREE.Vector3(b.C.p.x, b.C.s.y + 0.1, b.C.p.z));

  function setCamera(t: number) {
    let P: number[], T: number[], fov = 36;
    if (t < 5) {
      const u = eio(ramp(t, 0, 5));
      P = [lerp(4.4, 2.7, u), lerp(2.9, 1.95, u), lerp(3.4, 2.5, u)];
      T = [0, 1.0, -2.2];
      fov = 34;
    } else if (t < 7.6) {
      const x = lerp(-13.5, -3.2, ramp(t, 5, 7.6));
      P = [x, 0.85, 0.12];
      T = [x + 6, 0.95, -0.45];
      fov = 42;
    } else if (t < 10) {
      const u = eio(ramp(t, 7.6, 10));
      P = [lerp(11.5, 6.2, u), lerp(8.6, 6.4, u), lerp(10, 10.6, u)];
      T = [0, 0.6, 0];
    } else if (t < 15.5) {
      const u = eio(ramp(t, 10, 15.5)), a = lerp(0.78, 0.5, u), r = lerp(21, 19, u);
      P = [Math.sin(a) * r, lerp(4.2, 15, u), Math.cos(a) * r];
      T = [0, lerp(1.4, 2.4, u), 0];
    } else {
      const u = eout(ramp(t, 15.5, 20));
      P = [lerp(2.5, 0.6, u), lerp(8, 3.6, u), lerp(21, 13.5, u)];
      T = [0.3, 3, 0];
      fov = lerp(40, 36, u);
    }
    camera.position.set(P[0], P[1], P[2]);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.lookAt(T[0], T[1], T[2]);
  }

  function renderAt(time: number) {
    const ft = ((time % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH;
    const t = Math.max(0, ft - PRE);
    const bp = ft < BP_END;
    blue.update(ft);
    fog.near = bp ? 34 : 22;
    fog.far = bp ? 95 : 60;
    bg.copy(bp ? BG_BLUE : BG_NIGHT);
    fog.color.copy(bg);
    grid.visible = bp;
    gridMat.opacity = 0.55 * (1 - ramp(t, 3.8, 5));
    floor.visible = !bp;
    bloom.strength = bp ? 0.55 : t < 10 ? 0.5 : t < 15.5 ? 0.95 : 1.15;
    bpLines.visible = bp;
    bpGeo.setDrawRange(0, Math.floor((BP_COUNT * eio(ramp(t, 0.2, 3.3))) / 2) * 2);
    bpMat.opacity = 1 - 0.6 * ramp(t, 3.6, 4.8);

    boxMat.opacity = bp ? ramp(t, 3.3, 4.7) : 1;
    boxMesh.visible = boxMat.opacity > 0.001;
    boxMat.emissiveIntensity = t < 10 ? 0 : t < 15.5 ? 0.55 * ramp(t, 10.3, 11.8) : lerp(0.55, 0.25, ramp(t, 15.5, 17));
    cubeQ.setFromAxisAngle(UP, 0.5 * Math.cos((t - 15.5) * 0.55) - 0.12).premultiply(tilt);
    boxes.forEach((b, i) => {
      let p: THREE.Vector3 = b.W.p, s: THREE.Vector3 = b.W.s, rot = qId;
      col.copy(b.cW);
      if (bp) {
        if (!b.hero) s = ZERO;
      } else if (t < 10) {
        const k = eout(ramp(t, b.slide, b.slide + 0.6));
        p = tmp.copy(b.W.p);
        p.z += b.side * 1.9 * (1 - k);
        if (k <= 0) s = ZERO;
      } else if (t < 15.5) {
        const k = eio(ramp(t, b.morph, b.morph + 1.4));
        p = tmp.copy(b.W.p).lerp(b.C.p, k);
        p.y += Math.sin(Math.PI * k) * 2.6;
        s = sv.copy(b.W.s).lerp(b.C.s, k);
        col.lerp(b.cC, k);
      } else if (b.cube && b.cL) {
        const k = eio(ramp(t, b.lDelay, b.lDelay + 1.3));
        tgt.copy(b.cube).applyQuaternion(cubeQ).add(CUBE_C);
        p = tmp.copy(b.C.p).lerp(tgt, k);
        p.y += Math.sin(Math.PI * k) * 1.6;
        s = sv.copy(b.C.s).lerp(ONE, k);
        rot = q.copy(qId).slerp(cubeQ, k);
        col.copy(b.cC).lerp(b.cL, k);
      } else {
        const k = eio(ramp(t, b.sink, b.sink + 0.45));
        s = sv.copy(b.C.s);
        s.y *= 1 - k;
        if (k >= 1) s = ZERO;
        p = tmp.set(b.C.p.x, s.y / 2, b.C.p.z);
        col.copy(b.cC);
      }
      o.position.copy(p);
      o.scale.copy(s);
      o.quaternion.copy(rot);
      o.updateMatrix();
      boxMesh.setMatrixAt(i, o.matrix);
      boxMesh.setColorAt(i, col);
    });
    boxMesh.instanceMatrix.needsUpdate = true;
    if (boxMesh.instanceColor) boxMesh.instanceColor.needsUpdate = true;

    rackMat.opacity = bp ? ramp(t, 3.3, 4.7) : 1;
    posts.visible = boards.visible = rackMat.opacity > 0.001;
    const fold = t < 10 ? 1 : 1 - eio(ramp(t, 10, 10.7));
    o.quaternion.identity();
    racks.forEach((r, ri) => {
      const show = (bp ? ri === HERO : t < 10.7) ? 1 : 0;
      const sy = show * (bp ? 1 : fold);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], k) => {
        o.position.set(r.x + sx * (RW / 2 - 0.04), 1.15 * sy, r.z + sz * (RD / 2 - 0.04));
        o.scale.set(show, Math.max(sy, 0.0001), show);
        o.updateMatrix();
        posts.setMatrixAt(ri * 4 + k, o.matrix);
      });
      LV.forEach((y, k) => {
        const on = show && sy > 0.02 ? 1 : 0;
        o.position.set(r.x, y * sy, r.z);
        o.scale.set(on, 1, on);
        o.updateMatrix();
        boards.setMatrixAt(ri * 3 + k, o.matrix);
      });
    });
    posts.instanceMatrix.needsUpdate = boards.instanceMatrix.needsUpdate = true;

    const sOn = !bp && t < 10.6;
    strips.visible = sOn;
    (strips.material as THREE.MeshBasicMaterial).opacity = sOn ? (t < 10 ? ramp(t, 5, 5.6) : 1 - ramp(t, 10, 10.6)) : 0;
    if (sOn) {
      o.rotation.set(-Math.PI / 2, 0, 0);
      o.scale.set(1, 1, 1);
      for (let k = 0; k < STRIPS; k++) {
        const x = ((((k * 2.37 + t * 7) % 26) + 26) % 26) - 13;
        o.position.set(x, 0.01, LANES[k % LANES.length]);
        o.updateMatrix();
        strips.setMatrixAt(k, o.matrix);
      }
      strips.instanceMatrix.needsUpdate = true;
    }

    const cOn = t > 11.2 && t < 16.2;
    dots.visible = cOn;
    if (cOn) {
      (dots.material as THREE.MeshBasicMaterial).opacity = ramp(t, 11.2, 12) * (1 - ramp(t, 15.5, 16.2));
      o.rotation.set(0, 0, 0);
      streakPairs.forEach(([a, b], k) => {
        const head = (t * 0.42 + k * 0.137) % 1;
        for (let j = 0; j < TAIL; j++) {
          const sj = head - j * 0.014;
          bez(tops[a], tops[b], 3, Math.max(0, sj), o.position);
          o.scale.setScalar(sj < 0 ? 0 : 1 - j / TAIL);
          o.updateMatrix();
          dots.setMatrixAt(k * TAIL + j, o.matrix);
        }
      });
      dots.instanceMatrix.needsUpdate = true;
    }

    const hOn = ramp(t, 16.4, 17.6);
    ring1.visible = ring2.visible = t > 16.4;
    (ring1.material as THREE.MeshBasicMaterial).opacity = hOn * 0.9;
    (ring2.material as THREE.MeshBasicMaterial).opacity = hOn * 0.5;
    ring1.scale.setScalar(lerp(0.6, 1, eout(hOn)));
    ring2.scale.setScalar(lerp(0.4, 1, eout(ramp(t, 16.8, 18.2))));

    if (bp) blue.camera(ft, camera);
    else setCamera(t);
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function resize(w: number, h: number) {
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
    bloom.resolution.set(w, h);
    camera.aspect = w / h;
    // portrait panels see a little wider; full-page behind the sign-in card, a little smaller so it fits left of it
    camera.zoom = shift ? 0.74 : Math.min(1, w / h / 1.6 + 0.2);
    if (shift) camera.setViewOffset(w, h, w * shift, 0, w, h);
    camera.updateProjectionMatrix();
  }

  function dispose() {
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    blue.dispose();
    composer?.dispose();
    renderer.dispose();
  }

  return { renderAt, resize, dispose };
}
