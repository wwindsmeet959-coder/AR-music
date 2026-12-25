import { BackdropPainter } from './backdrop';
import { Spring, Spring2, clamp } from './physics';
import {
  BACKDROP_FS,
  BLIT_FS,
  FLAT_FS,
  FULLSCREEN_VS,
  GLASS_FS,
  GLASS_VS,
} from './shaders';
import {
  DEFAULT_ENGINE_PARAMS,
  type EngineParams,
  type GlassKind,
  type GlassLook,
  type GlassNodeOptions,
  type GlassRect,
  type QualityLevel,
} from './types';

type Vec2 = { x: number; y: number };

interface KindPreset {
  refraction: number;
  frost: number;
  reflection: number;
  thickness: number;
  tint: number;
  shadow: number;
  chroma: number;
  bloom: number;
  defaultLayer: number;
}

const KIND: Record<GlassKind, KindPreset> = {
  panel: { refraction: 1.0, frost: 0.95, reflection: 0.9, thickness: 1.16, tint: 0.07, shadow: 1.0, chroma: 1.0, bloom: 0.5, defaultLayer: 10 },
  card: { refraction: 1.0, frost: 0.86, reflection: 0.88, thickness: 1.02, tint: 0.045, shadow: 0.95, chroma: 1.0, bloom: 0.42, defaultLayer: 10 },
  button: { refraction: 0.95, frost: 0.7, reflection: 0.98, thickness: 0.92, tint: 0.035, shadow: 0.78, chroma: 0.9, bloom: 0.36, defaultLayer: 30 },
  pill: { refraction: 0.92, frost: 0.76, reflection: 0.94, thickness: 0.86, tint: 0.035, shadow: 0.62, chroma: 0.85, bloom: 0.32, defaultLayer: 20 },
  modal: { refraction: 1.08, frost: 1.22, reflection: 1.02, thickness: 1.34, tint: 0.09, shadow: 1.5, chroma: 1.1, bloom: 0.62, defaultLayer: 100 },
  menu: { refraction: 1.0, frost: 1.12, reflection: 0.96, thickness: 1.1, tint: 0.06, shadow: 1.25, chroma: 1.0, bloom: 0.5, defaultLayer: 120 },
  indicator: { refraction: 1.06, frost: 0.64, reflection: 1.16, thickness: 0.94, tint: 0.03, shadow: 0.5, chroma: 0.9, bloom: 0.5, defaultLayer: 25 },
  thumb: { refraction: 1.36, frost: 0.46, reflection: 1.4, thickness: 1.16, tint: 0.02, shadow: 0.85, chroma: 1.25, bloom: 0.5, defaultLayer: 40 },
  track: { refraction: 0.9, frost: 1.05, reflection: 0.86, thickness: 0.86, tint: 0.06, shadow: 0.42, chroma: 0.8, bloom: 0.3, defaultLayer: 20 },
  artworkFrame: { refraction: 1.04, frost: 0.82, reflection: 1.08, thickness: 1.1, tint: 0.035, shadow: 1.15, chroma: 0.95, bloom: 0.52, defaultLayer: 15 },
  scrim: { refraction: 0, frost: 0, reflection: 0, thickness: 0, tint: 0, shadow: 0, chroma: 0, bloom: 0, defaultLayer: 80 },
};

const QUALITY_INDEX: Record<QualityLevel, number> = { low: 0, balanced: 1, high: 2 };
const DPR_CAP: Record<QualityLevel, number> = { low: 1.0, balanced: 1.5, high: 2.0 };

interface NodeState {
  hovering: boolean;
  pressed: boolean;
  dragging: boolean;
  pointerActive: boolean;
  lastX: number;
  lastY: number;
  lastT: number;
  lastMoveT: number;
  velX: number;
  velY: number;
}

export interface GlassNode {
  id: string;
  el: HTMLElement;
  kind: GlassKind;
  layer: number;
  order: number;
  seed: number;
  enabled: boolean;
  interactive: boolean;
  mode: 'button' | 'card' | 'drag' | 'none';
  dragStrength: number;
  dynamic: boolean;
  fill?: [number, number, number, number];
  activeGlow: number;
  radius: number | [number, number, number, number];
  currentRadius: number;
  look: GlassLook;
  rect: GlassRect;
  /** Intersection of clipping ancestors (scroll/overflow containers), if any. */
  clip: GlassRect | null;
  visible: boolean;
  activeTarget: number;
  /** Extra pull (px) added by code-driven motion, e.g. a travelling indicator. */
  manualPull: { x: number; y: number };
  state: NodeState;
  pull: Spring2;
  press: Spring;
  hover: Spring;
  active: Spring;
  pointer: Spring2;
  pointerActive: Spring;
}

export interface EngineStats {
  fps: number;
  frameMs: number;
  renderScale: number;
  quality: QualityLevel;
  width: number;
  height: number;
  nodes: number;
}

const IDENTITY = { a: 1, b: 0, c: 0, d: 1 };

class GlassEngine {
  params: EngineParams = { ...DEFAULT_ENGINE_PARAMS };
  stats: EngineStats = { fps: 60, frameMs: 16, renderScale: 1, quality: 'balanced', width: 0, height: 0, nodes: 0 };
  supported = true;
  ready = false;
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private nodes = new Map<string, GlassNode>();
  private sorted: GlassNode[] = [];
  private sortDirty = true;
  private rectsDirty = true;
  private orderCounter = 1;
  private raf = 0;
  private lastT = 0;
  private time = 0;
  private startT = 0;
  private viewportW = 0;
  private viewportH = 0;
  private adaptiveScale = 1;
  private frameEma = 16.7;
  private lastAdapt = 0;
  private dpr = 1;
  private painter: BackdropPainter | null = null;
  private sceneDirty = true;
  private globalPointer: Vec2 = { x: -9999, y: -9999 };
  private globalPointerSeen = false;
  private bound = false;
  private contextLost = false;

  // GL resources
  private backdropProg: WebGLProgram | null = null;
  private blitProg: WebGLProgram | null = null;
  private glassProg: WebGLProgram | null = null;
  private flatProg: WebGLProgram | null = null;
  private fsVao: WebGLVertexArrayObject | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private sceneTex: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private fboTex: WebGLTexture | null = null;
  private fboW = 0;
  private fboH = 0;

  // Cached uniform locations
  private u: Record<string, Record<string, WebGLUniformLocation | null>> = {};

  setParams(patch: Partial<EngineParams>) {
    const prev = this.params;
    const next = { ...prev, ...patch };
    this.params = next;
    const sceneChanged =
      prev.theme !== next.theme ||
      prev.variant !== next.variant ||
      prev.sceneKey !== next.sceneKey ||
      prev.palette.ink !== next.palette.ink ||
      prev.palette.base !== next.palette.base ||
      prev.palette.deep !== next.palette.deep ||
      prev.palette.accent !== next.palette.accent ||
      prev.palette.glow !== next.palette.glow ||
      prev.palette.paper !== next.palette.paper ||
      prev.batterySaver !== next.batterySaver ||
      prev.ambientCover !== next.ambientCover;
    if (sceneChanged) this.sceneDirty = true;
    if (prev.quality !== next.quality) {
      this.adaptiveScale = 1;
      this.frameEma = 16.7;
    }
  }

  // ---------------------------------------------------------------- lifecycle

  attach(canvas: HTMLCanvasElement) {
    // StrictMode mounts, cleans up (detach cancels the RAF) and mounts again
    // with the same canvas element — re-arm the loop instead of bailing out.
    if (this.canvas === canvas && this.raf) return;
    const isNewCanvas = this.canvas !== canvas;
    this.canvas = canvas;
    if (isNewCanvas) this.initGL();
    if (!this.bound) {
      this.bound = true;
      window.addEventListener('resize', this.onResize, { passive: true });
      window.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      window.addEventListener('pointermove', this.onGlobalPointer, { passive: true });
      document.addEventListener('visibilitychange', this.onVisibility);
      window.addEventListener('orientationchange', this.onResize, { passive: true });
    }
    if (isNewCanvas) {
      canvas.addEventListener('webglcontextlost', this.onContextLost as EventListener, false);
      canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    }
    this.startT = performance.now();
    this.lastT = 0;
    this.rectsDirty = true;
    this.sceneDirty = true;
    this.ensureLoop();
  }

  detach(canvas?: HTMLCanvasElement) {
    if (canvas && this.canvas !== canvas) return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private onResize = () => {
    this.rectsDirty = true;
  };
  private onScroll = () => {
    this.rectsDirty = true;
  };
  private onGlobalPointer = (e: PointerEvent) => {
    this.globalPointer.x = e.clientX;
    this.globalPointer.y = e.clientY;
    this.globalPointerSeen = true;
  };
  private onVisibility = () => {
    if (!document.hidden) {
      this.lastT = 0;
      this.rectsDirty = true;
    }
  };
  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };
  private onContextRestored = () => {
    this.contextLost = false;
    this.initGL();
    this.sceneDirty = true;
    this.sceneDirty = true;
  };

  // -------------------------------------------------------------- GL bootstrap

  private initGL() {
    const canvas = this.canvas;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      this.supported = false;
      document.documentElement.dataset.glass = 'fallback';
      return;
    }
    this.gl = gl;
    try {
      this.backdropProg = this.link(gl, FULLSCREEN_VS, BACKDROP_FS, 'backdrop');
      this.blitProg = this.link(gl, FULLSCREEN_VS, BLIT_FS, 'blit');
      this.glassProg = this.link(gl, GLASS_VS, GLASS_FS, 'glass');
      this.flatProg = this.link(gl, FULLSCREEN_VS, FLAT_FS, 'flat');
      this.u.backdrop = this.locations(gl, this.backdropProg, ['uScene', 'uResolution', 'uTime', 'uAnimSpeed', 'uTheme', 'uOverlay', 'uAccent', 'uGlow', 'uDeep']);
      this.u.blit = this.locations(gl, this.blitProg, ['uBackdrop']);
      this.u.flat = this.locations(gl, this.flatProg, ['uColor']);
      this.u.glass = this.locations(gl, this.glassProg, [
        'uBackdrop', 'uViewport', 'uRect', 'uRadius', 'uPull', 'uPress', 'uHover', 'uPointer', 'uPointerActive',
        'uSeed', 'uTime', 'uQuality', 'uTheme', 'uLookA', 'uLookB', 'uLookC', 'uTint', 'uInk', 'uAccent', 'uGlow', 'uBox',
      ]);
      this.setupGeometry(gl);
      this.setupTextures(gl);
      if (!this.painter) this.painter = new BackdropPainter();
      this.supported = true;
      this.ready = true;
      document.documentElement.dataset.glass = 'webgl2';
    } catch (err) {
      console.error('[AR Glass] WebGL init failed, falling back to CSS glass.', err);
      this.supported = false;
      this.ready = false;
      document.documentElement.dataset.glass = 'fallback';
    }
  }

  private compile(gl: WebGL2RenderingContext, type: number, source: string, label: string) {
    const sh = gl.createShader(type);
    if (!sh) throw new Error(`Unable to create shader ${label}`);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'unknown shader error';
      gl.deleteShader(sh);
      throw new Error(`[${label}] ${log}`);
    }
    return sh;
  }

  private link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string, label: string) {
    const vs = this.compile(gl, gl.VERTEX_SHADER, vsSrc, `${label}.vs`);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, fsSrc, `${label}.fs`);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Unable to create program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'unknown link error';
      gl.deleteProgram(prog);
      throw new Error(`[${label}] ${log}`);
    }
    return prog;
  }

  private locations(gl: WebGL2RenderingContext, prog: WebGLProgram, names: string[]) {
    const out: Record<string, WebGLUniformLocation | null> = {};
    for (const n of names) out[n] = gl.getUniformLocation(prog, n);
    return out;
  }

  private setupGeometry(gl: WebGL2RenderingContext) {
    // Fullscreen triangle
    const fsVao = gl.createVertexArray();
    const fsBuf = gl.createBuffer();
    gl.bindVertexArray(fsVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fsBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.fsVao = fsVao;

    // Unit quad for glass quads
    const quadVao = gl.createVertexArray();
    const quadBuf = gl.createBuffer();
    const idxBuf = gl.createBuffer();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    this.quadVao = quadVao;
    gl.bindVertexArray(null);
  }

  private setupTextures(gl: WebGL2RenderingContext) {
    const sceneTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([247, 247, 245, 255]));
    this.sceneTex = sceneTex;
    this.fbo = gl.createFramebuffer();
  }

  private ensureFbo(gl: WebGL2RenderingContext, w: number, h: number) {
    if (this.fboW === w && this.fboH === h && this.fboTex) return;
    if (this.fboTex) gl.deleteTexture(this.fboTex);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      console.warn('[AR Glass] Framebuffer incomplete:', status);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboTex = tex;
    this.fboW = w;
    this.fboH = h;
  }

  // -------------------------------------------------------------- node registry

  register(options: Omit<GlassNodeOptions, 'el'> & { el: HTMLElement }): GlassNode {
    const preset = KIND[options.kind] ?? KIND.panel;
    const node: GlassNode = {
      id: options.id,
      el: options.el,
      kind: options.kind,
      layer: options.layer ?? preset.defaultLayer,
      order: this.orderCounter++,
      seed: options.seed ?? (this.orderCounter * 0.137) % 1,
      enabled: options.enabled ?? true,
      interactive: options.interactive ?? true,
      mode: options.mode ?? (options.kind === 'button' || options.kind === 'pill' ? 'button' : 'card'),
      dragStrength: options.dragStrength ?? (options.mode === 'drag' ? 0.34 : options.kind === 'button' || options.kind === 'pill' ? 0.2 : 0.17),
      dynamic: options.dynamic ?? false,
      fill: options.fill,
      activeGlow: options.activeGlow ?? 0.72,
      radius: options.radius ?? 24,
      currentRadius: 24,
      look: { ...(options.look ?? {}) },
      rect: { x: 0, y: 0, w: 0, h: 0 },
      clip: null,
      visible: false,
      activeTarget: 0,
      manualPull: { x: 0, y: 0 },
      state: {
        hovering: false, pressed: false, dragging: false, pointerActive: false,
        lastX: 0, lastY: 0, lastT: 0, lastMoveT: 0, velX: 0, velY: 0,
      },
      pull: new Spring2(0, 0, 150, 12.5, 1),
      press: new Spring(0, 285, 21, 1),
      hover: new Spring(0, 170, 23, 1),
      active: new Spring(0, 190, 22, 1),
      pointer: new Spring2(0, 0, 175, 22, 1),
      pointerActive: new Spring(0, 130, 20, 1),
    };
    if (this.nodes.has(node.id)) {
      // Hot-reload / fast-refresh safety: replace the old registration.
      this.nodes.delete(node.id);
    }
    this.nodes.set(node.id, node);
    this.sortDirty = true;
    this.rectsDirty = true;
    return node;
  }

  unregister(id: string) {
    if (this.nodes.delete(id)) {
      this.sortDirty = true;
      this.rectsDirty = true;
    }
  }

  setRect(id: string, rect: GlassRect) {
    const node = this.nodes.get(id);
    if (!node) return;
    node.rect = rect;
    node.currentRadius = this.radiusFor(node);
    if (node.dynamic) node.visible = rect.w > 0.5 && rect.h > 0.5;
  }

  setLook(id: string, look: Partial<GlassLook>) {
    const node = this.nodes.get(id);
    if (!node) return;
    node.look = { ...node.look, ...look };
  }

  setEnabled(id: string, enabled: boolean) {
    const node = this.nodes.get(id);
    if (!node || node.enabled === enabled) return;
    node.enabled = enabled;
    if (!enabled) {
      node.state.hovering = false;
      node.state.pressed = false;
      node.state.dragging = false;
    }
    this.rectsDirty = true;
  }

  setActive(id: string, active: boolean) {
    const node = this.nodes.get(id);
    if (!node) return;
    node.activeTarget = active ? 1 : 0;
  }

  setMode(id: string, mode: GlassNode['mode']) {
    const node = this.nodes.get(id);
    if (!node) return;
    node.mode = mode;
  }

  markDirty() {
    this.rectsDirty = true;
  }

  /** Repaint the 2D backdrop on the next frame (e.g. after webfonts load). */
  invalidateScene() {
    this.sceneDirty = true;
  }

  private radiusFor(node: GlassNode) {
    if (typeof node.radius === 'number') return node.radius;
    return (node.radius[0] + node.radius[1] + node.radius[2] + node.radius[3]) / 4;
  }

  private recomputeRects() {
    this.rectsDirty = false;
    // Memoize each ancestor's own clip contribution for this pass.
    const cache = new Map<HTMLElement, GlassRect | null>();
    const clipFor = (el: HTMLElement): GlassRect | null => {
      let clip: GlassRect | null = null;
      let anc = el.parentElement;
      while (anc && anc !== document.body && anc !== document.documentElement) {
        let own: GlassRect | null;
        if (cache.has(anc)) own = cache.get(anc) ?? null;
        else {
          const cs = getComputedStyle(anc);
          const ox = cs.overflowX;
          const oy = cs.overflowY;
          if (ox === 'visible' && oy === 'visible') own = null;
          else {
            const r = anc.getBoundingClientRect();
            own = { x: r.left, y: r.top, w: r.width, h: r.height };
          }
          cache.set(anc, own);
        }
        if (own) {
          if (!clip) clip = { ...own };
          else {
            const x0 = Math.max(clip.x, own.x);
            const y0 = Math.max(clip.y, own.y);
            const x1 = Math.min(clip.x + clip.w, own.x + own.w);
            const y1 = Math.min(clip.y + clip.h, own.y + own.h);
            clip = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
            if (clip.w <= 0 || clip.h <= 0) break;
          }
        }
        anc = anc.parentElement;
      }
      return clip;
    };
    for (const node of this.nodes.values()) {
      if (node.dynamic) continue;
      if (!node.el.isConnected) {
        node.visible = false;
        continue;
      }
      const r = node.el.getBoundingClientRect();
      const w = Math.max(0, r.width);
      const h = Math.max(0, r.height);
      node.rect = { x: r.left, y: r.top, w, h };
      node.clip = clipFor(node.el);
      node.visible = w > 1 && h > 1;
      node.currentRadius = this.radiusFor(node);
    }
  }

  // -------------------------------------------------------- pointer interaction

  nodePointerEnter(node: GlassNode, clientX: number, clientY: number) {
    if (!node.interactive) return;
    node.state.hovering = true;
    this.updatePointerTarget(node, clientX, clientY);
  }

  nodePointerMove(node: GlassNode, clientX: number, clientY: number, pointerType = 'mouse') {
    if (!node.interactive) return;
    if (pointerType === 'touch' && !node.state.pressed) return;
    this.updatePointerTarget(node, clientX, clientY);
    if (node.state.dragging) {
      const now = performance.now();
      const dt = Math.max(1, now - node.state.lastT) / 1000;
      const rawVx = (clientX - node.state.lastX) / dt;
      const rawVy = (clientY - node.state.lastY) / dt;
      node.state.velX = clamp(node.state.velX * 0.62 + rawVx * 0.38, -2400, 2400);
      node.state.velY = clamp(node.state.velY * 0.62 + rawVy * 0.38, -2400, 2400);
      node.state.lastX = clientX;
      node.state.lastY = clientY;
      node.state.lastT = now;
      node.state.lastMoveT = now;
    }
  }

  nodePointerDown(node: GlassNode, clientX: number, clientY: number) {
    if (!node.interactive) return;
    node.state.pressed = true;
    node.state.pointerActive = true;
    node.state.hovering = true;
    node.state.lastX = clientX;
    node.state.lastY = clientY;
    node.state.lastT = performance.now();
    node.state.lastMoveT = 0;
    if (node.mode === 'drag') {
      node.state.dragging = true;
      node.state.velX = 0;
      node.state.velY = 0;
    }
    this.updatePointerTarget(node, clientX, clientY);
  }

  nodePointerUp(node: GlassNode) {
    node.state.pressed = false;
    node.state.dragging = false;
    node.state.velX = 0;
    node.state.velY = 0;
    node.state.pointerActive = false;
  }

  nodePointerLeave(node: GlassNode) {
    node.state.hovering = false;
    if (!node.state.pressed) node.state.pointerActive = false;
  }

  private updatePointerTarget(node: GlassNode, clientX: number, clientY: number) {
    const cx = node.rect.x + node.rect.w / 2;
    const cy = node.rect.y + node.rect.h / 2;
    node.pointer.x.target = clamp(clientX - cx, -Math.max(node.rect.w, 60) * 1.2, Math.max(node.rect.w, 60) * 1.2);
    node.pointer.y.target = clamp(clientY - cy, -Math.max(node.rect.h, 60) * 1.2, Math.max(node.rect.h, 60) * 1.2);
    node.state.pointerActive = true;
  }

  // --------------------------------------------------------------- simulation

  private updateNodes(dt: number) {
    const p = this.params;
    const speed = clamp(p.animationSpeed, 0.35, 1.8);
    const simDt = p.reducedMotion ? 0 : Math.min(dt, 1 / 24) * speed;
    const sensitivity = 0.58 + p.physicsSensitivity * 0.86;

    for (const node of this.nodes.values()) {
      if (!node.visible) continue;
      const st = node.state;

      // Keep the pointer highlight locked to the live cursor while hovered.
      if (this.globalPointerSeen && (st.hovering || st.pressed) && node.interactive) {
        if (!st.dragging || st.pressed) this.updatePointerTarget(node, this.globalPointer.x, this.globalPointer.y);
      }

      // Drag momentum decays once the finger/cursor rests
      if (st.dragging) {
        const idle = performance.now() - st.lastMoveT;
        if (idle > 45) {
          const decay = Math.exp(-simDt * 7.5);
          st.velX *= decay;
          st.velY *= decay;
        }
      }

      let tx = 0;
      let ty = 0;
      const halfMin = Math.min(node.rect.w, node.rect.h);
      const maxPull = clamp(halfMin * 0.24 + 11, 12, 40) * (0.72 + 0.28 * sensitivity);
      const px = node.pointer.x.value;
      const py = node.pointer.y.value;

      if (node.interactive && node.mode !== 'none') {
        if (st.dragging) {
          const strength = node.dragStrength * sensitivity;
          tx = px * strength + st.velX * 0.014 * sensitivity;
          ty = py * strength * 0.86 + st.velY * 0.012 * sensitivity;
        } else if (st.pressed) {
          const strength = node.dragStrength * 0.72 * sensitivity;
          tx = px * strength;
          ty = py * strength * 0.9;
        } else if (st.hovering) {
          const hoverK = node.mode === 'button' ? 0.036 : node.mode === 'drag' ? 0.07 : 0.024;
          tx = clamp(px * hoverK * sensitivity, -3.6, 3.6);
          ty = clamp(py * hoverK * sensitivity, -3.2, 3.2);
        }
        const m = Math.hypot(tx, ty);
        if (m > maxPull) {
          tx *= maxPull / m;
          ty *= maxPull / m;
        }
      }

      node.pull.x.target = tx + node.manualPull.x;
      node.pull.y.target = ty + node.manualPull.y;
      node.press.target = st.pressed ? (st.dragging ? 0.58 : 1) : 0;
      node.hover.target = st.hovering || st.pressed ? 1 : 0;
      node.active.target = node.activeTarget;
      node.pointerActive.target = st.pointerActive || st.hovering || st.pressed ? 1 : 0;

      if (p.reducedMotion) {
        node.pull.x.snap(node.pull.x.target);
        node.pull.y.snap(node.pull.y.target);
        node.press.snap(node.press.target);
        node.hover.snap(node.hover.target);
        node.active.snap(node.active.target);
        node.pointer.x.snap(node.pointer.x.target);
        node.pointer.y.snap(node.pointer.y.target);
        node.pointerActive.snap(node.pointerActive.target);
      } else {
        node.pull.step(simDt);
        node.press.step(simDt);
        node.hover.step(simDt);
        node.active.step(simDt);
        node.pointer.step(simDt);
        node.pointerActive.step(simDt);
      }
    }
  }

  // ------------------------------------------------------------------ render

  private resizeIfNeeded(gl: WebGL2RenderingContext) {
    const canvas = this.canvas!;
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const cap = DPR_CAP[this.params.quality];
    const wantDpr = Math.min(window.devicePixelRatio || 1, cap) * this.adaptiveScale;
    const wantW = Math.max(2, Math.round(cssW * wantDpr));
    const wantH = Math.max(2, Math.round(cssH * wantDpr));
    if (canvas.width !== wantW || canvas.height !== wantH) {
      canvas.width = wantW;
      canvas.height = wantH;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    }
    this.viewportW = cssW;
    this.viewportH = cssH;
    this.dpr = wantW / cssW;
    this.ensureFbo(gl, wantW, wantH);
  }

  private renderBackdrop(gl: WebGL2RenderingContext) {
    if (!this.backdropProg || !this.fsVao || !this.sceneTex || !this.fbo) return;
    const p = this.params;
    if (this.sceneDirty && this.painter) {
      const art = this.painter.paint(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
      this.sceneDirty = false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.fboW, this.fboH);
    gl.disable(gl.BLEND);
    gl.useProgram(this.backdropProg);
    const u = this.u.backdrop;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(u.uScene, 0);
    gl.uniform2f(u.uResolution, this.fboW, this.fboH);
    gl.uniform1f(u.uTime, p.batterySaver ? 0 : this.time);
    gl.uniform1f(u.uAnimSpeed, p.reducedMotion || p.batterySaver ? 0.18 : clamp(p.animationSpeed, 0.4, 1.8));
    gl.uniform1f(u.uTheme, p.theme === 'dark' ? 1 : 0);
    gl.uniform1f(u.uOverlay, 0);
    const accent = hexRgb(p.palette.accent);
    const glow = hexRgb(p.palette.glow);
    const deep = hexRgb(p.palette.deep);
    gl.uniform3f(u.uAccent, accent[0], accent[1], accent[2]);
    gl.uniform3f(u.uGlow, glow[0], glow[1], glow[2]);
    gl.uniform3f(u.uDeep, deep[0], deep[1], deep[2]);
    gl.bindVertexArray(this.fsVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Build the frost mip pyramid
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (this.fboTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }

  private renderFrame(dt: number) {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || this.contextLost) return;
    this.resizeIfNeeded(gl);
    this.renderBackdrop(gl);
    if (this.rectsDirty) this.recomputeRects();
    this.updateNodes(dt);
    if (this.sortDirty) {
      this.sorted = Array.from(this.nodes.values()).sort((a, b) => a.layer - b.layer || a.order - b.order);
      this.sortDirty = false;
    }

    const p = this.params;
    const isDark = p.theme === 'dark';
    const quality = QUALITY_INDEX[p.quality];

    // ----- blit backdrop to screen -----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if (this.blitProg && this.fsVao && this.fboTex) {
      gl.useProgram(this.blitProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.uniform1i(this.u.blit.uBackdrop, 0);
      gl.bindVertexArray(this.fsVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ----- draw glass nodes back-to-front -----
    const glassU = this.u.glass;
    const lookups: Record<string, number> = {};
    if (this.glassProg && this.quadVao) {
      gl.useProgram(this.glassProg);
      gl.uniform1i(glassU.uBackdrop, 0);
      gl.uniform2f(glassU.uViewport, this.viewportW, this.viewportH);
      gl.uniform1f(glassU.uQuality, quality);
      gl.uniform1f(glassU.uTheme, isDark ? 1 : 0);
      gl.uniform1f(glassU.uTime, this.time);
      gl.uniform3f(glassU.uTint, isDark ? 0.085 : 0.985, isDark ? 0.095 : 0.985, isDark ? 0.115 : 0.975);
      gl.uniform3f(glassU.uInk, isDark ? 0.88 : 0.09, isDark ? 0.9 : 0.1, isDark ? 0.93 : 0.125);
      const accent = hexRgb(p.palette.accent);
      const glow = hexRgb(p.palette.glow);
      gl.uniform3f(glassU.uAccent, accent[0], accent[1], accent[2]);
      gl.uniform3f(glassU.uGlow, glow[0], glow[1], glow[2]);
      lookups.ready = 1;
    }

    let activeProgram: 'glass' | 'flat' | null = null;
    let blendMode: 'glass' | 'normal' | null = null;
    let scissorOn = false;
    const dprScale = this.viewportW > 0 ? canvas.width / this.viewportW : 1;

    for (const node of this.sorted) {
      if (!node.enabled || !node.visible) continue;
      if (node.rect.w < 1 || node.rect.h < 1) continue;
      // Clip glass to its scroll/overflow ancestors so partially-scrolled
      // nodes never paint over neighbouring surfaces (e.g. a modal footer).
      if (node.clip) {
        const cx0 = Math.max(0, node.clip.x);
        const cy0 = Math.max(0, node.clip.y);
        const cx1 = Math.min(this.viewportW, node.clip.x + node.clip.w);
        const cy1 = Math.min(this.viewportH, node.clip.y + node.clip.h);
        if (cx1 <= cx0 || cy1 <= cy0) continue;
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(
          Math.floor(cx0 * dprScale),
          Math.floor(canvas.height - cy1 * dprScale),
          Math.ceil((cx1 - cx0) * dprScale),
          Math.ceil((cy1 - cy0) * dprScale),
        );
        scissorOn = true;
      } else if (scissorOn) {
        gl.disable(gl.SCISSOR_TEST);
        scissorOn = false;
      }

      if (node.kind === 'scrim') {
        if (!this.flatProg || !this.fsVao) continue;
        if (activeProgram !== 'flat') {
          gl.useProgram(this.flatProg);
          activeProgram = 'flat';
        }
        if (blendMode !== 'normal') {
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          blendMode = 'normal';
        }
        const f = node.fill ?? (isDark ? [0.02, 0.025, 0.035, 0.55] : [0.97, 0.97, 0.96, 0.5]);
        gl.uniform4f(this.u.flat.uColor, f[0], f[1], f[2], f[3] * (node.look.opacity ?? 1));
        gl.bindVertexArray(this.fsVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        continue;
      }

      if (!this.glassProg || !this.quadVao || !this.ready) continue;
      if (activeProgram !== 'glass') {
        gl.useProgram(this.glassProg);
        activeProgram = 'glass';
      }
      if (blendMode !== 'glass') {
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        blendMode = 'glass';
      }
      gl.bindVertexArray(this.quadVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);

      const cx = node.rect.x + node.rect.w / 2;
      const cy = node.rect.y + node.rect.h / 2;
      const pullX = node.pull.x.value;
      const pullY = node.pull.y.value;
      const pullLen = Math.hypot(pullX, pullY);
      const halfW = node.rect.w / 2;
      const halfH = node.rect.h / 2;
      const pad = clamp(58 + pullLen * 0.85 + Math.min(halfH, 70) * 0.2, 58, 120);
      gl.uniform4f(glassU.uBox, cx - halfW - pad, cy - halfH - pad, (halfW + pad) * 2, (halfH + pad) * 2);
      gl.uniform4f(glassU.uRect, cx, cy, halfW, halfH);
      gl.uniform1f(glassU.uRadius, Math.min(node.currentRadius, Math.min(halfW, halfH)));
      gl.uniform2f(glassU.uPull, pullX, pullY);
      gl.uniform1f(glassU.uPress, clamp(node.press.value, -0.2, 1.3));
      gl.uniform1f(glassU.uHover, clamp(node.hover.value, 0, 1.2));
      gl.uniform2f(glassU.uPointer, node.pointer.x.value, node.pointer.y.value);
      gl.uniform1f(glassU.uPointerActive, clamp(node.pointerActive.value, 0, 1));
      gl.uniform1f(glassU.uSeed, node.seed);

      const look = this.composeLook(node);
      gl.uniform4f(glassU.uLookA, look.opacity, look.tint, look.frost, look.refraction);
      gl.uniform4f(glassU.uLookB, look.reflection, look.thickness, look.shadow, look.glow);
      gl.uniform4f(glassU.uLookC, look.chromatic, look.bloom, look.dim, look.smoke);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    if (scissorOn) gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    this.stats.nodes = this.sorted.filter((n) => n.visible && n.enabled).length;
  }

  private composeLook(node: GlassNode) {
    const p = this.params;
    const k = KIND[node.kind] ?? KIND.panel;
    const l = node.look;
    const q = QUALITY_INDEX[p.quality];
    const glassBase = 0.45 + p.glassIntensity * 1.1;
    const frostUser = 0.22 + p.frostIntensity * 1.55;
    const refrUser = 0.35 + p.refractionIntensity * 1.35;
    const reflUser = 0.28 + p.reflectionIntensity * 1.38;
    const thickUser = 0.42 + p.thicknessIntensity * 1.22;

    const battery = p.batterySaver === true;
    const opacity = clamp(l.opacity ?? 1, 0, 1);
    const tint = clamp(0.035 + (p.glassIntensity - 0.5) * 0.1 + k.tint + (l.tint ?? 0), 0, 1);
    const frost = Math.max(0, k.frost * frostUser * (l.frost ?? 1) * (battery ? 0.55 : 1));
    const refraction = Math.max(0, k.refraction * refrUser * (l.refraction ?? 1) * (0.68 + 0.32 * glassBase) * (battery ? 0.3 : 1));
    const reflection = Math.max(0, k.reflection * reflUser * (l.reflection ?? 1) * (0.8 + 0.2 * glassBase) * (battery ? 0.35 : 1));
    const thickness = Math.max(0, k.thickness * thickUser * (l.thickness ?? 1) * (0.82 + 0.18 * glassBase) * (battery ? 0.7 : 1));
    const shadow = battery ? 0 : Math.max(0, k.shadow * (l.shadow ?? 1) * (q === 0 ? 0.72 : 1) * (p.theme === 'dark' ? 0.85 : 1));
    const glow = battery ? clamp(l.glow ?? 0, 0, 0.5) : clamp((l.glow ?? 0) + clamp(node.active.value, 0, 1) * node.activeGlow, 0, 2);
    const qualityChroma = q === 0 || battery ? 0 : q === 1 ? 0.55 : 1;
    const chromatic = Math.max(0, k.chroma * qualityChroma * (l.chromatic ?? 1) * (0.55 + 0.45 * p.refractionIntensity));
    const bloom = Math.max(0, k.bloom * (l.bloom ?? 1) * (0.35 + 0.65 * glassBase) * (battery ? 0.25 : 1));
    const dim = clamp(l.dim ?? 0, 0, 1);
    const smoke = clamp((l.smoke ?? 0) + clamp(node.press.value, 0, 1) * 0.018, 0, 1);
    return { opacity, tint, frost, refraction, reflection, thickness, shadow, glow, chromatic, bloom, dim, smoke };
  }

  // ------------------------------------------------------------------- loop

  private ensureLoop() {
    if (this.raf) return;
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      if (!this.canvas) return;
      if (!this.lastT) this.lastT = now;
      const rawDt = (now - this.lastT) / 1000;
      this.lastT = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      const speed = clamp(this.params.animationSpeed, 0.35, 1.8);
      this.time += dt * (this.params.reducedMotion ? 0.25 : speed);

      // adaptive resolution
      const frameMs = rawDt * 1000;
      if (frameMs > 0 && frameMs < 120) this.frameEma = this.frameEma * 0.92 + frameMs * 0.08;
      if (this.params.adaptiveQuality && now - this.lastAdapt > 1500) {
        this.lastAdapt = now;
        if (this.frameEma > 23 && this.adaptiveScale > 0.64) {
          this.adaptiveScale = Math.max(0.64, this.adaptiveScale - 0.08);
        } else if (this.frameEma < 13.5 && this.adaptiveScale < 1) {
          this.adaptiveScale = Math.min(1, this.adaptiveScale + 0.05);
        }
        this.stats.fps = Math.round(1000 / Math.max(1, this.frameEma));
        this.stats.frameMs = this.frameEma;
        this.stats.renderScale = this.adaptiveScale;
        this.stats.quality = this.params.quality;
        if (this.canvas) {
          this.stats.width = this.canvas.width;
          this.stats.height = this.canvas.height;
        }
      }

      this.renderFrame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }
}

function hexRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const glassEngine = new GlassEngine();
export { IDENTITY as _IDENTITY };

// Dev-only diagnostics hook (used by the automated visual/performance checks).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __arGlass?: GlassEngine }).__arGlass = glassEngine;
}
