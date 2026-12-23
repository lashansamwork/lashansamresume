// All 3D on the page. One WebGL context draws every view, then copies it into that view's own 2D canvas.
// Views draw only while something in them moves, so a resting page costs nothing.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {arcade} from './arcade.js';

const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
const C = {gold: '#F2B33D', ok: '#4FE0A2', bad: '#FF6B4A', ink: '#0C1512', paper: '#F6F8F5'};

let gl;
try { gl = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'high-performance'}); } catch (e) { root.classList.remove('gl'); }
if (gl) (document.fonts ? Promise.all(['700 40px Archivo', '500 20px "Geist Mono"', '600 20px "Geist Mono"'].map(f => document.fonts.load(f))).catch(() => {}) : Promise.resolve()).then(start);

function start() {
  gl.setPixelRatio(1);
  gl.toneMapping = THREE.NeutralToneMapping;
  gl.shadowMap.enabled = true;
  gl.setClearColor(0, 0);
  const pm = new THREE.PMREMGenerator(gl), env = pm.fromScene(studio(), 0.02).texture;
  gl.domElement.addEventListener('webglcontextlost', () => root.classList.remove('gl', 'gl-on'));

  // a photo studio: dark room, one big softbox overhead, tall strips that sweep across metal as it turns
  function studio() {
    const s = new THREE.Scene(), lamp = (w, h, x, y, z, k, c = '#ffffff') => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide})); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({color: '#6d7673', side: THREE.BackSide})));
    lamp(12, 9, 0, 11, 3, 5.5); lamp(3.2, 14, -9, 2, 7, 9, '#fff3df'); lamp(1.6, 14, 4.5, 1, 11, 8); lamp(4, 10, 11, 1, 1, 4, '#dff5ea'); lamp(14, 3, 0, -4, 11, 1.6); lamp(8, 8, 0, 2, -11, 2.5);
    return s;
  }

  /* ---------- views ---------- */
  const views = [];
  let raf = 0, last = 0;
  function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    let busy = false;
    for (const v of views) {
      if (!v.seen) continue;
      const moving = v.update(dt) && (!still || v.live);
      if (moving || v.dirty) { paint(v); v.dirty = false; }
      busy = busy || moving;
    }
    if (busy && !document.hidden) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => document.hidden || wake());
  function paint(v) {
    const {w, h} = v; if (!w || !h) return; v.paints++;
    const size = gl.getSize(new THREE.Vector2());
    if (size.x < w || size.y < h) gl.setSize(Math.max(size.x, w), Math.max(size.y, h), false);
    const H = gl.domElement.height;
    gl.setViewport(0, 0, w, h); gl.setScissor(0, 0, w, h); gl.setScissorTest(true);
    gl.render(v.scene, v.camera);
    v.ctx.clearRect(0, 0, w, h);
    v.ctx.drawImage(gl.domElement, 0, H - h, w, h, 0, 0, w, h);
  }
  function view(id, camera, fit, update, light = {}) {
    const canvas = document.getElementById(id), scene = new THREE.Scene();
    if (!canvas) return null;
    scene.environment = env; scene.environmentIntensity = light.env ?? 0.55;
    const key = new THREE.DirectionalLight('#fff4e0', light.key ?? 2.6);
    key.position.set(...(light.from ?? [-4, 7, 8])); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.normalBias = 0.03;
    const r = light.range ?? 5; Object.assign(key.shadow.camera, {left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 30});
    scene.add(key, key.target);
    const v = {canvas, ctx: canvas.getContext('2d'), scene, camera, update, seen: false, dirty: true, paints: 0, w: 0, h: 0, key};
    new ResizeObserver(() => {
      const d = Math.min(Math.max(devicePixelRatio || 1, 1.6), 2), b = canvas.getBoundingClientRect();
      v.w = canvas.width = Math.round(canvas.clientWidth * d); v.h = canvas.height = Math.round(canvas.clientHeight * d);
      if (!v.w || !v.h) return;
      if (camera.isPerspectiveCamera) camera.aspect = v.w / v.h;
      fit(camera, v.w / v.h, b); camera.updateProjectionMatrix(); v.dirty = true; wake();
    }).observe(canvas);
    new IntersectionObserver(e => { v.seen = e[0].isIntersecting; if (v.seen) { v.dirty = true; if (v.enter) v.enter(); wake(); } }, {rootMargin: '80px'}).observe(canvas);
    views.push(v); return v;
  }

  /* ---------- helpers ---------- */
  const damp = (a, b, k, dt) => still ? b : a + (b - a) * (1 - Math.exp(-k * dt));
  const near = (a, b, e = 0.0008) => Math.abs(a - b) < e;
  const ease = t => t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3);
  const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({color, roughness: 0.5, ...o});
  function mesh(geo, m, x = 0, y = 0, z = 0, parent) {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; if (parent) parent.add(o); return o;
  }
  const box = (w, h, d, r, m, x, y, z, p) => mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m, x, y, z, p);
  const cyl = (r1, r2, h, m, x, y, z, p, seg = 48) => mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m, x, y, z, p);
  function rr(w, h, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y).lineTo(x + w - r, y).absarc(x + w - r, y + r, r, -Math.PI / 2, 0).lineTo(x + w, y + h - r).absarc(x + w - r, y + h - r, r, 0, Math.PI / 2)
      .lineTo(x + r, y + h).absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI).lineTo(x, y + r).absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    return s;
  }
  function slab(w, h, d, r, m, bevel = 0.04) {
    const g = new THREE.ExtrudeGeometry(rr(w - bevel * 2, h - bevel * 2, Math.max(0.01, r - bevel)), {depth: d - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 20});
    g.translate(0, 0, -(d - bevel * 2) / 2); return mesh(g, m);
  }
  function face(w, h, r, m) { // a flat rounded panel whose texture fills it
    const g = new THREE.ShapeGeometry(rr(w, h, r), 16), p = g.attributes.position, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
    const o = mesh(g, m); o.castShadow = false; return o;
  }
  function tex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    t.redraw = (...a) => { x.clearRect(0, 0, w, h); draw(x, w, h, ...a); t.needsUpdate = true; }; t.redraw(); return t;
  }
  function waves(x, cx, cy, s, color, lw) {
    x.strokeStyle = color; x.lineWidth = lw; x.lineCap = 'round';
    for (let i = 1; i <= 3; i++) { x.beginPath(); x.arc(cx, cy, s * i, -0.75, 0.75); x.stroke(); }
  }
  const sans = (x, weight, px) => { x.font = `${weight} ${Math.round(px * 1.1)}px Archivo, sans-serif`; if ('fontStretch' in x) x.fontStretch = 'normal'; };
  const mono = (x, weight, px) => { x.font = `${weight} ${px}px "Geist Mono", monospace`; };

  /* ---------- a payment card ---------- */
  function sheen(x, w, h, k) { // brushed bands of light, so the metal reads as metal even face-on
    const g = x.createLinearGradient(0, 0, w, h * 1.1);
    [[0, .34], [.22, .06], [.38, .3], [.46, .02], [.75, 0], [1, .16]].forEach(([p, a]) => g.addColorStop(p, `rgba(255,246,220,${a * k})`));
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  function payCard({front, back, metal, ink, shine = 0.5, chip = true}) {
    const g = new THREE.Group();
    g.add(slab(3.37, 2.125, 0.05, 0.16, mat(metal, {metalness: shine, roughness: 0.27, clearcoat: 0.6, clearcoatRoughness: 0.12}), 0.018));
    const print = draw => mat('#fff', {map: tex(1348, 850, draw), transparent: true, metalness: 0.2, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2});
    const f = face(3.33, 2.085, 0.15, print((x, w, h) => { sheen(x, w, h, shine === 1 ? 0.3 : 0.7); front(x, w, h, ink); })); f.position.z = 0.031; g.add(f);
    const b = face(3.33, 2.085, 0.15, print((x, w, h) => { sheen(x, w, h, shine === 1 ? 0.3 : 0.7); (back || (() => {}))(x, w, h, ink); })); b.position.z = -0.031; b.rotation.y = Math.PI; g.add(b);
    if (chip) {
      const c = slab(0.5, 0.39, 0.03, 0.07, mat('#e9dcc0', {metalness: 1, roughness: 0.22}), 0.01); c.position.set(-1.12, 0.32, 0.03); g.add(c);
      const l = face(0.46, 0.35, 0.05, mat('#fff', {transparent: true, map: tex(184, 140, (x, w, h) => { x.strokeStyle = '#6b5a35'; x.lineWidth = 4; x.strokeRect(62, 40, 60, 60); x.beginPath(); for (const y of [40, 70, 100]) { x.moveTo(0, y); x.lineTo(62, y); x.moveTo(122, y); x.lineTo(w, y); } x.moveTo(92, 0); x.lineTo(92, 40); x.moveTo(92, 100); x.lineTo(92, h); x.stroke(); })}));
      l.position.set(-1.12, 0.32, 0.0465); g.add(l);
    }
    return g;
  }

  arcade({view, wake, mat, mesh, box, cyl, tex, sans, C, still});

  /* ================= hero: terminal, receipt, card ================= */
  (function hero() {
    const cam = new THREE.PerspectiveCamera(26, 1, 6, 40), stage = document.getElementById('stage');
    let phone = false;
    const v = view('gl-hero', cam, (c, a) => {
      phone = innerWidth <= 820;
      const span = phone ? 6.9 : 7.7; // world height in the frame
      c.position.set(0, phone ? 1.62 : 1.2, span / 2 / Math.tan(13 * Math.PI / 180)); c.lookAt(0, phone ? 1.62 : 1.2, 0);
    }, update, {env: 0.5, key: 2.7, from: [-5, 7, 9], range: 5.5});
    if (!v) return;
    const rim = new THREE.DirectionalLight('#6fe9b8', 3.2); rim.position.set(6, 2, -5); v.scene.add(rim);
    const glow = new THREE.PointLight(C.ok, 0, 6); glow.position.set(0, 2.9, 1.7);
    const rig = new THREE.Group(); v.scene.add(rig);
    const body = mat('#33453d', {roughness: 0.42, metalness: 0.15, clearcoat: 0.4, clearcoatRoughness: 0.35}), dark = mat('#141c19', {roughness: 0.35, clearcoat: 0.6});
    const pos = new THREE.Group(); pos.position.y = -1.15; rig.add(pos); pos.add(glow);
    const shell = slab(2.5, 4.7, 0.62, 0.42, body, 0.12); pos.add(shell);
    const hump = box(2.3, 1.0, 0.95, 0.3, body, 0, 1.72, -0.3, pos); hump.rotation.x = -0.05;
    box(2.16, 0.09, 0.14, 0.03, mat('#050807', {roughness: 0.9}), 0, 2.34, 0.02, pos);
    const lip = box(2.18, 0.05, 0.05, 0.02, mat('#9fb1a8', {metalness: 1, roughness: 0.3}), 0, 2.38, 0.1, pos);
    const bez = slab(2.16, 1.52, 0.06, 0.2, dark, 0.02); bez.position.set(0, 1.24, 0.32); pos.add(bez);
    let label = 'Tap card', good = false;
    const scr = tex(980, 660, (x, w, h) => {
      x.fillStyle = good ? C.ok : '#07231A'; x.fillRect(0, 0, w, h);
      const ink = good ? '#062017' : C.ok;
      if (good) { x.strokeStyle = ink; x.lineWidth = 34; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(400, 210); x.lineTo(465, 275); x.lineTo(590, 145); x.stroke(); }
      else waves(x, 440, 215, 46, ink, 20);
      x.fillStyle = ink; x.textAlign = 'center'; sans(x, 700, 124); x.fillText(label, w / 2, 470);
    });
    const glass = face(1.98, 1.333, 0.12, new THREE.MeshPhysicalMaterial({color: '#000', emissive: '#fff', emissiveMap: scr, emissiveIntensity: 1, roughness: 0.12, clearcoat: 1}));
    glass.position.set(0, 1.24, 0.353); pos.add(glass);
    const keyMat = mat('#45584f', {roughness: 0.55}), special = ['#d24a32', C.gold, '#2fae76'];
    for (let i = 0; i < 12; i++) {
      const x = (i % 3 - 1) * 0.72, y = 0.12 - Math.floor(i / 3) * 0.58;
      box(0.6, 0.44, 0.16, 0.07, i > 8 ? mat(special[i - 9], {roughness: 0.4, clearcoat: 0.5}) : keyMat, x, y, 0.36, pos);
      const t = face(0.44, 0.33, 0.04, mat('#fff', {transparent: true, map: tex(176, 132, (c, w, h) => {
        c.strokeStyle = c.fillStyle = i > 8 ? 'rgba(10,20,15,.8)' : '#eef5f1'; c.textAlign = 'center'; c.lineWidth = 11; c.lineCap = 'round';
        if (i < 9) { sans(c, 600, 82); c.fillText(i + 1, w / 2, 96); }
        else { c.beginPath(); if (i === 9) { c.moveTo(66, 44); c.lineTo(110, 88); c.moveTo(110, 44); c.lineTo(66, 88); } else if (i === 10) { c.moveTo(104, 42); c.lineTo(72, 66); c.lineTo(104, 90); } else c.arc(88, 66, 24, 0, 7); c.stroke(); }
      })}));
      t.position.set(x, y, 0.4425); pos.add(t);
    }

    // receipt: a strip of paper whose points are pushed out of the slot along a curve
    const W = 2.06, L = 3.62, N = 90;
    const paper = new THREE.PlaneGeometry(W, L, 6, N);
    const ink = tex(1010, 1775, (x, w, h) => {
      x.fillStyle = C.paper; x.beginPath(); x.moveTo(0, 26);
      for (let i = 0; i <= 20; i++) x.lineTo(i * w / 20, i % 2 ? 0 : 26);
      x.lineTo(w, h); x.lineTo(0, h); x.fill();
      const l = 66, r = w - 66; x.fillStyle = '#15201B';
      sans(x, 750, 96); x.fillText('Lashan', l, 172); x.fillText('Samarasinghe', l, 264);
      mono(x, 600, 56); x.fillText('Full-stack engineer', l, 356); x.fillText('Edmonton', l, 424);
      const rule = y => { x.strokeStyle = '#7d8d85'; x.lineWidth = 4; x.setLineDash([14, 11]); x.beginPath(); x.moveTo(l, y); x.lineTo(r, y); x.stroke(); x.setLineDash([]); };
      rule(486);
      [['Experience', '8+ years'], ['Platform members', '1M+'], ['Cloud', 'AWS'], ['Billing', 'Stripe'], ['Degree', 'BSc']].forEach(([a, b], i) => {
        const y = 576 + i * 88; mono(x, 600, 56); x.textAlign = 'left'; x.fillText(a, l, y); mono(x, 600, 56); x.textAlign = 'right'; x.fillText(b, r, y);
      });
      x.textAlign = 'left'; rule(984); mono(x, 600, 56); x.fillText('Now at AMA', l, 1080); x.fillText('Software Developer III', l, 1152);
      x.fillText('Payment', l, 1290); x.textAlign = 'right'; x.fillText('Approved', r, 1290); x.textAlign = 'left';
    });
    const slip = mesh(paper, new THREE.MeshStandardMaterial({map: ink, side: THREE.DoubleSide, roughness: 0.85, alphaTest: 0.5}), 0, 2.3, 0.02, pos);
    const base = paper.attributes.position.clone(); let printed = -1;
    function feed(p) {
      if (near(p, printed, 1e-5)) return; printed = p;
      const out = p * L * 0.87, P = paper.attributes.position, step = 0.02, ys = [0], zs = [0];
      let y = 0, z = 0;
      for (let s = step; s <= out + step; s += step) { const q = s / L, a = 0.1 - 0.16 * q + 2.1 * Math.pow(q, 5); y += Math.cos(a) * step; z -= Math.sin(a) * step; ys.push(y); zs.push(z); }
      for (let i = 0; i < P.count; i++) {
        const s = Math.max(0, out - (L / 2 - base.getY(i))), k = Math.min(ys.length - 1, s / step), j = Math.floor(k), f = k - j, n = Math.min(ys.length - 1, j + 1);
        const bow = Math.pow(base.getX(i) / (W / 2), 2) * 0.05 * Math.min(1, s);
        P.setXYZ(i, base.getX(i), ys[j] + (ys[n] - ys[j]) * f, zs[j] + (zs[n] - zs[j]) * f + bow);
      }
      P.needsUpdate = true; paper.computeVertexNormals(); paper.computeBoundingSphere(); slip.visible = p > 0.01;
    }

    const card = payCard({metal: '#ffb92e', ink: '#3a2503', front: (x, w, h, c) => {
      waves(x, 1130, 170, 26, c, 13); x.fillStyle = c; sans(x, 650, 62); x.fillText('L Samarasinghe', 74, h - 90);
    }}); card.scale.setScalar(0.66); v.scene.add(card);

    const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.014, 8, 80), new THREE.MeshBasicMaterial({color: C.ok, transparent: true, opacity: 0, depthWrite: false})); r.position.set(0, 1.24, 0.5); pos.add(r); return r; });

    const aim = {x: 0, y: 0}, cur = {x: 0, y: 0}, hold = new THREE.Vector3(); let over = false, t = 99, paid = 1, prog = still ? 1 : 0, scroll = 0, first = true;
    const say = (s, ok) => { if (s === label && ok === good) return; label = s; good = ok; scr.redraw(); };
    const R = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), tmp = new THREE.Vector3();
    function pay() { if (still) { say('Approved', true); prog = 1; v.dirty = true; wake(); return; } t = 0; wake(); }
    v.enter = () => { if (first) { first = false; if (phone || still) { prog = 1; feed(1); } else setTimeout(pay, 350); } };
    function update(dt) {
      t += dt; const was = prog;
      if (t < 5) {
        if (t < 0.42) say('Tap card', false); else if (t < 1) say('Reading', false); else if (t < 4.2) say('Approved', true); else say('Tap card', false);
        if (t < 0.25) prog = damp(prog, 0, 16, dt); else if (t < 1.2) prog = 0; else prog = Math.min(1, Math.floor((t - 1.2) / 1.5 * 26) / 26);
      }
      feed(damp(printed < 0 ? prog : printed, prog, 22, dt));
      cur.x = damp(cur.x, aim.x, 5, dt); cur.y = damp(cur.y, aim.y, 5, dt);
      const sc = still ? 0 : Math.min(1, scrollY / innerHeight); scroll = damp(scroll, sc, 8, dt);
      rig.rotation.set(0.05 + cur.y * 0.1 + scroll * 0.2, -0.32 + cur.x * 0.26 + scroll * 0.75, 0.02);
      rig.position.x = phone ? -0.1 : -0.62;
      if (t < 1) { tmp.set(0.1, 1.05, 1.15); rig.updateMatrixWorld(); pos.localToWorld(P.copy(tmp)); R.set(-0.1, -0.45, -0.07); }
      else if (over) { P.copy(hold); R.set(-0.15 + cur.y * 0.4, -0.3 + cur.x * 0.5, 0.1); }
      else { P.set(phone ? 1.05 : 1.42, phone ? -1.05 : -1.0, 1.5); R.set(-0.17, -0.12, 0.17); }
      const k = over && t > 1 ? 14 : 6.5; card.position.set(damp(card.position.x, P.x, k, dt), damp(card.position.y, P.y, k, dt), damp(card.position.z, P.z, k, dt));
      if (still) card.quaternion.setFromEuler(R); else card.quaternion.slerp(Q.setFromEuler(R), 1 - Math.exp(-7 * dt));
      const g = t > 1 && t < 4.2 ? 7 : 1.2; glow.intensity = damp(glow.intensity, g, 8, dt);
      rings.forEach((r, i) => { const q = (t - 0.95 - i * 0.13) / 0.9; r.material.opacity = q > 0 && q < 1 ? 0.75 * (1 - q) : 0; r.scale.setScalar(1 + ease(q) * 2.4); r.position.z = 0.5 + ease(q) * 0.7; });
      return t < 5 || prog !== was || !near(printed, prog) || !near(cur.x, aim.x) || !near(cur.y, aim.y) || !near(scroll, sc) || card.position.distanceTo(P) > 0.003 || !near(glow.intensity, g, 0.02);
    }
    card.position.set(3.2, -2.4, 2); feed(prog);
    addEventListener('scroll', () => v.seen && wake(), {passive: true});
    if (fine && !still) {
      addEventListener('pointermove', e => { if (!v.seen) return; aim.x = e.clientX / innerWidth * 2 - 1; aim.y = e.clientY / innerHeight * 2 - 1; wake(); }, {passive: true});
      stage.addEventListener('pointermove', e => {
        const b = v.canvas.getBoundingClientRect(), d = cam.position.z - 1.8, hh = Math.tan(13 * Math.PI / 180) * d;
        hold.set(((e.clientX - b.left) / b.width * 2 - 1) * hh * cam.aspect + 0.55, cam.position.y - ((e.clientY - b.top) / b.height * 2 - 1) * hh - 0.4, 1.8); over = true; wake();
      });
      stage.addEventListener('pointerleave', () => { over = false; wake(); });
    }
    document.getElementById('hit').addEventListener('click', pay);
  })();

  /* ================= simulator: four machines over the four lanes ================= */
  (function lanes() {
    const cam = new THREE.OrthographicCamera(-2, 2, 1, -1, 0.1, 30);
    const v = view('gl-lanes', cam, (c, a) => { c.left = -2; c.right = 2; c.top = 2 / a; c.bottom = -2 / a; const s = a < 2.6 ? 1.18 : a > 4 ? 0.98 : 1.08; set.forEach(o => o.scale.setScalar(s)); }, update, {env: 0.6, key: 2.4, from: [-3, 6, 5], range: 3});
    if (!v) return;
    cam.position.set(0, 4.2, 9); cam.lookAt(0, -0.02, 0);
    const X = i => i - 1.5, white = mat('#e7eeea', {roughness: 0.4, clearcoat: 0.4}), slate = mat('#3d5249', {roughness: 0.4, clearcoat: 0.4}), gold = mat('#e8a92e', {metalness: 1, roughness: 0.28});
    const set = [0, 1, 2, 3].map(i => { const g = new THREE.Group(); g.position.set(X(i), -0.32, 0); g.userData.hop = 0; v.scene.add(g); return g; });
    // app: a phone on a stand
    const ph = new THREE.Group(); ph.rotation.set(-0.3, 0.45, 0); ph.position.y = 0.33; set[0].add(ph);
    ph.add(slab(0.36, 0.68, 0.06, 0.07, white, 0.015)); const ps = face(0.31, 0.62, 0.05, new THREE.MeshBasicMaterial({color: '#0b2a20'})); ps.position.z = 0.032; ph.add(ps);
    const pb = face(0.22, 0.09, 0.03, new THREE.MeshBasicMaterial({color: C.gold})); pb.position.set(0, -0.17, 0.034); ph.add(pb);
    const pl = face(0.22, 0.22, 0.03, new THREE.MeshBasicMaterial({color: '#1d5a45'})); pl.position.set(0, 0.09, 0.034); ph.add(pl);
    // gateway: stacked units with lamps
    const gw = new THREE.Group(); gw.rotation.y = 0.45; set[1].add(gw); const lamps = [];
    for (let i = 0; i < 3; i++) { box(0.56, 0.17, 0.46, 0.04, i === 1 ? white : slate, 0, 0.09 + i * 0.2, 0, gw); for (let j = 0; j < 3; j++) { const l = mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({color: C.ok}), -0.19 + j * 0.07, 0.09 + i * 0.2, 0.235, gw); lamps.push(l); } }
    // stripe: a safe
    const sf = new THREE.Group(); sf.rotation.y = 0.45; set[2].add(sf);
    box(0.58, 0.56, 0.46, 0.06, mat('#5f83ff', {roughness: 0.35, clearcoat: 0.6}), 0, 0.3, 0, sf); box(0.46, 0.44, 0.04, 0.03, mat('#7d9bff', {roughness: 0.35, clearcoat: 0.6}), 0, 0.3, 0.235, sf);
    const dial = new THREE.Group(); dial.position.set(0.02, 0.3, 0.28); sf.add(dial); const dk = cyl(0.1, 0.1, 0.05, white, 0, 0, 0, dial); dk.rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++) { const b = box(0.3, 0.026, 0.026, 0.01, white, 0, 0, 0.03, dial); b.rotation.z = i * Math.PI / 3; }
    // ledger: an open book, one coin per entry
    const bk = new THREE.Group(); bk.rotation.y = 0.4; bk.position.y = 0.05; set[3].add(bk);
    box(0.78, 0.05, 0.54, 0.02, mat('#b9472f', {roughness: 0.6}), 0, 0, 0, bk);
    for (const s of [-1, 1]) { const p = box(0.36, 0.07, 0.48, 0.02, white, s * 0.18, 0.06, 0, bk); p.rotation.z = s * 0.08; for (let i = 0; i < 4; i++) { const l = mesh(new THREE.BoxGeometry(0.24, 0.004, 0.014), slate, s * 0.18, 0.098 + (s * s) * 0.002, -0.14 + i * 0.09, bk); l.rotation.z = s * 0.08; } }
    const coins = [0, 1].map(i => { const g = new THREE.Group(); const c = cyl(0.13, 0.13, 0.045, i ? mat('#cfd8d4', {metalness: 1, roughness: 0.3}) : gold, 0, 0, 0, g, 40); g.position.set(-0.18 + i * 0.36, 0.15, 0.04); g.scale.setScalar(0.001); bk.add(g); return g; });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.ShadowMaterial({opacity: 0.35})); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.325; floor.receiveShadow = true; v.scene.add(floor);
    // the message
    const tone = {'': '#ffffff', 't-ok': C.ok, 't-bad': C.bad, 't-key': C.gold};
    const ball = mesh(new THREE.SphereGeometry(0.075, 32, 20), new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff', emissiveIntensity: 0.8, roughness: 0.3})); v.scene.add(ball); ball.visible = false;
    const tail = [1, 2, 3, 4, 5].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06 - i * 0.008, 16, 10), new THREE.MeshBasicMaterial({transparent: true, opacity: 0.5 - i * 0.08})); m.visible = false; v.scene.add(m); return m; });
    let s = null, t = 9, entries = 0;
    const at = (q, o) => { const a = X(s.a), b = X(s.b), lost = /lost|No answer/.test(s.text); const u = lost ? Math.min(q, 1) * 0.55 : q; o.position.set(a + (b - a) * u, 0.02 + Math.sin(Math.min(1, u) * Math.PI) * 0.3 - (lost ? Math.pow(Math.max(0, q - 0.45), 2) * 2.4 : 0), 0.75); };
    addEventListener('sim-run', () => { entries = 0; s = null; t = 9; wake(); });
    addEventListener('sim-step', e => {
      s = e.detail; t = s.live && !still ? 0 : 9; entries = s.ledger.length; if (t) { s = null; }
      else { const c = tone[s.tone]; ball.material.color.set(c); ball.material.emissive.set(c); tail.forEach(m => m.material.color.set(c)); set[s.a].userData.hop = 1; }
      v.dirty = true; wake();
    });
    function update(dt) {
      t += dt; const q = t / 0.5, fly = s && s.a !== s.b && q < 1; ball.visible = !!fly;
      if (fly) { const u = q * q * (3 - 2 * q); at(u, ball); }
      tail.forEach((m, i) => { const w = q - (i + 1) * 0.055, on = s && s.a !== s.b && w > 0 && w < 1; m.visible = !!on; if (on) at(w * w * (3 - 2 * w), m); });
      if (s && s.a !== s.b && q >= 1 && !s.hit) { s.hit = true; if (!/lost|No answer/.test(s.text)) set[s.b].userData.hop = 1; }
      let busy = t < 0.9;
      set.forEach(g => { const u = g.userData; u.hop = damp(u.hop, 0, 7, dt); if (u.hop < 0.004) u.hop = 0; else busy = true; g.position.y = -0.32 + Math.sin(u.hop * Math.PI) * 0.12; g.rotation.y = Math.sin(u.hop * Math.PI * 2) * 0.12; });
      dial.rotation.z = -set[2].userData.hop * 2.4;
      const key = s && s.tone === 't-key', bad = s && s.tone === 't-bad'; lamps.forEach((l, i) => l.material.color.set(key ? C.gold : bad && i % 3 === 2 ? C.bad : C.ok));
      coins.forEach((c, i) => { const want = i < entries && (t > 0.5) ? 1 : i < entries && c.scale.x > 0.5 ? 1 : 0.001, n = damp(c.scale.x, want, 12, dt); c.scale.setScalar(Math.max(0.001, n)); c.rotation.y += dt * (1 - Math.min(1, n)) * 12; if (!near(n, want, 0.004)) busy = true; });
      return busy;
    }
  })();

  /* ================= AMA: a tow truck pulling a payment card ================= */
  (function truck() {
    const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 80);
    const v = view('gl-truck', cam, (c, a) => { const d = Math.max(13, 24.5 / a); c.position.set(0.2 - d * 0.36, d * 0.24, d * 0.9); c.lookAt(0.2, 1.05, 0); }, update, {env: 0.55, key: 2.2, from: [-6, 9, 7], range: 7});
    if (!v) return;
    const g = new THREE.Group(); v.scene.add(g);
    const white = mat('#f4f7f5', {roughness: 0.3, clearcoat: 0.8}), navy = mat('#0f2b22', {roughness: 0.35, clearcoat: 0.6}), glass = mat('#16241f', {roughness: 0.06, metalness: 0.4, clearcoat: 1}), steel = mat('#9aa9a2', {metalness: 1, roughness: 0.35}), rubber = mat('#161b19', {roughness: 0.85}), amber = new THREE.MeshStandardMaterial({color: '#ff9d1c', emissive: '#ff8a00', emissiveIntensity: 0.9});
    box(5.1, 0.28, 1.5, 0.08, navy, 0.1, 0.62, 0, g); // chassis
    box(1.15, 0.72, 1.62, 0.2, white, -2.05, 1.05, 0, g); // hood
    box(1.62, 0.8, 1.7, 0.14, white, -0.9, 1.1, 0, g); // doors
    const cab = box(1.42, 0.86, 1.5, 0.2, white, -0.82, 1.8, 0, g);
    const ws = box(0.05, 0.6, 1.26, 0.02, glass, -1.535, 1.8, 0, g); ws.rotation.z = -0.05;
    for (const z of [-1, 1]) { box(1.02, 0.5, 0.04, 0.02, glass, -0.8, 1.83, z * 0.745, g); box(0.16, 0.05, 0.04, 0.02, steel, -0.45, 1.22, z * 0.86, g); box(0.1, 0.24, 0.1, 0.04, navy, -1.55, 1.55, z * 0.98, g); }
    box(0.08, 0.2, 1.7, 0.03, steel, -2.68, 0.72, 0, g); box(0.05, 0.26, 0.9, 0.02, navy, -2.63, 1.08, 0, g);
    for (const z of [-0.62, 0.62]) { const l = cyl(0.12, 0.12, 0.06, new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff2cc', emissiveIntensity: 1.2}), -2.63, 1.08, z, g); l.rotation.z = Math.PI / 2; }
    box(0.24, 0.12, 1.1, 0.05, amber, -0.82, 2.3, 0, g);
    box(2.35, 0.42, 1.66, 0.08, mat(C.gold, {roughness: 0.35, clearcoat: 0.7}), 1.32, 0.98, 0, g); // bed
    const stripe = box(2.1, 0.1, 1.68, 0.02, navy, 1.32, 0.98, 0, g); stripe.castShadow = false;
    box(0.3, 0.75, 0.9, 0.06, navy, 0.55, 1.5, 0, g);
    const boom = new THREE.Group(); boom.position.set(0.6, 1.72, 0); boom.rotation.z = 0.42; g.add(boom); box(2.7, 0.2, 0.26, 0.05, steel, 1.25, 0, 0, boom); box(1.3, 0.28, 0.34, 0.06, navy, 0.5, 0, 0, boom);
    const wheels = [];
    const wheel = (x, y, z, r, p) => { const w = new THREE.Group(); w.position.set(x, y, z); const a = cyl(r, r, 0.3, rubber, 0, 0, 0, w); a.rotation.x = Math.PI / 2; const b = cyl(r * 0.55, r * 0.55, 0.32, steel, 0, 0, 0, w); b.rotation.x = Math.PI / 2; for (let i = 0; i < 5; i++) { const h = cyl(r * 0.09, r * 0.09, 0.34, navy, Math.cos(i * 1.257) * r * 0.36, Math.sin(i * 1.257) * r * 0.36, 0, w, 12); h.rotation.x = Math.PI / 2; } p.add(w); wheels.push([w, r]); };
    for (const z of [-0.78, 0.78]) { wheel(-1.95, 0.46, z, 0.46, g); wheel(1.55, 0.46, z, 0.46, g); }
    // the load: a card on a dolly, hung from the hook
    const load = new THREE.Group(); load.position.set(5.05, 1.0, 0); g.add(load);
    const c = payCard({metal: '#ffb92e', ink: '#3a2503', front: (x, w, h, k) => { waves(x, 1130, 170, 26, k, 13); mono(x, 600, 74); x.fillStyle = k; x.fillText('1M+ members', 74, h - 90); }});
    c.scale.setScalar(1.02); c.position.set(0, 0.62, 0); c.rotation.set(-0.12, 0, -0.16); load.add(c);
    box(1.7, 0.12, 0.8, 0.04, navy, 0.7, -0.52, 0, load); for (const z of [-0.45, 0.45]) { wheel(1.1, -0.72, z, 0.28, load); }
    const hook = new THREE.Vector3(3.08, 2.75, 0), end = new THREE.Vector3(3.42, 2.05, 0), len = hook.distanceTo(end), cable = cyl(0.025, 0.025, len, steel, 0, 0, 0, g, 10); cable.position.copy(hook).lerp(end, 0.5); cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(hook).normalize());
    const bar = box(1.4, 0.07, 0.07, 0.03, steel, 3.55, 1.02, 0, g); bar.rotation.z = -0.32;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.ShadowMaterial({opacity: 0.28})); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; v.scene.add(floor);
    const REST = -1.55; let x = still ? REST : 13, go = still, t = 0, flash = 0; g.position.x = x;
    v.canvas.addEventListener('pointerenter', () => { flash = 1.6; wake(); });
    new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { go = true; o.disconnect(); flash = 3; wake(); } }, {threshold: 0.55}).observe(v.canvas);
    function update(dt) {
      if (!go) return false; t += dt; const old = x; x = damp(x, REST, 2.1, dt); const d = x - old; g.position.x = x;
      wheels.forEach(([w, r]) => { w.rotation.z -= d / r; }); const sp = Math.min(1, Math.abs(d) / dt / 6 || 0);
      cab.position.y = 1.8 + Math.sin(t * 34) * 0.012 * sp; load.rotation.z = Math.sin(t * 9) * 0.02 * sp + Math.max(0, 0.02 * sp);
      flash = Math.max(0, flash - dt); amber.emissiveIntensity = flash > 0 && !still ? 0.9 + Math.max(0, Math.sin(t * 9)) * 3 : 0.9;
      return !near(x, REST, 0.002) || flash > 0;
    }
  })();

  /* ================= project objects ================= */
  function tile(id, build, {far = 10.4, eye = 0.42, aim = 0.05, ...light} = {}) {
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 40), g = new THREE.Group(); let yaw = 0, want = 0, intro = still ? 1 : 0, go = still, pop = 0;
    const v = view(id, cam, (c, a) => { const d = far / Math.min(1.2, Math.max(a, 0.9)) * 1.15; c.position.set(0, aim + d * eye, d * Math.sqrt(1 - eye * eye)); c.lookAt(0, aim, 0); }, dt => {
      if (!go) return false;
      intro = damp(intro, 1, 3.2, dt); yaw = damp(yaw, want, 5, dt); pop = damp(pop, want ? 1 : 0, 6, dt);
      g.rotation.y = -0.5 + (1 - intro) * -1.6 + yaw; g.scale.setScalar(0.72 + 0.28 * intro + pop * 0.05); part && part(pop, dt);
      return !near(intro, 1) || !near(yaw, want) || !near(pop, want ? 1 : 0);
    }, {env: 0.75, key: 2.6, from: [-4, 7, 5], range: 3.4, ...light});
    if (!v) return; v.scene.add(g); const part = build(g, v.scene);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({opacity: 0.2})); floor.rotation.x = -Math.PI / 2; floor.position.y = -1.2; floor.receiveShadow = true; v.scene.add(floor);
    const host = v.canvas.closest('.tile'); host.addEventListener('pointerenter', () => { want = 0.9; wake(); }); host.addEventListener('pointerleave', () => { want = 0; wake(); });
    new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { go = true; o.disconnect(); wake(); } }, {threshold: 0.4}).observe(v.canvas);
  }
  const rod = (a, b, r, m, p) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), o = cyl(r, r, A.distanceTo(B), m, 0, 0, 0, p, 10); o.position.copy(A).lerp(B, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize()); return o; };

  tile('gl-well', g => { // a block of ground, cut open to show the well
    ['#79bfd4', '#3f8aa6', '#225f79', '#123c4f'].forEach((c, i) => box(2.7, 0.36, 1.9, 0.05, mat(c, {roughness: 0.6}), 0, 0.1 - i * 0.37, 0, g));
    const steel = mat('#13201b', {roughness: 0.4, metalness: 0.5}), gold = mat('#f2b33d', {metalness: 0.6, roughness: 0.3}), y0 = 0.3, y1 = 1.95, k = y => 0.42 - 0.32 * (y - y0) / (y1 - y0), ox = -0.55;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) rod([ox + a * k(y0), y0, 0.35 + b * k(y0)], [ox + a * k(y1), y1, 0.35 + b * k(y1)], 0.032, steel, g);
    for (let i = 0; i < 4; i++) { const a = y0 + i * 0.41, b = a + 0.41, p = k(a), q = k(b); for (const [s, u] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const at = (r, w, y) => u ? [ox + w * r, y, 0.35 + u * r] : [ox + s * r, y, 0.35 + w * r]; rod(at(p, -1, a), at(q, 1, b), 0.018, steel, g); rod(at(q, -1, b), at(q, 1, b), 0.02, steel, g); } }
    box(0.36, 0.14, 0.36, 0.03, gold, ox, y1 + 0.06, 0.35, g);
    const path = new THREE.CatmullRomCurve3([[ox, 0.3, 0.97], [ox, -0.3, 0.97], [ox + 0.12, -0.68, 0.97], [ox + 0.5, -0.82, 0.97], [1.2, -0.84, 0.97]].map(p => new THREE.Vector3(...p)));
    mesh(new THREE.TubeGeometry(path, 60, 0.055, 14), gold, 0, 0, 0, g);
    const dots = [0.6, 0.78, 0.96].map(u => { const p = path.getPoint(u); return mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff0c8', emissiveIntensity: 0.4}), p.x, p.y, p.z, g); });
    return pop => dots.forEach((d, i) => d.scale.setScalar(1 + pop * 0.35 * (1 + i * 0.2)));
  }, {far: 10.2, aim: 0.3, eye: 0.36});
  tile('gl-map', g => {
    box(2.9, 0.26, 2.3, 0.1, mat('#6cc487', {roughness: 0.6}), 0, -0.9, 0, g);
    const road = mat('#ffffff', {roughness: 0.7}), r = (w, d, x, z, a) => { const m = box(w, 0.03, d, 0.01, road, x, -0.765, z, g); m.rotation.y = a; };
    r(2.86, 0.17, 0, 0.42, 0); r(0.17, 2.26, -0.62, 0, 0); r(0.15, 2.26, 0.72, 0, 0); box(0.5, 0.05, 2.28, 0.02, mat('#55aee0', {roughness: 0.2, clearcoat: 1}), 1.18, -0.77, 0, g);
    for (const [x, z, h, c] of [[-1.08, -0.5, 0.5, '#f7faf8'], [-1.08, 0.86, 0.3, '#f2b33d'], [0.05, -0.72, 0.34, '#f7faf8'], [0.35, 0.86, 0.42, '#f7faf8'], [-0.25, 0.86, 0.24, '#ff9d7a']]) box(0.44, h, 0.42, 0.05, mat(c, {roughness: 0.5}), x, -0.77 + h / 2, z, g);
    const pin = new THREE.Group(); pin.position.set(0.05, -0.72, 0.1); g.add(pin); const red = mat('#e4402a', {roughness: 0.25, clearcoat: 1});
    const pts = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = -Math.PI / 2 + t * Math.PI; const rr2 = Math.cos(a) * 0.62, y = 1.35 + Math.sin(a) * 0.62; pts.push(t < 0.38 ? new THREE.Vector2(Math.max(0.001, 0.585 * Math.pow(t / 0.38, 0.9)), 1.12 * (t / 0.38)) : new THREE.Vector2(Math.max(0.001, rr2), y)); }
    mesh(new THREE.LatheGeometry(pts, 64), red, 0, 0, 0, pin); mesh(new THREE.SphereGeometry(0.27, 32, 24), mat('#fff', {roughness: 0.3}), 0, 1.38, 0.42, pin);
    return pop => { pin.position.y = -0.72 + Math.sin(pop * Math.PI) * 0.35 + pop * 0.06; };
  }, {far: 9.2, aim: -0.1, eye: 0.5});
  tile('gl-bolt', g => {
    const s = new THREE.Shape(); [[0.35, 1.5], [-0.85, -0.2], [-0.08, -0.2], [-0.32, -1.5], [0.92, 0.36], [0.12, 0.36]].forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y));
    const geo = new THREE.ExtrudeGeometry(s, {depth: 0.36, bevelThickness: 0.09, bevelSize: 0.08, bevelSegments: 6}); geo.translate(0, 0, -0.18);
    const b = mesh(geo, mat('#39452a', {metalness: 0.9, roughness: 0.2, clearcoat: 1}), 0, 0.42, 0, g); b.scale.setScalar(0.92); b.rotation.set(-0.12, 0.35, -0.08);
    const m = [mat('#f2a51f', {metalness: 1, roughness: 0.28}), mat('#dfe6e2', {metalness: 1, roughness: 0.25})];
    [[-1.15, 0.7, 3, 0], [1.15, 0.45, 5, 1], [0.35, 1.05, 2, 0]].forEach(([x, z, n, k]) => { for (let i = 0; i < n; i++) { const o = new THREE.Group(); o.position.set(x + Math.sin(i * 2.3) * 0.03, -1.13 + i * 0.145, z); g.add(o); cyl(0.4, 0.4, 0.13, m[k], 0, 0, 0, o); const rim = mesh(new THREE.TorusGeometry(0.33, 0.018, 8, 48), m[k], 0, 0.066, 0, o); rim.rotation.x = Math.PI / 2; } });
    return pop => { b.position.y = 0.42 + pop * 0.16; };
  }, {env: 0.9, far: 10, aim: 0.08, eye: 0.34});
  tile('gl-plate', g => {
    const p = (a, m) => mesh(new THREE.LatheGeometry(a.map(q => new THREE.Vector2(...q)), 96), m, 0, -0.95, 0, g), china = mat('#fff8ea', {roughness: 0.18, clearcoat: 1, side: THREE.DoubleSide});
    p([[0.001, 0], [0.95, 0], [1.05, 0.03], [1.62, 0.2], [1.66, 0.24], [1.6, 0.26], [1.05, 0.1], [0.001, 0.08]], china);
    const food = new THREE.Group(); food.position.y = -0.86; g.add(food);
    const half = (x, z, a) => { const h = new THREE.Group(); h.position.set(x, 0.3, z); h.rotation.set(-0.35, a, 0); food.add(h); const sk = mesh(new THREE.SphereGeometry(0.52, 40, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat('#2f5a22', {roughness: 0.6}), 0, 0, 0, h); sk.scale.set(0.82, 0.62, 1.1); const f = cyl(0.5, 0.5, 0.03, mat('#cfe07a', {roughness: 0.45}), 0, 0.005, 0, h); f.scale.set(0.82, 1, 1.1); const e = cyl(0.52, 0.52, 0.02, mat('#7fae3f'), 0, 0, 0, h); e.scale.set(0.82, 1, 1.1); return h; };
    const a1 = half(-0.42, -0.25, 0.5); const st = mesh(new THREE.SphereGeometry(0.2, 32, 20), mat('#7a4320', {roughness: 0.3, clearcoat: 1}), 0, 0.05, 0.1, a1); st.scale.y = 0.8;
    for (const [x, z, r, t] of [[0.55, 0.3, 0.36, 0.25], [0.2, 0.62, 0.3, 0.1], [0.78, -0.18, 0.28, 0.4]]) { const o = new THREE.Group(); o.position.set(x, 0.14 + t * 0.3, z); o.rotation.set(t, 0, -t); food.add(o); cyl(r, r, 0.09, mat('#d8301d', {roughness: 0.25, clearcoat: 1}), 0, 0, 0, o); cyl(r * 0.86, r * 0.86, 0.1, mat('#ff7b5c', {roughness: 0.35}), 0, 0, 0, o); for (let i = 0; i < 5; i++) { const s = mesh(new THREE.SphereGeometry(r * 0.13, 12, 8), mat('#ffd9a0'), Math.cos(i * 1.257) * r * 0.52, 0.045, Math.sin(i * 1.257) * r * 0.52, o); s.scale.y = 0.4; } }
    for (let i = 0; i < 7; i++) { const l = mesh(new THREE.SphereGeometry(0.2, 20, 12), mat(i % 2 ? '#4f9a35' : '#6fb845', {roughness: 0.6}), -0.15 + Math.cos(i * 0.9) * 0.75, 0.1, Math.sin(i * 0.9) * 0.72, food); l.scale.set(1.3, 0.25, 0.75); l.rotation.set(0.3, i * 0.9, 0.3); }
    const steel = mat('#eef2f0', {metalness: 1, roughness: 0.2}), fork = new THREE.Group(); fork.position.set(-1.95, -1.12, 0); g.add(fork); box(0.1, 0.06, 1.4, 0.03, steel, 0, 0, 0.55, fork); box(0.42, 0.06, 0.2, 0.03, steel, 0, 0, -0.2, fork); for (let i = 0; i < 4; i++) box(0.055, 0.05, 0.6, 0.02, steel, -0.18 + i * 0.12, 0, -0.55, fork);
    const knife = new THREE.Group(); knife.position.set(1.95, -1.12, 0); g.add(knife); box(0.12, 0.07, 1.0, 0.03, steel, 0, 0, 0.75, knife); box(0.2, 0.03, 1.25, 0.012, steel, 0.02, 0, -0.35, knife);
    return pop => { food.position.y = -0.86 + pop * 0.12; };
  }, {far: 9.8, aim: -0.9, eye: 0.72});

  /* ================= closing: a metal business card you can spin ================= */
  (function closing() {
    const cam = new THREE.PerspectiveCamera(24, 1, 3, 20), btn = document.getElementById('flip');
    const v = view('gl-close', cam, (c, a) => { const d = Math.max(7.9, 10.4 / a); c.position.set(0, 0, d); c.lookAt(0, 0, 0); }, update, {env: 1.05, key: 2.6, from: [-0.9, 2.4, 8], range: 3});
    if (!v) return;
    const card = payCard({metal: '#1c2421', shine: 1, ink: '#FFD98A',
      front: (x, w, h, c) => { waves(x, 1130, 170, 26, c, 13); x.fillStyle = c; sans(x, 700, 80); x.fillText('Lashan Samarasinghe', 74, h - 150); sans(x, 500, 50); x.fillText('Full-stack engineer, payments', 74, h - 78); },
      back: (x, w, h, c) => { x.fillStyle = '#050706'; x.fillRect(0, 90, w, 170); x.fillStyle = c; sans(x, 700, 62); x.fillText('LashanSamWork@gmail.com', 74, 420); sans(x, 500, 52); x.fillText('linkedin.com/in/lashansam', 74, 510); x.fillText('Edmonton', 74, h - 100); }});
    v.scene.add(card);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({opacity: 0.22})); floor.position.z = -0.95; floor.receiveShadow = true; v.scene.add(floor);
    let turn = still ? -0.35 : -4.4, yaw = turn, pitch = 0.16, wantPitch = 0.16, vel = 0, drag = null, side = 0, moved = 0, go = still;
    const base = () => side * Math.PI - (side % 2 ? -0.28 : 0.35);
    turn = base(); if (still) yaw = turn;
    new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { go = true; o.disconnect(); wake(); } }, {threshold: 0.5}).observe(v.canvas);
    const settle = () => { side = Math.round((yaw + Math.max(-1.2, Math.min(1.2, vel * 0.2))) / Math.PI); turn = base(); wantPitch = 0.16; label(); };
    const label = () => { btn.textContent = side % 2 ? 'Show the front' : 'Turn the card over'; };
    const flip = () => { side++; turn = base(); label(); v.dirty = true; wake(); };
    btn.addEventListener('click', flip);
    const el = v.canvas;
    el.addEventListener('pointerdown', e => { drag = {x: e.clientX, y: e.clientY, t: performance.now()}; moved = 0; vel = 0; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => { if (!drag || still) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y, n = performance.now(); moved += Math.abs(dx); yaw += dx * 0.011; turn = yaw; vel = vel * 0.6 + dx * 0.011 / Math.max(0.008, (n - drag.t) / 1000) * 0.4; wantPitch = Math.max(-0.6, Math.min(0.8, wantPitch + dy * 0.006)); drag = {x: e.clientX, y: e.clientY, t: n}; wake(); });
    const up = () => { if (!drag) return; drag = null; if (moved < 5) flip(); else settle(); wake(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', () => { drag = null; settle(); wake(); });
    function update(dt) {
      if (!go) return false;
      yaw = drag ? yaw : damp(yaw, turn, 3.6, dt); pitch = damp(pitch, wantPitch, 6, dt);
      card.rotation.set(pitch, yaw, 0.06); return !!drag || !near(yaw, turn) || !near(pitch, wantPitch);
    }
  })();

  root.classList.add('gl-on'); wake();
  window.__views = views; // for checking from the console: views[i].paints
}
