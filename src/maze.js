// The rules of the maze game, with no graphics or page code, so they can be tested on their own.
export const N = 17, MID = 8;
export const DIRS = {up: [0, -1], left: [-1, 0], down: [0, 1], right: [1, 0]};
const ALL = Object.values(DIRS);

// Every fact here comes from the résumé on the page. "skills" are things that job's entry mentions.
export const LEVELS = [
  {year: '2018', title: 'Junior Software Engineer', firm: 'Appsquire', line: 'Built web and mobile features, APIs and databases for clients.', skills: ['Web apps', 'Mobile apps', 'APIs', 'Databases'], bonus: ['Node.js'], color: '#4FE0A2', bugs: 2, speed: 3.0, daze: 0.45, calm: 10},
  {year: '2022', title: 'Senior Software Engineer', firm: 'Appsquire', line: 'Built a live oil-well monitoring dashboard and mentored junior developers.', skills: ['Laravel', 'Vue.js', 'SignalR', 'Architecture'], bonus: ['GraphQL'], color: '#6FB7FF', bugs: 3, speed: 3.5, daze: 0.32, calm: 9},
  {year: '2023', title: 'Software Developer II', firm: 'AMA', line: 'Helped move old payments to Stripe with zero downtime.', skills: ['Stripe', 'React Native', 'Zero downtime', 'Mentoring'], bonus: ['DynamoDB'], color: '#FF8A6B', bugs: 3, speed: 3.5, daze: 0.34, calm: 8},
  {year: '2026', title: 'Software Developer III', firm: 'AMA', line: 'Lead the Stripe billing work for 1M+ members.', skills: ['TypeScript', 'AWS Lambda', 'Step Functions', 'React'], bonus: ['Playwright', 'Datadog'], color: '#F4F7F5', bugs: 4, speed: 3.7, daze: 0.3, calm: 7}
];
export const BUGS = ['Timeout', 'Duplicate', 'Merge conflict', 'Memory leak'];

// Left halves; each row is mirrored around its last character. # wall, - door, H the bugs' nest, S skill, o coffee
const NEST = ['####.....', '####.###-', '    .#HHH', '####.####', '####.....'];
const MAPS = [
  ['#########', '#S......#', '#.##.##.#', '#........', '#.##.##.#', '#o...##.#', ...NEST, '####.##.#', '#o.......', '#.##.###.', '#.##.###.', '#S.......', '#########'],
  ['#########', '#S.......', '#.##.###.', '#o...#...', '##.#.#.##', '##...#.##', ...NEST, '####.#.##', '#o...#...', '#.##.###.', '#.##.###.', '#S.......', '#########'],
  ['#########', '#S...#...', '#.##.#.##', '#.......#', '#.##.##.#', '#o...##.#', ...NEST, '####.####', '#o.....##', '#.##.#.##', '#.##.#.##', '#S...#...', '#########'],
  ['#########', '#S..#....', '#.#.#.##.', '#.#...#..', '#.##.##.#', '#o...##.#', ...NEST, '####.##.#', '#o.......', '#.#.##.##', '#.#.##.##', '#S..##...', '#########']
].map(rows => rows.map(r => r + r.slice(0, -1).split('').reverse().join('')));
export const maze = i => MAPS[i % MAPS.length];

const col = c => (c + N + 1) % (N + 1); // the tunnel's two mouths, -1 and 17, are one cell
const key = (c, r) => r * (N + 1) + col(c);

export class Game {
  constructor(emit = () => {}, random = Math.random) {
    this.emit = emit; this.random = random;
    this.score = 0; this.fixed = 0; this.found = []; this.extras = [];
    this.load(0);
  }
  load(i) {
    this.lives = 3;
    if (i === this.level && this.saved) Object.assign(this, {score: this.saved.score, fixed: this.saved.fixed, found: [...this.saved.found], extras: [...this.saved.extras]}); // a retry starts from where this level began
    else this.saved = {score: this.score, fixed: this.fixed, found: [...this.found], extras: [...this.extras]};
    this.level = i; this.spec = LEVELS[i]; this.rows = maze(i);
    this.dots = new Set(); this.coffee = new Set(); this.skills = new Map(); this.eaten = 0; this.gift = null; this.gifts = [...this.spec.bonus];
    const names = [...this.spec.skills];
    this.rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === '.' && !(r === 15 && c === MID)) this.dots.add(key(c, r));
      if (ch === 'o') this.coffee.add(key(c, r));
      if (ch === 'S') this.skills.set(key(c, r), {name: names.shift(), c, r});
    }));
    this.total = this.dots.size;
    this.home = this.flood(MID, 8, true);
    this.reset();
  }
  reset() { // everyone back to their places; what has been collected stays collected
    this.me = {c: MID, r: 15, d: null, face: DIRS.left, want: null, t: 0};
    this.bugs = Array.from({length: this.spec.bugs}, (_, i) => ({id: i, c: i ? MID + [0, -1, 1, 0][i] : MID, r: i ? 8 : 6, d: DIRS.left, t: 0, mode: i ? 'nest' : 'roam', wait: i * 3.2, scared: false}));
    this.fright = 0; this.combo = 0; this.clock = 0; this.scatter = true; this.over = false;
  }
  cell(c, r) { return c < 0 || c >= N ? (r === 8 ? ' ' : '#') : (this.rows[r] || '')[c] || '#'; }
  open(c, r, bug) { const x = this.cell(c, r); return x !== '#' && (bug || (x !== '-' && x !== 'H')); }
  flood(c, r, bug, blocked) { // steps from a cell to every cell it can reach
    const seen = new Map([[key(c, r), 0]]), q = [[c, r]];
    for (let i = 0; i < q.length; i++) for (const [x, y] of ALL) {
      const [a, b] = q[i], c2 = col(a + x) === N ? (a + x < 0 ? -1 : N) : col(a + x), k = key(c2, b + y);
      if (!seen.has(k) && this.open(c2, b + y, bug) && !(blocked && blocked(k, seen.get(key(a, b)) + 1))) { seen.set(k, seen.get(key(a, b)) + 1); q.push([c2, b + y]); }
    }
    return seen;
  }
  at(e) { return [e.c + (e.d ? e.d[0] * e.t : 0), e.r + (e.d ? e.d[1] * e.t : 0)]; }
  turn(d) { this.me.want = d; }

  step(dt) {
    if (this.over) return;
    this.clock += dt;
    const scatter = this.clock % 20 < 7;
    this.scatter = scatter;
    if (this.fright > 0 && (this.fright -= dt) <= 0) { this.fright = 0; this.combo = 0; this.bugs.forEach(b => { b.scared = false; }); }
    if (this.gift && (this.gift.left -= dt) <= 0) this.gift = null;
    this.walk(this.me, 5.9 * dt, false);
    if (this.over) return;
    for (const b of this.bugs) {
      if (b.mode === 'nest') { if ((b.wait -= dt) <= 0) b.mode = 'leave'; continue; }
      this.walk(b, (b.mode === 'fixed' ? 11 : b.mode === 'leave' ? 2.6 : b.scared ? this.spec.speed * 0.6 : this.spec.speed) * dt, true);
    }
    const [x, y] = this.at(this.me);
    for (const b of this.bugs) {
      if (b.mode === 'fixed') continue;
      const [a, c] = this.at(b);
      if (Math.hypot(a - x, c - y) > 0.62) continue;
      if (b.scared) { const pts = 200 * 2 ** this.combo++; this.score += pts; this.fixed++; b.scared = false; b.mode = 'fixed'; this.emit('fix', {pts, x: a, y: c, id: b.id}); }
      else { this.over = true; this.lives--; this.emit('hit', {x, y, id: b.id}); return; }
    }
  }
  walk(e, dist, bug) {
    if (!bug && e.want && e.d && e.want[0] === -e.d[0] && e.want[1] === -e.d[1]) { // turning straight back works anywhere
      e.c += e.d[0]; e.r += e.d[1]; e.t = 1 - e.t; e.d = e.want;
    }
    for (let guard = 0; dist > 0 && guard < 8; guard++) {
      if (e.t === 0) { if (bug) this.think(e); else this.steer(e); if (!e.d) return; if (e.c === -1 && e.d[0] < 0) e.c = N; else if (e.c === N && e.d[0] > 0) e.c = -1; }
      const go = Math.min(dist, 1 - e.t); e.t += go; dist -= go;
      if (e.t > 1 - 1e-9) { e.c += e.d[0]; e.r += e.d[1]; e.t = 0; if (!bug) { this.eat(e.c, e.r); if (this.over) return; } }
    }
  }
  steer(e) {
    if (e.want && this.open(e.c + e.want[0], e.r + e.want[1])) e.d = e.want;
    else if (e.d && !this.open(e.c + e.d[0], e.r + e.d[1])) e.d = null;
    if (e.d) e.face = e.d;
  }
  eat(c, r) {
    const k = key(c, r);
    if (this.dots.delete(k)) {
      this.score += 10; this.eaten++; this.emit('dot', {k});
      if (this.gifts.length && (this.eaten === 25 || this.eaten === 55)) this.gift = {name: this.gifts.shift(), c: MID, r: 10, left: 12};
      if (!this.dots.size) { this.score += 1000; this.emit('tidy', {}); }
    }
    if (this.coffee.delete(k)) {
      this.score += 50; this.fright = this.spec.calm; this.combo = 0;
      this.bugs.forEach(b => { if (b.mode === 'fixed') return; b.scared = true; if (b.mode === 'roam' && b.d && b.t > 0) { b.c += b.d[0]; b.r += b.d[1]; b.t = 1 - b.t; b.d = [-b.d[0], -b.d[1]]; } });
      this.emit('coffee', {k});
    }
    if (this.gift && this.gift.c === c && this.gift.r === r) { this.score += 300; this.extras.push(this.gift.name); this.emit('bonus', {name: this.gift.name, x: c, y: r}); this.gift = null; }
    const s = this.skills.get(k);
    if (s) {
      this.skills.delete(k); this.score += 500; this.found.push(s.name); this.emit('skill', {name: s.name, x: c, y: r, k});
      if (!this.skills.size) { this.over = true; this.emit('clear', {last: this.level === LEVELS.length - 1}); }
    }
  }
  aim(b) { // the four classic temperaments
    const m = this.me, f = m.face, first = this.bugs[0];
    if (this.scatter) return [[15, 1], [1, 1], [15, 15], [1, 15]][b.id];
    if (b.id === 1) return [m.c + f[0] * 4, m.r + f[1] * 4];
    if (b.id === 2) return [2 * (m.c + f[0] * 2) - first.c, 2 * (m.r + f[1] * 2) - first.r];
    if (b.id === 3 && Math.hypot(b.c - m.c, b.r - m.r) < 6) return [1, 15];
    return [m.c, m.r];
  }
  think(b) {
    if (b.mode === 'fixed' && b.c === MID && b.r === 8) b.mode = 'leave';
    if (b.mode === 'leave' && b.c === MID && b.r === 6) { b.mode = 'roam'; b.d = this.random() < 0.5 ? DIRS.left : DIRS.right; }
    const pass = b.mode !== 'roam', ways = ALL.filter(d => this.open(b.c + d[0], b.r + d[1], pass));
    if (b.mode === 'fixed') { b.d = this.best(ways, d => this.home.get(key(b.c + d[0], b.r + d[1])) ?? 999); return; }
    if (b.mode === 'leave') { b.d = b.c !== MID ? [Math.sign(MID - b.c), 0] : DIRS.up; return; }
    const on = ways.filter(d => !b.d || d[0] !== -b.d[0] || d[1] !== -b.d[1]), opts = on.length ? on : ways;
    if (b.scared) { b.d = opts[Math.floor(this.random() * opts.length)]; return; }
    if (this.random() < this.spec.daze) { b.d = opts[Math.floor(this.random() * opts.length)]; return; } // bugs get distracted, less so each level
    const [x, y] = this.aim(b);
    b.d = this.best(opts, d => Math.hypot(b.c + d[0] - x, b.r + d[1] - y));
  }
  best(list, cost) { return list.reduce((a, d) => { const k = cost(d); return !a || k < a.k ? {d, k} : a; }, null).d; }

  // An autopilot, for the demo behind the start screen and for testing. It only heads for squares it can reach before a bug.
  pilot(care = 1) {
    const e = this.me, moving = e.t > 0 && e.d, m = moving ? {c: e.c + e.d[0], r: e.r + e.d[1]} : {c: e.c, r: e.r}, near = new Map();
    for (const b of this.bugs) if (b.mode === 'roam' && !b.scared) for (const [k, n] of this.flood(b.c, b.r, false)) if (n < (near.get(k) ?? 99)) near.set(k, n);
    const risk = k => near.get(k) ?? 99, reach = this.flood(m.c, m.r, false, (k, n) => risk(k) <= n + care), here = risk(key(m.c, m.r));
    let goal = null;
    const want = (k, w) => { const n = reach.get(k); if (n !== undefined && (!goal || n + w < goal.n)) goal = {k, n: n + w}; };
    for (const k of this.skills.keys()) want(k, -20);
    for (const k of this.dots) want(k, 0);
    if (here < 8) for (const k of this.coffee) want(k, -30);
    if (here < 5 && (!goal || goal.n > -10)) { goal = null; for (const [k, n] of reach) want(k, -(risk(k) - n) * 3); } // run for the safest corner
    if (!goal || goal.k === key(m.c, m.r)) { const ways = ALL.filter(d => this.open(m.c + d[0], m.r + d[1])); e.want = this.best(ways, d => -risk(key(m.c + d[0], m.r + d[1]))); return; }
    let k = goal.k, step = null; // walk the route back to its first step
    while (reach.get(k) > 0) {
      const [c, r] = [k % (N + 1), Math.floor(k / (N + 1))];
      step = ALL.find(d => { const c2 = c === N && d[0] > 0 ? 0 : c - d[0] < 0 ? N : c - d[0]; return reach.get(key(c2, r - d[1])) === reach.get(k) - 1 && this.open(c2, r - d[1]); });
      if (!step) break; k = key(c - step[0], r - step[1]);
    }
    if (step) e.want = step;
  }
}
export const cellOf = k => [k % (N + 1), Math.floor(k / (N + 1))];
