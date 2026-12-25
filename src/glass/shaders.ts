/** Shared GLSL ES 3.00 sources for the AR MUSIC optical engine. */

export const FULLSCREEN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * Renders the composited environment (Canvas2D art direction + live light
 * bloom + grain + subtle lens vignette) into the backdrop framebuffer.
 */
export const BACKDROP_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform vec2 uResolution;
uniform float uTime;
uniform float uAnimSpeed;
uniform float uTheme;
uniform float uOverlay;
uniform vec3 uAccent;
uniform vec3 uGlow;
uniform vec3 uDeep;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  float ar = uResolution.x / max(uResolution.y, 1.0);
  float srcAr = 1.6;
  vec2 uv = vUv;
  vec2 centered = uv - 0.5;
  if (ar > srcAr) centered.x *= ar / srcAr;
  else centered.y *= srcAr / ar;
  vec2 sceneUv = centered + 0.5;
  // gentle ambient drift, as if the light field were breathing
  float drift = 0.004 * uAnimSpeed;
  sceneUv.x += sin(uTime * 0.07) * drift;
  sceneUv.y += cos(uTime * 0.055) * drift * 0.7;
  vec3 col = texture(uScene, clamp(sceneUv, 0.001, 0.999)).rgb;

  // live light bloom that slowly wheels through the environment
  vec2 top = vec2(vUv.x, 1.0 - vUv.y);
  float t = uTime * 0.055 * uAnimSpeed;
  vec2 b1 = vec2(0.72 + 0.075 * sin(t), 0.30 + 0.05 * cos(t * 0.8));
  vec2 b2 = vec2(0.20 + 0.06 * cos(t * 0.7), 0.72 + 0.05 * sin(t * 0.9));
  float d1 = length((top - b1) * vec2(ar, 1.0));
  float d2 = length((top - b2) * vec2(ar, 1.0));
  float bloom1 = exp(-d1 * d1 * 3.6) * (1.0 - uOverlay * 0.55);
  float bloom2 = exp(-d2 * d2 * 4.4) * (1.0 - uOverlay * 0.55);
  vec3 lightTint = mix(uAccent, uGlow, 0.62);
  float amt = mix(0.15, 0.10, uTheme);
  col = mix(col, lightTint, bloom1 * amt);
  col += uGlow * bloom2 * mix(0.07, 0.04, uTheme);

  // soft diagonal daylight sweep
  float sweep = top.x * 0.72 + top.y * 0.38;
  float lightBand = exp(-pow((sweep - (0.34 + 0.08 * sin(t * 0.6))) / 0.16, 2.0));
  col += vec3(1.0) * lightBand * mix(0.045, 0.018, uTheme);

  // photographic vignette (very restrained, keeps the world white)
  vec2 vc = top - 0.5;
  float vig = dot(vc, vc);
  col *= 1.0 - vig * mix(0.10, 0.22, uTheme) - uOverlay * mix(0.12, 0.28, uTheme);

  // dithered film grain to eliminate banding in near-white gradients
  float g = hash(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5;
  col += g * mix(0.020, 0.030, uTheme);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

/** Blits the backdrop framebuffer to the default framebuffer. */
export const BLIT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uBackdrop;
void main() {
  fragColor = vec4(textureLod(uBackdrop, vUv, 0.0).rgb, 1.0);
}`;

export const GLASS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
uniform vec2 uViewport; // CSS pixels
uniform vec4 uBox;      // left, top, width, height of the expanded quad (CSS px)
out vec2 vScreen;       // screen position in CSS px (top-left origin)
void main() {
  vec2 local = aCorner * 0.5 + 0.5;
  vec2 px = uBox.xy + local * uBox.zw;
  vScreen = px;
  vec2 clip = (px / uViewport) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

/**
 * The optical heart of AR MUSIC.
 *
 * Every surface is drawn by this single shader: an analytic rounded-box SDF is
 * deformed by spring physics, converted into a surface normal, and used to
 * refract a mip-frosted copy of the environment behind the glass. Fresnel rim
 * brightening, an inner refracted shadow band, chromatic dispersion, two
 * moving specular lobes and a soft two-layer drop shadow are then composited.
 */
export const GLASS_FS = `#version 300 es
precision highp float;

in vec2 vScreen;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform vec2 uViewport;      // CSS px
uniform vec4 uRect;          // center.xy, halfSize.xy (CSS px)
uniform float uRadius;       // corner radius (CSS px)
uniform vec2 uPull;          // liquid deformation target (CSS px, local frame)
uniform float uPress;        // 0..1
uniform float uHover;        // 0..1
uniform vec2 uPointer;       // smoothed pointer, local frame (CSS px)
uniform float uPointerActive;// 0..1
uniform float uSeed;         // per-glass identity, for non-synchronised glints
uniform float uTime;
uniform float uQuality;      // 0 low, 1 balanced, 2 high
uniform float uTheme;        // 0 light, 1 dark

// look:  x opacity, y tint amount, z frost multiplier, w refraction multiplier
uniform vec4 uLookA;
// look2: x reflection multiplier, y thickness multiplier, z shadow strength, w glow
uniform vec4 uLookB;
// look3: x chromatic multiplier, y bloom, z backdrop dim, w smoke
uniform vec4 uLookC;
uniform vec3 uTint;          // theme glass tint
uniform vec3 uInk;           // theme ink
uniform vec3 uAccent;
uniform vec3 uGlow;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec2 pullDir() {
  float l = length(uPull);
  return l > 0.0001 ? uPull / l : vec2(1.0, 0.0);
}

// The physically deformed glass outline. Pulling leans the centre toward the
// pointer, elongates the facing edges and thins the perpendicular axis so the
// volume is roughly conserved. The deformation stays axis-aligned in the
// pane's own frame — a hover or drag should make a card lean and stretch like
// soft glass, never spin its whole silhouette to face the cursor.
float shapeSdf(vec2 p, out vec2 qOut, out float rOut, out float amtOut) {
  vec2 halfSize = uRect.zw;
  vec2 dir = pullDir();
  float amt = min(length(uPull), max(halfSize.x, halfSize.y) * 0.6 + 18.0);
  float ax = abs(dir.x);
  float ay = abs(dir.y);
  float pressIn = uPress * min(halfSize.x, halfSize.y) * 0.030;
  // subtle, organic edge breathing when the glass is moving
  float wobble = sin(uTime * 5.2 + uSeed * 3.1) * 0.35 * smoothstep(4.0, 26.0, amt);

  vec2 center = dir * amt * 0.34;
  float sx = max(halfSize.x + amt * (ax * 0.42 + 0.05) - amt * ay * 0.10 - pressIn + wobble * ax, 4.0);
  float sy = max(halfSize.y + amt * (ay * 0.42 + 0.05) - amt * ax * 0.10 - pressIn + wobble * ay, 4.0);
  float r = min(uRadius, min(sx, sy) * 0.96);
  vec2 q = p - center;
  qOut = q;
  rOut = r;
  amtOut = amt;
  return sdRoundBox(q, vec2(sx, sy), r);
}

float sdf(vec2 p) {
  vec2 q; float r; float a;
  return shapeSdf(p, q, r, a);
}

// micro-ripple that rides the stretched edge, strongest where the glass is
// being pulled. Keeps deformation feeling wet and elastic rather than rigid.
float ripple(vec2 p, float d) {
  float amt = length(uPull);
  if (amt < 0.25) return d;
  vec2 dir = pullDir();
  float along = dot(p, dir);
  float across = dot(p, vec2(-dir.y, dir.x));
  float wave = sin(along * 0.085 - uTime * 5.5 + uSeed * 2.0) * 0.55;
  float env = exp(-pow((across) / (uRect.w * 0.55 + 24.0), 2.0));
  return d + wave * env * smoothstep(0.5, 16.0, amt) * 0.65;
}

float sdfFull(vec2 p) {
  return ripple(p, sdf(p));
}

vec2 toBackdropUv(vec2 screenPx) {
  return vec2(screenPx.x / uViewport.x, 1.0 - screenPx.y / uViewport.y);
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Mip-pyramid frosted sampling. Low: one filtered fetch. Balanced: four taps.
// High: eight sparse taps for a smoother, more photographic bokeh.
vec3 frostSample(vec2 screenPos, vec2 spread, float lod) {
  vec3 acc = textureLod(uBackdrop, toBackdropUv(screenPos), lod).rgb;
  if (uQuality < 0.5) return acc;
  if (uQuality < 1.5) {
    vec3 sum = acc;
    sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(1.0, 0.6)), lod + 0.35).rgb;
    sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-1.0, -0.6)), lod + 0.35).rgb;
    sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-0.6, 1.0)), lod + 0.35).rgb;
    sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(0.6, -1.0)), lod + 0.35).rgb;
    return sum / 5.0;
  }
  vec3 sum = acc;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(1.0, 0.55)), lod + 0.45).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-1.0, -0.55)), lod + 0.45).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-0.55, 1.0)), lod + 0.45).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(0.55, -1.0)), lod + 0.45).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(0.70, 0.70)), lod + 0.7).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-0.70, -0.70)), lod + 0.7).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(-0.70, 0.70)), lod + 0.7).rgb;
  sum += textureLod(uBackdrop, toBackdropUv(screenPos + spread * vec2(0.70, -0.70)), lod + 0.7).rgb;
  return sum / 9.0;
}

void main() {
  vec2 halfSize = uRect.zw;
  vec2 p = vScreen - uRect.xy;
  float minDim = min(halfSize.x, halfSize.y) * 2.0;

  float opacity = clamp(uLookA.x, 0.0, 1.0);
  float lookTint = uLookA.y;
  float frostMul = uLookA.z;
  float refrMul = uLookA.w;
  float reflectMul = uLookB.x;
  float thickMul = uLookB.y;
  float shadowStrength = uLookB.z;
  float glow = uLookB.w;
  float chromaMul = uLookC.x;
  float bloom = uLookC.y;
  float dim = uLookC.z;
  float smoke = uLookC.w;

  // ---- geometry, normals & antialiasing ----
  float d = sdfFull(p);
  float fw = max(fwidth(d), 0.75);
  float aa = clamp(fw * 0.85, 0.7, 1.8);
  float mask = 1.0 - smoothstep(-aa, aa, d);

  // Surface normal from the deformed SDF (finite differences, CSS px units).
  float ne = 1.15;
  float dx = sdfFull(p + vec2(ne, 0.0)) - sdfFull(p - vec2(ne, 0.0));
  float dy = sdfFull(p + vec2(0.0, ne)) - sdfFull(p - vec2(0.0, ne));
  vec2 N = normalize(vec2(dx, dy) + vec2(1e-5));

  float inside = -d;
  float insideClamped = max(inside, 0.0);

  // ---- soft, physically-plausible drop shadow ----
  float shadowOffset = 6.0 + clamp(halfSize.y * 0.035, 2.0, 12.0);
  float ds = sdf(p - vec2(0.0, shadowOffset));
  float dsContact = sdf(p - vec2(0.0, 2.5));
  float outsideS = max(ds, 0.0);
  float spread = 10.0 + clamp(minDim * 0.075, 6.0, 26.0);
  float shadow = exp(-pow(outsideS / spread, 1.35) * 2.6) * 0.24;
  float contact = exp(-pow(max(dsContact, 0.0) / 3.6, 1.2) * 1.6) * 0.16;
  float shadowA = clamp((shadow + contact) * shadowStrength * (1.0 - uTheme * 0.25), 0.0, 0.8);
  shadowA *= (1.0 - mask);

  // ---- optical thickness parameters ----
  float glassI = clamp(0.45 + thickMul * 0.58, 0.0, 1.6);
  float edgeW = clamp((11.0 + thickMul * 15.0) * clamp(minDim / 92.0, 0.55, 1.25), 7.0, 42.0);
  float insideSoft = smoothstep(0.0, edgeW, insideClamped); // 0 at edge → 1 deep inside
  float bevel = 1.0 - insideSoft;
  float deepBevel = (1.0 - smoothstep(0.0, edgeW * 1.9, insideClamped));
  float rimTight = 1.0 - smoothstep(0.0, edgeW * 0.42, insideClamped);

  // ---- light direction follows the cursor / finger ----
  vec2 baseLight = normalize(vec2(-0.58, -0.82));
  vec2 ptrLight = normalize(uPointer + vec2(0.001, -24.0));
  vec2 L = normalize(mix(baseLight, ptrLight, 0.72 * uPointerActive));
  float ndl = dot(N, L);
  float litSide = smoothstep(-0.15, 0.82, ndl);
  float farSide = smoothstep(-0.08, 0.86, -ndl);

  // ---- build the refracted image ----
  float bendScale = edgeW * (0.74 + 0.52 * refrMul) * (0.62 + 0.48 * refrMul);
  // a slightly domed liquid surface magnifies the centre a touch
  vec2 dome = (p / (halfSize + vec2(1.0))) * bendScale * 0.052;
  // heavy edge bending: like a thick glass tile, the outer bevel acts as a lens
  vec2 lens = dome + N * bevel * bendScale * 0.66 + N * deepBevel * bendScale * 0.24;

  // pointer lensing + pressed dimple
  vec2 pv = p - uPointer;
  float pressR = clamp(minDim * 0.52, 26.0, 150.0);
  float localLens = exp(-dot(pv, pv) / (pressR * pressR));
  lens += (pv / pressR) * localLens * (0.05 + 0.22 * uPress) * uPointerActive * bendScale;
  // dragged glass bends light along the direction of stretch
  lens += N * bevel * length(uPull) * 0.12;

  float frost = clamp((0.08 + 0.92 * frostMul) * (0.45 + 0.55 * thickMul), 0.0, 1.35);
  float blurSpread = mix(2.0, 9.0, frost) * (0.55 + 0.45 * uQuality);
  float blurLod = frost * 2.75 + 0.28;
  float dispAmount = 0.035 * chromaMul * (0.35 + 0.65 * bevel);

  vec3 refr;
  if (dispAmount > 0.0025) {
    vec2 lensR = lens * (1.0 - dispAmount);
    vec2 lensG = lens;
    vec2 lensB = lens * (1.0 + dispAmount);
    vec2 spread2 = vec2(blurSpread, blurSpread * 0.72);
    refr.r = frostSample(vScreen + lensR, spread2, blurLod).r;
    refr.g = frostSample(vScreen + lensG, spread2, blurLod).g;
    refr.b = frostSample(vScreen + lensB, spread2, blurLod).b;
  } else {
    refr = frostSample(vScreen + lens, vec2(blurSpread, blurSpread * 0.72), blurLod);
  }

  // Desaturate and dim a little when a foreground scrim is behind this glass.
  if (dim > 0.001) {
    float luma = dot(refr, vec3(0.2126, 0.7152, 0.0722));
    refr = mix(refr, vec3(luma), dim * 0.35);
    refr *= mix(1.0, mix(0.78, 0.55, uTheme), dim);
  }

  // ---- transparent body tint & diffusion ----
  vec3 glass = refr;
  float lift = mix(1.035, 1.05, uTheme);
  glass = glass * lift + (1.0 - uTheme) * 0.018;
  float frostMix = clamp(frost * 0.26 + lookTint * 0.22, 0.0, 0.82);
  vec3 haze = uTint + uGlow * 0.035;
  glass = mix(glass, haze, frostMix);
  // a hint of the album palette breathes through the thickest parts
  glass = mix(glass, glass * (uAccent * 0.22 + 0.82), bloom * bevel * 0.38);
  // smoked / pressed areas absorb more light
  float absorb = clamp(smoke, 0.0, 0.85) + uPress * 0.045;
  glass *= 1.0 - absorb * 0.62;

  // ---- Fresnel edge reflections ----
  float fresnel = pow(1.0 - clamp(insideClamped / edgeW, 0.0, 1.0), 2.2);
  vec3 highlightCol = mix(vec3(1.0), uGlow, 0.18 * uTheme);
  // bright refractive shoulder on the lit side
  float shoulder = bevel * litSide * (0.44 + 0.30 * (1.0 - uTheme));
  glass = mix(glass, highlightCol, shoulder * clamp(0.58 + 0.36 * reflectMul, 0.0, 1.0));
  // inner caustic line just inside the bevel
  float caustic = exp(-pow((insideClamped - edgeW * 0.52) / max(edgeW * 0.16, 1.4), 2.0));
  glass += highlightCol * caustic * (0.05 + 0.08 * litSide) * clamp(reflectMul, 0.0, 1.5) * (0.55 + 0.45 * uTheme);

  // dark internal refraction band on the side facing away from the light
  float innerBand = deepBevel * (0.25 + 0.75 * farSide);
  vec3 darkTint = mix(glass * 0.32, uInk * 0.58 + 0.02, 0.34);
  float bandAmt = innerBand * (0.20 + 0.15 * thickMul) * clamp(glassI, 0.5, 1.3);
  glass = mix(glass, darkTint, bandAmt * mix(1.0, 0.86, uTheme));

  // compressed edge darkening right at the perimeter gives the tile thickness
  glass *= 1.0 - rimTight * farSide * 0.10 * glassI;

  // ---- crisp specular edge lines ----
  float linePos = mix(1.15, 2.0, smoothstep(0.0, 1.0, thickMul));
  float rimLine = exp(-pow((insideClamped - linePos) / 1.15, 2.0));
  float outerRim = rimLine * mask;
  vec3 edgeSpecCol = mix(vec3(1.0), uGlow, 0.22);
  glass = mix(glass, edgeSpecCol, outerRim * (0.18 + 0.62 * litSide) * clamp(reflectMul, 0.0, 1.4) * mix(0.75, 1.0, uTheme));
  glass *= 1.0 - outerRim * farSide * 0.28;

  // hairline outer contour so glass never disappears on pure white
  float contour = smoothstep(0.0, 1.3, insideClamped) * (1.0 - smoothstep(0.5, 2.1, insideClamped));
  glass = mix(glass, highlightCol, contour * (0.06 + 0.16 * litSide));
  glass -= vec3(0.075) * (1.0 - contour) * farSide * smoothstep(0.0, 2.4, insideClamped) * (1.0 - smoothstep(2.4, 4.2, insideClamped));

  // active / hovered edge illumination, tinted by the album accent
  float activeGlow = clamp(glow, 0.0, 1.5) + uHover * 0.16;
  glass = mix(glass, mix(uAccent, vec3(1.0), 0.35), bevel * activeGlow * 0.22);
  glass += mix(uAccent, uGlow, 0.55) * rimLine * activeGlow * 0.25 * (0.35 + 0.65 * litSide);

  // ---- moving specular highlights (the "wet" glass read) ----
  float t = uTime * (0.6 + 0.4 * clamp(uSeed, 0.0, 1.0));
  vec2 idleA = vec2(-halfSize.x * 0.34 + sin(t * 0.31 + uSeed * 5.0) * halfSize.x * 0.12,
                    -halfSize.y * 0.46 + cos(t * 0.27 + uSeed * 3.0) * halfSize.y * 0.08);
  vec2 pointerSpec = uPointer * vec2(0.72, 0.62) + vec2(-halfSize.x * 0.06, -halfSize.y * 0.14);
  vec2 specCenter = mix(idleA, pointerSpec, uPointerActive);
  vec2 la = vec2(0.806, 0.592);
  vec2 lb = vec2(-0.592, 0.806);
  vec2 sq = vec2(dot(p - specCenter, la), dot(p - specCenter, lb));
  float longAxis = clamp(minDim * 0.27, 18.0, 110.0);
  float shortAxis = clamp(minDim * 0.042, 3.0, 15.0);
  float lobe = exp(-(sq.x * sq.x) / (2.0 * longAxis * longAxis) - (sq.y * sq.y) / (2.0 * shortAxis * shortAxis));
  // clip the highlight inside the glass with a soft inset
  float lobeMask = smoothstep(-1.0, 5.0, insideClamped) * (0.55 + 0.45 * (1.0 - bevel));
  float specI = clamp((0.17 + 0.10 * uPointerActive + 0.06 * uPress) * reflectMul, 0.0, 0.6) * (1.0 + uTheme * 0.25);
  float specAmt = clamp(lobe * lobeMask * specI, 0.0, 0.85);
  glass = 1.0 - (1.0 - glass) * (1.0 - specAmt * highlightCol);

  // second, smaller glint that trails the pointer with a slight parallax
  vec2 idleB = vec2(halfSize.x * 0.38 + cos(t * 0.23) * halfSize.x * 0.08,
                    -halfSize.y * 0.58 + sin(t * 0.29 + 1.3) * halfSize.y * 0.05);
  vec2 pointerB = uPointer * vec2(0.50, 0.42) + vec2(halfSize.x * 0.18, -halfSize.y * 0.36);
  vec2 glintCenter = mix(idleB, pointerB, uPointerActive);
  vec2 gd = p - glintCenter;
  float glintR = clamp(minDim * 0.075, 5.0, 22.0);
  float glint = exp(-dot(gd, gd) / (2.0 * glintR * glintR)) * lobeMask;
  glass = 1.0 - (1.0 - glass) * (1.0 - clamp(glint * 0.11 * reflectMul, 0.0, 0.35) * highlightCol);

  // tiny pin-point sparkle that drifts slowly across the surface
  vec2 sparkC = vec2(sin(t * 0.19 + uSeed * 9.0) * halfSize.x * 0.55,
                     cos(t * 0.17 + uSeed * 4.0) * halfSize.y * 0.42);
  float spark = exp(-dot(p - sparkC, p - sparkC) / (2.0 * 3.2 * 3.2));
  glass += vec3(1.0) * spark * 0.16 * reflectMul * lobeMask * (0.6 + 0.4 * uTheme);

  // soft press glow: pressing warms the surface from within
  glass += mix(uGlow, uAccent, 0.4) * uPress * 0.035 * (0.5 + 0.5 * bevel);

  // interior vignette + grain
  float interior = 1.0 - smoothstep(0.15, 0.95, length(p / (halfSize + vec2(1.0))));
  glass += vec3(1.0) * interior * (0.018 + 0.012 * uTheme);
  glass += (hash21(gl_FragCoord.xy + floor(uTime * 24.0) * 0.0) - 0.5) * 0.013;

  glass = clamp(glass, 0.0, 1.0);
  if (mask < 0.002 && shadowA < 0.002) discard;

  // premultiplied composite: glass over its own soft shadow. The engine
  // blends with (ONE, ONE_MINUS_SRC_ALPHA), so the colour must already be
  // multiplied by alpha — otherwise the faint shadow tail gets divided by a
  // tiny alpha and blooms into a bright rectangle at the quad boundary.
  float aGlass = mask * opacity;
  vec3 shadowCol = mix(vec3(0.09, 0.11, 0.14), vec3(0.0), uTheme);
  vec3 premult = glass * aGlass + shadowCol * (shadowA * opacity) * (1.0 - aGlass);
  float outA = aGlass + shadowA * opacity * (1.0 - aGlass);
  fragColor = vec4(premult, outA);
}`;

/** Flat overlay used for scrims, modal backdrops and fallback fills. */
export const FLAT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec4 uColor;
void main() {
  fragColor = uColor;
}`;
