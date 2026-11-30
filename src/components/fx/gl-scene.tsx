"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { whenIdle } from "./when-idle";

/**
 * Raw WebGL scenes for the login and dashboard (no 3D library: one full-canvas fragment shader each).
 * - "gears": two meshing metal gears, ray-marched in 3D, tilting toward the pointer; transparent around them.
 * - "aurora": slow orange light ribbons for the dashboard header; transparent, faint.
 * Runs only while on screen and the tab is visible; reduced motion draws one still frame; without WebGL the
 * `fallback` is shown instead. Resolution drops by itself on slow machines.
 */
const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const GEARS = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse;
#define PI 3.14159265

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// A spur gear lying in the XY plane: toothed rim, spokes, hub, extruded along Z.
float gear(vec3 p, float rOut, float teeth, float thick){
  float r = length(p.xy);
  float a = atan(p.y, p.x);
  float tooth = smoothstep(-0.25, 0.35, cos(a * teeth)) * 0.11 * rOut;
  float rim = max(r - (rOut + tooth), (rOut * 0.66) - r);
  float s = 2.0 * PI / 5.0;
  float a2 = mod(a + s * 0.5, s) - s * 0.5;
  vec2 q = vec2(cos(a2), sin(a2)) * r;
  vec2 b = abs(q - vec2(rOut * 0.45, 0.0)) - vec2(rOut * 0.26, rOut * 0.07);
  float spoke = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0);
  float hub = abs(r - rOut * 0.2) - rOut * 0.1;
  float d2 = min(min(rim, spoke), hub);
  vec2 w = vec2(d2, abs(p.z) - thick);
  float d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
  // Raised hub collar.
  vec2 h = vec2(abs(r - rOut * 0.2) - rOut * 0.07, abs(p.z) - thick * 1.6);
  d = min(d, min(max(h.x, h.y), 0.0) + length(max(h, 0.0)));
  return d * 0.7;
}

vec2 scene(vec3 p){
  p.yz *= rot(-0.35 + uMouse.y * 0.35);
  p.xz *= rot(0.45 + uMouse.x * 0.5);
  float t = uTime * 0.35;
  vec3 a = p; a.xy *= rot(t);
  float g1 = gear(a, 1.0, 12.0, 0.16);
  vec3 b = p - vec3(1.42, -0.98, -0.05); b.xy *= rot(-t * 1.5 + 0.13);
  float g2 = gear(b, 0.62, 8.0, 0.13);
  return g1 < g2 ? vec2(g1, 1.0) : vec2(g2, 2.0);
}

vec3 normalAt(vec3 p){
  const vec2 k = vec2(1.0, -1.0) * 0.0015;
  return normalize(k.xyy * scene(p + k.xyy).x + k.yyx * scene(p + k.yyx).x + k.yxy * scene(p + k.yxy).x + k.xxx * scene(p + k.xxx).x);
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(0.25, -0.15, 4.6);
  vec3 rd = normalize(vec3(uv * 0.92, -1.6));
  float t = 0.0, m = 0.0, minD = 1e3, tMin = 0.0;
  bool hit = false;
  for (int i = 0; i < 80; i++){
    vec2 h = scene(ro + rd * t);
    if (h.x < minD){ minD = h.x; tMin = t; }
    if (h.x < 0.0008){ hit = true; m = h.y; break; }
    t += h.x;
    if (t > 9.0) break;
  }
  float px = 1.6 / uRes.y;
  float cover = hit ? 1.0 : clamp(1.0 - minD / (px * max(tMin, 0.001)), 0.0, 1.0);
  float glow = exp(-minD * 5.0) * 0.18;
  if (cover <= 0.0){
    gl_FragColor = vec4(vec3(0.976, 0.451, 0.086) * glow, glow);
    return;
  }
  if (!hit){ t = tMin; m = scene(ro + rd * t).y; }
  vec3 p = ro + rd * t;
  vec3 n = normalAt(p);
  vec3 l = normalize(vec3(-0.5, 0.8, 0.9));
  vec3 v = -rd;
  vec3 hv = normalize(l + v);
  float diff = max(dot(n, l), 0.0);
  float spec = pow(max(dot(n, hv), 0.0), 48.0);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 orange = vec3(0.976, 0.451, 0.086);
  vec3 steel = vec3(0.58, 0.62, 0.68);
  vec3 base = m < 1.5 ? orange : steel;
  // Fake studio environment: warm top, cool bottom, reflected.
  vec3 r = reflect(rd, n);
  vec3 env = mix(vec3(0.95, 0.93, 0.9), vec3(1.0, 0.82, 0.62), smoothstep(-0.2, 0.8, r.y));
  vec3 col = base * (0.5 + 0.62 * diff) + env * 0.16 * (m < 1.5 ? 0.6 : 1.0);
  col += spec * vec3(1.0, 0.95, 0.88) * 0.9;
  col += fres * (m < 1.5 ? vec3(1.0, 0.75, 0.45) : vec3(0.85, 0.9, 1.0)) * 0.55;
  col = pow(col, vec3(0.92));
  float a = cover;
  gl_FragColor = vec4(col * a + orange * glow * (1.0 - a), a + glow * (1.0 - a));
}`;

const AURORA = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p *= 2.02; a *= 0.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = vec2(uv.x * uRes.x / uRes.y, uv.y);
  float t = uTime * 0.06;
  float n = fbm(p * 1.6 + vec2(t, -t * 0.6) + uMouse * 0.15);
  float band1 = smoothstep(0.16, 0.0, abs(uv.y - 0.58 - 0.16 * sin(p.x * 1.3 + t * 6.0 + n * 1.6)));
  float band2 = smoothstep(0.22, 0.0, abs(uv.y - 0.32 - 0.12 * sin(p.x * 0.9 - t * 5.0 + n * 1.4)));
  float glowL = smoothstep(0.9, 0.0, length((uv - vec2(1.0, 0.3)) * vec2(1.4, 1.0)));
  float a = (band1 * 0.32 + band2 * 0.22) * (0.45 + n * 0.8) + glowL * 0.16;
  a *= smoothstep(0.0, 0.45, uv.x); // fade out toward the text on the left
  vec3 c = mix(vec3(0.976, 0.451, 0.086), vec3(0.984, 0.749, 0.141), band2 + n * 0.3);
  a = clamp(a, 0.0, 0.38);
  gl_FragColor = vec4(c * a, a);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

export function GlScene({ variant, className, fallback }: { variant: "gears" | "aurora"; className?: string; fallback?: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  // Set up after the page is idle: compiling the shader blocks the main thread, so it must not delay the first click.
  useEffect(() => whenIdle(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: "low-power" });
    if (!gl) return setFailed(true);
    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, variant === "gears" ? GEARS : AURORA));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
    } catch {
      return setFailed(true);
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uMouse = gl.getUniformLocation(prog, "uMouse");
    gl.clearColor(0, 0, 0, 0);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scale = Math.min(window.devicePixelRatio || 1, variant === "gears" ? 1.5 : 1) * (variant === "aurora" ? 0.5 : 1);
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    let raf = 0;
    let visible = true;
    let frames = 0;
    let slow = 0;
    let last = performance.now();
    const start = last;

    const resize = () => {
      // Layout size, not the on-screen box: a canvas inside a zoom-in animation would otherwise lock in a tiny,
      // pixelated resolution (transforms do not trigger the resize observer again).
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    // Scene time only advances while the scene is awake, so a scene that rests and wakes again carries on smoothly.
    let sceneTime = 4;
    let lastDraw = start;
    // The scene animates in short bursts (on load, when it comes into view, on pointer movement or scrolling) and then
    // rests on its last frame, so an open page left alone costs the browser almost nothing.
    let awakeUntil = start + 4000;
    const draw = (now: number) => {
      sceneTime += Math.min(now - lastDraw, 50) / 1000;
      lastDraw = now;
      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, sceneTime);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = (now: number) => {
      raf = 0;
      // Slow machine: after the first second, drop the resolution once instead of stuttering.
      if (frames < 60) {
        if (now - last > 34) slow++;
        if (++frames === 60 && slow > 30 && scale > 0.5) {
          scale *= 0.6;
          resize();
        }
      }
      last = now;
      draw(now);
      if (visible && !document.hidden && now < awakeUntil) raf = requestAnimationFrame(loop);
    };
    const kick = (burst = 2500) => {
      awakeUntil = Math.max(awakeUntil, performance.now() + burst);
      if (!raf && visible && !document.hidden && !still) {
        lastDraw = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };
    const wake = () => kick();
    resize();
    draw(performance.now());

    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.ty = -(e.clientY / window.innerHeight - 0.5) * 2;
      if (still) draw(performance.now());
      else kick();
    };
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      kick();
    });
    io.observe(canvas);
    // Only the login gears follow the pointer. The aurora sits behind the header of every working page: re-animating it
    // on every mouse move or scroll kept a full-width shader running the whole time someone worked, so it plays one
    // short burst when the page opens and then rests.
    const follow = variant === "gears";
    document.addEventListener("visibilitychange", wake);
    if (follow) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("scroll", wake, { passive: true });
    }
    kick(follow ? 4000 : 1500);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", wake);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }), [variant]);

  if (failed) return <>{fallback}</>;
  return <canvas ref={ref} className={cn("block h-full w-full", className)} aria-hidden="true" />;
}
