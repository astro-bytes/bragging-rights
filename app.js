// Bragging Rights' screens. data.js works out the games and stats, and sheets.js talks to Google.
"use strict";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = a => a.length > 2 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a.join(' and ');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = iso => { if (!iso) return 'No date'; const [y, m, d] = iso.split('-').map(Number); return iso === today() ? 'Today' : new Date(y, m - 1, d).toLocaleDateString([], { month: 'short', day: 'numeric', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
const TROPHY = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8"/></svg>';

let groups = null, here = null, model = null, looking = false;   // `looking`: opened from a view-only link, with no sign-in
let screen = { at: 'games' }, draft = null, busy = false, sure = '', sureTimer, noteTimer, loadedAt = 0;

const meKey = () => `bragging-me-${here?.id}`;
const me = () => { const n = !looking && here && store.get(meKey()); return n && model?.players.some(p => p.name === n) ? n : null; };
const called = n => n === me() ? 'You' : n;
const gameNow = () => model?.games.find(g => g.title === screen.game);
const canEdit = () => !looking && here?.canEdit;

// ---- Small parts ----
function button(text, onclick, cls = '') { const b = el('button', text, cls); b.type = 'button'; b.onclick = onclick; return b; }
const rowButton = (text, onclick, mark = '+') => { const b = button(null, onclick, 'line'); b.append(el('span', text), el('span', mark, 'mark')); return b; };
function card(cls, ...parts) { const d = el('div', null, 'card ' + cls); d.append(...parts.filter(Boolean)); return d; }
function headline(...parts) { const d = el('div', null, 'top'); d.append(...parts.filter(Boolean)); return d; }
function crown(text) { const d = el('div', null, 'champ'); d.innerHTML = TROPHY; d.append(el('span', text)); return d; }
function field(label, input) { const l = el('label', label); l.htmlFor = input.id; return [l, input]; }
function input(id, value, max, more = {}) { const i = el('input'); i.id = id; i.value = value ?? ''; i.maxLength = max; i.autocomplete = 'off'; Object.assign(i, more); return i; }
// Anything that deletes asks for a second tap.
function twice(key, text, again, run) {
  return button(sure === key ? again : text, () => {
    if (sure === key) { sure = ''; return run(); }
    sure = key; clearTimeout(sureTimer); sureTimer = setTimeout(() => { sure = ''; draw(); }, 3500); draw();
  }, 'dark');
}
function tell(text, action) {
  const box = $('note'); box.replaceChildren(el('span', text));
  if (action) box.append(button(action[0], () => { box.hidden = true; action[1](); }));
  (document.querySelector('dialog[open]') || document.body).append(box); box.hidden = false;
  clearTimeout(noteTimer); noteTimer = setTimeout(() => box.hidden = true, action ? 7000 : 4000);
}

// ---- Moving around. The phone's back button works too. ----
function go(at, more = {}, replace = false) {
  screen = { at, ...more }; sure = ''; $('note').hidden = true;
  history[replace ? 'replaceState' : 'pushState'](screen, '', location.pathname + (looking ? `#v=${here.id}` : ''));
  draw(); scrollTo(0, 0);
}
addEventListener('popstate', e => { if (here || groups) { screen = e.state?.at ? e.state : { at: 'games' }; draft = null; draw(); } });
const back = () => history.length > 1 ? history.back() : go('games', {}, true);

// ---- Talking to Google ----
function trouble(err) {
  if (!(err instanceof Sheets.SheetError)) { console.error(err); return tell('Something went wrong. Try again.'); }
  if (err.kind === 'auth') { $('signText').textContent = err.message; $('signBar').hidden = false; return; }
  tell(err.message);
}
async function work(run, wait = 'Saving…') {
  if (busy) return false;
  busy = true; $('wait').textContent = wait; $('wait').hidden = false; document.body.classList.add('busy');
  try { return await run() ?? true; } catch (err) { trouble(err); return false; }
  finally { busy = false; $('wait').hidden = true; document.body.classList.remove('busy'); }
}
async function refresh() { const raw = await Sheets.load(here.id, looking); model = Data.parse(raw); loadedAt = Date.now(); if (!looking && !Sheets.isDemo()) store.set('bragging-cache', { id: here.id, raw }); }
// Always read the newest sheet before changing it, since other people may have added something.
const save = make => work(async () => { await refresh(); const requests = make(model); if (requests) await Sheets.change(here.id, requests); await refresh(); });

async function openGroup(g, at = 'games') {
  here = g; model = null; draft = null;
  const cache = store.get('bragging-cache');
  if (cache?.id === g.id) model = Data.parse(cache.raw);
  store.set('bragging-last', g.id);
  go(at, {}, true);
  if (await work(refresh, 'Opening…')) draw();
}
async function signedIn(joinId) {
  $('signBar').hidden = true;
  const opened = await work(async () => {
    groups = await Sheets.groups();
    if (joinId) return join(joinId);
    const last = store.get('bragging-last'), g = here && groups.find(x => x.id === here.id) || groups.find(x => x.id === last) || groups[0];
    if (here && model && g?.id === here.id) { here = g; await refresh(); return draw(); }   // signing back in partway through something
    if (g) setTimeout(() => openGroup(g)); else go('groups', {}, true);
  }, 'Opening…');
  if (!opened && groups && !here) { screen = { at: 'groups' }; history.replaceState(screen, ''); draw(); }
}
// Google only lets this app open a shared sheet after the person picks it in Google's own window.
async function join(id) {
  let g = null;
  if (id) try { g = await Sheets.group(id); } catch (err) { if (err.kind !== 'gone' && err.kind !== 'denied') throw err; }
  if (!g) { const picked = await Sheets.pick(id); if (!picked) { go('groups', {}, true); return; } g = await Sheets.group(picked); }
  invited = null;
  groups = await Sheets.groups(); if (!groups.some(x => x.id === g.id)) groups.unshift(g);
  setTimeout(() => openGroup(g));
}
let invited = null;
const signIn = async () => { try { await Sheets.signIn(); await signedIn(invited); } catch (err) { if (err.kind === 'auth' && !here) tell(err.message); else trouble(err); } };

// ---- Games ----
function drawGames(out) {
  if (canEdit() && model.games.length) out.append(button('Add a win', () => model.games.length === 1 ? startWin(model.games[0]) : go('choose'), 'gold big'));
  if (canEdit() && model.players.length && !me() && store.get(meKey()) !== '') {
    const chips = el('div', null, 'chips');
    for (const p of model.players) chips.append(button(p.name, () => { store.set(meKey(), p.name); draw(); }, 'chip'));
    chips.append(button("I'm not listed", () => { store.set(meKey(), ''); draw(); }, 'chip'));
    out.append(card('ask', el('b', 'Which one is you?'), chips));
  }
  drawStrangers(out);
  if (!model.games.length) out.append(card('empty', el('b', 'No games yet'), el('p', canEdit() ? 'Add the first game you want to track, like Catan.' : 'Check back after the first game.')));
  else out.append(el('h2', 'Games'));
  const ul = el('div', null, 'list');
  for (const g of model.games) {
    const b = button(null, () => go('game', { game: g.title }), 'card'), won = g.plays.filter(p => p.first.length).length, best = Data.champs(g);
    b.append(headline(el('b', g.title), el('span', g.plays.length ? plural(g.plays.length, 'play') : 'No plays yet', 'sub')));
    if (!g.plays.length) b.append(el('div', 'Who will be first?', 'sub gap'));
    else b.append(crown(g.mode === 'all' ? `Won ${won} of ${g.plays.length} together` : best.length ? `${best.length > 3 ? `${best.length} people` : list(best.map(p => called(p.name)))}, ${plural(best[0].wins, 'win')}${best.length > 1 ? ' each' : ''}` : 'No winner yet'));
    ul.append(b);
  }
  if (canEdit()) ul.append(rowButton('New game', () => { draft = { name: '', mode: 'one', podium: true }; go('setup'); }));
  out.append(ul);
}
// Names typed right in the sheet that aren't on the Players tab.
function drawStrangers(out) {
  if (!canEdit()) return;
  for (const n of model.strangers.slice(0, 2)) {
    const pick = el('select'); pick.setAttribute('aria-label', `Who is ${n}?`);
    pick.append(new Option('Pick who they are', ''), new Option('A new player', '+'), ...model.players.map(p => new Option(`Same as ${p.name}`, p.name)));
    pick.onchange = async () => { if (pick.value === '+') await addPlayer(n); else if (pick.value) await renamePlayer(n, pick.value, true); draw(); };
    out.append(card('ask', el('b', `Who is “${n}”?`), el('p', "That name is in the sheet, but it isn't on your players list."), pick));
  }
}
function drawChoose(out) {
  const ul = el('div', null, 'list');
  for (const g of model.games) ul.append(rowButton(g.title, () => startWin(g, true), '›'));
  out.append(el('p', 'What did you play?', 'lead-in'), ul);
}

function drawGame(out) {
  const g = gameNow(); if (!g) return go('games', {}, true);
  const run = Data.streak(g), stands = Data.standings(g), won = g.plays.filter(p => p.first.length).length, facts = el('div', null, 'facts');
  const fact = (label, value) => { const d = card(''); d.append(el('span', label, 'sub'), el('b', value)); facts.append(d); };
  if (g.plays.length) {
    if (g.mode === 'all') fact('Won together', `${won} of ${g.plays.length}`);
    else fact(run?.count > 1 ? 'On a streak' : 'Latest winner', run ? `${list(run.who.map(called))}${run.count > 1 ? `, ${run.count} in a row` : ''}` : 'Nobody');
    if (g.mode === 'all' && run?.count > 1) fact('On a streak', `${run.who[0]} ${run.count} in a row`); else fact('Last played', day(g.plays[0].date));
    out.append(facts);
  }
  if (canEdit()) out.append(button('Add a win', () => startWin(g), 'gold big'));
  if (!g.plays.length) out.append(card('empty', el('b', 'No plays yet'), el('p', 'Who will be first?')));
  const ul = el('div', null, 'list ranks');
  for (const p of stands) {
    const extra = g.mode === 'one' && g.podium ? `, ${plural(p.seconds, 'second')}, ${plural(p.thirds, 'third')}` : '', bar = el('div', null, 'rate'), fill = el('i');
    fill.style.width = `${p.rate * 100}%`; bar.append(fill);
    ul.append(card(`${p.place === 1 && p.wins ? 'lead ' : ''}${p.name === me() ? 'me' : ''}`, headline(el('span', p.place, 'rank'), el('b', called(p.name)), el('span', plural(p.wins, 'win'), 'pts')), el('div', `${Math.round(p.rate * 100)}% of ${plural(p.plays, 'game')}${extra}`, 'sub under'), bar));
  }
  out.append(ul);
  if (g.plays.length) {
    out.append(el('h2', 'History'));
    const past = el('div', null, 'past'), shown = screen.all ? g.plays : g.plays.slice(0, 5);
    for (const p of shown) {
      const b = button(null, () => canEdit() ? editPlay(g, p) : null, 'play'), words = el('span'), who = p.first.map(called);
      words.append(el('b', g.mode === 'all' ? p.first.length ? 'Won' : 'Lost' : who.length ? `${list(who)} won` : 'Nobody won'), el('small', [g.mode === 'all' ? `with ${list(p.all.map(called))}` : '', p.note].filter(Boolean).join('. ')));
      b.append(words, el('span', day(p.date), 'sub')); b.disabled = !canEdit(); past.append(b);
    }
    out.append(past);
    if (shown.length < g.plays.length) out.append(rowButton(`Show all ${g.plays.length}`, () => { screen.all = true; draw(); }));
  }
}

// ---- Adding or fixing a win ----
function startWin(g, replace) { draft = { order: [], ties: 1, teams: {}, date: today(), note: '', key: `${here.id}/${g.title}` }; go('win', { game: g.title }, replace); }
function editPlay(g, p) {
  const order = [...p.first, ...p.second, ...p.third, ...p.rest];
  draft = { old: p, order, ties: Math.max(1, p.first.length), teams: Object.fromEntries(p.all.map(n => [n, p.first.includes(n) ? 'w' : 'p'])), date: p.date || today(), note: p.note, by: p.by };
  // A play can have ties for 2nd, or only a winner. Keep what was there unless someone changes it.
  draft.places = Object.fromEntries([...p.first.map(n => [n, 1]), ...p.second.map(n => [n, 2]), ...p.third.map(n => [n, 3]), ...p.rest.map(n => [n, 0])]);
  go('win', { game: g.title });
}
// Where someone finished: 1, 2, 3, or 0 for everyone else who played.
function placeOf(g, n) {
  if (draft.places) return draft.places[n] ?? null;
  const i = draft.order.indexOf(n); if (i < 0) return null;
  if (i < draft.ties) return 1;
  return g.podium && i < 3 ? i + 1 : 0;
}
function playFrom(g, wonTogether) {
  const p = { date: draft.date, note: draft.note, by: draft.old ? draft.by : me() || '', first: [], second: [], third: [], rest: [] };
  if (g.mode === 'one') for (const n of draft.order) p[['rest', 'first', 'second', 'third'][placeOf(g, n)]].push(n);
  else if (g.mode === 'team') for (const n of model.players.map(x => x.name).concat(model.strangers)) { if (draft.teams[n]) p[draft.teams[n] === 'w' ? 'first' : 'rest'].push(n); }
  else p[wonTogether ? 'first' : 'rest'] = [...draft.order];
  return p;
}
function drawWin(out) {
  const g = gameNow(); if (!g || !draft) return go('games', {}, true);
  const one = g.mode === 'one', team = g.mode === 'team', chips = el('div', null, 'chips'), everyone = [...model.players.map(p => p.name), ...draft.order.filter(n => !model.players.some(p => p.name === n))];
  out.append(el('p', one ? g.podium ? 'Tap people in the order they finished.' : 'Tap the winner first, then everyone else who played.' : team ? 'Tap once for the winners, twice for everyone else.' : 'Tap everyone who played.', 'lead-in'));
  for (const n of everyone) {
    const place = one ? placeOf(g, n) : null, state = team ? draft.teams[n] : draft.order.includes(n), word = one ? place === null ? '' : ['Played', '1st', '2nd', '3rd'][place] : team ? { w: 'Won', p: 'Played' }[state] || '' : state ? 'Played' : '';
    const b = button(null, () => {
      if (team) draft.teams[n] = { undefined: 'w', w: 'p', p: undefined }[state];
      else {
        if (draft.places) draft.places = null;
        if (draft.order.includes(n)) { if (draft.order.indexOf(n) < draft.ties && draft.ties > 1) draft.ties--; draft.order = draft.order.filter(x => x !== n); } else draft.order.push(n);
      }
      draw();
    }, `chip${word ? ' sel' : ''}${place === 1 || state === 'w' ? ' won' : ''}`);
    b.setAttribute('aria-pressed', !!word); b.append(el('span', called(n), Math.max(...called(n).split(' ').map(w => w.length)) > 8 ? 'long' : ''), el('em', word)); chips.append(b);
  }
  out.append(chips);
  if (one && !draft.places && draft.order.length > draft.ties) out.append(button(`${called(draft.order[draft.ties])} tied for 1st`, () => { draft.ties++; draw(); }, 'dark'));
  if (one && !draft.places && draft.ties > 1) out.append(button('Undo the tie', () => { draft.ties = 1; draw(); }, 'dark'));
  out.append(rowButton('New player', () => askPlayer(n => { if (team) draft.teams[n] = 'w'; else { draft.places = null; draft.order.push(n); } })));
  const when = input('when', draft.date, 10, { type: 'date', max: today(), oninput: e => draft.date = e.target.value }), note = input('playNote', draft.note, Data.NOTE, { placeholder: 'Optional', oninput: e => draft.note = e.target.value });
  out.append(...field('When', when), ...field('Note', note));
  const winners = one ? draft.order.filter(n => placeOf(g, n) === 1) : Object.keys(draft.teams).filter(n => draft.teams[n] === 'w');
  if (g.mode === 'all') {
    const row = el('div', null, 'row'), w = button('We won', () => savePlay(g, true), 'gold'), l = button('We lost', () => savePlay(g, false)); w.disabled = l.disabled = !draft.order.length; row.append(w, l); out.append(row);
  } else {
    const many = winners.length !== 1 ? 'the win' : winners[0] === me() ? 'your win' : `${winners[0]}’s win`;
    const b = button(!winners.length ? 'Tap who won' : draft.old ? 'Save changes' : `Save ${many}`, () => savePlay(g), 'gold big'); b.disabled = !winners.length; out.append(b);
  }
  if (draft.old) out.append(twice('play', 'Delete this play', 'Tap again to delete', () => deletePlay(g, draft.old)));
}
// Finds a row again by what's in it, in case rows moved while this screen was open.
const findRow = (g, old) => g.plays.filter(p => Data.sameRow(p.cells, old.cells)).sort((a, b) => Math.abs(a.row - old.row) - Math.abs(b.row - old.row))[0];
const freshGame = (m, title) => { const g = m.games.find(x => x.title === title); if (!g) throw new Sheets.SheetError('odd', 'That game was deleted from the sheet.'); return g; };
async function savePlay(g, wonTogether) {
  const play = playFrom(g, wonTogether), old = draft.old;
  if (!play.date) return tell('Pick the date you played.');
  let added = null;
  const done = await save(m => {
    const now = freshGame(m, g.title);
    if (old) { const at = findRow(now, old); if (!at) throw new Sheets.SheetError('odd', 'Someone else changed that play. Go back and try again.'); return [Sheets.setRow(now.tab.sheetId, at.row, Data.rowFor(now.tab.rows[0], play, at.cells))]; }
    if (now.tab && now.tab.rows[0]?.length) { added = Data.rowFor(now.tab.rows[0], play); return [Sheets.append(now.tab.sheetId, added)]; }
    // The game's tab was deleted or is empty, so make it again.
    const head = Data.HEADS[now.mode], make = Sheets.newTab(g.title, head), id = make[0].addSheet.properties.sheetId; added = Data.rowFor(head, play);
    return [...(now.tab ? [Sheets.dropTab(now.tab.sheetId)] : []), ...make, Sheets.append(id, added)];
  });
  if (!done) return;
  draft = null; go('game', { game: g.title }, true);
  tell(old ? 'Changes saved.' : g.mode === 'all' ? wonTogether ? 'Saved. Nice work, team!' : 'Saved. Next time!' : `Saved. ${play.first.length === 1 && play.first[0] === me() ? 'You earned it!' : `Congrats, ${list(play.first)}!`}`, added && ['Undo', () => deletePlay(g, { cells: added, row: 1e6 }, true)]);
}
async function deletePlay(g, old, undo) {
  const done = await save(m => { const now = freshGame(m, g.title), at = findRow(now, old); if (!at) throw new Sheets.SheetError('odd', 'That play is already gone.'); return [Sheets.dropRow(now.tab.sheetId, at.row)]; });
  if (!done) return;
  draft = null; if (undo) draw(); else go('game', { game: g.title }, true); tell(undo ? 'Undone.' : 'Play deleted.');
}

// ---- Setting up a game ----
function drawSetup(out) {
  if (!draft) return go('games', {}, true);
  const old = draft.old, locked = old && old.plays.length > 0;
  out.append(...field('Name', input('gameName', draft.name, Data.TITLE, { placeholder: 'Like Catan', oninput: e => draft.name = e.target.value })), el('p', "How it's won", 'label'));
  const about = { one: 'Ties are allowed', team: 'Everyone on the winning team gets the win', all: 'You all win or lose, like Pandemic' }, opts = el('div', null, 'list');
  opts.setAttribute('role', 'radiogroup');
  for (const k in Data.MODES) {
    const b = button(null, () => { draft.mode = k; draw(); }, `opt${draft.mode === k ? ' sel' : ''}`), t = el('span'); t.append(el('b', Data.MODES[k]), el('small', about[k]));
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', draft.mode === k); b.disabled = locked && draft.mode !== k; b.append(el('u'), t); opts.append(b);
  }
  out.append(opts);
  if (locked) out.append(el('p', "This can't change once there are plays.", 'sub gap'));
  if (draft.mode === 'one') out.append(toggle('Track 2nd and 3rd', "They show on the game's page", draft.podium, () => { draft.podium = !draft.podium; draw(); }));
  out.append(button(old ? 'Save changes' : 'Create game', saveGame, 'gold big'));
  if (old) out.append(twice('game', 'Delete game', `Tap again to delete ${old.plays.length ? plural(old.plays.length, 'play') : 'it'}`, deleteGame));
}
function toggle(title, about, on, flip) { const b = button(null, flip, 'toggle'), t = el('span'); t.append(el('b', title), el('small', about)); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.append(t, el('i')); return b; }
async function saveGame() {
  const name = Data.cleanTitle(draft.name), { mode, podium, old } = draft;
  if (!name) return tell('Name the game first.');
  const taken = m => Data.RESERVED.includes(Data.low(name)) || m.tabs.some(t => Data.low(t.title) === Data.low(name) && (!old || Data.low(old.title) !== Data.low(name)));
  if (taken(model)) return tell(Data.RESERVED.includes(Data.low(name)) ? 'Pick a different name.' : 'You already have a game with that name.');
  const done = await save(m => {
    if (taken(m)) throw new Sheets.SheetError('odd', 'You already have a game with that name.');
    const index = m.tabs.find(t => Data.low(t.title) === 'games'), values = [name, Data.MODES[mode], mode === 'one' && podium ? 'Yes' : 'No'], out = [];
    let games = index?.sheetId;
    if (!index) { const make = Sheets.newTab('Games', Data.GAME_HEAD); out.push(...make); games = make[0].addSheet.properties.sheetId; }
    if (!old) return [...out, Sheets.append(games, values), ...Sheets.newTab(name, Data.HEADS[mode])];
    const now = freshGame(m, old.title);
    if (now.tab && now.title !== name) out.push(Sheets.retitle(now.tab.sheetId, name));
    if (now.tab && now.mode !== mode) { const head = Data.HEADS[mode], width = Math.max(now.tab.rows[0]?.length || 0, head.length); out.push(Sheets.setRow(now.tab.sheetId, 0, Array.from({ length: width }, (_, i) => head[i] ?? ''))); }
    out.push(now.row ? Sheets.setRow(games, now.row, values) : Sheets.append(games, values));
    return out;
  });
  if (!done) return;
  draft = null; go('game', { game: name }, true); tell(old ? 'Changes saved.' : `${name} is ready.`);
}
async function deleteGame() {
  const old = draft.old;
  const done = await save(m => { const now = freshGame(m, old.title), index = m.tabs.find(t => Data.low(t.title) === 'games'); return [...(now.tab ? [Sheets.dropTab(now.tab.sheetId)] : []), ...(now.row && index ? [Sheets.dropRow(index.sheetId, now.row)] : [])]; });
  if (!done) return;
  draft = null; go('games', {}, true); tell(`${old.title} was deleted. You can get it back from the sheet's version history.`);
}

// ---- Players ----
function drawPlayers(out) {
  drawStrangers(out);
  const ul = el('div', null, 'list ranks'), all = Data.totals(model);
  for (const p of all) {
    const place = all.findIndex(x => x.wins === p.wins) + 1, b = button(null, () => go('player', { player: p.name }), `card ${p.name === me() ? 'me' : ''}`);
    b.append(headline(el('span', p.wins ? place : '–', 'rank'), el('b', called(p.name)), el('span', plural(p.wins, 'win'), 'pts')), el('div', p.plays ? `${plural(p.plays, 'play')} of ${plural(p.games.length, 'game')}` : 'No plays yet', 'sub under')); ul.append(b);
  }
  if (!model.players.length) out.append(card('empty', el('b', 'No players yet'), el('p', "Add everyone who plays. They don't need a Google account.")));
  if (canEdit()) ul.append(rowButton('New player', () => askPlayer()));
  out.append(ul);
}
function drawPlayer(out) {
  const p = Data.totals(model).find(x => x.name === screen.player); if (!p) return go('players', {}, true);
  const facts = el('div', null, 'facts');
  for (const [a, b] of [['Wins', p.wins], ['Plays', p.plays]]) { const d = card(''); d.append(el('span', a, 'sub'), el('b', b)); facts.append(d); }
  out.append(facts);
  const ul = el('div', null, 'list');
  for (const { game, me: s } of p.games.sort((a, b) => b.me.wins - a.me.wins)) { const b = button(null, () => go('game', { game: game.title }), 'card'); b.append(headline(el('b', game.title), el('span', plural(s.wins, 'win'), 'pts')), el('div', `${Math.round(s.rate * 100)}% of ${plural(s.plays, 'game')}`, 'sub')); if (s.place === 1 && s.wins && game.mode !== 'all') b.append(crown('Champ')); ul.append(b); }
  out.append(ul);
  if (!canEdit()) return;
  out.append(el('h2', 'Settings'));
  const mine = p.name === me();
  out.append(button(mine ? "This isn't me" : 'This is me', () => { store.set(meKey(), mine ? '' : p.name); draw(); }, 'dark'), rowButton('Change name', () => askName(p.name)));
  const others = model.players.filter(x => x.name !== p.name);
  if (others.length) {
    const pick = el('select'); pick.id = 'mergeInto'; pick.append(new Option('Same person as…', ''), ...others.map(x => new Option(x.name, x.name))); pick.setAttribute('aria-label', `Merge ${p.name} into another player`);
    pick.onchange = () => { screen.merge = pick.value; draw(); }; pick.value = screen.merge || ''; out.append(pick);
    if (screen.merge) out.append(twice('merge', `Move ${p.name}'s wins to ${screen.merge}`, `Tap again. ${p.name} will be removed`, async () => { const to = screen.merge; if (await renamePlayer(p.name, to, true)) { go('player', { player: to }, true); tell('Merged.'); } }));
  }
  if (!p.plays) out.append(twice('player', 'Remove player', 'Tap again to remove', async () => { if (await save(m => { const x = m.players.find(y => y.name === p.name), t = m.tabs.find(y => Data.low(y.title) === 'players'); return x && [Sheets.dropRow(t.sheetId, x.row)]; })) { go('players', {}, true); tell(`${p.name} was removed.`); } }));
}
const nameTaken = (m, n, but) => m.players.some(p => Data.low(p.name) === Data.low(n) && Data.low(p.name) !== Data.low(but));
async function addPlayer(n) {
  return save(m => {
    if (nameTaken(m, n)) return null;
    const t = m.tabs.find(x => Data.low(x.title) === 'players'); if (t) { const c = Math.max(0, (t.rows[0] || []).findIndex(h => Data.low(h) === 'player')); return [Sheets.append(t.sheetId, [...Array(c).fill(''), n])]; }
    const make = Sheets.newTab('Players', Data.PLAYER_HEAD); return [...make, Sheets.append(make[0].addSheet.properties.sheetId, [n])];
  });
}
async function renamePlayer(from, to, merge) {
  const wasMe = me() === from, done = await save(m => {
    if (!merge && nameTaken(m, to, from)) throw new Sheets.SheetError('odd', `There's already a ${to}. Tell them apart, like “${to} S”.`);
    const t = m.tabs.find(x => Data.low(x.title) === 'players'), p = m.players.find(x => Data.low(x.name) === Data.low(from)), c = t ? Math.max(0, (t.rows[0] || []).findIndex(h => Data.low(h) === 'player')) : 0;
    return [...Data.renameCells(m, from, to).map(x => Sheets.setCell(x.sheetId, x.row, x.col, x.value)), ...(p ? [merge ? Sheets.dropRow(t.sheetId, p.row) : Sheets.setCell(t.sheetId, p.row, c, to)] : [])];
  });
  if (done && wasMe) store.set(meKey(), to);
  return done;
}
let nameDone = null;
function openName(title, value, run) { $('nameTitle').textContent = title; $('nameBox').value = value; nameDone = run; $('nameDialog').showModal(); $('nameBox').focus(); }
$('nameForm').onsubmit = async e => {
  e.preventDefault();
  const n = Data.cleanName($('nameBox').value); if (!n) return tell('Type a name first.');
  if (await nameDone(n)) { $('nameDialog').close(); draw(); }
};
const askPlayer = then => openName('New player', '', async n => {
  if (nameTaken(model, n)) { tell(`There's already a ${n}. Tell them apart, like “${n} S”.`); return false; }
  if (!await addPlayer(n)) return false; then?.(n); return true;
});
const askName = from => openName('Change name', from, async n => { if (n === from) return true; if (!await renamePlayer(from, n)) return false; screen.player = n; history.replaceState(screen, ''); return true; });

// ---- Groups and sharing ----
let shared = null;   // who the open group is shared with, once it's been looked up
function drawGroups(out) {
  const ul = el('div', null, 'list');
  if (groups && !groups.length) out.append(card('empty', el('b', 'Start your first group'), el('p', 'A group is the people you play with, like family or work friends. Each one gets its own Google Sheet.')));
  for (const g of groups || []) {
    const now = g.id === here?.id, b = button(null, () => now ? null : openGroup(g), `card ${now ? 'lead' : ''}`);
    b.append(headline(el('b', g.name), el('span', g.mine ? 'Yours' : g.owner ? `From ${g.owner}` : 'Shared', 'sub')));
    if (now && model) b.append(el('div', `${plural(model.games.length, 'game')}, ${plural(model.players.length, 'player')}`, 'sub')); else if (!g.canEdit) b.append(el('div', 'You can look, not change', 'sub'));
    ul.append(b);
  }
  out.append(ul);
  const row = el('div', null, 'row'); row.append(rowButton('New group', () => { $('groupName').value = ''; $('yourName').value = store.get('bragging-name') || ''; $('groupDialog').showModal(); }), rowButton('Join one', () => $('joinDialog').showModal())); out.append(row);
  if (here && model) {
    out.append(el('h2', here.name));
    if (here.mine) {
      if (shared?.id !== here.id) { shared = { id: here.id, people: null }; Sheets.people(here.id).then(p => { if (shared?.id === here?.id) { shared.people = p; if (screen.at === 'groups') draw(); } }).catch(trouble); }
      out.append(button('Invite someone to add wins', () => { $('email').value = ''; $('inviteDialog').showModal(); }));
      const open = shared.people?.some(p => p.type === 'anyone');
      const t = toggle('Anyone with the link can look', "No sign-in, and they can't change anything", !!open, async () => { if (await work(() => open ? Sheets.uninvite(here.id, shared.people.find(p => p.type === 'anyone').id) : Sheets.openLook(here.id))) { shared = null; draw(); } }); t.disabled = !shared.people; out.append(t);
      if (open) out.append(button('Share the view link', () => share(`See who's winning in ${here.name}`, `#v=${here.id}`), 'dark'));
      const others = (shared.people || []).filter(p => p.type === 'user' && p.role !== 'owner');
      if (others.length) {
        out.append(el('h2', 'Can add wins')); const box = el('div', null, 'list');
        for (const p of others) { const c = card(''), t = el('span', null, 'grow'); t.append(el('b', p.displayName || p.emailAddress), ...(p.displayName ? [el('small', p.emailAddress)] : [])); c.classList.add('person'); c.append(t, twice(`p${p.id}`, 'Remove', 'Sure?', async () => { if (await work(() => Sheets.uninvite(here.id, p.id))) { shared = null; draw(); } })); box.append(c); }
        out.append(box);
      }
      out.append(rowButton('Rename group', () => openName('Rename group', here.name, async n => { if (!await work(() => Sheets.rename(here.id, n))) return false; here.name = n; const g = groups.find(x => x.id === here.id); if (g) g.name = n; return true; })));
    }
    if (!Sheets.isDemo()) { const a = el('a', null, 'line'); a.href = Sheets.link(here.id); a.target = '_blank'; a.rel = 'noopener'; a.append(el('span', 'Open the Google Sheet'), el('span', '↗', 'mark')); out.append(a); }
  }
  out.append(button(Sheets.isDemo() ? 'Leave the demo' : 'Sign out', signOut, 'dark'));
}
async function share(text, hash) {
  const url = location.origin + location.pathname + hash;
  try { if (navigator.share) await navigator.share({ title: 'Bragging Rights', text, url }); else { await navigator.clipboard.writeText(`${text}\n${url}`); tell('Link copied.'); } }
  catch (e) { if (e.name !== 'AbortError') tell('Send them this link: ' + url); }
}
$('groupForm').onsubmit = async e => {
  e.preventDefault();
  const name = Data.cleanTitle($('groupName').value), you = Data.cleanName($('yourName').value);
  if (!name) return tell('Name the group first.'); if (!you) return tell('Type your name too.');
  store.set('bragging-name', you);
  let id;
  if (!await work(async () => { id = await Sheets.create(name, [you]); groups = await Sheets.groups(); if (!groups.some(g => g.id === id)) groups.unshift({ id, name, mine: true, owner: '', canEdit: true }); }, 'Making your sheet…')) return;
  store.set(`bragging-me-${id}`, you); $('groupDialog').close(); openGroup(groups.find(g => g.id === id));
};
$('inviteForm').onsubmit = async e => {
  e.preventDefault();
  const email = $('email').value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) return tell('Type their Google email first.');
  if (!await work(() => Sheets.invite(here.id, email), 'Inviting…')) return;
  $('inviteDialog').close(); shared = null; draw(); tell('Invited. Now send them the link.', ['Send link', () => share(`Join ${here.name} on Bragging Rights. Sign in with ${email}, then pick our sheet.`, `#g=${here.id}`)]);
};
$('joinPick').onclick = async () => { $('joinDialog').close(); await work(() => join(invited), 'Opening…'); };

// ---- Drawing ----
const TITLES = { games: () => here?.name || 'Games', choose: () => 'Add a win', game: () => screen.game, win: () => draft?.old ? 'Fix a play' : screen.game, setup: () => draft?.old ? 'Edit game' : 'New game', players: () => 'Players', player: () => called(screen.player), groups: () => 'Groups' };
const VIEWS = { games: drawGames, choose: drawChoose, game: drawGame, win: drawWin, setup: drawSetup, players: drawPlayers, player: drawPlayer, groups: drawGroups };
const TAB = { games: 'games', choose: 'games', game: 'games', win: 'games', setup: 'games', players: 'players', player: 'players', groups: 'groups' };
function draw() {
  const inside = !!(here || groups);
  $('home').hidden = inside; $('inside').hidden = $('menu').hidden = !inside; $('demoBar').hidden = !Sheets.isDemo();
  if (!inside) return;
  if (!VIEWS[screen.at]) screen = { at: 'games' };
  if (looking && ['choose', 'win', 'setup', 'groups'].includes(screen.at)) screen = { at: 'games' };
  if (!here && screen.at !== 'groups') screen = { at: 'groups' };
  const pickGroup = screen.at === 'games' && here && !looking, name = TITLES[screen.at]();
  $('title').replaceChildren(pickGroup ? button(`${name} ▾`, () => go('groups')) : name);
  const deep = !['games', 'players', 'groups'].includes(screen.at), form = ['win', 'setup', 'choose'].includes(screen.at);
  $('back').hidden = !deep; $('back').textContent = form ? '✕' : '‹'; $('back').setAttribute('aria-label', form ? 'Close' : 'Back');
  $('editGame').hidden = !(screen.at === 'game' && canEdit());
  for (const b of $('menu').children) if (b.dataset.to) { if (TAB[screen.at] === b.dataset.to) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  $('toGroups').hidden = looking;
  // Redraw without losing the box or button someone is using.
  const view = $('view'), active = document.activeElement, id = view.contains(active) && active.id, at = view.contains(active) ? [...view.querySelectorAll('button')].indexOf(active) : -1, caret = id && active.selectionStart, out = document.createDocumentFragment();
  if (!model && screen.at !== 'groups') out.append(el('p', busy ? 'Opening…' : "This group isn't open yet.", 'lead-in'), ...(busy ? [] : [button('Try again', async () => { if (await work(refresh, 'Opening…')) draw(); })]));
  else { const was = screen; VIEWS[screen.at](out); if (was !== screen) return; }
  view.replaceChildren(out);
  if (id) { $(id)?.focus({ preventScroll: true }); try { $(id).setSelectionRange(caret, caret); } catch {} } else if (at >= 0) view.querySelectorAll('button')[at]?.focus({ preventScroll: true });
}
$('back').onclick = () => { draft = null; back(); };
$('editGame').onclick = () => { const g = gameNow(); if (g) { draft = { name: g.title, mode: g.mode, podium: g.podium, old: g }; go('setup', { game: g.title }); } };
for (const b of $('menu').children) if (b.dataset.to) b.onclick = () => { draft = null; go(b.dataset.to); };
for (const b of document.querySelectorAll('.openHelp')) b.onclick = () => { $('help').showModal(); $('help').scrollTop = 0; };
for (const b of document.querySelectorAll('dialog .bar button')) b.onclick = () => b.closest('dialog').close();
const tapping = on => document.documentElement.classList.toggle('tapping', on);
document.addEventListener('pointerdown', () => tapping(true), true); document.addEventListener('keydown', () => tapping(false), true);

function signOut() { Sheets.signOut(); groups = here = model = draft = shared = null; looking = false; store.del('bragging-cache'); $('signBar').hidden = true; screen = { at: 'games' }; history.replaceState(null, '', location.pathname); draw(); scrollTo(0, 0); }
$('signIn').onclick = $('signAgain').onclick = signIn;
$('tryDemo').onclick = () => { Sheets.useDemo(Demo.start()); store.set('bragging-me-demo-family', 'Porter'); store.set('bragging-me-demo-work', 'Porter'); store.del('bragging-last'); signedIn(); };
// Pick up what other people added when coming back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden && here && model && !busy && !draft && Date.now() - loadedAt > 20000 && (looking || Sheets.ready())) refresh().then(draw).catch(() => {}); });

async function boot() {
  const link = location.hash.match(/^#([gv])=([\w-]+)$/);
  draw();
  if (link?.[1] === 'v') { looking = true; here = { id: link[2], name: 'Bragging Rights', canEdit: false }; screen = { at: 'games' }; if (await work(refresh, 'Opening…')) here.name = model.title; else { looking = false; here = null; } return draw(); }
  if (link) { invited = link[2]; $('invited').hidden = false; }
  if (!CONFIG.clientId) { $('signIn').disabled = true; $('soon').hidden = false; return; }
  if (Sheets.ready()) return signedIn(invited);
  Sheets.prepare().catch(() => {});
}
boot();
