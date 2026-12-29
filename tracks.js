// Snow that remembers. Every wheel presses its path into a map of the road: 19.2 m across, LONG metres along, wrapping round as you drive.
// red: height change in decimetres (down in the groove, up in the ridges beside it), green: place across the tyre, or 3 where the wheel was sliding, blue: when it happened
import * as THREE from 'three';
export const LONG = 480, CLOCK = 240; // CLOCK: seconds before the time stamp wraps
const {abs, min, max, floor, sin, cos, hypot, random} = Math, mod = (a, n) => ((a % n) + n) % n, AHEAD = 390, BEHIND = 60, QUADS = 900;
export function makeTracks(renderer) {
  const rt = new THREE.WebGLRenderTarget(1024, 4096, {type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 16});
  const P = new Float32Array(QUADS * 8), D = new Float32Array(QUADS * 16), E = new Float32Array(QUADS * 4), I = []; for (let i = 0; i < QUADS; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  const g = new THREE.BufferGeometry(); g.setIndex(I); const at = (n, a, k) => { const b = new THREE.BufferAttribute(a, k); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; }; const aP = at('spot', P, 2), aD = at('press', D, 4), aE = at('born', E, 1); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3));
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec2 spot;attribute vec4 press;attribute float born;varying vec4 k;varying float b,s;void main(){k=press;b=born;s=spot.y;gl_Position=vec4(spot.x/9.6,spot.y/${(LONG / 2).toFixed(1)}-1.,0.,1.);}`,
    // press: across the tyre (1 = its edge), depth in m, sliding 0 to 1, ridge height in m
    fragmentShader: `varying vec4 k;varying float b,s;float h(float x){return fract(sin(x*12.9898)*43758.5453);}float n(float x){float i=floor(x),f=fract(x);return mix(h(i),h(i+1.),f*f*(3.-2.*f));}
    void main(){if(k.x>50.){gl_FragColor=vec4(0.,0.,0.,1.);return;}float u=abs(k.x),side=k.x>0.?7.:3.,w=n(s*3.1+side)*.6+n(s*11.+side)*.4; // snow is never even: depth and ridges wander
     float edge=1.+(n(s*7.+side*5.)-.5)*mix(.16,.45,k.z);float dip=-k.y*(.82+.36*w)*smoothstep(edge+.14,edge-.16,u)*mix(1.,.75+.5*n(u*9.+s*.3),k.z);
     float r=(u-edge-.30)/mix(.30,.44,k.z);float up=k.w*(.35+1.30*w)*exp(-r*r);gl_FragColor=vec4((dip+up)*10.,k.z>.45?3.:clamp(k.x,-1.,1.),b,smoothstep(2.15,1.75,u));}`}));
  mesh.frustumCulled = false; const scene = new THREE.Scene(), cam = new THREE.Camera(); scene.add(mesh);
  const last = new Map(), history = []; let n = 0, front = null, clock = 0;
  const quad = (x0, y0, x1, y1, half, depth, slip, ridge, born) => { // one stretch of track, from the last place to the new one
    if (n >= QUADS - 2) return; const dx = x1 - x0, dy = y1 - y0, l = hypot(dx, dy) || 1, ox = dy / l * half * 2.15, oy = -dx / l * half * 2.15, ex = dx / l * .03, ey = dy / l * .03, base = mod(y0, LONG) - y0;
    for (const o of min(y0, y1) + base < 1 ? [0, LONG] : max(y0, y1) + base > LONG - 1 ? [0, -LONG] : [0]) { let p = n * 8, d = n * 16; for (const [x, y, s] of [[x0 - ex - ox, y0 - ey - oy, -1], [x0 - ex + ox, y0 - ey + oy, 1], [x1 + ex + ox, y1 + ey + oy, 1], [x1 + ex - ox, y1 + ey - oy, -1]]) { P[p++] = x; P[p++] = y + base + o; D[d++] = s * 2.15; D[d++] = depth; D[d++] = slip; D[d++] = ridge; } E.fill(born, n * 4, n * 4 + 4); n++; } };
  const wipe = (y0, y1) => { for (let y = y0; y < y1; y += 60) { const e = min(y + 60, y1), b = mod(y, LONG) - y; for (const o of e + b > LONG ? [0, -LONG] : [0]) { if (n >= QUADS) return; let p = n * 8; for (const [x, yy] of [[-9.6, y], [9.6, y], [9.6, e], [-9.6, e]]) { P[p++] = x; P[p++] = yy + b + o; } D.fill(99, n * 16, n * 16 + 16); E.fill(0, n * 4, n * 4 + 4); n++; } } };
  // Cars that came by before you: older, half-buried pairs of tracks that wander and now and then change lane
  const LANE = [-5.4, -1.8, 1.8, 5.4], older = Array.from({length: 7}, (_, i) => ({lane: LANE[i % 4], to: LANE[i % 4], x: LANE[i % 4], off: random() - .5, age: 6 + random() * 26, turn: 40 + random() * 240, wide: i === 5 ? .95 : .78}));
  function past(y0, y1) { for (let y = y0; y < y1; y += 3) for (const c of older) { const e = min(y + 3, y1), was = c.x; if ((c.turn -= 3) < 0) { c.turn = 130 + random() * 380; c.to = LANE[max(0, min(3, LANE.indexOf(c.to) + (random() < .5 ? -1 : 1)))]; c.off = (random() - .5) * 1.1; if (random() < .4) c.age = 5 + random() * 30; } c.x += max(-.16, min(.16, c.to + c.off + .16 * sin(e * .019 + c.off * 30) - c.x)); for (const s of [-1, 1]) quad(was + s * c.wide, y, c.x + s * c.wide, e, c.wide > .9 ? .17 : .12, .022, 0, .012, mod(clock - c.age, CLOCK)); } }
  return {texture: rt.texture, rt,
    reset() { front = null; last.clear(); },
    // cars: [{id, s, lat, yaw, wheels: [[x, z]...], half, heavy, slip}]
    update(t, here, cars) {
      clock = mod(t, CLOCK); n = 0; const f = here + AHEAD; if (front == null || f < front - 5 || f > front + LONG) { renderer.setRenderTarget(rt); renderer.clear(); front = here - BEHIND; last.clear(); }
      while (f > front + .5 && n < QUADS - 200) { const e = min(f, front + 24); wipe(front, e); past(front, e); front = e; }
      for (const c of cars) { if (c.s > front - 8 || c.s < here - BEHIND + 10) { for (let i = 0; i < c.wheels.length; i++) last.delete(c.id + '.' + i); continue; } const S = sin(c.yaw), C = cos(c.yaw);
        c.wheels.forEach(([x, z], i) => { const key = c.id + '.' + i, X = c.lat + x * C - z * S, Y = c.s - z * C - x * S, w = last.get(key); if (abs(X) > 9.4) { last.delete(key); return; } if (!w) { last.set(key, [X, Y]); return; } const l = hypot(X - w[0], Y - w[1]); if (l > 14) { w[0] = X; w[1] = Y; return; } if (l < .10) return;
          const s = c.slip, r = c.id === 'me' ? .5 : mod(c.id * .618, 1), side = 1 + (x < 0 ? -.10 : .10) * (r - .5) * 2; // no two cars press quite alike
          quad(w[0], w[1], X, Y, c.half * (.94 + r * .12) * (1 + s * .35), (.022 + r * .008 + c.heavy * .010) * side * (1 + s * .45), s, (.018 + c.heavy * .005) * (1 + s * 1.3), clock); w[0] = X; w[1] = Y; }); }
      if (!n) return; g.setDrawRange(0, n * 6); for (const a of [aP, aD, aE]) a.needsUpdate = true; const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.autoClear = auto;
    }};
}
