// "Play my résumé": draws the maze game in 3D and handles its screens, sound and controls. The rules live in maze.js.
import * as THREE from 'three';
import {Game, LEVELS, BUGS, DIRS, N, MID, cellOf} from './maze.js';

export function arcade({view, wake, mat, mesh, box, cyl, tex, sans, C, still}) {
  const $ = id => document.getElementById(id), section = $('play');
  if (!section) return;
  const cam = new THREE.PerspectiveCamera(30, 1, 8, 80), phone = () => innerWidth <= 820;
  const ACROSS = 17.6, DEEP = 17.6, P = new THREE.Vector3(), centre = new THREE.Vector3(0, 0, 0), eye = new THREE.Vector3();
  let far = 40;
  const v = view('gl-maze', cam, (c, a) => { // back away until the whole board is inside the frame
    const tilt = (phone() ? 69 : 60) * Math.PI / 180, y = (px, z) => P.set(px, 0.4, z).project(c).y;
    let z = 0;
    for (far = 22; far < 75; far += 0.4) {
      const aim = () => { c.position.set(0, Math.sin(tilt) * far, z + Math.cos(tilt) * far); c.lookAt(0, 0, z); c.updateProjectionMatrix(); c.updateMatrixWorld(); };
      aim(); for (let i = 0; i < 4; i++) { z -= (y(0, -DEEP / 2) + y(0, DEEP / 2)) / 2 * far * Math.tan(15 * Math.PI / 180) / Math.sin(tilt); aim(); } // same gap above and below
      if ([-1, 1].every(e => Math.abs(P.set(ACROSS / 2, 0.4, e * DEEP / 2).project(c).x) < 0.965 && Math.abs(y(0, e * DEEP / 2)) < 0.955)) break;
    }
    centre.set(0, 0, z); eye.copy(c.position); c.near = far - 16; c.far = far + 20;
  }, update, {env: 0.42, key: 2.5, from: [-6, 15, 7], range: 13});
  if (!v) return;
  v.key.shadow.mapSize.set(1536, 1536); v.key.shadow.camera.far = 40;

  /* ---------- the board ---------- */
  const world = new THREE.Group(); v.scene.add(world);
  const X = c => c - MID, m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), NONE = new THREE.Vector3(0, 0, 0);
  const base = box(17.5, 0.7, 17.5, 0.3, mat('#16241e', {roughness: 0.6}), 0, -0.36, 0, world); base.castShadow = false;
  const floorMat = mat('#fff', {roughness: 0.75}), floor = mesh(new THREE.PlaneGeometry(17, 17), floorMat, 0, 0.001, 0, world); floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  const wallMat = mat('#24362f', {roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3}), neon = new THREE.MeshBasicMaterial({color: '#fff', toneMapped: false});
  let board = null, dots = null, dotAt = new Map(), cups = new Map(), tokens = new Map(), gift = null, flash = 0;

  function outlines(rows) { // walk around every block of wall, keeping the wall on the right
    const wall = (c, r) => (rows[r] || '')[c] === '#', edges = new Map(), add = (x, y, dx, dy) => { const k = x + ',' + y; edges.set(k, [...(edges.get(k) || []), [x, y, dx, dy]]); };
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (wall(c, r)) { if (!wall(c, r - 1)) add(c, r, 1, 0); if (!wall(c + 1, r)) add(c + 1, r, 0, 1); if (!wall(c, r + 1)) add(c + 1, r + 1, -1, 0); if (!wall(c - 1, r)) add(c, r + 1, 0, -1); }
    const loops = [];
    for (const list of edges.values()) while (list.length) {
      let e = list.pop(); const turns = [], first = e;
      for (;;) {
        const [x, y, dx, dy] = e, next = edges.get((x + dx) + ',' + (y + dy)) || [];
        if (!next.length) { if (first[2] !== dx || first[3] !== dy) turns.push([x + dx, y + dy, dx, dy, first[2], first[3]]); break; }
        const i = Math.max(0, next.findIndex(n => n[2] === -dy && n[3] === dx)), n = next.splice(i, 1)[0];
        if (n[2] !== dx || n[3] !== dy) turns.push([x + dx, y + dy, dx, dy, n[2], n[3]]);
        e = n;
      }
      loops.push(turns);
    }
    return loops;
  }
  function trace(path, turns, inset, r) { // the outline pulled in from the corridor, with round corners
    const pts = turns.map(([x, y, a, b, c, d]) => [x - N / 2 + (-b - d) * inset, -(y - N / 2 + (a + c) * inset), a, -b, c, -d]);
    pts.forEach(([x, y, a, b, c, d], i) => { path[i ? 'lineTo' : 'moveTo'](x - a * r, y - b * r); path.quadraticCurveTo(x, y, x + c * r, y + d * r); });
    path.closePath(); return path;
  }
  const area = t => t.reduce((s, p, i) => { const n = t[(i + 1) % t.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0);
  const holds = (t, x, y) => t.reduce((s, p, i) => { const n = t[(i + 1) % t.length]; return (p[1] > y) !== (n[1] > y) && x < (n[0] - p[0]) * (y - p[1]) / (n[1] - p[1]) + p[0] ? !s : s; }, false);
  const flat = g => { g.rotateX(-Math.PI / 2); return g; };

  function build(game) {
    if (board) { world.remove(board); board.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material !== floorMat) o.material.map.dispose(); }); }
    board = new THREE.Group(); world.add(board); cups = new Map(); tokens = new Map(); gift = null;
    const color = new THREE.Color(game.spec.color), loops = outlines(game.rows), solid = loops.filter(l => area(l) > 0), holes = loops.filter(l => area(l) < 0);
    wallMat.color.set('#22332c').lerp(color, 0.1); neon.color.copy(color);
    for (const s of solid) {
      const shape = trace(new THREE.Shape(), s, 0.2, 0.2);
      holes.filter(h => holds(s, h[0][0], h[0][1] + 0.001) || holds(s, h[0][0] + 0.001, h[0][1])).forEach(h => shape.holes.push(trace(new THREE.Path(), h, 0.2, 0.2)));
      mesh(flat(new THREE.ExtrudeGeometry(shape, {depth: 0.42, bevelThickness: 0.07, bevelSize: 0.06, bevelOffset: -0.06, bevelSegments: 3, curveSegments: 5})), wallMat, 0, 0, 0, board);
    }
    for (const l of loops) { // a line of light along the top edge of every wall
      const big = area(l) > 0 ? 0.27 : 0.345, small = area(l) > 0 ? 0.345 : 0.27, ring = trace(new THREE.Shape(), l, big, 0.14); ring.holes.push(trace(new THREE.Path(), l, small, 0.14));
      const o = mesh(flat(new THREE.ShapeGeometry(ring, 5)), neon, 0, 0.5, 0, board); o.castShadow = o.receiveShadow = false;
    }
    if (floorMat.map) floorMat.map.dispose();
    floorMat.map = tex(1088, 1088, (x, w) => { // the same light spilling onto the floor
      x.fillStyle = '#0d1613'; x.fillRect(0, 0, w, w); x.scale(64, 64); x.translate(N / 2, N / 2); x.strokeStyle = game.spec.color; x.shadowColor = game.spec.color;
      for (const [blur, a, lw] of [[46, 0.3, 0.12], [16, 0.35, 0.08]]) for (const l of loops) {
        x.shadowBlur = blur; x.globalAlpha = a; x.lineWidth = lw; x.beginPath();
        l.forEach(([px, py], i) => x[i ? 'lineTo' : 'moveTo'](px - N / 2, py - N / 2)); x.closePath(); x.stroke();
      }
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.shadowBlur = 0;
    }); floorMat.needsUpdate = true;
    const door = mesh(new THREE.BoxGeometry(0.96, 0.1, 0.12), new THREE.MeshBasicMaterial({color: C.gold}), 0, 0.3, 7 - MID, board); door.castShadow = false;

    dotAt = new Map(); dots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.17, 0.17), new THREE.MeshBasicMaterial({color: '#FFF1CF'}), game.dots.size); board.add(dots);
    [...game.dots].forEach((k, i) => { const [c, r] = cellOf(k); dotAt.set(k, i); dots.setMatrixAt(i, m4.makeTranslation(X(c), 0.24, X(r))); });
    for (const k of game.coffee) { const [c, r] = cellOf(k), o = cup(); o.position.set(X(c), 0, X(r)); board.add(o); cups.set(k, o); }
    for (const [k, s] of game.skills) { const o = token(s.name, s.c); o.position.set(X(s.c), 0, X(s.r)); board.add(o); tokens.set(k, o); }
  }
  function cup() {
    const g = new THREE.Group(), white = mat('#f7f4ec', {roughness: 0.3, clearcoat: 0.6});
    cyl(0.29, 0.22, 0.46, white, 0, 0.36, 0, g, 24); cyl(0.245, 0.245, 0.02, mat('#4a2a14', {roughness: 0.25}), 0, 0.592, 0, g, 24);
    const h = mesh(new THREE.TorusGeometry(0.13, 0.045, 8, 18), white, 0.31, 0.38, 0, g); h.scale.y = 1.1; return g;
  }
  const label = (text, bg, ink) => {
    const c = document.createElement('canvas').getContext('2d'); sans(c, 700, 58); const w = Math.ceil(c.measureText(text).width) + 56, h = 100;
    const t = tex(w, h, x => { x.fillStyle = bg; x.beginPath(); x.roundRect(2, 2, w - 4, h - 4, 26); x.fill(); x.fillStyle = ink; x.textAlign = 'center'; sans(x, 700, 58); x.fillText(text, w / 2, 72); });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({map: t, transparent: true, depthTest: false, toneMapped: false})); s.scale.set(w / 100 * 0.72, 0.72, 1); s.renderOrder = 5; return s;
  };
  function token(name, c, accent = C.gold) { // a spinning coin with its name floating above it
    const g = new THREE.Group(), coin = new THREE.Group(); g.add(coin); g.coin = coin; coin.position.y = 0.52;
    const m = cyl(0.36, 0.36, 0.13, mat(accent, {metalness: 0.45, roughness: 0.25, clearcoat: 0.6}), 0, 0, 0, coin, 32); m.rotation.x = Math.PI / 2;
    const s = label(name, '#F6F8F5', '#10201a'); g.tag = s; s.position.set(0, 1.5, 0); g.add(s);
    g.side = c < 4 ? 1 : c > 12 ? -1 : 0; return g;
  }

  /* ---------- the player: a hungry gold wallet with your initials ---------- */
  const me = new THREE.Group(), body = new THREE.Group(), lid = new THREE.Group(); world.add(me); me.add(body);
  (() => {
    const gold = mat('#ffb92e', {metalness: 0.3, roughness: 0.3, clearcoat: 0.8}), dark = mat('#2b1a05', {roughness: 0.7}), white = mat('#ffffff', {roughness: 0.2, clearcoat: 1}), black = mat('#120c04', {roughness: 0.2});
    box(0.8, 0.3, 0.8, 0.13, gold, 0, 0.3, 0, body); box(0.66, 0.02, 0.66, 0.01, dark, 0, 0.45, 0.02, body);
    lid.position.set(0, 0.46, -0.36); body.add(lid); box(0.8, 0.34, 0.8, 0.14, gold, 0, 0.17, 0.36, lid); box(0.66, 0.02, 0.66, 0.01, dark, 0, -0.005, 0.38, lid);
    for (const s of [-1, 1]) { mesh(new THREE.SphereGeometry(0.15, 20, 14), white, s * 0.21, 0.36, 0.56, lid); mesh(new THREE.SphereGeometry(0.08, 14, 10), black, s * 0.21, 0.41, 0.655, lid); const f = box(0.24, 0.14, 0.34, 0.06, dark, s * 0.2, 0.08, 0.03, me); f.name = 'foot'; }
    const ls = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.34), mat('#fff', {transparent: true, map: tex(184, 136, (x, w, h) => { x.fillStyle = '#3a2503'; x.textAlign = 'center'; sans(x, 750, 100); x.fillText('LS', w / 2, 106); })})); ls.rotation.x = -Math.PI / 2; ls.position.set(0, 0.345, 0.2); lid.add(ls);
  })();
  const feet = me.children.filter(o => o.name === 'foot');

  /* ---------- the bugs ---------- */
  const SKIN = ['#FF5A3C', '#F46FA0', '#3FA9F5', '#A9D92E'], scaredSkin = new THREE.Color('#DDE7F2'), blink = new THREE.Color('#5d7fb8');
  const bugs = SKIN.map(color => {
    const g = new THREE.Group(), shell = new THREE.Group(), skin = mat(color, {roughness: 0.25, clearcoat: 1}), dark = mat('#17110f', {roughness: 0.5}), white = mat('#fff', {roughness: 0.2}); world.add(g); g.add(shell);
    const b = mesh(new THREE.SphereGeometry(0.4, 28, 18), skin, 0, 0.36, -0.06, shell); b.scale.set(1, 0.85, 1.12);
    const seam = box(0.035, 0.04, 0.72, 0.015, dark, 0, 0.69, -0.1, shell); seam.rotation.x = -0.05;
    for (const [x, z] of [[-0.2, -0.22], [0.2, -0.22], [-0.24, 0.06], [0.24, 0.06]]) { const s = mesh(new THREE.SphereGeometry(0.075, 10, 8), dark, x, 0.61 - Math.abs(z) * 0.1, z, shell); s.scale.y = 0.5; }
    mesh(new THREE.SphereGeometry(0.24, 20, 14), dark, 0, 0.33, 0.36, shell);
    const legs = []; for (const s of [-1, 1]) for (const z of [-0.26, 0, 0.24]) { const l = box(0.3, 0.05, 0.06, 0.02, dark, s * 0.44, 0.14, z, shell); l.rotation.z = s * -0.5; legs.push(l); }
    for (const s of [-1, 1]) { const a = cyl(0.018, 0.018, 0.34, dark, s * 0.13, 0.62, 0.48, shell, 6); a.rotation.set(0.7, 0, s * -0.45); }
    const eyes = new THREE.Group(); g.add(eyes); for (const s of [-1, 1]) { mesh(new THREE.SphereGeometry(0.115, 16, 12), white, s * 0.13, 0.47, 0.5, eyes); mesh(new THREE.SphereGeometry(0.06, 10, 8), dark, s * 0.13, 0.5, 0.585, eyes); }
    return Object.assign(g, {shell, skin, legs, base: new THREE.Color(color)});
  });

  /* ---------- sparks and score pop-ups ---------- */
  const SPARKS = 160, sparks = Array.from({length: SPARKS}, () => ({life: 0, p: new THREE.Vector3(), v: new THREE.Vector3()})), sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), new THREE.MeshBasicMaterial({color: '#fff', toneMapped: false}), SPARKS);
  sparkMesh.frustumCulled = false; world.add(sparkMesh); let spark = 0; const tint = new THREE.Color();
  for (let i = 0; i < SPARKS; i++) { sparkMesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); sparkMesh.setColorAt(i, tint); }
  function burst(x, z, n, colors, power = 4) {
    if (still) return;
    for (let i = 0; i < n; i++) { const s = sparks[spark], a = Math.random() * 7, k = power * (0.35 + Math.random() * 0.65); s.life = s.max = 0.5 + Math.random() * 0.5; s.p.set(x, 0.5, z); s.v.set(Math.cos(a) * k, 2 + Math.random() * power, Math.sin(a) * k); sparkMesh.setColorAt(spark, tint.set(colors[i % colors.length])); spark = (spark + 1) % SPARKS; }
    sparkMesh.instanceColor.needsUpdate = true;
  }
  const pops = []; const popTex = new Map();
  function pop(text, x, z) {
    if (!popTex.has(text)) popTex.set(text, label(text, C.gold, '#1A1204')); const s = popTex.get(text).clone(); s.material = s.material.clone(); s.position.set(x, 1.2, z); world.add(s); pops.push({s, t: 0});
  }

  /* ---------- sound: square waves made on the spot, off until asked for ---------- */
  let audio = null, loud = false, munch = 0;
  function beep(notes, len = 0.07, type = 'square', vol = 0.05) {
    if (!loud || !audio || demo) return;
    notes.forEach((f, i) => { const t = audio.currentTime + i * len, o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len * 0.95); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len); });
  }

  /* ---------- the page around it ---------- */
  const over = $('g-over'), screen = $('g-screen'), file = $('g-file'), chips = $('g-skills'), toastEl = $('g-toast'), pauseBtn = $('g-pause'), soundBtn = $('g-sound'), live = $('g-live');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const btn = (text, gold, fn) => { const b = el('button', 'btn ' + (gold ? 'btn--gold' : 'btn--line'), text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  let best = 0; try { best = +localStorage.getItem('maze-best') || 0; } catch (e) { /* private browsing */ }
  let state = 'idle', wait = 0, demo = true, demoLeft = 24, think = 0, time = 0, shake = 0, game, toastT = 0, shown = '';
  const total = LEVELS.reduce((s, l) => s + l.skills.length, 0);

  function panel(...kids) { over.textContent = ''; over.className = 'g-over'; if (!kids.length) { over.hidden = true; return; } const b = el('div', 'g-card'); kids.forEach(k => k && b.append(k)); over.append(b); over.hidden = false; }
  function record() { // the résumé that fills in as you play
    const s = LEVELS[game.level], done = demo ? 0 : game.found.length;
    $('g-level').textContent = demo ? 'Four jobs, four levels' : `Level ${game.level + 1} of ${LEVELS.length}`;
    file.textContent = '';
    LEVELS.forEach((l, i) => { const li = el('li', demo ? '' : i < game.level || state === 'won' ? 'done' : i === game.level ? 'cur' : 'todo'); li.append(el('span', 'yr', l.year)); const d = el('div'); d.append(el('b', '', l.title), el('span', 'co', l.firm)); if (!demo && i <= game.level) d.append(el('p', '', l.line)); li.append(d); file.append(li); });
    $('g-count').textContent = `${done} of ${total}`; chips.textContent = '';
    if (!demo) [...game.found, ...game.extras].forEach((n, i) => chips.append(el('li', i >= game.found.length ? 'extra' : '', n)));
    chips.classList.toggle('none', demo || !(game.found.length + game.extras.length));
    section.style.setProperty('--lit', s.color); hud();
  }
  function hud() {
    const now = [demo ? 0 : game.score, Math.max(best, demo ? 0 : game.score), demo ? 3 : game.lives].join();
    if (now === shown) return; shown = now;
    $('g-score').textContent = demo ? 0 : game.score; $('g-best').textContent = Math.max(best, demo ? 0 : game.score);
    const l = $('g-lives'); l.setAttribute('aria-label', (demo ? 3 : game.lives) + ' lives'); l.textContent = ''; for (let i = 0; i < 3; i++) l.append(el('i', i < (demo ? 3 : game.lives) ? '' : 'gone'));
  }
  function toast(kind, text) { toastEl.textContent = ''; toastEl.append(el('span', '', kind), el('b', '', text)); toastEl.classList.add('on'); toastT = 1.5; live.textContent = kind + ' ' + text; }
  function save() { if (!demo && game.score > best) { best = game.score; try { localStorage.setItem('maze-best', best); } catch (e) { /* private browsing */ } } }

  function hear(type, d) {
    if (type === 'dot') { dots.setMatrixAt(dotAt.get(d.k), m4.compose(P.set(0, -5, 0), q0, NONE)); dots.instanceMatrix.needsUpdate = true; beep([munch++ % 2 ? 330 : 262], 0.05, 'square', 0.03); }
    if (type === 'coffee') { const o = cups.get(d.k); burst(o.position.x, o.position.z, 14, ['#fff', '#C98B52']); board.remove(o); cups.delete(d.k); beep([392, 523, 659, 784], 0.06); if (!demo) toast('Coffee!', 'Chase the bugs'); }
    if (type === 'skill') { const o = tokens.get(d.k); burst(o.position.x, o.position.z, 26, [C.gold, '#fff', game.spec.color], 5); board.remove(o); tokens.delete(d.k); beep([523, 659, 784, 1047], 0.075); if (!demo) { toast('Skill found', d.name); record(); } }
    if (type === 'bonus') { burst(X(d.x), X(d.y), 20, ['#6FB7FF', '#fff']); beep([784, 988, 1175], 0.07); if (!demo) { toast('Bonus tool', d.name); record(); } }
    if (type === 'fix') { burst(X(d.x), X(d.y), 20, [SKIN[d.id], '#fff']); pop('+' + d.pts, X(d.x), X(d.y)); beep([196, 294, 440, 660], 0.05, 'sawtooth'); if (!demo) toast('Bug fixed', BUGS[d.id]); }
    if (type === 'tidy' && !demo) toast('Every dot eaten', '+1000');
    if (type === 'hit') { burst(X(d.x), X(d.y), 34, [C.gold, C.bad, '#fff'], 5.5); shake = still ? 0 : 0.5; beep([440, 370, 311, 247, 196, 147], 0.11, 'sawtooth'); state = 'hit'; wait = 1.5; if (!demo) { toast('Caught by', BUGS[d.id]); hud(); } }
    if (type === 'clear') { state = 'clear'; wait = 1.7; flash = 1.7; beep([523, 659, 784, 1047, 784, 1047, 1319], 0.1); if (!demo) save(); }
    if (!demo) hud();
  }
  function fresh(level, keep) {
    if (keep) { game.load(level); } else { game = new Game(hear); if (level) game.load(level); }
    build(game); gift = null;
  }
  function intro() {
    const l = game.spec; state = 'ready'; wait = still ? 1.6 : 2.5; record(); live.textContent = `Level ${game.level + 1}. ${l.year}, ${l.title}, ${l.firm}. ${l.line}`;
    panel(el('span', 'g-yr', l.year), el('h3', '', l.title), el('p', 'co', l.firm), el('p', '', l.line)); over.classList.add('brief');
  }
  function play() {
    demo = false; section.classList.add('playing'); fresh(0); intro(); screen.focus({preventScroll: true});
    $('g-cab').scrollIntoView({block: 'start', behavior: still ? 'auto' : 'smooth'}); beep([262, 330, 392, 523], 0.12); wake();
  }
  function again() { fresh(game.level, true); section.classList.add('playing'); intro(); screen.focus({preventScroll: true}); wake(); }
  function pause(on) {
    if (on && (state === 'play' || state === 'ready')) { state = 'pause'; section.classList.remove('playing'); const b = btn('Keep playing', true, () => pause(false)); panel(el('h3', '', 'Paused'), b); b.focus({preventScroll: true}); }
    else if (!on && state === 'pause') { state = 'ready'; wait = 0.6; section.classList.add('playing'); panel(); screen.focus({preventScroll: true}); wake(); }
    pauseBtn.textContent = state === 'pause' ? 'Resume' : 'Pause';
  }
  function start() {
    const kids = [el('h3', '', 'Ready?')]; const how = el('ul', 'g-how');
    [['Grab the 4 gold coins', 'Each one is a skill from that job.'], ['Avoid the bugs', 'You have three lives on every level.'], ['Drink coffee', 'Then you can fix the bugs, for a few seconds.']].forEach(([a, b]) => { const li = el('li'); li.append(el('b', '', a), ' ' + b); how.append(li); });
    panel(...kids, how, btn('Play', true, play), el('p', 'g-keys', phone() || matchMedia('(pointer:coarse)').matches ? 'Swipe to steer, or use the buttons below.' : 'Steer with the arrow keys or W A S D.')); over.classList.add('first');
  }
  function lost() {
    state = 'over'; section.classList.remove('playing'); save();
    const b = btn('Try this level again', true, again), row = el('div', 'ctas'); row.append(b, btn('Start over', false, play));
    panel(el('h3', '', 'The bugs won this one'), el('p', '', `You found ${game.found.length} of ${total} skills and scored ${game.score}.`), row); b.focus({preventScroll: true}); live.textContent = 'Game over';
  }
  function won() {
    state = 'won'; section.classList.remove('playing'); save(); record();
    const slip = el('div', 'g-slip'); slip.append(el('b', '', 'Lashan Samarasinghe')); const dl = el('dl');
    [['Jobs', `${LEVELS.length} of ${LEVELS.length}`], ['Skills', `${game.found.length} of ${total}`], ['Bonus tools', String(game.extras.length)], ['Bugs fixed', String(game.fixed)], ['Score', String(game.score)]].forEach(([a, b]) => { const d = el('div'); d.append(el('dt', '', a), el('dd', '', b)); dl.append(d); }); slip.append(dl);
    const mail = el('a', 'btn btn--gold', 'Email me'); mail.href = document.querySelector('.close .btn--gold').href; const row = el('div', 'ctas'); row.append(mail, btn('Play again', false, play));
    panel(slip, el('h3', '', 'You finished my résumé'), row); over.classList.add('end'); mail.focus({preventScroll: true}); live.textContent = `You finished. Score ${game.score}.`;
    beep([523, 523, 523, 698, 880, 784, 698, 880, 1047], 0.13);
  }

  const KEYS = {ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right'};
  const steer = d => { if (demo || !game) return; game.turn(DIRS[d]); if (state === 'ready' && wait > 0.5 && over.classList.contains('brief')) wait = 0.5; };
  addEventListener('keydown', e => {
    if (demo || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = KEYS[e.key] || KEYS[e.key.toLowerCase()];
    if (k && (state === 'play' || state === 'ready' || state === 'hit' || state === 'clear')) { e.preventDefault(); steer(k); }
    else if (e.key === 'Escape' || e.key.toLowerCase() === 'p') { if (state === 'pause') pause(false); else pause(true); }
  });
  let touch = null;
  screen.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') touch = [e.clientX, e.clientY]; });
  screen.addEventListener('pointermove', e => { // steer as soon as the finger has clearly moved, without waiting for it to lift
    if (!touch) return; const x = e.clientX - touch[0], y = e.clientY - touch[1]; if (Math.hypot(x, y) < 18) return;
    steer(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')); touch = [e.clientX, e.clientY];
  });
  addEventListener('pointerup', () => { touch = null; }); addEventListener('pointercancel', () => { touch = null; });
  section.querySelectorAll('[data-dir]').forEach(b => { b.addEventListener('pointerdown', e => { e.preventDefault(); steer(b.dataset.dir); }); b.addEventListener('click', () => steer(b.dataset.dir)); });
  pauseBtn.addEventListener('click', () => pause(state !== 'pause'));
  soundBtn.addEventListener('click', () => { loud = !loud; if (loud) { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } soundBtn.setAttribute('aria-pressed', loud); soundBtn.textContent = loud ? 'Sound on' : 'Sound off'; beep([523, 784], 0.08); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  new IntersectionObserver(e => { if (e[0].intersectionRatio < 0.3) pause(true); }, {threshold: [0, 0.3]}).observe(screen);

  /* ---------- every frame ---------- */
  const turnTo = (o, d, dt, k) => { const want = Math.atan2(d[0], d[1]); let a = want - o.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a)); o.rotation.y += a * (1 - Math.exp(-k * dt)); };
  const edge = x => Math.max(0.001, Math.min(1, (8.9 - Math.abs(x)) / 0.6)); // shrink away inside the tunnel
  function update(dt) {
    if (!game) { fresh(0); record(); start(); if (still) { place(0); return false; } }
    v.live = !demo; // someone who asked for less motion still gets a game that runs once they press Play
    if (demo) { if (still) return false; if ((demoLeft -= dt) <= 0) return false; }
    else if (state === 'pause' || state === 'over' || state === 'won') { place(dt); return pops.length > 0 || sparks.some(s => s.life > 0); }
    time += dt;
    if (demo && state === 'idle') state = 'play';
    if (state === 'ready' && (wait -= dt) <= 0) { state = 'play'; panel(); }
    if (state === 'play') { if (demo && (think -= dt) <= 0) { think = 0.12; game.pilot(1); } game.step(dt); }
    else if (state === 'hit' && (wait -= dt) <= 0) {
      if (demo) { fresh(0); state = 'play'; } else if (game.lives > 0) { game.reset(); state = 'ready'; wait = 1; } else lost();
    } else if (state === 'clear' && (wait -= dt) <= 0) {
      if (demo) { fresh((game.level + 1) % 4); state = 'play'; section.style.setProperty('--lit', game.spec.color); } else if (game.level < LEVELS.length - 1) { fresh(game.level + 1, true); intro(); } else won();
    }
    if (toastT > 0 && (toastT -= dt) <= 0) toastEl.classList.remove('on');
    place(dt); return true;
  }
  function place(dt) {
    const m = game.me, [x, z] = game.at(m), going = state === 'play' && m.d;
    me.position.set(X(x), 0, X(z)); turnTo(me, m.face, dt || 1, 16);
    lid.rotation.x = going ? -0.32 - 0.32 * Math.sin(time * 19) : state === 'clear' ? -0.5 : -0.12;
    body.position.y = going ? Math.abs(Math.sin(time * 14)) * 0.07 : state === 'clear' ? Math.abs(Math.sin(time * 9)) * 0.6 : 0;
    feet.forEach((f, i) => { f.position.z = 0.03 + (going ? Math.sin(time * 14 + i * Math.PI) * 0.16 : 0); });
    const dying = state === 'hit' ? Math.max(0, (wait - 0.5) / 1) : state === 'over' ? 0 : 1; me.scale.setScalar(Math.max(0.001, dying) * edge(X(x)) * 1.12); if (state === 'hit') me.rotation.y += dt * 14;
    bugs.forEach((o, i) => {
      const b = game.bugs[i]; o.visible = !!b; if (!b) return;
      const [bx, bz] = game.at(b), fixed = b.mode === 'fixed', calm = b.scared && !(game.fright < 2 && Math.sin(time * 16) > 0);
      o.position.set(X(bx), b.mode === 'nest' ? Math.abs(Math.sin(time * 4 + i)) * 0.12 : 0, X(bz)); if (b.d) turnTo(o, b.d, dt || 1, 14);
      o.shell.visible = !fixed; o.skin.color.copy(b.scared ? (calm ? blink : scaredSkin) : o.base); o.scale.setScalar(edge(X(bx)) * (b.scared ? 0.94 : 1.08));
      o.legs.forEach((l, j) => { l.rotation.y = b.mode === 'nest' ? 0 : Math.sin(time * 22 + j * 2.1) * 0.45; });
    });
    cups.forEach((o, k) => { o.position.y = 0.05 + Math.sin(time * 3 + k) * 0.05; o.rotation.y = time * 0.8; });
    const small = phone();
    tokens.forEach(o => { o.coin.rotation.y = time * 2.4; o.tag.visible = !small; o.tag.position.x = o.side * (o.tag.scale.x / 2 - 0.55); });
    if (game.gift && !gift) { gift = token(game.gift.name, MID, '#6FB7FF'); gift.position.set(X(game.gift.c), 0, X(game.gift.r)); board.add(gift); } else if (!game.gift && gift) { board.remove(gift); gift = null; }
    if (gift) { gift.coin.rotation.y = time * 3; gift.tag.visible = !small; }
    if (flash > 0) { flash -= dt; neon.color.set(!still && Math.sin(flash * 14) > 0 ? '#ffffff' : game.spec.color); }
    sparks.forEach((s, i) => { if (s.life <= 0) return; s.life -= dt; s.v.y -= 14 * dt; s.p.addScaledVector(s.v, dt); if (s.p.y < 0.08) { s.p.y = 0.08; s.v.multiplyScalar(0.5); s.v.y = Math.abs(s.v.y); } const k = Math.max(0, s.life / s.max); sparkMesh.setMatrixAt(i, m4.compose(s.p, q0, P.setScalar(k))); sparkMesh.instanceMatrix.needsUpdate = true; });
    for (let i = pops.length - 1; i >= 0; i--) { const p = pops[i]; p.t += dt; p.s.position.y = 1.2 + p.t * 1.6; p.s.material.opacity = Math.max(0, 1 - Math.max(0, p.t - 0.5) * 2.4); if (p.t > 0.95) { world.remove(p.s); p.s.material.dispose(); pops.splice(i, 1); } }
    shake = Math.max(0, shake - dt); const lean = still ? 0 : 1;
    cam.position.copy(eye); cam.position.x += lean * X(x) * 0.12 + Math.sin(time * 90) * shake * 0.35; cam.position.z += lean * X(z) * 0.06 + Math.cos(time * 77) * shake * 0.3;
    if (demo && !still) cam.position.x += Math.sin(time * 0.35) * 3; cam.lookAt(centre);
  }
  window.__maze = {get game() { return game; }, get state() { return state; }, get demo() { return demo; }, play}; // for checking from the console
}
