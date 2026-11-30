import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { eio, eout, lerp, ramp, seeded } from "./film-math";

/**
 * Launch intro after signing in (v1.47), keynote style, 9.4 s: "EM" assembles from blocks under a spotlight (0–2.3 s),
 * four screens rise in an arc and the camera visits each (2.3–6.7 s), they gather into one wall for the welcome, and
 * the camera pushes into the "งานของฉัน" screen as the page fades in.
 */
export const LAUNCH_LENGTH = 9.4;
export const L_F0 = 2.3;
export const L_FS = 1.1;
export type PanelKind = "mywork" | "peek" | "cmd" | "bulk";

function drawPanel(kind: PanelKind, font: string) {
  const W = 640, H = 400, cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  const r = (x: number, y: number, w: number, h: number, c: string, rad = 6) => {
    g.fillStyle = c;
    g.beginPath();
    g.roundRect(x, y, w, h, rad);
    g.fill();
  };
  const txt = (s: string, x: number, y: number, c: string, size = 15, w = 600) => {
    g.fillStyle = c;
    g.font = `${w} ${size}px ${font}`;
    g.fillText(s, x, y);
  };
  const active = kind === "mywork" ? 0 : 3;
  r(0, 0, W, H, "#f2f5fb", 0);
  r(10, 10, 112, H - 20, "#10224d", 14);
  for (let i = 0; i < 7; i++) r(24, 58 + i * 34, i === active ? 84 : 70, 14, i === active ? "#3b82f6" : "rgba(255,255,255,.18)", 5);
  r(24, 22, 26, 26, "#3b82f6", 7);
  r(136, 12, W - 148, 40, "#ffffff", 10);
  r(150, 24, 180, 16, "#e3e9f4", 6);
  r(W - 110, 22, 84, 20, "#2563eb", 6);
  const X = 136, Y = 64, CW = W - 148;
  if (kind === "mywork") {
    txt("งานของฉัน", X + 4, Y + 24, "#12203d", 20, 700);
    [["#dc2626", "อุปกรณ์เกินกำหนดคืน"], ["#d97706", "ใบเบิกรออนุมัติ"], ["#2563eb", "ใบสั่งซื้อรอรับสินค้า"], ["#16a34a", "ที่ฉันขอไว้ · อนุมัติแล้ว"]].forEach(([c, s], i) => {
      const y = Y + 40 + i * 70;
      r(X, y, CW, 58, "#ffffff", 10);
      r(X, y, 6, 58, c, 3);
      txt(s, X + 20, y + 26, "#12203d", 15);
      r(X + 20, y + 36, 150, 9, "#e3e9f4", 4);
      r(X + CW - 104, y + 16, 88, 26, i < 2 ? "#2563eb" : "#e6eeff", 8);
    });
  } else if (kind === "peek") {
    txt("ใบเบิก", X + 4, Y + 24, "#12203d", 20, 700);
    for (let i = 0; i < 7; i++) {
      const y = Y + 40 + i * 40;
      r(X, y, CW * 0.55, 32, i === 2 ? "#e6eeff" : "#ffffff", 7);
      r(X + 12, y + 11, 90, 10, "#c9d4e6", 4);
      r(X + 120, y + 11, 70, 10, "#e3e9f4", 4);
    }
    const px = X + CW * 0.58, pw = CW * 0.42;
    r(px, Y + 4, pw, H - Y - 16, "#ffffff", 12);
    txt("ใบเบิก", px + 16, Y + 34, "#12203d", 16, 700);
    for (let i = 0; i < 5; i++) r(px + 16, Y + 52 + i * 24, pw - 32 - (i % 2) * 40, 10, "#e3e9f4", 4);
    r(px + 16, Y + 190, pw - 32, 30, "#2563eb", 8);
    txt("อนุมัติ", px + pw / 2 - 22, Y + 211, "#ffffff", 15, 700);
  } else if (kind === "cmd") {
    for (let i = 0; i < 6; i++) r(X, Y + 10 + i * 50, CW, 40, "#ffffff", 8);
    g.fillStyle = "rgba(16,34,77,.45)";
    g.fillRect(0, 0, W, H);
    const px = 150, pw = W - 220;
    r(px, 80, pw, 230, "#ffffff", 14);
    r(px + 14, 94, pw - 28, 40, "#ffffff", 8);
    g.strokeStyle = "#2563eb";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(px + 14, 94, pw - 28, 40, 8);
    g.stroke();
    txt("เบิก ถุงมือ 2 โหล", px + 28, 120, "#12203d", 16, 600);
    r(px + 14, 146, pw - 28, 40, "#2563eb", 8);
    txt("สร้างใบเบิก: ถุงมือ × 24 ชิ้น", px + 28, 172, "#ffffff", 14, 600);
    for (let i = 0; i < 3; i++) r(px + 28, 204 + i * 30, pw - 120 - i * 30, 12, "#e3e9f4", 5);
  } else {
    txt("อนุมัติหลายใบ", X + 4, Y + 24, "#12203d", 20, 700);
    for (let i = 0; i < 6; i++) {
      const y = Y + 40 + i * 42, on = i < 4;
      r(X, y, CW, 34, on ? "#e6eeff" : "#ffffff", 8);
      r(X + 12, y + 9, 16, 16, on ? "#2563eb" : "#c9d4e6", 4);
      if (on) {
        g.strokeStyle = "#fff";
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(X + 15, y + 17);
        g.lineTo(X + 19, y + 21);
        g.lineTo(X + 25, y + 12);
        g.stroke();
      }
      r(X + 40, y + 12, 110, 10, "#c9d4e6", 4);
      r(X + 170, y + 12, 160, 10, "#e3e9f4", 4);
    }
    r(X + CW - 150, H - 44, 150, 32, "#2563eb", 8);
    txt("อนุมัติ 4 ใบ", X + CW - 122, H - 22, "#ffffff", 15, 700);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createLaunch(canvas: HTMLCanvasElement, { lite, kinds, font }: { lite: boolean; kinds: PanelKind[]; font: string }) {
  const rnd = seeded(777);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: "high-performance" });
  renderer.setPixelRatio(lite ? 1 : Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = !lite;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#02050d");
  scene.fog = new THREE.Fog("#02050d", 12, 34);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const composer = lite ? null : new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.5, 0.92);
  if (composer) {
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  scene.add(new THREE.HemisphereLight(0x9cc0ff, 0x02050d, 0.7));
  const spot = new THREE.SpotLight(0xffffff, 230, 0, 0.42, 0.7, 2);
  spot.position.set(0, 11, 5);
  spot.target.position.set(0, 1.5, 0);
  spot.castShadow = !lite;
  spot.shadow.mapSize.set(1024, 1024);
  scene.add(spot, spot.target);
  const fill = new THREE.DirectionalLight(0x3b82f6, 1.4);
  fill.position.set(-8, 4, -6);
  scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: "#070d1d", roughness: 0.28, metalness: 0.65 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const haloMat = new THREE.MeshBasicMaterial({ color: "#6fb1ff", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.16, 128), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.02;
  scene.add(halo);

  const LOGO = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [1, 2], [1, 0], [2, 0], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [5, 3], [6, 2], [7, 3]];
  const blockMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1, emissive: "#1d4ed8", emissiveIntensity: 0.15 });
  const blocks = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.08), blockMat, LOGO.length);
  blocks.castShadow = !lite;
  const bl = LOGO.map(([cx, cy], i) => {
    blocks.setColorAt(i, new THREE.Color(cx < 3 ? "#ffffff" : "#6aa6ff"));
    return {
      to: new THREE.Vector3((cx - 4) * 0.56, (cy - 2) * 0.56, 0),
      from: new THREE.Vector3((rnd() - 0.5) * 16, (rnd() - 0.2) * 9, -6 - rnd() * 10),
      spin: new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6),
      d: 0.15 + rnd() * 0.5,
    };
  });
  scene.add(blocks);

  const PW = 3.2, PH = 2.0;
  const panels = kinds.map((kind, i) => {
    const grp = new THREE.Group();
    const back = new THREE.Mesh(new RoundedBoxGeometry(PW + 0.12, PH + 0.12, 0.08, 2, 0.05), new THREE.MeshStandardMaterial({ color: "#0e1a36", roughness: 0.4, metalness: 0.6 }));
    back.position.z = -0.05;
    back.castShadow = !lite;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshBasicMaterial({ color: "#b9c3d6", map: drawPanel(kind, font) }));
    grp.add(back, screen);
    scene.add(grp);
    const a = i - (kinds.length - 1) / 2;
    return {
      grp,
      arc: { p: new THREE.Vector3(a * 3.9, 2.2, -Math.abs(a) * 1.1), ry: -a * 0.2 },
      wall: { p: new THREE.Vector3((i % 2 ? 1 : -1) * 1.72, 2.2 + (i < 2 ? 1.1 : -1.1) + 0.05, 0.4), ry: 0 },
      d: L_F0 - 0.4 + i * 0.16,
    };
  });

  // camera keyframes: [time, position, target]
  const K: [number, number[], number[]][] = [[0, [0, 2.3, 9.5], [0, 2.3, 0]], [L_F0 - 0.15, [0, 2.6, 7.2], [0, 2.5, 0]]];
  panels.forEach((p, i) => {
    const c = p.arc.p, s = L_F0 + i * L_FS;
    K.push([s + 0.25, [c.x + Math.sin(-p.arc.ry) * 5.6 + 0.4, c.y + 0.3, c.z + Math.cos(p.arc.ry) * 5.6], [c.x, c.y - 0.55, c.z]]);
    K.push([s + L_FS - 0.05, [c.x + Math.sin(-p.arc.ry) * 5.1 - 0.3, c.y + 0.2, c.z + Math.cos(p.arc.ry) * 5.1], [c.x, c.y - 0.55, c.z]]);
  });
  const WALL = L_F0 + panels.length * L_FS;
  K.push([WALL + 0.5, [0, 2.9, 11.6], [0, 1.6, 0]]);
  K.push([8.3, [0, 2.7, 11.2], [0, 1.65, 0]]);
  K.push([LAUNCH_LENGTH, [-1.72, 3.35, 1.6], [-1.72, 3.35, 0.4]]);

  const o = new THREE.Object3D(), v = new THREE.Vector3(), e = new THREE.Euler();
  function renderAt(t: number) {
    const lift = eio(ramp(t, L_F0 - 0.4, L_F0 + 0.4));
    bl.forEach((b, i) => {
      const k = eout(ramp(t, b.d, b.d + 1.0));
      v.copy(b.from).lerp(b.to, k);
      v.y += 3.05 + lift * 3.0;
      v.z -= lift * 5;
      e.set(b.spin.x * (1 - k), b.spin.y * (1 - k) + Math.sin(t * 0.8) * 0.12 * k, b.spin.z * (1 - k));
      o.position.copy(v);
      o.rotation.copy(e);
      o.scale.setScalar(0.52 * (1 - 0.35 * lift));
      o.updateMatrix();
      blocks.setMatrixAt(i, o.matrix);
    });
    blocks.instanceMatrix.needsUpdate = true;
    blockMat.emissiveIntensity = 0.15 + 0.35 * Math.max(0, 1 - Math.abs(t - 1.5) / 0.6);
    haloMat.opacity = 0.9 * ramp(t, 0.9, 1.6) * (1 - lift * 0.7);
    halo.scale.setScalar(lerp(0.4, 1, eout(ramp(t, 0.9, 1.8))));

    const toWall = eio(ramp(t, WALL - 0.1, WALL + 0.8));
    panels.forEach((p) => {
      const k = eout(ramp(t, p.d, p.d + 0.8));
      v.copy(p.arc.p).lerp(p.wall.p, toWall);
      v.y += (1 - k) * -3.2;
      p.grp.position.copy(v);
      p.grp.rotation.set((1 - k) * 1.1, lerp(p.arc.ry, p.wall.ry, toWall), 0);
      p.grp.scale.setScalar(k < 0.001 ? 0.0001 : lerp(1, 0.98, toWall));
    });

    let i = 0;
    while (i < K.length - 2 && t > K[i + 1][0]) i++;
    const [ta, pa, qa] = K[i], [tb, pb, qb] = K[i + 1], u = eio(ramp(t, ta, tb));
    camera.position.set(lerp(pa[0], pb[0], u), lerp(pa[1], pb[1], u), lerp(pa[2], pb[2], u));
    camera.lookAt(lerp(qa[0], qb[0], u), lerp(qa[1], qb[1], u), lerp(qa[2], qb[2], u));
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function resize(w: number, h: number) {
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
    bloom.resolution.set(w, h);
    camera.aspect = w / h;
    camera.zoom = Math.min(1, w / h / 1.5 + 0.2);
    camera.updateProjectionMatrix();
  }

  function dispose() {
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.MeshBasicMaterial | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
        (x as THREE.MeshBasicMaterial).map?.dispose();
        x.dispose();
      });
    });
    composer?.dispose();
    renderer.dispose();
  }

  return { renderAt, resize, dispose };
}
