// Shared rules engine: runs on the server (to close days) and in the browser (live preview).
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const PTS = { done: 10, miss: -2, perfect: 20, streakStep: 2, streakCap: 10, squad: 10, once: 25, flagWon: 5, flagLost: -3 };

// Weekly reward tiers. You get the highest tier you qualify for, so a rough week still earns something.
export const TIERS = {
  g: { e: '🥇', n: 'Perfect Week', xp: 50, pass: 1, rule: 'No missed days and 3+ perfect days' },
  s: { e: '🥈', n: 'Strong Week', xp: 30, pass: 0, rule: '75%+ of your habits done' },
  b: { e: '🥉', n: 'Solid Week', xp: 20, pass: 0, rule: '50%+ of your habits done, or 2 habits done every single day' },
  k: { e: '⭐', n: 'Spark', xp: 10, pass: 0, rule: '1 perfect day, or 1 habit done every day, or 25%+ done' },
};
export const TIER_ORDER = ['g', 's', 'b', 'k'];
export const PASS_CAP = 4;      // rest passes you can bank
export const WEEK_MIN_PERFECT = 3; // perfect days needed for a perfect week

export const BADGES = {
  first: { e: '🎯', t: 'First Blood', d: 'Your first perfect day' },
  s3: { e: '🔥', t: 'On Fire', d: '3-day perfect streak' },
  s7: { e: '⚡', t: 'Unstoppable', d: '7-day perfect streak' },
  s14: { e: '🚀', t: 'Fortnight Force', d: '14-day perfect streak' },
  s30: { e: '👑', t: 'Monthly Monarch', d: '30-day perfect streak' },
  w1: { e: '🥇', t: 'Perfect Week', d: 'A whole week with no misses' },
  wsv: { e: '🥈', t: 'Strong Week', d: 'A week with 75%+ of habits done' },
  wbz: { e: '🥉', t: 'Solid Week', d: 'A week with 50%+ of habits done' },
  wsp: { e: '⭐', t: 'Spark', d: 'Showed up and kept a habit going for a week' },
  w4: { e: '🥇', t: 'Month of Weeks', d: '4 perfect weeks' },
  w12: { e: '💎', t: 'Diamond Habit', d: '12 perfect weeks' },
  dog: { e: '🐕', t: 'Watchdog', d: '5 flags that turned out right' },
  squad: { e: '🤝', t: 'Squad Goals', d: 'First day where the whole squad was perfect' },
  squad5: { e: '🏆', t: 'Dream Team', d: '5-day squad perfect streak' },
  once: { e: '🗡️', t: 'Quest Done', d: 'Finished a one-time quest' },
  busted: { e: '🤥', t: 'Busted', d: 'The squad overturned one of your ✓' },
};

export const TITLES = ['Couch Potato', 'Rookie', 'Hustler', 'Grinder', 'Machine', 'Beast', 'Legend', 'Mythic'];
export function levelOf(xp, titles = TITLES) {
  xp = Math.max(0, xp || 0);
  const lv = Math.floor(Math.sqrt(xp / 40)) + 1;
  const lo = 40 * (lv - 1) ** 2, hi = 40 * lv ** 2;
  return { lv, title: titles[Math.min(lv - 1, titles.length - 1)], lo, hi, pct: (xp - lo) / (hi - lo) };
}

// ---------- dates (all "YYYY-MM-DD" strings in the squad's timezone) ----------
export function dateInTz(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dowOf = (ymd) => new Date(ymd + 'T00:00:00Z').getUTCDay();
export const weekIdx = (ymd) => (dowOf(ymd) + 6) % 7; // Mon = 0 … Sun = 6
export const weekStart = (ymd) => addDays(ymd, -weekIdx(ymd));
export function msLeftInDay(now, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  return 86400000 - ((+p.hour * 60 + +p.minute) * 60 + +p.second) * 1000;
}

// ---------- habits ----------
// kind: 'daily' (every day) | 'weekly' (N times a week, any days) | 'once' (a quest)
// scope: 'squad' (everyone, set by the admin) | 'personal' (only its owner)
export const assignedTo = (h, memberId) => (h.assignees || []).includes('*') || (h.assignees || []).includes(memberId);
export function habitActive(h, ymd) {
  if (h.kind === 'once') return false;
  if (ymd < (h.from || '0000-00-00')) return false;
  if (h.archived && ymd >= (h.archivedOn || '0000-00-00')) return false;
  return true;
}
export const onceActive = (h, ymd) => h.kind === 'once' && !h.archived && ymd >= (h.from || '0000-00-00');

// Weekly-quota progress for one member on one day.
// A quota habit becomes "due" once skipping today would make the weekly target impossible.
export function quotaInfo(h, m, ymd, summary) {
  const start = (h.from || '0000-00-00') > (m.joined || '0000-00-00') ? h.from : m.joined || '0000-00-00';
  const ws = weekStart(ymd);
  const startIdx = start > ws ? weekIdx(start) : 0;
  // joined / created mid-week: scale the target to the days that are left, so day one isn't brutal
  const n = startIdx > 0 ? Math.floor(((h.perWeek || 1) * (7 - startIdx)) / 7) : h.perWeek || 1;
  let before = 0;
  for (let i = 0; i < weekIdx(ymd); i++) {
    if (((summary?.days?.[addDays(ws, i)]?.m?.[m.id]?.dn) || []).includes(h.id)) before++;
  }
  const left = 7 - weekIdx(ymd);
  const need = n - before;
  return { n, before, left, req: need > 0 && need >= left, met: need <= 0 };
}

export function dayRoster(config, ymd, summary) {
  const req = {}, opt = {}, info = {};
  for (const m of config.members) {
    if (m.joined > ymd) continue;
    req[m.id] = []; opt[m.id] = []; info[m.id] = {};
    for (const h of config.habits) {
      if (!habitActive(h, ymd) || !assignedTo(h, m.id)) continue;
      if (h.kind === 'weekly') {
        const q = (info[m.id][h.id] = quotaInfo(h, m, ymd, summary));
        (q.req ? req : opt)[m.id].push(h.id);
      } else req[m.id].push(h.id);
    }
  }
  return { req, opt, info };
}

// habits that were actually due on an evaluated day (bonus ones excluded)
const due = (r) => r.a - (r.x || 0);

// Evaluate one day. files[memberId] = { done:{habitId:ts}, flags:{"target|habit":{..}}, pass:bool }
export function evalDay(config, ymd, files, streaks = {}, summary = null) {
  const { req, opt, info } = dayRoster(config, ymd, summary);
  const ids = Object.keys(req);
  const hById = Object.fromEntries(config.habits.map((h) => [h.id, h]));
  const thr = Math.max(1, Math.min(2, ids.length - 1)); // flags needed to overturn a ✓
  const flagsOn = {};
  for (const f of ids) {
    const fl = {}; // flagging was removed
    for (const k of Object.keys(fl)) {
      const [t, h] = k.split('|');
      if (t === f || !req[t]) continue;
      if (!req[t].includes(h) && !opt[t].includes(h)) continue;
      (flagsOn[k] ||= []).push(f);
    }
  }
  const res = {};
  for (const m of ids) {
    const f = files[m] || {};
    const done = f.done || {};
    const a = req[m];
    const all = [...a, ...opt[m]];
    const over = all.filter((h) => done[h] && (flagsOn[m + '|' + h] || []).length >= thr);
    const stands = (h) => done[h] && !over.includes(h);
    const d = a.filter((h) => done[h]);
    const eff = a.filter(stands);
    const pass = !!f.pass;
    const missed = a.length - eff.length;
    const perfect = !pass && a.length > 0 && missed === 0;
    let pts = 0;
    if (!pass) pts += eff.length * PTS.done + missed * PTS.miss;
    for (const h of opt[m]) if (stands(h) && !info[m][h].met) pts += PTS.done; // progress toward a weekly target
    if (perfect) pts += PTS.perfect + PTS.streakStep * Math.min((streaks[m] || 0) + 1, PTS.streakCap);
    let oc = 0;
    for (const h of config.habits) {
      if (h.kind === 'once' && assignedTo(h, m) && done[h.id] && ymd >= (h.from || '0000')) { oc++; pts += PTS.once; }
    }
    const dn = all.filter((h) => stands(h) && hById[h]?.kind === 'weekly');
    const ed = all.filter(stands); // every habit effectively done today (for 'kept every day')
    // Optional habits (and quests) you did count towards progress. Untouched ones never count against you.
    const x = pass ? 0 : opt[m].filter(stands).length + oc;
    res[m] = { a: a.length + x, x, d: d.length, e: eff.length + x, o: over.length, p: pass ? 1 : 0, pf: perfect ? 1 : 0, oc, pts, fw: 0, fl: 0, dn, ed, over };
  }
  for (const k of Object.keys(flagsOn)) {
    const [t, h] = k.split('|');
    const r = res[t];
    if (!r || r.p) continue;
    const stands = (files[t]?.done || {})[h] && !r.over.includes(h);
    for (const f of flagsOn[k]) {
      if (!res[f]) continue;
      if (stands) { res[f].pts += PTS.flagLost; res[f].fl++; }
      else { res[f].pts += PTS.flagWon; res[f].fw++; }
    }
  }
  const parts = ids.filter((m) => due(res[m]) > 0 && !res[m].p);
  const sp = parts.length >= 2 && parts.every((m) => res[m].pf);
  if (sp) parts.forEach((m) => (res[m].pts += PTS.squad));
  return { res, sp, flagsOn, roster: req, opt, info, parts: parts.length };
}

export const newSummary = (created) => ({
  lastClosed: addDays(created, -1),
  days: {},
  tot: {},
  squad: { streak: 0, best: 0, perfect: 0 },
  badges: {},
});

export const newTot = () => ({ xp: 0, streak: 0, best: 0, perfect: 0, fw: 0, busted: 0, once: 0, weeks: 0, passes: 1 });

// Evaluate a member's week (Mon .. ymd). Pass days are excused. Works for a finished week or "so far".
export function weekEval(summary, memberId, joined, ymd, todayRes) {
  const ws = weekStart(ymd);
  let sumA = 0, sumE = 0, pf = 0, missed = 0, counted = 0, kept = null;
  for (let i = 0; i <= weekIdx(ymd); i++) {
    const d = addDays(ws, i);
    if (d < joined) continue;
    const rec = d === ymd ? todayRes : summary.days[d]?.m?.[memberId];
    if (!rec || rec.p) continue;
    counted++;
    sumA += rec.a; sumE += rec.e;
    if (rec.pf) pf++;
    else if (due(rec) > 0) missed++;
    const ed = new Set(rec.ed || []);
    kept = kept === null ? ed : new Set([...kept].filter((x) => ed.has(x)));
  }
  const keptN = counted >= 3 && kept ? kept.size : 0;
  const pct = sumA ? sumE / sumA : 0;
  let tier = null;
  if (sumA > 0) {
    if (missed === 0 && pf >= WEEK_MIN_PERFECT) tier = 'g';
    else if (pct >= 0.75) tier = 's';
    else if (pct >= 0.5 || keptN >= 2) tier = 'b';
    else if (pf >= 1 || keptN >= 1 || pct >= 0.25) tier = 'k';
  }
  return { tier, pct: Math.round(pct * 100), pf, missed, kept: keptN, counted };
}

export function closeDay(summary, config, ymd, files) {
  const streaks = Object.fromEntries(config.members.map((m) => [m.id, summary.tot[m.id]?.streak || 0]));
  const { res, sp, parts } = evalDay(config, ymd, files, streaks, summary);
  const isSunday = dowOf(ymd) === 0;
  for (const m of Object.keys(res)) {
    const r = res[m];
    const t = (summary.tot[m] ||= newTot());
    const b = (summary.badges[m] ||= {});
    const give = (k) => { if (!b[k]) b[k] = ymd; };
    if (r.p) t.passes = Math.max(0, t.passes - 1);
    if (r.pf) { t.streak++; t.perfect++; t.best = Math.max(t.best, t.streak); }
    else if (!r.p && due(r) > 0) t.streak = 0;
    t.fw += r.fw; t.busted += r.o; t.once += r.oc;
    if (isSunday) {
      const member = config.members.find((x) => x.id === m);
      const w = weekEval(summary, m, member?.joined || '0000', ymd, r);
      if (w.tier) {
        const T = TIERS[w.tier];
        r.ww = w.tier; r.pts += T.xp;
        (t.rw ||= { g: 0, s: 0, b: 0, k: 0 })[w.tier]++;
        ((summary.weeks ||= {})[ymd] ||= {})[m] = { t: w.tier, pct: w.pct };
        if (w.tier === 'g') {
          t.weeks++;
          t.passes = Math.min(PASS_CAP, t.passes + T.pass); // achievement reward
          give('w1'); if (t.weeks >= 4) give('w4'); if (t.weeks >= 12) give('w12');
        }
        give({ g: 'w1', s: 'wsv', b: 'wbz', k: 'wsp' }[w.tier]);
      }
      t.passes = Math.min(PASS_CAP, t.passes + 1); // the default weekly pass, banked for next week
    }
    t.xp = Math.max(0, t.xp + r.pts);
    if (t.perfect >= 1) give('first');
    if (t.streak >= 3) give('s3');
    if (t.streak >= 7) give('s7');
    if (t.streak >= 14) give('s14');
    if (t.streak >= 30) give('s30');
    if (t.fw >= 5) give('dog');
    if (t.busted >= 1) give('busted');
    if (t.once >= 1) give('once');
    delete r.over;
  }
  const sq = summary.squad;
  if (sp) {
    sq.streak++; sq.perfect++; sq.best = Math.max(sq.best, sq.streak);
    for (const m of Object.keys(res)) if (res[m].pf) {
      const b = (summary.badges[m] ||= {});
      b.squad ||= ymd;
      if (sq.streak >= 5) b.squad5 ||= ymd;
    }
  } else if (parts >= 2) sq.streak = 0;
  summary.days[ymd] = { m: res, sp: sp ? 1 : 0 };
  summary.lastClosed = ymd;
  const wk = Object.keys(summary.weeks || {}).sort();
  while (wk.length > 12) delete summary.weeks[wk.shift()];
  const keys = Object.keys(summary.days).sort();
  while (keys.length > 45) delete summary.days[keys.shift()];
  return summary;
}
