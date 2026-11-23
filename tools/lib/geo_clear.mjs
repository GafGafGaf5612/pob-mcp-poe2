// Geometry of screen clear (PoB does not model it): 24 magic monsters spread evenly around you within the screen (radius 7 m),
// each skill use hits the monsters its SHAPE covers; you aim at the densest direction and walk only when nothing is in reach.
// Shapes (assumptions from the skills' descriptions and PoB data; arc in degrees, reach in metres):
//   Spark of the Nova — sparks in all directions (360, 7 m), each finds a random monster in reach with 60% chance;
//   Spark — a 70 degree fan; Kinetic Bolt — one line, Volley 20 degrees parallel, Greater Multiple Projectiles 60 degree fan,
//   of Fragmentation 120 degrees (side projectiles break off); Kinetic Blast of Clustering — line + explosions 2.8 m at the impact;
//   Kinetic Rain (of Impact) — projectiles land on separate monsters in a 9 m half circle in front (180), 1.2 m splash;
//   Kinetic Fusillade, Arc — aimed at a monster, then chains to the nearest unhit monster within 3.5 m (Arc of Surging 5.5 m);
//   Lightning Tendrils — half circle (180) of the PoB radius; Shock Nova, Ice Nova, Divine Ire of Holy Lightning — full circle (360)
//   of the PoB radius; Ball Lightning of Orbiting - 360, PoB radius (2 m) with repeated hits; Lightning Conduit of the Heavens - a circle of the PoB radius at a
//   monster up to 7 m away; Orb of Storms / Ball Lightning of Static - a stationary circle of the PoB radius at a target;
//   Storm Brand - 3 beams per activation from an attached target; Galvanic Field - a circle of the PoB radius on a shocked enemy;
//   Crackling Lance - 7 m beam 1 m wide, of Branching adds side beams at 25 and 50 degrees (4 m).
// A monster is hit once per use; a projectile stops on its first monster unless it pierces.
export const SCREEN = 7, N = 24;
export function shapeOf(skill, gems, e) {
  const r = e.radius || 0, p = Math.max(1, e.proj || 1);
  if (skill === "Spark of the Nova") return { kind: "spark360", arc: 360, reach: 7, p, chain: e.chain || 0, dist: 3.5, coverage: "discrete" };
  if (/^Spark/.test(skill)) return { kind: "proj", arc: 70, reach: 7, p, pierce: e.pierce };
  if (/^Kinetic Rain/.test(skill)) return { kind: "rain", arc: 180, reach: 9, p, splash: 1.2 };
  if (/^Kinetic Fusillade$/.test(skill) || /^Arc/.test(skill)) return { kind: "chain", arc: 0, reach: 7, p: /^Arc/.test(skill) ? 1 : p, chain: e.chain || 0, dist: /Surging/.test(skill) ? 5.5 : 3.5 };
  if (/Kinetic Blast/.test(skill)) return { kind: "proj", arc: gems.includes("Greater Multiple Projectiles") ? 60 : 0, reach: 7, p, pierce: 0, burst: 2.8 };
  if (/^Kinetic Bolt/.test(skill)) return { kind: "proj", arc: /Fragmentation/.test(skill) ? 120 : gems.includes("Greater Multiple Projectiles") ? 60 : gems.includes("Volley") ? 20 : 0, reach: 7, p, pierce: e.pierce };
  if (/Lightning Tendrils/.test(skill)) return { kind: "nova", arc: 180, reach: r };
  if (/Ball Lightning of Orbiting/.test(skill)) return { kind: "spiral", arc: 360, reach: 7, radius: r || 2.0, duration: 2, turns: 2 };
  if (/Nova|Divine Ire|Vortex/.test(skill)) return { kind: "nova", arc: 360, reach: r };
  if (/Orb of Storms|Ball Lightning of Static/.test(skill)) return { kind: "area", arc: 0, reach: 7, radius: r || 2.8 };
  if (/Storm Brand/.test(skill)) return { kind: "chain", arc: 0, reach: 7, p: 3, chain: 0, dist: 3.5 };
  if (/Galvanic Field/.test(skill)) return { kind: "area", arc: 0, reach: 7, radius: r || 1.9 };
  if (/Lightning Conduit/.test(skill)) return { kind: "area", arc: 0, reach: 7, radius: r };
  if (/Crackling Lance/.test(skill)) return { kind: "beam", arc: /Branching/.test(skill) ? 100 : 0, reach: 7, branch: /Branching/.test(skill) };
  return { kind: "beam", arc: 0, reach: 7 };
}
let seed = 4242; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const SPARK_HIT = Number(process.env.SPARK_HIT || 0.6); // probability that one Spark projectile finds a monster in reach
const ang = (x, y) => Math.atan2(y, x);
const dAng = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
// one simulated screen clear; returns seconds
function once(sh, hit, rate, life, v) {
  let mons = Array.from({ length: N }, () => { const r = SCREEN * Math.sqrt(rnd()), a = rnd() * 2 * Math.PI; return { x: r * Math.cos(a), y: r * Math.sin(a), hp: life }; });
  let t = 0, guard = 0;
  const alive = () => mons.filter((m) => m.hp > 0);
  const dist = (m) => Math.hypot(m.x, m.y);
  while (alive().length && guard++ < 3000) {
    const A = alive();
    if (sh.kind === "spiral") {
      // Ball Lightning of Orbiting: one projectile spirals outward for `duration`,
      // striking every 1/rate with a `radius` area around itself. Recast 0.5 s after it expires.
      const cycle = sh.duration + 0.5;
      const phaseT = t % cycle;
      if (phaseT >= sh.duration) { t += 0.5; continue; }
      const phase = phaseT / sh.duration;
      const rr = sh.reach * phase;
      const th = sh.turns * 2 * Math.PI * phase;
      const px = rr * Math.cos(th), py = rr * Math.sin(th);
      const hitSet = new Set(A.filter((m) => Math.hypot(m.x - px, m.y - py) <= sh.radius));
      for (const m of hitSet) m.hp -= hit;
      t += 1 / rate;
      continue;
    }
    if (sh.kind === "spark_gap") {
      // Spark of the Nova: p discrete projectiles in a 360° nova. A monster is hit only if its
      // angle falls inside the projectile's collision cone; monsters between rays sit in gaps.
      // The nova pattern rotates randomly each cast; the projectiles' random walk is not modeled,
      // so this is a conservative gap-explicit model (initial directions only).
      const phi = rnd() * 2 * Math.PI;
      const rays = Array.from({ length: sh.p }, (_, i) => phi + (2 * Math.PI * i) / sh.p);
      const hitSet = new Set();
      for (const a of rays) {
        // Ray casting: the first unhit monster whose collision cone contains the ray is hit;
        // monsters behind it are in its shadow. This is a 2D approximation of a projectile path.
        const cand = A.filter((m) => !hitSet.has(m) && dist(m) <= sh.reach)
          .map((m) => {
            const r = dist(m), da = dAng(ang(m.x, m.y), a);
            return { m, r, da, delta: Math.atan(sh.hitRadius / Math.max(r, 0.1)), along: r * Math.cos(da) };
          })
          .filter((o) => o.da <= o.delta && o.along > 0)
          .sort((p, q) => p.along - q.along);
        if (!cand.length) continue;
        let cur = cand[0].m;
        hitSet.add(cur);
        for (let j = 0; j < (sh.chain || 0); j++) {
          const nx = A.filter((o) => !hitSet.has(o) && Math.hypot(o.x - cur.x, o.y - cur.y) <= sh.dist)
            .sort((p, q) => Math.hypot(p.x - cur.x, p.y - cur.y) - Math.hypot(q.x - cur.x, q.y - cur.y))[0];
          if (!nx) break;
          hitSet.add(nx); cur = nx;
        }
      }
      if (hitSet.size) {
        for (const m of hitSet) m.hp -= hit;
        t += 1 / rate;
        continue;
      }
      // No monster in a ray: if there are monsters in reach, the next cast rotates the pattern;
      // otherwise walk to the nearest monster.
      if (A.some((m) => dist(m) <= sh.reach)) { t += 1 / rate; continue; }
      const near = A.reduce((a, m) => (dist(m) < dist(a) ? m : a), A[0]);
      const step = Math.max(0.5, dist(near) - Math.max(1, sh.reach * 0.8)), ux = near.x / dist(near), uy = near.y / dist(near);
      for (const m of mons) { m.x -= ux * step; m.y -= uy * step; }
      t += step / v; continue;
    }
    const cover = (aim) => {
      const hitSet = new Set();
      if (sh.kind === "nova") for (const m of A) { if (dist(m) <= sh.reach && dAng(ang(m.x, m.y), aim) <= (sh.arc / 2) * Math.PI / 180) hitSet.add(m); }
      if (sh.kind === "spark360") {
        const c = A.filter((m) => dist(m) <= sh.reach);
        for (let i = 0; i < sh.p; i++) {
          if (!c.length || rnd() >= SPARK_HIT) continue;
          let cur = c[Math.floor(rnd() * c.length)];
          hitSet.add(cur);
          for (let j = 0; j < (sh.chain || 0); j++) {
            const nx = A.filter((m) => !hitSet.has(m) && Math.hypot(m.x - cur.x, m.y - cur.y) <= sh.dist)
              .sort((a, b) => Math.hypot(a.x - cur.x, a.y - cur.y) - Math.hypot(b.x - cur.x, b.y - cur.y))[0];
            if (!nx) break;
            hitSet.add(nx); cur = nx;
          }
        }
      }
      if (sh.kind === "rain") { const c = A.filter((m) => dist(m) <= sh.reach && dAng(ang(m.x, m.y), aim) <= Math.PI / 2).sort((a, b) => dist(a) - dist(b)); for (const m of c.slice(0, sh.p)) { hitSet.add(m); for (const o of A) if (Math.hypot(o.x - m.x, o.y - m.y) <= sh.splash) hitSet.add(o); } }
      if (sh.kind === "area") { const c = A.filter((m) => dist(m) <= sh.reach && dAng(ang(m.x, m.y), aim) <= Math.PI / 8); if (c.length) { const ctr = c[0]; for (const o of A) if (Math.hypot(o.x - ctr.x, o.y - ctr.y) <= sh.radius) hitSet.add(o); } }
      if (sh.kind === "chain") {
        for (let k = 0; k < sh.p; k++) {
          const c = A.filter((m) => !hitSet.has(m) && dist(m) <= sh.reach && dAng(ang(m.x, m.y), aim + (k - (sh.p - 1) / 2) * 0.35) <= Math.PI / 6).sort((a, b) => dist(a) - dist(b));
          if (!c.length) continue; let cur = c[0]; hitSet.add(cur);
          for (let j = 0; j < sh.chain; j++) { const nx = A.filter((m) => !hitSet.has(m) && Math.hypot(m.x - cur.x, m.y - cur.y) <= sh.dist).sort((a, b) => Math.hypot(a.x - cur.x, a.y - cur.y) - Math.hypot(b.x - cur.x, b.y - cur.y))[0]; if (!nx) break; hitSet.add(nx); cur = nx; }
        }
      }
      if (sh.kind === "proj" || sh.kind === "beam") {
        const rays = sh.kind === "beam" ? [[0, sh.reach, 0.5]].concat(sh.branch ? [[25, 4, 0.4], [-25, 4, 0.4], [50, 4, 0.4], [-50, 4, 0.4]] : [])
          : Array.from({ length: sh.p }, (_, i) => [sh.p > 1 ? -sh.arc / 2 + (sh.arc * i) / (sh.p - 1) : 0, sh.reach, 0.6]);
        for (const [deg, len, w] of rays) {
          const a = aim + (deg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
          const onRay = A.map((m) => ({ m, s: m.x * ux + m.y * uy, d: Math.abs(-m.x * uy + m.y * ux) })).filter((o) => o.s > 0 && o.s <= len && o.d <= w).sort((p, q) => p.s - q.s);
          if (sh.kind === "beam") { for (const o of onRay) hitSet.add(o.m); continue; }
          const first = onRay.filter((o) => !hitSet.has(o.m)).slice(0, 1 + Math.min(sh.pierce || 0, 3));
          for (const o of first) { hitSet.add(o.m); if (sh.burst) for (const q of A) if (Math.hypot(q.x - o.m.x, q.y - o.m.y) <= sh.burst) hitSet.add(q); }
        }
      }
      return hitSet;
    };
    let best = null;
    for (let i = 0; i < 24; i++) { const aim = (i / 24) * 2 * Math.PI, h = cover(aim); if (!best || h.size > best.size) best = h; }
    if (!best.size) { // nothing in reach: walk to the nearest monster
      const near = A.reduce((a, m) => (dist(m) < dist(a) ? m : a), A[0]);
      const step = Math.max(0.5, dist(near) - Math.max(1, sh.reach * 0.8)), ux = near.x / dist(near), uy = near.y / dist(near);
      for (const m of mons) { m.x -= ux * step; m.y -= uy * step; }
      t += step / v; continue;
    }
    for (const m of best) m.hp -= hit;
    t += 1 / rate;
  }
  return t;
}
export function screenTime(skill, gems, e, life, v = 6, runs = 40, shapeOverride = null) { const sh = shapeOverride || shapeOf(skill, gems, e); let s = 0; for (let i = 0; i < runs; i++) s += once(sh, e.hit, e.rate, life, v); return { T: s / runs, shape: sh }; }
export const passes = (sh) => sh.arc >= 130 && sh.reach >= 6.5 && sh.coverage !== "discrete";
