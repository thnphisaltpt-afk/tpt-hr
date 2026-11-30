"use client";

import { useEffect, useRef } from "react";
import { whenIdle } from "./when-idle";

/**
 * Sidebar 3D highlight (WebGL): a glossy pearl slab with an orange rim, ray-marched in 3D, sitting behind the current
 * menu item. Pointing at another item glides it there (CSS transform, springy) and tilts it toward the pointer;
 * leaving the menu sends it back to the current page. One tiny canvas the size of one row, drawn only while something
 * moves. Without WebGL nothing is drawn and the menu keeps its plain highlight (nav[data-slab] is never set).
 */
const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform vec2 uMouse; uniform float uTint; uniform float uPad; uniform float uDpr;
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float box(vec3 p, vec3 b, float r){ vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float rect(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 tilt(vec3 v){ v.yz *= rot(uMouse.y * 0.32); v.xz *= rot(-uMouse.x * 0.1); return v; }
float scene(vec3 p, vec3 b){ return box(p, b, 9.0 * uDpr); }
void main(){
  vec2 c = uRes * 0.5;
  vec2 q = gl_FragCoord.xy - c;
  float pad = uPad * uDpr;
  vec3 b = vec3(c.x - pad, c.y - pad, 5.0 * uDpr);
  vec3 ro = tilt(vec3(q, 60.0 * uDpr));
  vec3 rd = tilt(vec3(0.0, 0.0, -1.0));
  float t = 0.0, minD = 1e4;
  bool hit = false;
  for (int i = 0; i < 48; i++){
    float d = scene(ro + rd * t, b);
    minD = min(minD, d);
    if (d < 0.25){ hit = true; break; }
    t += d;
    if (t > 140.0 * uDpr) break;
  }
  vec3 orange = vec3(0.976, 0.451, 0.086);
  // Soft orange glow under the slab, a little lower (light from above).
  float g = rect(q + vec2(0.0, 2.5 * uDpr), b.xy, 9.0 * uDpr);
  // Fades to nothing before the canvas edge, so the canvas itself never shows as a box.
  float edge = min(min(gl_FragCoord.x, uRes.x - gl_FragCoord.x), min(gl_FragCoord.y, uRes.y - gl_FragCoord.y));
  float glow = exp(-max(g, 0.0) / (2.6 * uDpr)) * (0.1 + 0.18 * uTint) * smoothstep(0.0, pad * 0.9, edge);
  float cover = hit ? 1.0 : clamp(1.0 - minD / (1.2 * uDpr), 0.0, 1.0);
  if (cover <= 0.0){ gl_FragColor = vec4(orange * glow, glow); return; }
  vec3 p = ro + rd * t;
  vec2 e = vec2(0.5 * uDpr, 0.0);
  vec3 n = normalize(vec3(scene(p + e.xyy, b) - scene(p - e.xyy, b), scene(p + e.yxy, b) - scene(p - e.yxy, b), scene(p + e.yyx, b) - scene(p - e.yyx, b)));
  vec3 l = normalize(vec3(-0.45, 0.65, 0.75));
  vec3 v = -rd;
  float diff = max(dot(n, l), 0.0);
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 26.0);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  vec3 pearl = mix(vec3(1.0, 0.99, 0.978), vec3(1.0, 0.962, 0.925), uTint);
  // A faint diagonal sheen across the face that slides with the tilt.
  float sheen = smoothstep(0.12, 0.0, abs((q.x / uRes.x) * 0.9 + (q.y / uRes.y) * 0.5 - uMouse.x * 0.35 - 0.1)) * 0.14;
  vec3 col = pearl * (0.86 + 0.14 * diff) + vec3(1.0) * (spec * 0.35 + sheen);
  col = mix(col, orange, clamp(fres * (0.45 + 0.4 * uTint), 0.0, 1.0));
  float a = cover;
  gl_FragColor = vec4(col * a + orange * glow * (1.0 - a), a + glow * (1.0 - a));
}`;

const PAD = 7;

export function NavSlab({ watch }: { watch: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ settle: () => void } | null>(null);

  // Set up after the page is idle: compiling the ray-marching shader blocks the main thread for a moment.
  useEffect(() => whenIdle(() => {
    const canvas = ref.current;
    const nav = canvas?.parentElement;
    if (!canvas || !nav) return;
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) return;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = u("uRes"), uMouse = u("uMouse"), uTint = u("uTint"), uPad = u("uPad"), uDpr = u("uDpr");
    gl.clearColor(0, 0, 0, 0);
    nav.dataset.slab = "on";

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = { mx: 0, my: 0, tmx: 0, tmy: 0, tint: 1, ttint: 1 };
    let target: HTMLElement | null = null;
    let placed = false;
    let raf = 0;

    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, s.mx, s.my);
      gl.uniform1f(uTint, s.tint);
      gl.uniform1f(uPad, PAD);
      gl.uniform1f(uDpr, dpr);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = () => {
      raf = 0;
      const k = still ? 1 : 0.14;
      s.mx += (s.tmx - s.mx) * k;
      s.my += (s.tmy - s.my) * k;
      s.tint += (s.ttint - s.tint) * k;
      draw();
      if (Math.abs(s.tmx - s.mx) + Math.abs(s.tmy - s.my) + Math.abs(s.ttint - s.tint) > 0.002) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };

    const active = () => nav.querySelector<HTMLElement>('a[aria-current="page"]');
    /** Move the slab behind `el` (or hide it when there is nothing to sit behind). */
    const moveTo = (el: HTMLElement | null) => {
      target = el;
      if (!el || el.offsetParent === null) {
        canvas.style.opacity = "0";
        return;
      }
      const nr = nav.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width + PAD * 2);
      const h = Math.round(r.height + PAD * 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const x = r.left - nr.left + nav.scrollLeft - PAD;
      const y = r.top - nr.top + nav.scrollTop - PAD;
      canvas.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      canvas.style.opacity = "1";
      if (!placed) {
        placed = true;
        // First placement jumps; later moves glide (class adds the spring transition).
        requestAnimationFrame(() => canvas.classList.toggle("nav-slab-glide", !still));
      }
      s.ttint = el.getAttribute("aria-current") === "page" ? 1 : 0.35;
      kick();
    };
    const settle = () => moveTo(active());
    api.current = { settle };

    const linkFrom = (t: EventTarget | null) => {
      const a = (t as Element | null)?.closest?.("a[href]") as HTMLElement | null;
      return a && nav.contains(a) ? a : null;
    };
    const onOver = (e: PointerEvent) => {
      const a = linkFrom(e.target);
      if (a && a !== target) moveTo(a);
    };
    const onMove = (e: PointerEvent) => {
      if (!target || still) return;
      const r = target.getBoundingClientRect();
      s.tmx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      s.tmy = Math.max(-1, Math.min(1, -(((e.clientY - r.top) / r.height) * 2 - 1)));
      kick();
    };
    const onLeave = () => {
      s.tmx = 0;
      s.tmy = 0;
      settle();
    };
    const onFocus = (e: FocusEvent) => {
      const a = linkFrom(e.target);
      if (a) moveTo(a);
    };
    nav.addEventListener("pointerover", onOver);
    nav.addEventListener("pointermove", onMove, { passive: true });
    nav.addEventListener("pointerleave", onLeave);
    nav.addEventListener("focusin", onFocus);
    nav.addEventListener("focusout", onLeave);
    // The menu folds/unfolds and the drawer opens: re-measure where the slab belongs.
    const ro = new ResizeObserver(() => moveTo(target ?? active()));
    ro.observe(nav);
    settle();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      nav.removeEventListener("pointerover", onOver);
      nav.removeEventListener("pointermove", onMove);
      nav.removeEventListener("pointerleave", onLeave);
      nav.removeEventListener("focusin", onFocus);
      nav.removeEventListener("focusout", onLeave);
      delete nav.dataset.slab;
      api.current = null;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }), []);

  // A new page (or the menu folding) moves the slab to the new current item once the links have re-rendered.
  useEffect(() => {
    const id = requestAnimationFrame(() => api.current?.settle());
    return () => cancelAnimationFrame(id);
  }, [watch]);

  return <canvas ref={ref} className="nav-slab pointer-events-none absolute left-0 top-0 opacity-0" aria-hidden="true" />;
}
