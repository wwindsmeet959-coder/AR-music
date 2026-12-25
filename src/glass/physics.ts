/**
 * Lightweight spring physics for liquid glass deformation.
 * All values are integrated with semi-implicit Euler in small fixed substeps
 * so behaviour stays stable at any display refresh rate.
 */

export class Spring {
  value: number;
  target: number;
  velocity = 0;
  stiffness: number;
  damping: number;
  mass: number;
  /** Clamp absolute velocity to avoid numerical explosions after tab restore */
  maxVelocity: number;

  constructor(value = 0, stiffness = 180, damping = 16, mass = 1, maxVelocity = 4000) {
    this.value = value;
    this.target = value;
    this.stiffness = stiffness;
    this.damping = damping;
    this.mass = mass;
    this.maxVelocity = maxVelocity;
  }

  step(dt: number): number {
    const h = Math.min(Math.max(dt, 0), 1 / 30);
    const steps = Math.max(1, Math.ceil(h / (1 / 120)));
    const sub = h / steps;
    for (let i = 0; i < steps; i++) {
      const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      this.velocity += (force / this.mass) * sub;
      if (this.velocity > this.maxVelocity) this.velocity = this.maxVelocity;
      else if (this.velocity < -this.maxVelocity) this.velocity = -this.maxVelocity;
      this.value += this.velocity * sub;
    }
    return this.value;
  }

  get settled(): boolean {
    return Math.abs(this.velocity) < 0.0005 && Math.abs(this.value - this.target) < 0.0005;
  }

  snap(value: number) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }
}

export class Spring2 {
  x: Spring;
  y: Spring;

  constructor(x = 0, y = 0, stiffness = 200, damping = 18, mass = 1) {
    this.x = new Spring(x, stiffness, damping, mass, 6000);
    this.y = new Spring(y, stiffness, damping, mass, 6000);
  }

  step(dt: number) {
    this.x.step(dt);
    this.y.step(dt);
  }

  setTarget(x: number, y: number) {
    this.x.target = x;
    this.y.target = y;
  }

  snap(x: number, y: number) {
    this.x.snap(x);
    this.y.snap(y);
  }

  get magnitude() {
    return Math.hypot(this.x.value, this.y.value);
  }
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface RectLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Critically-ish damped spring used for shared UI travel (nav indicator, etc.) */
export class TravelSpring {
  x: Spring;
  y: Spring;
  w: Spring;
  h: Spring;

  constructor(rect?: RectLike) {
    // Lower damping ratio gives a touch of liquid overshoot on arrival.
    this.x = new Spring(rect?.x ?? 0, 230, 22);
    this.y = new Spring(rect?.y ?? 0, 230, 22);
    this.w = new Spring(rect?.w ?? 0, 250, 24);
    this.h = new Spring(rect?.h ?? 0, 250, 24);
  }

  setTarget(rect: RectLike) {
    this.x.target = rect.x;
    this.y.target = rect.y;
    this.w.target = rect.w;
    this.h.target = rect.h;
  }

  snap(rect: RectLike) {
    this.x.snap(rect.x);
    this.y.snap(rect.y);
    this.w.snap(rect.w);
    this.h.snap(rect.h);
  }

  step(dt: number): RectLike {
    this.x.step(dt);
    this.y.step(dt);
    this.w.step(dt);
    this.h.step(dt);
    return { x: this.x.value, y: this.y.value, w: this.w.value, h: this.h.value };
  }

  get velocity(): Vec2 {
    return { x: this.x.velocity + this.w.velocity * 0.5, y: this.y.velocity + this.h.velocity * 0.5 };
  }
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
