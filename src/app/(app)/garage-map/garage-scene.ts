import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Garage map scene (v1.51): an orthographic miniature of the company car park. Every active vehicle has a bay, grouped
 * by department along double rows that face a driveway; the model follows the vehicle type (sedan, SUV, pickup, van,
 * truck, motorcycle). A vehicle out on a trip leaves an outline in its bay; only problems carry colour (in repair,
 * overdue back, documents or service due). Drag pans, wheel / pinch zooms, the view snaps to four sides.
 */
export type CarState = "in" | "out" | "late" | "repair";
export type DocState = "ok" | "soon" | "overdue";
export type CarKind = "sedan" | "suv" | "pickup" | "van" | "truck" | "moto";

export interface GVehicle {
  id: string;
  plate: string;
  province: string;
  title: string;
  type: string;
  dept: string;
  state: CarState;
  doc: DocState;
  mileage: number | null;
  trip: { id: string; docNo: string; driver: string; dest: string; departText: string; returnText: string } | null;
  repair: { id: string; docNo: string; symptom: string; status: string } | null;
  reminders: { label: string; text: string; state: DocState }[];
}
export interface Bay {
  idx: number;
  x: number;
  z: number;
  face: 1 | -1;
  kind: CarKind;
  v: GVehicle;
}
export interface Run {
  dept: string;
  x: number;
  z: number;
  bays: number[];
  out: number;
  issues: number;
}

export function carKind(type: string): CarKind {
  const t = type.toLowerCase();
  if (/กระบะ|pick ?up|แค็บ|แคบ/.test(t)) return "pickup";
  if (/ตู้|van/.test(t)) return "van";
  if (/บรรทุก|truck|6 ล้อ|หกล้อ|10 ล้อ/.test(t)) return "truck";
  if (/จักรยานยนต์|มอเตอร์ไซ|motor/.test(t)) return "moto";
  if (/suv|ppv|อเนกประสงค์/.test(t)) return "suv";
  return "sedan";
}

const BW = 3.1, BD = 6.6, DRIVE = 7, GAP = 1.6, LEFT = 6.5, RIGHT = 1.6;

export function layoutGarage(vehicles: GVehicle[]) {
  const list = [...vehicles].sort((a, b) => a.dept.localeCompare(b.dept, "th") || a.plate.localeCompare(b.plate, "th"));
  const N = Math.max(1, list.length);
  // keep a department in one row when it fits: start a new row rather than split it
  const place = (per: number) => {
    const cell: [number, number][] = [];
    let r = 0, c = 0;
    for (let i = 0; i < list.length; ) {
      let j = i;
      while (j < list.length && list[j].dept === list[i].dept) j++;
      if (c > 0 && j - i <= per && c + (j - i) > per) (r++, (c = 0));
      for (; i < j; i++) {
        if (c === per) (r++, (c = 0));
        cell.push([r, c++]);
      }
    }
    return { cell, rows: r + 1 };
  };
  // the narrowest row length (3–10 bays) that needs the fewest rows
  let perRow = 10, best = place(10);
  for (let per = Math.min(10, Math.max(3, Math.ceil(N / 2))); per < 10; per++) {
    const p = place(per);
    if (Math.ceil(p.rows / 2) <= Math.ceil(best.rows / 2)) {
      perRow = per;
      best = p;
      break;
    }
  }
  const cell = best.cell, rowsN = Math.max(1, best.rows);
  const mods = Math.ceil(rowsN / 2);
  const MOD = 2 * BD + DRIVE;
  const depth = mods * MOD + (mods - 1) * GAP;
  const rowW = perRow * BW;
  const width = rowW + LEFT + RIGHT;
  const x0 = -width / 2 + LEFT; // left edge of the first bay
  const rowZ = (rr: number) => {
    const mz = -depth / 2 + Math.floor(rr / 2) * (MOD + GAP) + MOD / 2; // driveway centre of this module
    return rr % 2 ? mz + DRIVE / 2 + BD / 2 : mz - DRIVE / 2 - BD / 2;
  };
  const bays: Bay[] = list.map((v, i) => {
    const [rr, cc] = cell[i], row = rr % 2;
    return {
      idx: i,
      x: x0 + (cc + 0.5) * BW,
      z: rowZ(rr),
      face: row ? -1 : 1,
      kind: carKind(v.type),
      v,
    };
  });
  // a department label over each run of neighbouring bays in one row
  const runs: Run[] = [];
  bays.forEach((b, i) => {
    const prev = runs[runs.length - 1];
    if (prev && prev.dept === b.v.dept && Math.abs(bays[i - 1].z - b.z) < 0.01) prev.bays.push(i);
    else runs.push({ dept: b.v.dept, x: 0, z: b.z, bays: [i], out: 0, issues: 0 });
  });
  for (const r of runs) {
    r.x = (bays[r.bays[0]].x + bays[r.bays[r.bays.length - 1]].x) / 2;
    r.out = r.bays.filter((i) => bays[i].v.state === "out" || bays[i].v.state === "late").length;
    r.issues = r.bays.filter((i) => isIssue(bays[i].v)).length;
  }
  const drives = Array.from({ length: mods }, (_, m) => -depth / 2 + m * (MOD + GAP) + MOD / 2);
  // every bay position in every row, parked or not, for the painted lines
  const rowsZ = Array.from({ length: rowsN }, (_, rr) => ({ z: rowZ(rr), face: (rr % 2 ? -1 : 1) as 1 | -1 }));
  return { bays, runs, drives, rowsZ, perRow, width: width + 1, depth: depth + 2, x0, rowW };
}
export type GarageLayout = ReturnType<typeof layoutGarage>;
export const isIssue = (v: GVehicle) => v.state === "late" || v.state === "repair" || v.doc !== "ok";

/* vehicle models, built along +x (nose at +x) */
const DIM: Record<CarKind, { L: number; W: number; clr: number; h: number; r: number; wx: [number, number] }> = {
  sedan: { L: 4.4, W: 1.78, clr: 0.22, h: 0.6, r: 0.33, wx: [1.38, -1.35] },
  suv: { L: 4.7, W: 1.9, clr: 0.32, h: 0.78, r: 0.38, wx: [1.5, -1.45] },
  pickup: { L: 5.2, W: 1.86, clr: 0.36, h: 0.72, r: 0.38, wx: [1.72, -1.6] },
  van: { L: 5.3, W: 1.9, clr: 0.28, h: 1.2, r: 0.35, wx: [1.85, -1.75] },
  truck: { L: 6.1, W: 2.1, clr: 0.45, h: 0.35, r: 0.45, wx: [2.1, -1.85] },
  moto: { L: 2.0, W: 0.4, clr: 0.32, h: 0.42, r: 0.3, wx: [0.7, -0.7] },
};
/** Height of the model (for labels and markers). */
export const carTop = (k: CarKind) => ({ sedan: 1.36, suv: 1.74, pickup: 1.76, van: 2.1, truck: 2.95, moto: 1.15 })[k];

type Mats = { body: THREE.MeshStandardMaterial; glass: THREE.Material; tire: THREE.Material; trim: THREE.Material; head: THREE.Material; tail: THREE.Material };
const geoCache = new Map<string, THREE.BufferGeometry>();
const rbox = (l: number, h: number, w: number, r = 0.12) => {
  const key = `${l}|${h}|${w}|${r}`;
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = new RoundedBoxGeometry(l, h, w, 2, Math.min(r, h / 2 - 0.001, w / 2 - 0.001))));
  return g;
};
const wheelGeo = (r: number) => {
  const key = `w${r}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, 0.26, 20);
    g.rotateX(Math.PI / 2);
    geoCache.set(key, g);
  }
  return g;
};

function buildCar(kind: CarKind, m: Mats) {
  const d = DIM[kind], g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const base = d.clr + d.h / 2, top = d.clr + d.h;
  if (kind === "truck") {
    add(rbox(d.L - 0.2, 0.3, d.W - 0.5, 0.05), m.trim, -0.1, d.clr + 0.15); // chassis
    add(rbox(1.75, 1.6, d.W, 0.16), m.body, 2.05, d.clr + 0.3 + 0.8);
    add(rbox(0.06, 0.62, d.W - 0.3, 0.02), m.glass, 2.93, d.clr + 0.3 + 1.15);
    add(rbox(4.0, 2.15, d.W + 0.04, 0.06), m.body, -0.85, d.clr + 0.3 + 1.075);
  } else if (kind === "moto") {
    add(rbox(1.3, 0.34, 0.32, 0.1), m.body, 0, base + 0.1);
    add(rbox(0.6, 0.12, 0.36, 0.05), m.trim, -0.25, top + 0.1);
    add(rbox(0.1, 0.55, 0.08, 0.03), m.trim, 0.62, top + 0.05);
  } else {
    add(rbox(d.L, d.h, d.W, kind === "van" ? 0.22 : 0.16), m.body, 0, base);
    if (kind === "sedan") add(rbox(2.25, 0.5, d.W - 0.22, 0.18), m.glass, -0.2, top + 0.24);
    if (kind === "suv") add(rbox(2.85, 0.62, d.W - 0.16, 0.18), m.glass, -0.35, top + 0.3);
    if (kind === "pickup") {
      add(rbox(2.25, 0.66, d.W - 0.14, 0.18), m.glass, 0.45, top + 0.32);
      add(rbox(1.95, 0.04, d.W - 0.3, 0.02), m.trim, -1.5, top + 0.01);
    }
    if (kind === "van") {
      add(rbox(4.75, 0.5, d.W + 0.02, 0.14), m.glass, -0.2, top + 0.24);
      add(rbox(4.9, 0.14, d.W, 0.07), m.body, -0.15, top + 0.55);
    }
  }
  // lights
  if (kind !== "moto") {
    const front = kind === "truck" ? 2.95 : d.L / 2, back = kind === "truck" ? -2.87 : -d.L / 2;
    const ly = kind === "truck" ? d.clr + 0.55 : base + d.h * 0.18;
    for (const s of [-1, 1]) {
      add(rbox(0.05, 0.12, 0.3, 0.02), m.head, front + 0.005, ly, s * (d.W / 2 - 0.28));
      add(rbox(0.05, 0.14, 0.24, 0.02), m.tail, back - 0.005, ly, s * (d.W / 2 - 0.25));
    }
  }
  for (const x of d.wx) for (const s of kind === "moto" ? [0] : [-1, 1]) add(wheelGeo(d.r), m.tire, x, d.r, s * (d.W / 2 - 0.12));
  if (kind === "truck") for (const s of [-1, 1]) add(wheelGeo(d.r), m.tire, -1.0, d.r, s * (d.W / 2 - 0.12));
  return g;
}

const PALETTE = {
  light: { floor: "#e8edf5", plinth: "#c6d0e1", lane: "#ffffff", drive: "#dde4ef", post: "#9aa8c0", body: "#ffffff", glass: "#33425f", tire: "#2a3346", trim: "#8f9bb3", warn: "#f59e0b", bad: "#ef4444", out: "#38bdf8", brand: "#2563eb", hemi: 1.9, sun: 1.7 },
  dark: { floor: "#1b263c", plinth: "#0e1628", lane: "#3b4a6b", drive: "#18223a", post: "#55658a", body: "#aab7d0", glass: "#0f1729", tire: "#0b1020", trim: "#55658a", warn: "#f59e0b", bad: "#f05252", out: "#38bdf8", brand: "#6b97fa", hemi: 1.25, sun: 1.1 },
};

export function createGarage(canvas: HTMLCanvasElement, labelsEl: HTMLElement, L: GarageLayout, on: { pick: (bay: Bay | null) => void }) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8e0ee, 1.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(14, 30, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const ext = Math.max(L.width, L.depth) * 0.62;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 120 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  const M = {
    floor: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
    plinth: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    drive: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
    lane: new THREE.MeshBasicMaterial(),
    post: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }),
    glass: new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.35 }),
    tire: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
    head: new THREE.MeshBasicMaterial({ color: "#fff4cf" }),
    tail: new THREE.MeshBasicMaterial({ color: "#ef4444" }),
    marker: new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    door: new THREE.MeshBasicMaterial(),
    sel: new THREE.LineBasicMaterial(),
    hover: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 }),
    hit: new THREE.MeshBasicMaterial({ visible: false }),
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(L.width, L.depth), M.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const plinth = new THREE.Mesh(new RoundedBoxGeometry(L.width + 0.8, 0.8, L.depth + 0.8, 2, 0.25), M.plinth);
  plinth.position.y = -0.41;
  scene.add(plinth);

  // driveways, bay lines, wheel stops, carport posts and beams
  const flat = (w: number, d: number, x: number, z: number, mat: THREE.Material, y = 0.004) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const xMid = L.x0 + L.rowW / 2;
  for (const dz of L.drives) {
    flat(L.width - 0.6, DRIVE, 0, dz, M.drive);
    for (let x = L.x0 + 1.5; x < L.x0 + L.rowW - 1; x += 5) {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.45);
      s.lineTo(0.35, 0);
      s.lineTo(-0.5, 0.45);
      s.lineTo(-0.25, 0);
      const a = new THREE.Mesh(new THREE.ShapeGeometry(s), M.lane);
      a.rotation.x = -Math.PI / 2;
      a.position.set(x, 0.008, dz);
      scene.add(a);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, DRIVE - 1.2), M.door);
    door.position.set(-L.width / 2 + 0.3, 0.03, dz);
    scene.add(door);
  }
  const posts: THREE.Matrix4[] = [], beams: THREE.Matrix4[] = [];
  const o = new THREE.Object3D();
  const laneMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.01, 1), M.lane, L.rowsZ.length * (L.perRow + 2));
  let li = 0;
  const lane = (x: number, z: number, sx: number, sz: number) => {
    o.position.set(x, 0.009, z);
    o.scale.set(sx, 1, sz);
    o.rotation.set(0, 0, 0);
    o.updateMatrix();
    laneMesh.setMatrixAt(li++, o.matrix);
  };
  const stops = new THREE.InstancedMesh(rbox(0.16, 0.12, 1.5, 0.04), M.trim, L.rowsZ.length * L.perRow);
  stops.castShadow = true;
  const roofMat = new THREE.MeshStandardMaterial({ color: "#bcd3f5", transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  const roofs = new THREE.Group();
  let si = 0;
  const xa = L.x0, x1 = L.x0 + L.rowW;
  for (const { z, face } of L.rowsZ) {
    const back = z - face * (BD / 2);
    for (let k = 0; k <= L.perRow; k++) lane(xa + k * BW, z, 0.09, BD);
    lane((xa + x1) / 2, back, x1 - xa, 0.09);
    for (let k = 0; k < L.perRow; k++) {
      o.position.set(xa + (k + 0.5) * BW, 0.06, back + face * 0.55);
      o.scale.set(1, 1, 1);
      o.rotation.set(0, Math.PI / 2, 0);
      o.updateMatrix();
      stops.setMatrixAt(si++, o.matrix);
    }
    // carport: a post every two bays on the back line, a beam along it and a clear roof sloping toward the driveway
    o.rotation.set(0, 0, 0);
    for (let x = xa; x <= x1 + 0.01; x += BW * 2) {
      o.position.set(x, 1.4, back - face * 0.15);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
      posts.push(o.matrix.clone());
    }
    o.position.set((xa + x1) / 2, 2.85, back - face * 0.15);
    o.scale.set(x1 - xa + 0.3, 0.14, 0.18);
    o.updateMatrix();
    beams.push(o.matrix.clone());
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(x1 - xa + 0.4, BD * 0.92), roofMat);
    roof.rotation.x = -Math.PI / 2 + face * 0.1;
    roof.position.set((xa + x1) / 2, 2.98 - 0.25, back + face * BD * 0.46);
    roofs.add(roof);
  }
  stops.count = si;
  laneMesh.count = li;
  scene.add(laneMesh, stops);
  const postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.08, 2.8, 12), M.post, Math.max(1, posts.length));
  posts.forEach((m, i) => postMesh.setMatrixAt(i, m));
  const beamMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), M.post, Math.max(1, beams.length));
  beams.forEach((m, i) => beamMesh.setMatrixAt(i, m));
  postMesh.castShadow = beamMesh.castShadow = true;
  const carport = new THREE.Group();
  carport.add(postMesh, beamMesh, roofs);
  scene.add(carport);

  // vehicles: a model per bay; a vehicle out on a trip leaves a footprint outline instead
  const bodies: THREE.MeshStandardMaterial[] = [];
  const cars: THREE.Group[] = [], ghosts: THREE.LineSegments[] = [], tints: THREE.Mesh[] = [], hits: THREE.Mesh[] = [], markers: THREE.Mesh[] = [];
  L.bays.forEach((b, i) => {
    const body = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 });
    bodies.push(body);
    const car = buildCar(b.kind, { body, glass: M.glass, tire: M.tire, trim: M.trim, head: M.head, tail: M.tail });
    car.position.set(b.x, 0, b.z + b.face * 0.25);
    car.rotation.y = b.face > 0 ? -Math.PI / 2 : Math.PI / 2;
    car.visible = b.v.state === "in" || b.v.state === "repair";
    scene.add(car);
    cars.push(car);
    const d = DIM[b.kind];
    const gEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(d.W + 0.1, 0.02, d.L + 0.1));
    const ghost = new THREE.LineSegments(gEdges, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 }));
    ghost.position.set(b.x, 0.02, b.z + b.face * 0.25);
    ghost.visible = !car.visible;
    scene.add(ghost);
    ghosts.push(ghost);
    const tint = flat(BW - 0.3, BD - 0.4, b.x, b.z, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false }), 0.012);
    tint.visible = !car.visible;
    tints.push(tint);
    const h = new THREE.Mesh(new THREE.BoxGeometry(BW - 0.1, 2.4, BD - 0.2), M.hit);
    h.position.set(b.x, 1.2, b.z);
    h.userData.bay = i;
    scene.add(h);
    hits.push(h);
    if (b.v.doc !== "ok") {
      const mk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 28), M.marker.clone());
      mk.position.set(b.x, (car.visible ? carTop(b.kind) : 0.2) + 0.35, b.z + b.face * 0.25);
      mk.userData.bay = i;
      scene.add(mk);
      markers.push(mk);
    }
  });

  const selEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(BW - 0.05, 3.3, BD - 0.05));
  const selLine = new THREE.LineSegments(selEdges, M.sel), hoverLine = new THREE.LineSegments(selEdges, M.hover);
  selLine.visible = hoverLine.visible = false;
  scene.add(selLine, hoverLine);

  /* theme */
  let P = PALETTE.light;
  const C: Record<string, THREE.Color> = {};
  let sel = -1, hover = -1, needs = true;
  function paint() {
    L.bays.forEach((b, i) => {
      bodies[i].color.copy(i === sel ? C.brand : b.v.state === "repair" ? C.warn : C.body);
      const late = b.v.state === "late";
      (ghosts[i].material as THREE.LineBasicMaterial).color.copy(i === sel ? C.brand : late ? C.bad : C.out);
      (tints[i].material as THREE.MeshBasicMaterial).color.copy(late ? C.bad : C.out);
    });
    for (const m of markers) (m.material as THREE.MeshStandardMaterial).color.copy(L.bays[m.userData.bay].v.doc === "overdue" ? C.bad : C.warn);
    needs = true;
  }
  function setTheme(dark: boolean) {
    P = dark ? PALETTE.dark : PALETTE.light;
    for (const k of ["floor", "plinth", "lane", "drive", "post", "body", "glass", "tire", "trim", "warn", "bad", "out", "brand"] as const) C[k] = new THREE.Color(P[k]);
    hemi.intensity = P.hemi;
    sun.intensity = P.sun;
    M.floor.color.copy(C.floor);
    M.plinth.color.copy(C.plinth);
    M.drive.color.copy(C.drive);
    M.lane.color.copy(C.lane);
    M.post.color.copy(C.post);
    M.glass.color.copy(C.glass);
    M.tire.color.copy(C.tire);
    M.trim.color.copy(C.trim);
    M.door.color.copy(C.brand);
    M.sel.color.copy(C.brand);
    M.hover.color.copy(C.brand);
    paint();
  }

  /* camera: orthographic, snapped to four sides (same feel as the warehouse map) */
  const TILT3D = 0.62, TILT2D = 1.53, AZ3D = 0.5;
  let azBase = 0, view: "3d" | "2d" = "3d", hh = 14;
  const S = { az: AZ3D, el: TILT3D, zoom: 1, tx: 0, tz: 0 };
  const T = { ...S };
  const KEYS = Object.keys(S) as (keyof typeof S)[];
  const clampZ = (z: number) => Math.min(4.5, Math.max(0.6, z));
  const clampT = (t: typeof S) => {
    t.tx = Math.min(L.width / 2 + 1, Math.max(-L.width / 2 - 1, t.tx));
    t.tz = Math.min(L.depth / 2 + 1, Math.max(-L.depth / 2 - 1, t.tz));
  };
  function applyCamera() {
    const ce = Math.cos(S.el);
    camera.position.set(S.tx + ce * Math.sin(S.az) * 90, Math.sin(S.el) * 90, S.tz + ce * Math.cos(S.az) * 90);
    camera.zoom = S.zoom;
    camera.updateProjectionMatrix();
    camera.lookAt(S.tx, 0, S.tz);
  }
  let W = 1, H = 1;
  function resize(w: number, h: number) {
    if (!w || !h) return;
    W = w;
    H = h;
    renderer.setSize(w, h, false);
    const a = w / h;
    hh = Math.max(L.depth * 0.6, (L.width * 0.6) / a, 9);
    Object.assign(camera, { top: hh, bottom: -hh, left: -hh * a, right: hh * a });
    camera.updateProjectionMatrix();
    needs = true;
  }
  const setAz = () => (T.az = azBase + (view === "3d" ? AZ3D : 0));
  function pan(dx: number, dy: number) {
    const u = (2 * hh) / (S.zoom * H), se = Math.sin(S.el);
    S.tx += -Math.cos(S.az) * dx * u + (-Math.sin(S.az) * dy * u) / se;
    S.tz += Math.sin(S.az) * dx * u + (-Math.cos(S.az) * dy * u) / se;
    clampT(S);
    T.tx = S.tx;
    T.tz = S.tz;
    needs = true;
  }
  function lookAtPoint(x: number, z: number, zoom: number, dx = 0, dy = 0) {
    const u = (2 * hh) / (zoom * H), se = Math.sin(T.el);
    const rx = Math.cos(T.az), rz = -Math.sin(T.az), fx = -Math.sin(T.az), fz = -Math.cos(T.az);
    T.tx = x - rx * dx * u - (fx * dy * u) / se;
    T.tz = z - rz * dx * u - (fz * dy * u) / se;
    T.zoom = clampZ(zoom);
    clampT(T);
  }
  let inset = { dx: 0, dy: 0 };

  /* labels: department badges far away, plates close up */
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const labels: { el: HTMLElement; pos: THREE.Vector3; kind: "run" | "plate" | "door"; ref: number }[] = [];
  const addLabel = (el: HTMLElement, pos: [number, number, number], kind: "run" | "plate" | "door", ref = -1) => {
    el.classList.add("wh-lb");
    labelsEl.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(...pos), kind, ref });
  };
  L.runs.forEach((r) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wh-zl";
    const parked = r.bays.length - r.out;
    b.innerHTML = `<b>${r.bays.length}</b><span>${esc(r.dept)}</span><small>จอด ${parked}${r.out ? ` · <i class="o">ออก ${r.out}</i>` : ""}${r.issues ? ` · <i class="w">ต้องดูแล ${r.issues}</i>` : ""}</small>`;
    b.setAttribute("aria-label", `${r.dept} ซูมเข้าไปดู`);
    b.addEventListener("click", () => lookAtPoint(r.x, r.z, Math.min(2.4, Math.max(1.6, 16 / (r.bays.length * BW)))));
    addLabel(b, [r.x, 4.1, r.z], "run");
  });
  L.bays.forEach((b, i) => {
    const s = document.createElement("span");
    s.className = "wh-rl";
    const dot = b.v.state === "late" || b.v.doc === "overdue" ? "x" : b.v.state === "repair" || b.v.doc === "soon" ? "w" : b.v.state === "out" ? "o" : "";
    s.innerHTML = `${esc(b.v.plate)}${dot ? `<span class="wh-dot ${dot}"></span>` : ""}`;
    const parked = b.v.state === "in" || b.v.state === "repair";
    addLabel(s, [b.x, parked ? carTop(b.kind) + 0.35 : 0.4, b.z + b.face * 0.25], "plate", i);
  });
  L.drives.forEach((dz) => {
    const dl = document.createElement("span");
    dl.className = "wh-dl";
    dl.textContent = "ทางเข้า-ออก";
    addLabel(dl, [-L.width / 2 + 0.4, 0.05, dz - DRIVE / 2 + 0.6], "door");
  });
  const v3 = new THREE.Vector3();
  function placeLabels() {
    const near = S.zoom >= 1.5;
    for (const l of labels) {
      const show = l.kind === "run" ? !near : l.kind === "plate" ? near || l.ref === sel || l.ref === hover : true;
      l.el.hidden = !show;
      if (!show) continue;
      if (l.kind === "plate") l.el.classList.toggle("on", l.ref === sel);
      v3.copy(l.pos).project(camera);
      l.el.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px) translate(-50%, -100%)`;
    }
  }

  function select(i: number, fly = true) {
    sel = i;
    if (i < 0) selLine.visible = false;
    else {
      const b = L.bays[i];
      selLine.visible = true;
      selLine.position.set(b.x, 1.65, b.z);
      if (fly) lookAtPoint(b.x, b.z, Math.max(T.zoom, 1.9), inset.dx, inset.dy);
    }
    hoverLine.visible = hover >= 0 && hover !== sel;
    paint();
  }

  /* pointer */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitAt(e: PointerEvent) {
    const b = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(hits, false)[0];
    return h ? (h.object.userData.bay as number) : -1;
  }
  const ptrs = new Map<number, { x: number; y: number }>();
  let down: { x: number; y: number } | null = null, moved = false, pinch0 = 0, zoom0 = 1;
  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      down = { x: e.clientX, y: e.clientY };
      moved = false;
    }
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
      zoom0 = S.zoom;
      moved = true;
    }
  };
  const onMove = (e: PointerEvent) => {
    const p = ptrs.get(e.pointerId);
    if (!p) {
      const h = hitAt(e);
      if (h !== hover) {
        hover = h;
        hoverLine.visible = h >= 0 && h !== sel;
        if (h >= 0) hoverLine.position.set(L.bays[h].x, 1.65, L.bays[h].z);
        canvas.style.cursor = h >= 0 ? "pointer" : "";
        needs = true;
      }
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      T.zoom = S.zoom = clampZ((zoom0 * Math.hypot(a.x - b.x, a.y - b.y)) / pinch0);
      needs = true;
      return;
    }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) moved = true;
    if (moved) {
      pan(dx, dy);
      canvas.style.cursor = "grabbing";
    }
  };
  const onUp = (e: PointerEvent) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size) return;
    if (!moved && down && e.type === "pointerup") {
      const h = hitAt(e);
      if (h >= 0) {
        select(h);
        on.pick(L.bays[h]);
      } else if (sel >= 0) on.pick(null);
    }
    down = null;
    canvas.style.cursor = "";
  };
  const onLeave = () => {
    if (hover >= 0 && !ptrs.size) {
      hover = -1;
      hoverLine.visible = false;
      needs = true;
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    T.zoom = clampZ(T.zoom * Math.exp(-e.deltaY * 0.0016));
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  /* render only while something changes; markers bob gently unless motion is reduced */
  let last = performance.now(), raf = 0, alive = true;
  const markerY = markers.map((m) => m.position.y);
  function loop(now: number) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moving = false;
    const a = reduce ? 1 : 1 - Math.exp(-dt * 7);
    for (const k of KEYS) {
      const d = T[k] - S[k];
      if (Math.abs(d) > 1e-4) {
        S[k] += d * a;
        moving = true;
      } else S[k] = T[k];
    }
    if (markers.length && !reduce) {
      markers.forEach((m, i) => (m.position.y = markerY[i] + Math.sin(now * 0.003 + i) * 0.08));
      moving = true;
    }
    if ((moving || needs) && !document.hidden) {
      applyCamera();
      renderer.render(scene, camera);
      placeLabels();
      needs = false;
    }
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return {
    resize,
    setTheme,
    select,
    setView(v: "3d" | "2d") {
      view = v;
      T.el = v === "3d" ? TILT3D : TILT2D;
      carport.visible = v === "3d";
      needs = true;
      setAz();
    },
    rotate(dir: number) {
      azBase += (dir * Math.PI) / 2;
      setAz();
    },
    zoomBy(f: number) {
      T.zoom = clampZ(T.zoom * f);
    },
    fit() {
      Object.assign(T, { zoom: 1, tx: 0, tz: 0 });
    },
    setInset(dx: number, dy: number) {
      inset = { dx, dy };
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      labels.forEach((l) => l.el.remove());
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry && ![...geoCache.values()].includes(m.geometry)) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      geoCache.forEach((g) => g.dispose());
      geoCache.clear();
      renderer.dispose();
    },
  };
}

export type Garage = ReturnType<typeof createGarage>;
