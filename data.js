const VERSION = '4, Dec 24, 2026';   // set when publishing
// Turns the tabs of a group's Google Sheet into games, players and stats. Nothing here talks to Google.
const Data = (() => {
const MODES = { one: 'One winner', team: 'Teams', all: 'Together' };
const HEADS = {
  one: ['Date', '1st', '2nd', '3rd', 'Also played', 'Note', 'Added by'],
  team: ['Date', 'Winners', 'Also played', 'Note', 'Added by'],
  all: ['Date', 'Won', 'Lost', 'Note', 'Added by'],
};
const GAME_HEAD = ["Game", "How it's won", '2nd and 3rd'], PLAYER_HEAD = ['Player'];
// Which part of a play each column holds. People can move columns around in the sheet.
const PART = { 'date': 'date', '1st': 'first', 'winners': 'first', 'winner': 'first', 'won': 'first', '2nd': 'second', '3rd': 'third', 'also played': 'rest', 'lost': 'rest', 'note': 'note', 'added by': 'by' };
const RESERVED = ['games', 'players'], NAME = 20, TITLE = 30, NOTE = 100;

const low = s => String(s ?? '').trim().toLowerCase();
const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Names share a cell with commas between them, so a name can't have one.
const cleanName = s => tidy(String(s ?? '').replace(/,/g, ' '), NAME);
const cleanTitle = s => tidy(s, TITLE);
const names = cell => [...new Map(String(cell ?? '').split(',').map(n => tidy(n, 60)).filter(Boolean).map(n => [low(n), n])).values()];

// Sheets counts days from December 30, 1899.
const ZERO = Date.UTC(1899, 11, 30), DAY = 86400000;
const toSerial = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - ZERO) / DAY); };
const toIso = n => new Date(ZERO + Math.floor(n) * DAY).toISOString().slice(0, 10);
function readDate(v) {
  if (typeof v === 'number' && v > 0 && v < 200000) return toIso(v);
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = s && Date.parse(s);
  if (!t) return '';
  const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const partsOf = head => (head || []).map(h => PART[low(h)] || null);
const guessMode = head => { const h = (head || []).map(low); return h.includes('won') ? 'all' : h.includes('winners') ? 'team' : 'one'; };

function parse(raw) {
  const tab = t => raw.tabs.find(x => low(x.title) === t), list = tab('players'), games = tab('games');
  const col = (t, h) => Math.max(0, (t?.rows[0] || []).findIndex(x => low(x) === low(h)));
  const pc = col(list, 'Player'), players = [], known = new Map();
  (list?.rows || []).slice(1).forEach((r, i) => { const name = tidy(r[pc], 60); if (name && !known.has(low(name))) { known.set(low(name), name); players.push({ name, row: i + 1 }); } });
  const same = n => known.get(low(n)) || n;
  const out = [], seen = new Set(RESERVED);
  const add = (title, mode, podium, row) => {
    if (!title || seen.has(low(title))) return;
    seen.add(low(title));
    const t = tab(low(title)), parts = partsOf(t?.rows[0]), plays = [];
    (t?.rows || []).slice(1).forEach((r, i) => {
      const p = { row: i + 1, cells: r, date: '', first: [], second: [], third: [], rest: [], note: '', by: '' };
      parts.forEach((k, c) => { if (k === 'date') p.date = readDate(r[c]); else if (k === 'note' || k === 'by') p[k] = tidy(r[c], 200); else if (k) p[k] = names(r[c]).map(same); });
      p.all = [...new Set([...p.first, ...p.second, ...p.third, ...p.rest])];
      if (p.all.length) plays.push(p);
    });
    // Newest first. Plays on the same day stay in the order they were added.
    plays.sort((a, b) => b.date.localeCompare(a.date) || b.row - a.row);
    out.push({ title: t?.title || title, mode, podium, row, tab: t || null, head: t?.rows[0] || HEADS[mode], plays });
  };
  const gc = [col(games, GAME_HEAD[0]), ...GAME_HEAD.slice(1).map(h => (games?.rows[0] || []).findIndex(x => low(x) === low(h)))];
  (games?.rows || []).slice(1).forEach((r, i) => {
    const title = tidy(r[gc[0]], 100), t = tab(low(title)), said = Object.keys(MODES).find(k => low(MODES[k]) === low(r[gc[1]]));
    add(title, t && t.rows[0] ? guessMode(t.rows[0]) : said || 'one', low(r[gc[2]]) !== 'no', i + 1);
  });
  // A tab someone made by hand counts too, if its columns look like one of ours.
  for (const t of raw.tabs) if (partsOf(t.rows[0]).includes('first')) add(t.title, guessMode(t.rows[0]), true, null);
  const strangers = [...new Map(out.flatMap(g => g.plays.flatMap(p => p.all)).filter(n => !known.has(low(n))).map(n => [low(n), n])).values()];
  return { title: raw.title, players, games: out, strangers, tabs: raw.tabs };
}

// ---- Stats ----
function standings(game) {
  const by = new Map(), get = n => { if (!by.has(n)) by.set(n, { name: n, plays: 0, wins: 0, seconds: 0, thirds: 0 }); return by.get(n); };
  for (const p of game.plays) {
    for (const n of p.all) get(n).plays++;
    for (const n of p.first) get(n).wins++;
    for (const n of p.second) if (!p.first.includes(n)) get(n).seconds++;
    for (const n of p.third) if (!p.first.includes(n) && !p.second.includes(n)) get(n).thirds++;
  }
  const better = (a, b) => b.wins - a.wins || (game.mode === 'one' && game.podium ? b.seconds - a.seconds || b.thirds - a.thirds : 0) || a.plays - b.plays;
  const all = [...by.values()].map(p => ({ ...p, rate: p.wins / p.plays })).sort((a, b) => better(a, b) || a.name.localeCompare(b.name));
  // People who are level share a place.
  return all.map(p => ({ ...p, place: all.findIndex(x => !better(x, p)) + 1 }));
}
function streak(game) {
  if (!game.plays.length) return null;
  const won = p => game.mode === 'all' ? [p.first.length ? 'Won' : 'Lost'] : p.first;
  let best = null;
  for (const n of won(game.plays[0])) { let k = 0; while (game.plays[k] && won(game.plays[k]).includes(n)) k++; if (!best || k > best.count) best = { who: [n], count: k }; else if (k === best.count) best.who.push(n); }
  return best;
}
function champs(game) { const s = standings(game); return s.filter(p => p.place === 1 && p.wins); }
const totals = model => model.players.map(({ name }) => {
  const games = model.games.map(g => ({ game: g, me: standings(g).find(p => p.name === name) })).filter(x => x.me);
  return { name, games, wins: games.reduce((n, x) => n + x.me.wins, 0), plays: games.reduce((n, x) => n + x.me.plays, 0) };
}).sort((a, b) => b.wins - a.wins || a.plays - b.plays || a.name.localeCompare(b.name));

// ---- Rows to write ----
// Lays a play out in whatever order the tab's columns are in, keeping anything in columns we don't know.
function rowFor(head, play, old = []) {
  const value = { date: toSerial(play.date), first: play.first.join(', '), second: play.second.join(', '), third: play.third.join(', '), rest: play.rest.join(', '), note: tidy(play.note, NOTE), by: play.by || '' };
  return partsOf(head).map((k, c) => k ? value[k] : old[c] ?? '');
}
const sameRow = (a, b) => { const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) if (String(a[i] ?? '') !== String(b[i] ?? '')) return false; return true; };

// Every cell that changes when a player is renamed, or merged into someone else.
function renameCells(model, from, to) {
  const cells = [];
  for (const g of model.games) if (g.tab) {
    const parts = partsOf(g.tab.rows[0]), places = ['first', 'second', 'third', 'rest'];
    g.tab.rows.slice(1).forEach((r, i) => {
      if (!parts.some((k, c) => places.includes(k) && names(r[c]).some(n => low(n) === low(from)))) return;
      const taken = new Set();       // if both names are in one play, keep the better place
      for (const place of places) parts.forEach((k, c) => {
        if (k !== place) return;
        const next = names(r[c]).map(n => low(n) === low(from) ? to : n).filter(n => !taken.has(low(n)));
        next.forEach(n => taken.add(low(n)));
        const text = names(next.join(',')).join(', ');
        if (text !== String(r[c] ?? '')) cells.push({ sheetId: g.tab.sheetId, row: i + 1, col: c, value: text });
      });
    });
    const by = parts.indexOf('by');
    if (by >= 0) g.tab.rows.slice(1).forEach((r, i) => { if (low(r[by]) === low(from)) cells.push({ sheetId: g.tab.sheetId, row: i + 1, col: by, value: to }); });
  }
  return cells;
}

return { MODES, HEADS, GAME_HEAD, PLAYER_HEAD, RESERVED, NAME, TITLE, NOTE, low, cleanName, cleanTitle, toSerial, toIso, parse, standings, streak, champs, totals, rowFor, sameRow, renameCells };
})();
