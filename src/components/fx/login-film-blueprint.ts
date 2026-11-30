import * as THREE from "three";
import { eio, eout, lerp, ramp } from "./film-math";

/**
 * Login film, blueprint chapters (v1.51) — the first 17 seconds, drawn as glowing lines on a blueprint grid:
 *   A  0–5.5 s  equipment: a cordless drill, a laptop and a toolbox, with dimensions and tag call-outs
 *   B  5.5–11 s a pickup truck: plate, odometer and tax/insurance call-outs, then it drives off under the sign-in card
 *   G  11–16.5 s the car park: bays, carport and parked vehicles; empty bays for vehicles out on a trip, one in repair,
 *              then the same pickup drives in and backs into its bay ("returned")
 *   D  16.5–22 s  the document room: three filing cabinets, one drawer slides out, a folder lifts with its tag
 *   C  22–28 s    the warehouse plan: every rack, stock bars and a pick route, then the camera dives into one rack
 *              (the main scene draws that rack and makes it solid, which leads into the warehouse aisle).
 * Chapter C is built on its own clock (11–17 s); it plays C_SHIFT seconds later. Chapter D runs on 0–5.5 s.
 */
const D_START = 16.5, D_LEN = 5.5;
const C_SHIFT = D_START + D_LEN - 11;
export const BP_END = 17 + C_SHIFT;

type P3 = [number, number, number];
const INK = "#9ad6ff", DIM = "#5f9fe8", AMBER = "#fbbf24", MINT = "#6ee7b7", SKY = "#7dd3fc", RED = "#fca5a5";

class Sketch {
  pts: number[] = [];
  m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private put(x: number, y: number, z: number) {
    this.v.set(x, y, z).applyMatrix4(this.m);
    this.pts.push(this.v.x, this.v.y, this.v.z);
  }
  seg(a: P3, b: P3) {
    this.put(a[0], a[1], a[2]);
    this.put(b[0], b[1], b[2]);
  }
  poly(ps: P3[], closed = false) {
    for (let i = 0; i < ps.length - 1; i++) this.seg(ps[i], ps[i + 1]);
    if (closed) this.seg(ps[ps.length - 1], ps[0]);
  }
  edges(geo: THREE.BufferGeometry, thresh = 20) {
    const e = new THREE.EdgesGeometry(geo, thresh), a = e.attributes.position;
    for (let i = 0; i < a.count; i++) this.put(a.getX(i), a.getY(i), a.getZ(i));
    e.dispose();
    geo.dispose();
  }
  box(sx: number, sy: number, sz: number, at: P3, rz = 0, rx = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(at[0], at[1], at[2]);
    this.edges(g);
  }
  private circ(c: P3, r: number, axis: "x" | "y" | "z", a: number): P3 {
    const u = r * Math.cos(a), w = r * Math.sin(a);
    return axis === "x" ? [c[0], c[1] + u, c[2] + w] : axis === "y" ? [c[0] + u, c[1], c[2] + w] : [c[0] + u, c[1] + w, c[2]];
  }
  ring(c: P3, r: number, axis: "x" | "y" | "z", n = 32) {
    for (let i = 0; i < n; i++) this.seg(this.circ(c, r, axis, (i / n) * Math.PI * 2), this.circ(c, r, axis, ((i + 1) / n) * Math.PI * 2));
  }
  /** A (tapered) cylinder as two end rings and four side lines. */
  cyl(c: P3, r1: number, r2: number, len: number, axis: "x" | "y" | "z", n = 32) {
    const k = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const a: P3 = [...c], b: P3 = [...c];
    a[k] -= len / 2;
    b[k] += len / 2;
    this.ring(a, r1, axis, n);
    this.ring(b, r2, axis, n);
    for (let i = 0; i < 4; i++) this.seg(this.circ(a, r1, axis, (i * Math.PI) / 2), this.circ(b, r2, axis, (i * Math.PI) / 2));
  }
  /** A dimension: extension lines from a and b along `off`, the dimension line, and 45° ticks at both ends. */
  dim(a: P3, b: P3, off: P3, tick = 0.09) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), O = new THREE.Vector3(...off);
    const A2 = A.clone().add(O), B2 = B.clone().add(O);
    const t = B.clone().sub(A).normalize().add(O.clone().normalize()).normalize().multiplyScalar(tick);
    const arr = (v: THREE.Vector3): P3 => [v.x, v.y, v.z];
    this.seg(arr(A.clone().addScaledVector(O, 0.15)), arr(A.clone().addScaledVector(O, 1.2)));
    this.seg(arr(B.clone().addScaledVector(O, 0.15)), arr(B.clone().addScaledVector(O, 1.2)));
    this.seg(arr(A2), arr(B2));
    this.seg(arr(A2.clone().sub(t)), arr(A2.clone().add(t)));
    this.seg(arr(B2.clone().sub(t)), arr(B2.clone().add(t)));
  }
  /** Leader from a point on the drawing to a label: a small cross, a slanted stroke and a short shelf. */
  leader(p: P3, to: P3, side: 1 | -1) {
    const s = 0.05;
    this.seg([p[0] - s, p[1], p[2]], [p[0] + s, p[1], p[2]]);
    this.seg([p[0], p[1] - s, p[2]], [p[0], p[1] + s, p[2]]);
    const elbow: P3 = [to[0] - side * 0.3, to[1], to[2]];
    this.seg(p, elbow);
    this.seg(elbow, [to[0] - side * 0.04, to[1], to[2]]);
  }
}

interface Drawn {
  geo: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
  n: number;
  t0: number;
  t1: number;
  base: number;
  /** extra opacity over time (1 = as drawn) */
  f?: (t: number) => number;
}
interface Lab {
  sp: THREE.Sprite;
  t0: number;
  t1: number;
}

export function createBlueprints(
  scene: THREE.Scene,
  o: { font: string; racks: { x: number; z: number }[]; hero: number; RW: number; RD: number; LV: number[] },
) {
  const textures: THREE.Texture[] = [];
  const chA = new THREE.Group(), chB = new THREE.Group(), chG = new THREE.Group(), chD = new THREE.Group(), chC = new THREE.Group();
  scene.add(chA, chB, chG, chD, chC);
  const drawn = new Map<THREE.Group, Drawn[]>([[chA, []], [chB, []], [chG, []], [chD, []], [chC, []]]);
  const labs = new Map<THREE.Group, Lab[]>([[chA, []], [chB, []], [chG, []], [chD, []], [chC, []]]);

  const build = (sk: Sketch, parent: THREE.Object3D, ch: THREE.Group, color: string, base: number, t0: number, t1: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(sk.pts, 3));
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: base, toneMapped: false, depthWrite: false });
    parent.add(new THREE.LineSegments(geo, mat));
    const d: Drawn = { geo, mat, n: sk.pts.length / 3, t0, t1, base };
    drawn.get(ch)!.push(d);
    return d;
  };

  /* tag labels: a canvas-drawn plate (eyebrow + main line) on a sprite that always faces the camera */
  const label = (
    ch: THREE.Group,
    at: P3,
    eb: string,
    main: string,
    { color = INK, align = "left", h = 0.44, t0, t1 = 99, plate = true }: { color?: string; align?: "left" | "right" | "center"; h?: number; t0: number; t1?: number; plate?: boolean },
  ) => {
    const c = document.createElement("canvas"), g = c.getContext("2d")!;
    const ebF = `600 26px ${o.font}`, mF = `700 46px ${o.font}`;
    g.font = ebF;
    const w1 = eb ? g.measureText(eb).width : 0;
    g.font = mF;
    const w2 = main ? g.measureText(main).width : 0;
    const pad = plate ? 26 : 6, W = Math.ceil(Math.max(w1, w2) + pad * 2 + (plate ? 6 : 0)), H = main ? 124 : 56;
    c.width = W;
    c.height = H;
    if (plate) {
      g.beginPath();
      g.roundRect(1.5, 1.5, W - 3, H - 3, 14);
      g.fillStyle = "rgba(4,16,40,0.8)";
      g.fill();
      g.strokeStyle = color;
      g.globalAlpha = 0.55;
      g.lineWidth = 2;
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = color;
      g.fillRect(0, 22, 5, H - 44);
    }
    const x = pad + (plate ? 6 : 0);
    if (eb) {
      g.font = ebF;
      g.fillStyle = color;
      g.fillText(eb, x, main ? 42 : 38);
    }
    if (main) {
      g.font = mF;
      g.fillStyle = "#eef6ff";
      g.fillText(main, x, 100);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textures.push(tex);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
    sp.center.set(align === "left" ? 0 : align === "right" ? 1 : 0.5, align === "center" ? 0 : 0.5);
    sp.scale.set((h * W) / H, h, 1);
    sp.position.set(...at);
    sp.renderOrder = 10;
    ch.add(sp);
    labs.get(ch)!.push({ sp, t0, t1 });
  };

  /* the bright dot at the tip of the line being drawn */
  const dotC = document.createElement("canvas");
  dotC.width = dotC.height = 64;
  const dg = dotC.getContext("2d")!, grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(180,225,255,0.9)");
  grd.addColorStop(1, "rgba(120,190,255,0)");
  dg.fillStyle = grd;
  dg.fillRect(0, 0, 64, 64);
  const dotTex = new THREE.CanvasTexture(dotC);
  textures.push(dotTex);
  const dotMat = () => new THREE.SpriteMaterial({ map: dotTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const pen = new THREE.Sprite(dotMat());
  pen.renderOrder = 11;
  scene.add(pen);

  /* ---------- A: equipment ---------- */
  const drill = new Sketch();
  drill.m.makeRotationY(-0.42).premultiply(new THREE.Matrix4().makeTranslation(0.3, 0, 0.3));
  drill.m.multiply(new THREE.Matrix4().makeTranslation(-0.65, 0, 0));
  drill.cyl([0.05, 1.55, 0], 0.3, 0.3, 1.35, "x");
  drill.cyl([-0.69, 1.55, 0], 0.33, 0.33, 0.14, "x");
  drill.cyl([0.8, 1.55, 0], 0.24, 0.24, 0.16, "x");
  drill.cyl([1.09, 1.55, 0], 0.22, 0.15, 0.42, "x");
  drill.cyl([1.67, 1.55, 0], 0.035, 0.035, 0.75, "x", 12);
  for (let i = 0; i < 12; i++) drill.seg([1.32 + i * 0.058, 1.55 + (i % 2 ? 0.035 : -0.035), 0], [1.32 + (i + 1) * 0.058, 1.55 + (i % 2 ? -0.035 : 0.035), 0]);
  [-0.42, -0.32, -0.22].forEach((x) => drill.seg([x, 1.44, 0.3], [x, 1.66, 0.3]));
  drill.box(0.4, 1.0, 0.46, [-0.15, 0.85, 0], -0.22);
  drill.box(0.1, 0.22, 0.16, [0.17, 1.18, 0], -0.22);
  drill.box(1.05, 0.36, 0.64, [-0.2, 0.18, 0]);
  drill.seg([-0.72, 0.3, 0.321], [0.32, 0.3, 0.321]);
  [0.05, 0.13, 0.21].forEach((x) => drill.seg([x, 0.12, 0.321], [x + 0.05, 0.12, 0.321]));
  const drillM = drill.m.clone();
  const dp = (x: number, y: number, z: number): P3 => {
    const v = new THREE.Vector3(x, y, z).applyMatrix4(drillM);
    return [v.x, v.y, v.z];
  };

  const kit = new Sketch();
  // laptop, back left
  kit.m.compose(new THREE.Vector3(-3.7, 0, -2.7), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5), new THREE.Vector3(0.85, 0.85, 0.85));
  kit.box(2.2, 0.07, 1.5, [0, 0.035, 0]);
  kit.poly([[-0.9, 0.072, -0.6], [0.9, 0.072, -0.6], [0.9, 0.072, 0.08], [-0.9, 0.072, 0.08]], true);
  [-0.43, -0.26, -0.09].forEach((z) => kit.seg([-0.9, 0.072, z], [0.9, 0.072, z]));
  kit.poly([[-0.36, 0.072, 0.24], [0.36, 0.072, 0.24], [0.36, 0.072, 0.62], [-0.36, 0.072, 0.62]], true);
  {
    const g = new THREE.BoxGeometry(2.2, 1.45, 0.05);
    g.translate(0, 0.725, 0);
    g.rotateX(-0.28);
    g.translate(0, 0.07, -0.75);
    kit.edges(g);
    const s = Math.sin(-0.28), c = Math.cos(-0.28);
    const at = (x: number, y: number): P3 => [x, 0.07 + y * c - 0.027 * s, -0.75 + y * s + 0.027 * c];
    kit.poly([at(-0.98, 0.12), at(0.98, 0.12), at(0.98, 1.33), at(-0.98, 1.33)], true);
  }
  const lapTop = new THREE.Vector3(0, 1.45, -1.1).applyMatrix4(kit.m);
  // toolbox, back right
  kit.m.compose(new THREE.Vector3(2.5, 0, -3.1), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.45), new THREE.Vector3(0.85, 0.85, 0.85));
  kit.box(1.9, 0.85, 0.85, [0, 0.425, 0]);
  kit.box(1.95, 0.22, 0.9, [0, 0.96, 0]);
  [-0.55, 0.55].forEach((x) => kit.box(0.16, 0.2, 0.04, [x, 0.84, 0.46]));
  const arc: P3[] = [], arc2: P3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI, x = -0.45 * Math.cos(a), y = 1.07 + 0.3 * Math.sin(a);
    arc.push([x, y, -0.05]);
    arc2.push([x, y, 0.05]);
  }
  kit.poly(arc);
  kit.poly(arc2);
  const boxTop = new THREE.Vector3(0, 1.38, 0).applyMatrix4(kit.m);

  const annA = new Sketch();
  annA.dim(dp(-0.76, 0, 0.36), dp(2.05, 0, 0.36), [0.02, 0, 0.5]);
  annA.dim(dp(-0.95, 0, -0.1), dp(-0.95, 1.88, -0.1), [-0.36, 0, -0.1]);
  const tagA1: P3 = [lapTop.x - 0.2, lapTop.y + 0.7, lapTop.z];
  const tagA2: P3 = [boxTop.x - 0.15, boxTop.y + 1.05, boxTop.z];
  const chuck = dp(1.1, 1.77, 0), batt = dp(0.25, 0.36, 0.32);
  const tagD1: P3 = [chuck[0] + 0.7, chuck[1] + 0.75, chuck[2]], tagD2: P3 = [batt[0] + 1.25, batt[1] + 0.25, batt[2]];
  annA.leader(chuck, tagD1, 1);
  annA.leader(batt, tagD2, 1);
  annA.leader([lapTop.x, lapTop.y, lapTop.z], tagA1, -1);
  annA.leader([boxTop.x, boxTop.y, boxTop.z], tagA2, -1);

  build(drill, chA, chA, INK, 1, 0.25, 2.7);
  build(kit, chA, chA, DIM, 0.85, 1.1, 3.4);
  build(annA, chA, chA, DIM, 0.8, 2.6, 3.6);
  const lenMid = dp(0.65, 0, 0.98), hMid = dp(-1.48, 0.94, -0.2);
  label(chA, lenMid, "280 mm", "", { plate: false, align: "center", h: 0.2, t0: 3.3 });
  label(chA, hMid, "190 mm", "", { plate: false, align: "right", h: 0.2, t0: 3.3 });
  label(chA, tagD1, "EQ-0142", "สว่านไร้สาย 18V", { t0: 3.1 });
  label(chA, tagD2, "สถานะ", "พร้อมให้ยืม", { color: MINT, t0: 3.4 });
  label(chA, tagA1, "IT-0037", "โน้ตบุ๊ก", { align: "right", h: 0.4, t0: 3.6 });
  label(chA, tagA2, "TL-0210", "ชุดเครื่องมือช่าง", { align: "right", h: 0.4, t0: 3.8 });

  /* ---------- B: pickup truck ---------- */
  const truck = new THREE.Group();
  truck.scale.setScalar(0.82);
  chB.add(truck);
  const body = new Sketch();
  const sh = new THREE.Shape();
  sh.moveTo(-2.65, 0.45);
  sh.lineTo(-2.65, 1.08);
  sh.lineTo(-0.62, 1.08);
  sh.lineTo(-0.58, 1.76);
  sh.quadraticCurveTo(-0.55, 1.88, -0.4, 1.88);
  sh.lineTo(0.72, 1.88);
  sh.quadraticCurveTo(0.82, 1.88, 0.88, 1.8);
  sh.lineTo(1.36, 1.22);
  sh.lineTo(2.48, 1.1);
  sh.quadraticCurveTo(2.65, 1.08, 2.65, 0.9);
  sh.lineTo(2.65, 0.45);
  sh.lineTo(2.32, 0.45);
  sh.absarc(1.75, 0.45, 0.57, 0, Math.PI, false);
  sh.lineTo(-1.18, 0.45);
  sh.absarc(-1.75, 0.45, 0.57, 0, Math.PI, false);
  sh.lineTo(-2.65, 0.45);
  const ex = new THREE.ExtrudeGeometry(sh, { depth: 1.84, bevelEnabled: false, curveSegments: 10 });
  ex.translate(0, 0, -0.92);
  body.edges(ex, 25);
  [-0.925, 0.925].forEach((z) => {
    body.poly([[-0.48, 1.16, z], [-0.45, 1.72, z], [0.7, 1.72, z], [1.2, 1.18, z]], true);
    body.seg([0.22, 1.16, z], [0.22, 1.72, z]);
    body.seg([-0.5, 0.5, z], [-0.5, 1.16, z]);
    body.seg([0.22, 0.5, z], [0.22, 1.16, z]);
    body.seg([1.12, 0.5, z], [1.12, 1.16, z]);
    body.seg([-0.5, 0.5, z], [1.12, 0.5, z]);
    body.seg([-0.32, 1.02, z], [-0.14, 1.02, z]);
    body.seg([0.4, 1.02, z], [0.58, 1.02, z]);
  });
  body.poly([[-2.6, 1.08, -0.8], [-0.66, 1.08, -0.8], [-0.66, 1.08, 0.8], [-2.6, 1.08, 0.8]], true);
  [-0.6, 0.6].forEach((z) => body.box(0.06, 0.16, 0.42, [2.64, 0.95, z]));
  [0.62, 0.72, 0.82].forEach((y) => body.seg([2.655, y, -0.34], [2.655, y, 0.34]));
  [-0.8, 0.8].forEach((z) => body.box(0.05, 0.3, 0.18, [-2.655, 0.85, z]));
  [-1.0, 1.0].forEach((z) => body.box(0.18, 0.14, 0.06, [1.1, 1.32, z]));
  body.box(0.18, 0.2, 1.9, [2.7, 0.48, 0]);
  body.box(0.16, 0.18, 1.9, [-2.7, 0.46, 0]);
  build(body, truck, chB, INK, 1, 5.75, 8.3);

  const wheel = new Sketch();
  wheel.ring([0, 0, 0.14], 0.42, "z", 36);
  wheel.ring([0, 0, -0.14], 0.42, "z", 36);
  wheel.ring([0, 0, 0.15], 0.3, "z", 28);
  wheel.ring([0, 0, 0.15], 0.1, "z", 16);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, c = Math.cos(a) * 0.42, s = Math.sin(a) * 0.42;
    wheel.seg([c, s, -0.14], [c, s, 0.14]);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    wheel.seg([Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.15], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.15]);
  }
  const wheelGeo = new THREE.BufferGeometry();
  wheelGeo.setAttribute("position", new THREE.Float32BufferAttribute(wheel.pts, 3));
  const wheelMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, toneMapped: false, depthWrite: false });
  drawn.get(chB)!.push({ geo: wheelGeo, mat: wheelMat, n: wheel.pts.length / 3, t0: 7.2, t1: 8.6, base: 1 });
  const wheels = [[1.75, 0.83], [-1.75, 0.83], [1.75, -0.83], [-1.75, -0.83]].map(([x, z]) => {
    const w = new THREE.LineSegments(wheelGeo, wheelMat);
    w.position.set(x, 0.42, z);
    if (z < 0) w.rotation.y = Math.PI;
    truck.add(w);
    return w;
  });

  const S = 0.82, tp = (x: number, y: number, z: number): P3 => [x * S, y * S, z * S];
  const annB = new Sketch();
  annB.dim(tp(-2.78, 0, 0.95), tp(2.78, 0, 0.95), [0, 0, 0.55]);
  annB.dim(tp(2.8, 0, -0.95), tp(2.8, 1.88, -0.95), [0.5, 0, 0]);
  const plate = tp(-2.66, 0.66, 0.35), roof = tp(0.15, 1.88, 0.3), nose = tp(2.66, 0.95, 0.6);
  const tagB1: P3 = [plate[0] + 0.35, plate[1] + 1.7, plate[2]];
  const tagB2: P3 = [roof[0] + 0.5, roof[1] + 0.8, roof[2]];
  const tagB3: P3 = [nose[0] + 0.55, nose[1] + 1.25, nose[2] + 0.5];
  annB.leader(plate, tagB1, -1);
  annB.leader(roof, tagB2, 1);
  annB.leader(nose, tagB3, 1);
  build(annB, chB, chB, DIM, 0.8, 8.0, 9.0);
  label(chB, [0, 0, 1.55 * S + 0.55], "5,280 mm", "", { plate: false, align: "center", h: 0.2, t0: 8.7, t1: 9.9 });
  label(chB, [2.8 * S + 0.58, 0.94 * S, -0.95 * S], "1,860 mm", "", { plate: false, align: "left", h: 0.2, t0: 8.7, t1: 9.9 });
  label(chB, tagB1, "ทะเบียน", "1กข 1234 กรุงเทพฯ", { align: "right", t0: 8.5, t1: 9.9 });
  label(chB, tagB2, "เลขไมล์", "48,210 กม.", { t0: 8.75, t1: 9.9 });
  label(chB, tagB3, "ภาษี · ประกัน", "ต่ออายุ 12 ม.ค.", { color: AMBER, t0: 9.0, t1: 9.9 });

  /* ---------- G: car park ---------- */
  const GW = 2.7, GD = 5.2, GX = [-6.75, -4.05, -1.35, 1.35, 4.05, 6.75], GZ = 2.6 + GD / 2;
  type GK = "sedan" | "suv" | "pickup" | "van" | "truck";
  const car = (sk: Sketch, kind: GK) => {
    const L = { sedan: 4, suv: 4.2, pickup: 4.4, van: 4.4, truck: 4.6 }[kind], W = kind === "truck" ? 1.95 : 1.75;
    if (kind === "sedan") (sk.box(L, 0.55, W, [0, 0.48, 0]), sk.box(2.0, 0.45, W - 0.2, [-0.2, 0.98, 0]));
    if (kind === "suv") (sk.box(L, 0.7, W, [0, 0.62, 0]), sk.box(2.6, 0.55, W - 0.15, [-0.3, 1.25, 0]));
    if (kind === "pickup") (sk.box(L, 0.65, W, [0, 0.62, 0]), sk.box(2.0, 0.6, W - 0.15, [0.5, 1.25, 0]));
    if (kind === "van") sk.box(L, 1.6, W, [0, 1.05, 0]);
    if (kind === "truck") (sk.box(1.5, 1.5, W, [1.55, 1.15, 0]), sk.box(2.9, 1.9, W + 0.05, [-0.75, 1.35, 0]));
    for (const x of [L * 0.31, -L * 0.31]) for (const z of [-W / 2, W / 2]) sk.ring([x, 0.3, z], 0.3, "z", 18);
  };
  // driveway edges, bay lines, wheel stops, carport posts / beam / roof outline for both rows
  const lot = new Sketch();
  lot.seg([-9.6, 0.02, -2.6], [9.6, 0.02, -2.6]);
  lot.seg([-9.6, 0.02, 2.6], [9.6, 0.02, 2.6]);
  for (const side of [-1, 1]) {
    const back = side * (2.6 + GD), xa = GX[0] - GW / 2, xb = GX[5] + GW / 2;
    for (let k = 0; k <= GX.length; k++) lot.seg([xa + k * GW, 0.02, side * 2.6], [xa + k * GW, 0.02, back]);
    lot.seg([xa, 0.02, back], [xb, 0.02, back]);
    GX.forEach((x) => lot.seg([x - 0.7, 0.05, back - side * 0.5], [x + 0.7, 0.05, back - side * 0.5]));
    for (let x = xa; x <= xb + 0.01; x += GW * 2) lot.seg([x, 0, back], [x, 2.7, back]);
    lot.poly([[xa - 0.2, 2.7, back], [xb + 0.2, 2.7, back], [xb + 0.2, 2.45, side * 2.8], [xa - 0.2, 2.45, side * 2.8]], true);
  }
  [-6, -1.5, 3, 7.5].forEach((x) => lot.poly([[x - 0.3, 0.02, -0.35], [x + 0.2, 0.02, 0], [x - 0.3, 0.02, 0.35]]));
  // parked vehicles, nose toward the driveway; empty bays are vehicles out on a trip, and south bay 1 is the pickup's
  const cars = new Sketch();
  const ROWN: (GK | null)[] = ["sedan", null, "van", "suv", "sedan", "truck"];
  const ROWS: (GK | null)[] = [null, "sedan", "van", "suv", null, "pickup"];
  const rotY = (a: number) => new THREE.Matrix4().makeRotationY(a);
  ROWN.forEach((k, i) => {
    if (!k) return;
    cars.m.makeTranslation(GX[i], 0, -GZ + 0.2).multiply(rotY(-Math.PI / 2));
    car(cars, k);
  });
  ROWS.forEach((k, i) => {
    if (!k) return;
    cars.m.makeTranslation(GX[i], 0, GZ - 0.2).multiply(rotY(Math.PI / 2));
    car(cars, k);
  });
  const outline = (sk: Sketch, x: number, z: number) => sk.poly([[x - 0.95, 0.03, z - 2.2], [x + 0.95, 0.03, z - 2.2], [x + 0.95, 0.03, z + 2.2], [x - 0.95, 0.03, z + 2.2]], true);
  const ghosts = new Sketch(), home = new Sketch();
  outline(ghosts, GX[1], -GZ);
  outline(ghosts, GX[4], GZ);
  outline(home, GX[0], GZ);
  build(lot, chG, chG, DIM, 0.9, 11.1, 12.7);
  build(cars, chG, chG, INK, 1, 11.7, 13.5);
  build(ghosts, chG, chG, SKY, 0.95, 12.8, 13.3);
  const homeD = build(home, chG, chG, MINT, 0.95, 12.8, 13.3);
  homeD.f = (t) => 1 - ramp(t, 15.3, 15.8);
  // the pickup from chapter B comes back: in along the driveway, then backs into its bay
  const gTruck = new THREE.Group();
  chG.add(gTruck);
  const gt = new Sketch();
  car(gt, "pickup");
  const gtGeo = new THREE.BufferGeometry();
  gtGeo.setAttribute("position", new THREE.Float32BufferAttribute(gt.pts, 3));
  gTruck.add(new THREE.LineSegments(gtGeo, new THREE.LineBasicMaterial({ color: MINT, transparent: true, toneMapped: false, depthWrite: false })));
  label(chG, [GX[1], 1.0, -GZ], "2ขค 5678 · ออกใช้งาน", "กลับ 17:00 น.", { color: SKY, align: "center", h: 0.95, t0: 13.3, t1: 16.1 });
  label(chG, [GX[2], 3.0, -GZ], "3คง 9012 · ซ่อม", "รออะไหล่", { color: AMBER, align: "center", h: 0.95, t0: 13.55, t1: 16.1 });
  label(chG, [GX[4], 1.2, GZ], "4จฉ 3456 · ออกใช้งาน", "ไปไซต์งาน บางนา", { color: SKY, align: "center", h: 0.95, t0: 13.8, t1: 16.1 });
  label(chG, [GX[0], 2.6, GZ], "1กข 1234 · คืนรถแล้ว", "48,260 กม.", { color: MINT, align: "center", h: 1.0, t0: 15.75 });
  const bez2 = (a: number[], b: number[], c: number[], k: number) => a.map((_, i) => (1 - k) * (1 - k) * a[i] + 2 * (1 - k) * k * b[i] + k * k * c[i]);

  /* ---------- D: document room (own clock 0–5.5 s) ---------- */
  const KW = 1.62, KH = 2.16, KD = 0.92, DW = 0.48, DH = 0.46, KX = [-1.95, 0, 1.95], HERO_M = 7;
  const slot = (m: number) => [(m % 3 - 1) * (DW + 0.03), 0.08 + KH - 0.13 - DH / 2 - Math.floor(m / 3) * (DH + 0.04)] as const;
  const rect = (sk: Sketch, cx: number, cy: number, w: number, h: number, z: number) =>
    sk.poly([[cx - w / 2, cy - h / 2, z], [cx + w / 2, cy - h / 2, z], [cx + w / 2, cy + h / 2, z], [cx - w / 2, cy + h / 2, z]], true);
  const cabs = new Sketch(), signs = new Sketch();
  KX.forEach((x0, ci) => {
    cabs.box(KW, KH, KD, [x0, KH / 2 + 0.08, 0]);
    cabs.box(KW - 0.06, 0.08, KD - 0.06, [x0, 0.04, 0]);
    for (let m = 0; m < 12; m++) {
      const [x, y] = slot(m), z = KD / 2 + 0.003;
      rect(cabs, x0 + x, y, DW - 0.03, DH - 0.03, z);
      if (ci === 1 && m === HERO_M) continue; // the hero drawer is drawn on its own, so it can slide out
      rect(cabs, x0 + x, y + 0.06, 0.28, 0.15, z);
      rect(cabs, x0 + x, y - 0.12, 0.2, 0.03, z);
    }
    rect(signs, x0, KH + 0.37, KW - 0.04, 0.46, KD / 2 - 0.1);
    signs.seg([x0 - KW / 2 + 0.25, KH + 0.1, KD / 2 - 0.1], [x0 - KW / 2 + 0.25, KH + 0.14, KD / 2 - 0.1]);
    signs.seg([x0 + KW / 2 - 0.25, KH + 0.1, KD / 2 - 0.1], [x0 + KW / 2 - 0.25, KH + 0.14, KD / 2 - 0.1]);
  });
  build(cabs, chD, chD, INK, 1, D_START + 0.1, D_START + 1.9);
  build(signs, chD, chD, DIM, 0.9, D_START + 1.2, D_START + 2.0);
  const [hx, hy] = slot(HERO_M);
  const heroDrawer = new THREE.Group();
  heroDrawer.position.set(hx, hy, KD / 2);
  chD.add(heroDrawer);
  const hd = new Sketch();
  hd.box(DW - 0.03, DH - 0.03, 0.045, [0, 0, 0.0225]);
  rect(hd, 0, 0.06, 0.28, 0.15, 0.047);
  hd.box(0.2, 0.03, 0.04, [0, -0.12, 0.065]);
  hd.box(DW - 0.06, DH - 0.12, KD - 0.1, [0, -0.03, -(KD - 0.1) / 2]);
  build(hd, heroDrawer, chD, MINT, 1, D_START + 1.0, D_START + 1.9);
  const fl = new Sketch();
  for (let k = 0; k < 9; k++) {
    const z = -0.1 - k * 0.075;
    rect(fl, 0, -0.04, DW - 0.12, DH - 0.18, z);
    rect(fl, -0.12 + (k % 4) * 0.08, (DH - 0.18) / 2 - 0.02, 0.07, 0.04, z);
  }
  build(fl, heroDrawer, chD, DIM, 0.85, D_START + 2.4, D_START + 3.0);
  // the folder that lifts out of the drawer and turns to the camera
  const lift = new THREE.Group();
  heroDrawer.add(lift);
  const lf = new Sketch();
  rect(lf, 0, 0, DW - 0.1, DH - 0.16, 0);
  rect(lf, -0.04, (DH - 0.16) / 2 + 0.03, 0.12, 0.06, 0);
  for (let k = 0; k < 4; k++) lf.seg([-0.15, 0.08 - k * 0.055, 0.001], [0.12 - (k % 2) * 0.08, 0.08 - k * 0.055, 0.001]);
  build(lf, lift, chD, MINT, 1, D_START + 2.9, D_START + 3.2);
  const liftFill = new THREE.Mesh(
    new THREE.PlaneGeometry(DW - 0.1, DH - 0.16),
    new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  );
  liftFill.position.z = -0.002;
  lift.add(liftFill);
  const dx = (i: number) => KX[i];
  label(chD, [dx(0), KH + 0.37, KD / 2 - 0.05], "PO", "ใบสั่งซื้อ", { align: "center", h: 0.34, t0: D_START + 1.8, plate: true });
  label(chD, [dx(1), KH + 0.37, KD / 2 - 0.05], "REQ", "ใบเบิก", { align: "center", h: 0.34, t0: D_START + 1.9, plate: true });
  label(chD, [dx(2), KH + 0.37, KD / 2 - 0.05], "REP", "ใบแจ้งซ่อม", { align: "center", h: 0.34, t0: D_START + 2.0, plate: true });
  label(chD, [dx(0), 0.9, KD / 2 + 0.3], "ค้างรับสินค้า", "3 ใบ", { color: AMBER, align: "center", h: 0.3, t0: D_START + 1.9, t1: D_START + 3.4 });
  label(chD, [dx(2), 1.3, KD / 2 + 0.3], "เลยกำหนดซ่อม", "1 ใบ", { color: RED, align: "center", h: 0.3, t0: D_START + 2.0, t1: D_START + 3.4 });
  label(chD, [hx + 0.05, hy + 1.32, KD / 2 + 1.45], "REQ-2026-0221 · ใบเบิก", "จ่ายครบแล้ว · บิลแนบ 2 ไฟล์", { color: MINT, align: "center", h: 0.24, t0: D_START + 3.7 });

  /* ---------- C: warehouse plan ---------- */
  const { racks, hero, RW, RD, LV } = o;
  const plan = new Sketch();
  const X0 = -12, X1 = 12, Z0 = -9, Z1 = 9;
  plan.poly([[X0, 0.02, -1.3], [X0, 0.02, Z0], [X1, 0.02, Z0], [X1, 0.02, Z1], [X0, 0.02, Z1], [X0, 0.02, 1.3]]);
  plan.poly([[X0, 0.9, -1.3], [X0, 0.9, Z0], [X1, 0.9, Z0], [X1, 0.9, Z1], [X0, 0.9, Z1], [X0, 0.9, 1.3]]);
  ([[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1], [X0, -1.3], [X0, 1.3]] as const).forEach(([x, z]) => plan.seg([x, 0.02, z], [x, 0.9, z]));
  racks.forEach((r, ri) => {
    if (ri === hero) return;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => plan.box(0.07, 2.3, 0.07, [r.x + sx * (RW / 2 - 0.04), 1.15, r.z + sz * (RD / 2 - 0.04)]));
    LV.forEach((y) => plan.box(RW, 0.05, RD, [r.x, y, r.z]));
  });
  [-4.4, 0, 4.4].forEach((z) => [-8, -3.5, 1, 5.5].forEach((x) => plan.poly([[x - 0.25, 0.02, z - 0.3], [x + 0.15, 0.02, z], [x - 0.25, 0.02, z + 0.3]])));
  build(plan, chC, chC, DIM, 0.9, 11.05, 13.3);
  const route = new Sketch();
  const ROUTE: P3[] = [[-13.4, 0.04, 0], [0, 0.04, 0], [0, 0.04, -1.55]];
  route.poly(ROUTE);
  const routeD = build(route, chC, chC, MINT, 1, 13.0, 13.7);
  const runner = new THREE.Sprite(dotMat());
  runner.scale.setScalar(0.9);
  runner.renderOrder = 11;
  chC.add(runner);

  const bars = racks.map((r, ri) => ({ r, ri, lv: ri === hero ? 0.55 : 0.2 + ((ri * 37) % 11) / 11 * 0.8, delay: 12.3 + ((r.x + 9) / 18) * 0.6 + ((r.z + 6.6) / 13.2) * 0.4 }));
  const LOW = racks.findIndex((r) => r.x === 4.5 && r.z === 2.2);
  bars[LOW].lv = 0.08;
  const barMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const barMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), barMat, bars.length);
  const cOk = new THREE.Color("#4f9bff"), cLow = new THREE.Color(AMBER), cHero = new THREE.Color("#a8deff");
  bars.forEach((b, i) => barMesh.setColorAt(i, b.ri === hero ? cHero : i === LOW ? cLow : cOk));
  chC.add(barMesh);
  const rackAt = (x: number, z: number) => racks.find((r) => r.x === x && r.z === z)!;
  const zoneOf = (z: number) => "ABCD"[[-6.6, -2.2, 2.2, 6.6].indexOf(z)];
  const tagFor = (x: number, z: number, eb: string, main: string, color = INK) => {
    const r = rackAt(x, z), b = bars[racks.indexOf(r)];
    label(chC, [r.x, 2.45 + 0.35 + b.lv * 2.6 + 0.25, r.z], eb, main, { color, align: "center", h: 1.6, t0: 13.2, t1: 14.5 });
  };
  tagFor(-9, -6.6, "A-01", "คงเหลือ 128 ชิ้น");
  tagFor(4.5, 2.2, "C-04 · ใกล้หมด", "เหลือ 6 ชิ้น", AMBER);
  tagFor(-4.5, 6.6, "D-02", "พื้นที่ใช้ 92%");
  [-6.6, -2.2, 2.2, 6.6].forEach((z) => label(chC, [X0 + 0.6, 0.05, z], `โซน ${zoneOf(z)}`, "", { plate: false, align: "left", h: 1.3, t0: 12.2, t1: 14.6 }));
  const hr = racks[hero];
  // above the rack, so it stays clear of the sign-in card on the right
  const heroTag: P3 = [hr.x - 0.35, 2.75, hr.z + 0.3];
  const heroAnn = new Sketch();
  const heroBox: P3 = [hr.x - 0.85, LV[1] + 0.35, hr.z + 0.42];
  heroAnn.seg([heroBox[0] - 0.05, heroBox[1], heroBox[2]], [heroBox[0] + 0.05, heroBox[1], heroBox[2]]);
  heroAnn.seg([heroBox[0], heroBox[1] - 0.05, heroBox[2]], [heroBox[0], heroBox[1] + 0.05, heroBox[2]]);
  heroAnn.seg(heroBox, [heroTag[0], heroTag[1], heroTag[2]]);
  const heroD = build(heroAnn, chC, chC, INK, 0.9, 15.0, 15.5);
  label(chC, heroTag, `${zoneOf(hr.z)}-03 · ชั้น 2`, "สายไฟ VCT · 48 ม้วน", { align: "center", h: 0.42, t0: 15.3 });

  /* ---------- per frame ---------- */
  const tmp = new THREE.Vector3(), m4 = new THREE.Object3D();
  const along = (pts: P3[], s: number, out: THREE.Vector3) => {
    const L: number[] = [];
    let tot = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]);
      L.push(d);
      tot += d;
    }
    let k = s * tot;
    for (let i = 0; i < L.length; i++) {
      if (k <= L[i] || i === L.length - 1) {
        const u = Math.min(1, k / L[i]);
        return out.set(lerp(pts[i][0], pts[i + 1][0], u), pts[i][1] + 0.1, lerp(pts[i][2], pts[i + 1][2], u));
      }
      k -= L[i];
    }
    return out;
  };

  function update(time: number) {
    let t = time;
    const on = t < BP_END;
    chA.visible = on && t < 5.5;
    chB.visible = on && t >= 5.5 && t < 11;
    chG.visible = on && t >= 11 && t < D_START;
    chD.visible = on && t >= D_START && t < D_START + D_LEN;
    chC.visible = on && t >= D_START + D_LEN;
    pen.visible = false;
    if (!on) return;
    const ch = chA.visible ? chA : chB.visible ? chB : chG.visible ? chG : chD.visible ? chD : chC;
    if (ch === chC) t -= C_SHIFT; // chapter C runs on its own 11–17 s clock
    let penSet = false;
    // chapter-end fades: the truck's notes clear before it drives off; the plan clears as the camera dives in
    const fadeB = 1 - ramp(t, 9.8, 10.2), fadeC = 1 - ramp(t, 14.6, 15.6);
    drawn.get(ch)!.forEach((d, i) => {
      const p = eio(ramp(t, d.t0, d.t1)), cnt = Math.floor((d.n / 2) * p) * 2;
      d.geo.setDrawRange(0, cnt);
      let f = 1;
      if (ch === chB && i >= 2) f = fadeB;
      if (ch === chC && d !== routeD && d !== heroD) f = fadeC;
      if (ch === chC && d === routeD) f = 1 - ramp(t, 15.0, 15.8);
      if (d.f) f *= d.f(t);
      d.mat.opacity = d.base * f;
      // the pen follows the main drawing of the chapter while it is being drawn
      if (!penSet && p > 0 && p < 1 && cnt > 0 && i === 0) {
        const a = d.geo.attributes.position as THREE.BufferAttribute;
        tmp.fromBufferAttribute(a, cnt - 1);
        const parent = ch === chB ? truck : ch === chD && i > 1 ? heroDrawer : ch;
        parent.updateMatrixWorld();
        tmp.applyMatrix4(parent.matrixWorld);
        pen.position.copy(tmp);
        pen.scale.setScalar(ch === chC ? 1.1 : 0.42);
        pen.visible = true;
        penSet = true;
      }
    });
    labs.get(ch)!.forEach((l) => {
      (l.sp.material as THREE.SpriteMaterial).opacity = ramp(t, l.t0, l.t0 + 0.45) * (1 - ramp(t, l.t1, l.t1 + 0.35));
    });
    // a slow glow pulse once everything is drawn
    if (ch === chA) drawn.get(chA)![0].mat.opacity = 1 - 0.25 * ramp(t, 4.2, 5.2) * (0.5 + 0.5 * Math.sin(t * 7));

    if (ch === chB) {
      const k = ramp(t, 9.85, 11), dist = 7.5 * k * k; // world units, speeding up
      truck.position.x = dist;
      const spin = dist / S / 0.42;
      wheels.forEach((w) => (w.rotation.z = w.rotation.y ? spin : -spin));
    }
    if (ch === chG) {
      const bx = GX[0], k1 = eio(ramp(t, 13.5, 14.8)), k2 = eio(ramp(t, 14.8, 15.8));
      if (k2 <= 0) {
        gTruck.position.set(lerp(-15, bx + 3.2, k1), 0, 0.4);
        gTruck.rotation.y = 0;
      } else {
        const [x, , z] = bez2([bx + 3.2, 0, 0.4], [bx + 0.2, 0, 0.6], [bx, 0, GZ - 0.2], k2);
        gTruck.position.set(x, 0, z);
        gTruck.rotation.y = (Math.PI / 2) * k2;
      }
    }
    if (ch === chD) {
      // the drawer slides out, then one folder rises, turns to face the viewer and comes forward
      const pull = eio(ramp(t, D_START + 2.0, D_START + 2.8));
      heroDrawer.position.z = KD / 2 + pull * 0.72;
      const up = eio(ramp(t, D_START + 3.1, D_START + 3.9));
      lift.position.set(0, -0.04 + up * 0.9, -0.32 + up * 1.0);
      lift.rotation.set(-0.08 * (1 - up), -0.6 * up, 0);
      lift.scale.setScalar(1 + up * 0.9);
      (liftFill.material as THREE.MeshBasicMaterial).opacity = 0.14 * ramp(t, D_START + 3.0, D_START + 3.4);
    }
    if (ch === chC) {
      const fb = 1 - ramp(t, 14.4, 15.2);
      barMat.opacity = 0.6 * fb;
      barMesh.visible = fb > 0;
      bars.forEach((b, i) => {
        const h = Math.max(0.0001, eout(ramp(t, b.delay, b.delay + 0.9)) * (0.35 + b.lv * 2.6));
        m4.position.set(b.r.x, 2.45 + h / 2, b.r.z);
        m4.scale.set(0.28, h, 0.28);
        m4.updateMatrix();
        barMesh.setMatrixAt(i, m4.matrix);
      });
      barMesh.instanceMatrix.needsUpdate = true;
      const rk = ramp(t, 13.6, 14.9);
      runner.visible = rk > 0 && t < 15.6;
      along(ROUTE, eio(rk), runner.position);
      (runner.material as THREE.SpriteMaterial).opacity = 1 - ramp(t, 15.0, 15.6);
    }
  }

  /** Camera for the blueprint chapters (t < BP_END). */
  function camera(t: number, cam: THREE.PerspectiveCamera) {
    let P: number[], T: number[], fov = 36;
    if (t < 5.5) {
      const u = eio(ramp(t, 0, 5.5)), a = lerp(0.78, 0.32, u), r = lerp(10.2, 8.4, u);
      T = [0, 0.95, -0.5];
      P = [Math.sin(a) * r, lerp(4.4, 3.1, u), T[2] + Math.cos(a) * r];
    } else if (t < 11) {
      const u = eio(ramp(t, 5.5, 11)), a = lerp(1.05, 0.5, u), r = lerp(11.8, 10.2, u);
      T = [-0.45, 0.85, 0];
      P = [Math.sin(a) * r, lerp(3.8, 2.5, u), Math.cos(a) * r];
    } else if (t < D_START) {
      const u = eio(ramp(t, 11, D_START)), a = lerp(-0.32, 0.02, u), r = lerp(29, 25, u);
      T = [-0.3, 0.4, 0.8];
      P = [T[0] + Math.sin(a) * r, lerp(17, 14, u), T[2] + Math.cos(a) * r];
      fov = 32;
    } else if (t < D_START + D_LEN) {
      // front of the three cabinets, then in on the drawer that slides out
      const u = eio(ramp(t, D_START, D_START + 3.6));
      // ends at a three-quarter view from the left, so the drawer can be seen sliding out and the folder rising
      T = [lerp(0, 0.15, u), lerp(1.3, hy + 0.5, u), lerp(0, 0.9, u)];
      P = [lerp(2.6, -2.6, u), lerp(2.6, hy + 1.5, u), lerp(11, 4.6, u)];
      fov = 34;
    } else {
      t -= C_SHIFT;
      const u1 = eio(ramp(t, 11, 13.9)), u2 = eio(ramp(t, 13.9, 17));
      const hi = [lerp(-8, 2, u1), lerp(31, 27, u1), lerp(24, 21, u1)];
      P = [lerp(hi[0], 3.3, u2), lerp(hi[1], 2.5, u2), lerp(hi[2], 3.7, u2)];
      T = [0, lerp(0, 1.2, u2), lerp(0.6, -2.2, u2)];
      fov = lerp(38, 34, u2);
    }
    cam.position.set(P[0], P[1], P[2]);
    cam.fov = fov;
    cam.updateProjectionMatrix();
    cam.lookAt(T[0], T[1], T[2]);
  }

  return {
    update,
    camera,
    dispose: () => textures.forEach((x) => x.dispose()),
  };
}
