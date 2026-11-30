import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Warehouse map scene (v1.49): an orthographic "miniature" of the stores. Each storage location is a zone with its
 * code painted on the floor; its materials and equipment sit on auto-laid-out racks (the register knows the location,
 * not the shelf). Only problems carry colour; a box's height shows how full a material is. Drag pans, wheel / pinch
 * zooms, the view snaps to four sides, and a search can fly to a rack and draw the route from the door.
 */
export type ItemState = "ok" | "low" | "out" | "loan" | "repair" | "bad";
export interface WhItem {
  id: string;
  kind: "mat" | "eq";
  code: string;
  name: string;
  href: string;
  zone: number;
  state: ItemState;
  /** materials: 0–1 how full; equipment: ignored */
  fill: number;
  /** issues in the last 30 days (materials) */
  picks: number;
  qtyText: string;
  stateText: string;
}
export interface WhZone {
  code: string;
  name: string;
}
export interface Slot {
  loc: string;
  lv: number;
  b: number;
  item: WhItem | null;
  idx: number; // instance index (-1 when empty)
}
export interface Rack {
  code: string;
  zone: number;
  x: number;
  z: number;
  face: number;
  aisleZ: number;
  slots: Slot[];
  low: number;
  out: number;
}
export interface ZoneInfo extends WhZone {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
  racks: Rack[];
  count: number;
  low: number;
  out: number;
}

const RW = 4.2, RD = 1.1, LEVELS = [0.1, 0.9, 1.7], PAIR = 7.6, ZW = 16.4, COLX = 10.2;
const PALETTE = {
  light: { floor: "#f3f6fb", plinth: "#c9d3e3", zone: "#e4eaf4", rack: "#8e9cb5", bin: "#ffffff", mark: "#c3cee0", lo: "#e1e9fa", hi: "#1e3fae", warn: "#f59e0b", bad: "#ef4444", loan: "#7cc4ff", brand: "#2563eb", hemi: 1.9, sun: 1.7 },
  dark: { floor: "#1b263c", plinth: "#0e1628", zone: "#212d47", rack: "#55658a", bin: "#8a99b8", mark: "#2f3e5e", lo: "#2a3654", hi: "#8db1ff", warn: "#f59e0b", bad: "#f05252", loan: "#38bdf8", brand: "#6b97fa", hemi: 1.25, sun: 1.1 },
};

export function layoutWarehouse(zonesIn: WhZone[], items: WhItem[]) {
  const zones: ZoneInfo[] = zonesIn.map((z) => ({ ...z, x: 0, z: 0, w: ZW, d: 0, top: 0, racks: [], count: 0, low: 0, out: 0 }));
  const byZone = zones.map((_, i) => items.filter((it) => it.zone === i));
  const colZ = [0, 0];
  zones.forEach((z, i) => {
    const n = Math.max(1, Math.ceil(byZone[i].length / 6));
    const rows = Math.ceil(n / 3), pairs = Math.ceil(rows / 2);
    z.d = pairs * PAIR + 0.4;
    const col = i % 2;
    z.x = col ? COLX : -COLX;
    z.top = colZ[col];
    z.z = z.top + z.d / 2;
    colZ[col] += z.d + 2;
  });
  // centre the whole floor on 0 and leave room at the front for the door
  const depth = Math.max(colZ[0], colZ[1]) - 2;
  const shift = -depth / 2 - 1.5;
  zones.forEach((z) => {
    z.top += shift;
    z.z += shift;
  });
  const front = depth / 2 + 1.5;
  let idx = 0;
  const racks: Rack[] = [];
  zones.forEach((z, zi) => {
    const list = byZone[zi];
    z.count = list.length;
    const n = Math.max(1, Math.ceil(list.length / 6));
    for (let k = 0; k < n; k++) {
      const ri = Math.floor(k / 3), c = k % 3, p = Math.floor(ri / 2), r = ri % 2;
      const aisleZ = z.top + 0.2 + 2.95 + p * PAIR;
      const rack: Rack = { code: `${z.code}-${String(k + 1).padStart(2, "0")}`, zone: zi, x: z.x + (c - 1) * 5, z: aisleZ + (r ? 2.4 : -2.4), face: r ? -1 : 1, aisleZ, slots: [], low: 0, out: 0 };
      for (let lv = 0; lv < 3; lv++)
        for (let b = 0; b < 2; b++) {
          const it = list[k * 6 + lv * 2 + b] ?? null;
          const slot: Slot = { loc: `${rack.code}-${lv + 1}${b ? "B" : "A"}`, lv, b, item: it, idx: it ? idx++ : -1 };
          if (it?.state === "out" || it?.state === "bad") rack.out++;
          if (it?.state === "low" || it?.state === "repair") rack.low++;
          rack.slots.push(slot);
        }
      z.low += rack.low;
      z.out += rack.out;
      z.racks.push(rack);
      racks.push(rack);
    }
  });
  return { zones, racks, count: idx, width: 2 * (COLX + ZW / 2) + 2, depth: depth + 3, front };
}

export type Layout = ReturnType<typeof layoutWarehouse>;

export function createWarehouse(
  canvas: HTMLCanvasElement,
  labelsEl: HTMLElement,
  L: Layout,
  on: { pick: (rack: Rack | null, slot: Slot | null) => void; zone: (z: ZoneInfo) => void },
) {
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
  sun.position.set(12, 30, 20);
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
    zone: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
    rack: new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15 }),
    bin: new THREE.MeshStandardMaterial({ roughness: 0.7 }),
    marker: new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    door: new THREE.MeshBasicMaterial(),
    dot: new THREE.MeshBasicMaterial(),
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
  const letters: { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; text: string }[] = [];
  for (const z of L.zones) {
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(z.w, z.d), M.zone);
    tile.rotation.x = -Math.PI / 2;
    tile.position.set(z.x, 0.004, z.z);
    tile.receiveShadow = true;
    scene.add(tile);
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 128;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(z.x, 0.008, z.top + 0.2 + 2.95);
    scene.add(m);
    letters.push({ cv, tex, text: z.code });
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(4, 0.05, 0.5), M.door);
  door.position.set(0, 0.03, L.depth / 2 - 0.3);
  scene.add(door);

  const R = L.racks;
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 2.42, 0.08), M.rack, Math.max(1, R.length * 4));
  const boards = new THREE.InstancedMesh(new RoundedBoxGeometry(RW, 0.05, RD, 1, 0.02), M.rack, Math.max(1, R.length * 3));
  posts.castShadow = boards.castShadow = boards.receiveShadow = true;
  const o = new THREE.Object3D();
  const hits: THREE.Mesh[] = [], markers: THREE.Mesh[] = [];
  R.forEach((r, i) => {
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], k) => {
      o.position.set(r.x + sx * (RW / 2 - 0.04), 1.21, r.z + sz * (RD / 2 - 0.04));
      o.updateMatrix();
      posts.setMatrixAt(i * 4 + k, o.matrix);
    });
    LEVELS.forEach((y, k) => {
      o.position.set(r.x, y, r.z);
      o.updateMatrix();
      boards.setMatrixAt(i * 3 + k, o.matrix);
    });
    const h = new THREE.Mesh(new THREE.BoxGeometry(RW + 0.1, 2.5, RD + 0.1), M.hit);
    h.position.set(r.x, 1.25, r.z);
    h.userData.rack = i;
    scene.add(h);
    hits.push(h);
    if (r.out || r.low) {
      const mk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 28), M.marker.clone());
      mk.position.set(r.x, 2.5, r.z);
      mk.userData.rack = i;
      scene.add(mk);
      markers.push(mk);
    }
  });
  scene.add(posts, boards);

  // one rounded box per stocked slot: materials are wide bins whose height follows how full they are; equipment
  // are crates (a flat tile when the piece is out on loan)
  const slotOf: { rack: number; slot: Slot }[] = [];
  const bins = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.05), M.bin, Math.max(1, L.count));
  bins.castShadow = bins.receiveShadow = true;
  R.forEach((r, ri) =>
    r.slots.forEach((s) => {
      if (!s.item) return;
      const it = s.item;
      const eq = it.kind === "eq";
      const h = eq ? (it.state === "loan" ? 0.05 : 0.62) : it.state === "out" ? 0.05 : 0.1 + 0.55 * it.fill;
      o.position.set(r.x + (s.b ? 1.02 : -1.02), LEVELS[s.lv] + 0.025 + h / 2, r.z);
      o.scale.set(eq ? 0.95 : 1.78, h, eq ? 0.8 : 0.86);
      o.updateMatrix();
      bins.setMatrixAt(s.idx, o.matrix);
      bins.setColorAt(s.idx, new THREE.Color(1, 1, 1));
      slotOf[s.idx] = { rack: ri, slot: s };
    }),
  );
  bins.count = L.count;
  scene.add(bins);

  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(RW + 0.32, 2.66, RD + 0.32));
  const selLine = new THREE.LineSegments(edges, M.sel), hoverLine = new THREE.LineSegments(edges, M.hover);
  selLine.visible = hoverLine.visible = false;
  scene.add(selLine, hoverLine);
  const MAXDOTS = 400;
  const dots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 16), M.dot, MAXDOTS);
  dots.count = 0;
  scene.add(dots);
  let pathPts: number[][] = [];

  /* theme */
  let P = PALETTE.light;
  const C: Record<string, THREE.Color> = {};
  let mode: "status" | "heat" = "status";
  let selRack = -1, selSlot: Slot | null = null, hoverRack = -1;
  const maxPicks = Math.max(1, ...L.racks.flatMap((r) => r.slots.map((s) => s.item?.picks ?? 0)));
  function paint() {
    L.racks.forEach((r) =>
      r.slots.forEach((s) => {
        const it = s.item;
        if (!it) return;
        let col: THREE.Color;
        if (s === selSlot) col = C.brand;
        else if (mode === "heat") col = it.kind === "eq" ? C.bin : C.lo.clone().lerp(C.hi, Math.pow(it.picks / maxPicks, 0.75));
        else col = it.state === "out" || it.state === "bad" ? C.bad : it.state === "low" || it.state === "repair" ? C.warn : it.state === "loan" ? C.loan : C.bin;
        bins.setColorAt(s.idx, col);
      }),
    );
    if (bins.instanceColor) bins.instanceColor.needsUpdate = true;
    for (const m of markers) {
      m.visible = mode === "status";
      (m.material as THREE.MeshStandardMaterial).color.copy(L.racks[m.userData.rack].out ? C.bad : C.warn);
    }
    needs = true;
  }
  function setTheme(dark: boolean) {
    P = dark ? PALETTE.dark : PALETTE.light;
    for (const k of ["floor", "plinth", "zone", "rack", "bin", "lo", "hi", "warn", "bad", "loan", "brand"] as const) C[k] = new THREE.Color(P[k]);
    hemi.intensity = P.hemi;
    sun.intensity = P.sun;
    M.floor.color.copy(C.floor);
    M.plinth.color.copy(C.plinth);
    M.zone.color.copy(C.zone);
    M.rack.color.copy(C.rack);
    M.door.color.copy(C.brand);
    M.dot.color.copy(C.brand);
    M.sel.color.copy(C.brand);
    M.hover.color.copy(C.brand);
    for (const l of letters) {
      const g = l.cv.getContext("2d")!;
      g.clearRect(0, 0, 512, 128);
      g.fillStyle = P.mark;
      let size = 110;
      g.font = `700 ${size}px ui-monospace, monospace`;
      while (g.measureText(l.text).width > 490 && size > 30) g.font = `700 ${(size -= 6)}px ui-monospace, monospace`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(l.text, 256, 70);
      l.tex.needsUpdate = true;
    }
    paint();
  }

  /* camera: orthographic, snapped to four sides */
  const TILT3D = 0.6, TILT2D = 1.53, AZ3D = 0.55;
  let azBase = 0, view: "3d" | "2d" = "3d", hh = 14, needs = true;
  const S = { az: AZ3D, el: TILT3D, zoom: 1, tx: 0, tz: 0.6 };
  const T = { ...S };
  const KEYS = Object.keys(S) as (keyof typeof S)[];
  const clampZ = (z: number) => Math.min(4.5, Math.max(0.6, z));
  const clampT = (t: typeof S) => {
    t.tx = Math.min(L.width / 2 + 1, Math.max(-L.width / 2 - 1, t.tx));
    t.tz = Math.min(L.depth / 2 + 2, Math.max(-L.depth / 2 - 1, t.tz));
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
    hh = Math.max(L.depth * 0.56, (L.width * 0.62) / a, 12);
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
  /** Put a point at a screen offset from the centre (dx right, dy up, px) at the given zoom. */
  function lookAtPoint(x: number, z: number, zoom: number, dx = 0, dy = 0) {
    const u = (2 * hh) / (zoom * H), se = Math.sin(T.el);
    const rx = Math.cos(T.az), rz = -Math.sin(T.az), fx = -Math.sin(T.az), fz = -Math.cos(T.az);
    T.tx = x - rx * dx * u - (fx * dy * u) / se;
    T.tz = z - rz * dx * u - (fz * dy * u) / se;
    T.zoom = clampZ(zoom);
    clampT(T);
  }
  let inset = { dx: 0, dy: 0 };

  /* labels: zone badges far away, rack codes close up */
  const labels: { el: HTMLElement; pos: THREE.Vector3; kind: "zone" | "rack" | "door"; ref: number }[] = [];
  const addLabel = (el: HTMLElement, pos: [number, number, number], kind: "zone" | "rack" | "door", ref = -1) => {
    el.classList.add("wh-lb");
    labelsEl.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(...pos), kind, ref });
  };
  L.zones.forEach((z, zi) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wh-zl";
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    b.innerHTML = `<b>${esc(z.code)}</b><span>${esc(z.name)}</span><small>${z.count} รายการ${z.low ? ` · <i class="w">เฝ้าระวัง ${z.low}</i>` : ""}${z.out ? ` · <i class="x">มีปัญหา ${z.out}</i>` : ""}</small>`;
    b.setAttribute("aria-label", `${z.name} ซูมเข้าไปดู`);
    b.addEventListener("click", () => {
      lookAtPoint(z.x, z.z, Math.min(2.2, Math.max(1.2, 20 / z.d)));
      on.zone(L.zones[zi]);
    });
    addLabel(b, [z.x, 3.1, z.top + 0.6], "zone", zi);
  });
  R.forEach((r, i) => {
    const s = document.createElement("span");
    s.className = "wh-rl";
    s.innerHTML = `${r.code}${r.out ? '<span class="wh-dot x"></span>' : r.low ? '<span class="wh-dot w"></span>' : ""}`;
    addLabel(s, [r.x, 2.75, r.z], "rack", i);
  });
  const dl = document.createElement("span");
  dl.className = "wh-dl";
  dl.textContent = "ประตูเข้า-ออก";
  addLabel(dl, [0, 0.05, L.depth / 2 + 0.9], "door");
  const v3 = new THREE.Vector3();
  function placeLabels() {
    const near = S.zoom >= 1.7;
    for (const l of labels) {
      const show = l.kind === "zone" ? !near : l.kind === "rack" ? near || l.ref === selRack || l.ref === hoverRack : true;
      l.el.hidden = !show;
      if (!show) continue;
      if (l.kind === "rack") l.el.classList.toggle("on", l.ref === selRack);
      v3.copy(l.pos).project(camera);
      l.el.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px) translate(-50%, -100%)`;
    }
  }

  /* route from the door */
  let routeOn = false;
  function showRoute(ri: number) {
    const r = R[ri];
    const pts = [[0, L.depth / 2 - 0.8], [0, r.aisleZ], [r.x, r.aisleZ], [r.x, r.z + r.face * 1.2]];
    pathPts = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.5));
      for (let k = 0; k < n; k++) pathPts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    pathPts.push(pts[pts.length - 1]);
    pathPts = pathPts.slice(0, MAXDOTS);
    dots.count = pathPts.length;
    routeOn = true;
    animateRoute(performance.now());
  }
  function hideRoute() {
    routeOn = false;
    dots.count = 0;
    needs = true;
  }
  function animateRoute(now: number) {
    pathPts.forEach(([x, z], i) => {
      const s = reduce ? 1 : 0.55 + 0.6 * Math.max(0, Math.sin(now * 0.005 - i * 0.45));
      o.position.set(x, 0.03, z);
      o.scale.set(s, 1, s);
      o.updateMatrix();
      dots.setMatrixAt(i, o.matrix);
    });
    dots.instanceMatrix.needsUpdate = true;
  }

  function select(ri: number, slot: Slot | null, fly = true) {
    selRack = ri;
    selSlot = slot;
    if (ri < 0) {
      selLine.visible = false;
      hideRoute();
    } else {
      selLine.visible = true;
      selLine.position.set(R[ri].x, 1.33, R[ri].z);
      if (fly) lookAtPoint(R[ri].x, R[ri].z, Math.max(T.zoom, 2.1), inset.dx, inset.dy);
    }
    hoverLine.visible = hoverRack >= 0 && hoverRack !== selRack;
    paint();
  }

  /* pointer */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitAt(e: PointerEvent) {
    const b = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects([bins, ...hits], false)[0];
    if (!h) return null;
    if (h.object === bins && h.instanceId != null) {
      const s = slotOf[h.instanceId];
      return { rack: s.rack, slot: s.slot };
    }
    return { rack: h.object.userData.rack as number, slot: null };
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
      const h = hitAt(e), r = h ? h.rack : -1;
      if (r !== hoverRack) {
        hoverRack = r;
        hoverLine.visible = r >= 0 && r !== selRack;
        if (r >= 0) hoverLine.position.set(R[r].x, 1.33, R[r].z);
        canvas.style.cursor = r >= 0 ? "pointer" : "";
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
      if (h) {
        const slot = h.slot ?? (h.rack === selRack ? selSlot : null);
        select(h.rack, slot);
        on.pick(R[h.rack], slot);
      } else if (selRack >= 0) on.pick(null, null);
    }
    down = null;
    canvas.style.cursor = "";
  };
  const onLeave = () => {
    if (hoverRack >= 0 && !ptrs.size) {
      hoverRack = -1;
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

  /* render only while something changes */
  let last = performance.now(), raf = 0, alive = true;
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
    if (routeOn && !reduce) {
      animateRoute(now);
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
    showRoute,
    hideRoute,
    get routeOn() {
      return routeOn;
    },
    setMode(m: "status" | "heat") {
      mode = m;
      paint();
    },
    setView(v: "3d" | "2d") {
      view = v;
      T.el = v === "3d" ? TILT3D : TILT2D;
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
      Object.assign(T, { zoom: 1, tx: 0, tz: 0.6 });
    },
    setInset(dx: number, dy: number) {
      inset = { dx, dy };
    },
    flyTo(ri: number) {
      lookAtPoint(R[ri].x, R[ri].z, Math.max(T.zoom, 2.1), inset.dx, inset.dy);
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
        m.geometry?.dispose();
        const mat = m.material as THREE.MeshBasicMaterial | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
          (x as THREE.MeshBasicMaterial).map?.dispose();
          x.dispose();
        });
      });
      renderer.dispose();
    },
  };
}

export type Warehouse = ReturnType<typeof createWarehouse>;
