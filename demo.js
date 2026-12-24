// A pretend Google, for the demo and for testing. It answers the same requests as the real one, but keeps
// everything in this browser tab.
const Demo = (() => {
const ok = body => ({ ok: true, status: 200, json: async () => body }), bad = status => ({ ok: false, status, json: async () => ({}) });
const day = n => Data.toSerial(new Date(Date.now() - n * 86400000).toISOString().slice(0, 10));
function sample() {
  const C = [[1, 'Ava', 'Porter', 'Ben', 'Mia'], [4, 'Ava', 'Mia', 'Porter', '', 'Three hours!'], [10, 'Ava', 'Ben', 'Porter', 'Mia'], [17, 'Porter', 'Ava', 'Mia'], [26, 'Ben', 'Porter', 'Ava', 'Mia', 'Thanksgiving'], [27, 'Porter', 'Ben', 'Ava'], [39, 'Ava', 'Mia', 'Ben', 'Porter'], [52, 'Mia', 'Porter', 'Ava', 'Ben']];
  const tab = (sheetId, title, rows) => ({ sheetId, title, rows });
  return { files: [
    { id: 'demo-family', name: 'Family Game Night', mine: true, owner: 'You', canEdit: true, perms: [{ id: 'o', type: 'user', role: 'owner', emailAddress: 'you@example.com' }, { id: 'p1', type: 'user', role: 'writer', emailAddress: 'ava@example.com', displayName: 'Ava' }], tabs: [
      tab(1, 'Games', [Data.GAME_HEAD, ['Catan', 'One winner', 'Yes'], ['Pandemic', 'Together', 'No'], ['Codenames', 'Teams', 'No'], ['Azul', 'One winner', 'Yes']]),
      tab(2, 'Players', [Data.PLAYER_HEAD, ...['Ava', 'Porter', 'Ben', 'Mia', 'Grandma'].map(n => [n])]),
      tab(3, 'Catan', [Data.HEADS.one, ...C.reverse().map(([d, a, b, c, r = '', n = '']) => [day(d), a, b, c, r, n, 'Porter'])]),
      tab(4, 'Pandemic', [Data.HEADS.all, [day(40), '', 'Ava, Porter, Ben', 'So close', 'Ava'], [day(33), 'Ava, Porter, Ben', '', '', 'Ava'], [day(12), 'Ava, Porter, Mia', '', '', 'Porter']]),
      tab(5, 'Codenames', [Data.HEADS.team, [day(30), 'Ben, Mia', 'Ava, Porter', '', 'Ben'], [day(9), 'Ben, Ava', 'Mia, Porter, Grandma', '', 'Ben']]),
      tab(6, 'Azul', [Data.HEADS.one]),
    ] },
    { id: 'demo-work', name: 'Work Lunch Crew', mine: false, owner: 'Leo', canEdit: true, perms: [], tabs: [
      tab(1, 'Games', [Data.GAME_HEAD, ['Uno', 'One winner', 'No']]), tab(2, 'Players', [Data.PLAYER_HEAD, ['Leo'], ['Porter'], ['Sam']]),
      tab(3, 'Uno', [Data.HEADS.one, [day(6), 'Leo', '', '', 'Porter, Sam', '', 'Leo']])] },
  ] };
}
const val = c => c?.userEnteredValue ? c.userEnteredValue.numberValue ?? c.userEnteredValue.stringValue : '';
const trim = r => { while (r.length && (r.at(-1) === '' || r.at(-1) == null)) r.pop(); return r; };

function start(world = sample()) {
  const file = id => world.files.find(f => f.id === id && !f.hidden);
  const about = f => ({ id: f.id, name: f.name, ownedByMe: f.mine, owners: [{ displayName: f.owner }], capabilities: { canEdit: f.canEdit } });
  const run = async (method, url, body) => {
    await new Promise(r => setTimeout(r, 60));
    if (run.fail) { const s = run.fail; run.fail = null; if (s === 'offline') throw new Error('offline'); return bad(s); }
    if (method === 'PICK') { const f = world.files.find(x => body ? x.id === body : x.hidden); if (f) f.hidden = false; return f?.id || null; }
    const u = new URL(url), path = decodeURIComponent(u.pathname);
    let m;
    if (path === '/drive/v3/files') return ok({ files: world.files.filter(f => !f.hidden).map(about) });
    if (m = path.match(/^\/drive\/v3\/files\/([^/]+)\/permissions(?:\/(.+))?$/)) {
      const f = file(m[1]); if (!f) return bad(404);
      if (method === 'GET') return ok({ permissions: f.perms });
      if (method === 'DELETE') { f.perms = f.perms.filter(p => p.id !== m[2]); return { ok: true, status: 204 }; }
      f.perms.push({ id: body.type === 'anyone' ? 'anyoneWithLink' : 'p' + Math.random(), ...body }); return ok({});
    }
    if (m = path.match(/^\/drive\/v3\/files\/([^/]+)$/)) { const f = file(m[1]); if (!f) return bad(404); if (method === 'PATCH') f.name = body.name; return ok(about(f)); }
    if (path === '/v4/spreadsheets') {
      const f = { id: 'demo-' + Math.random().toString(36).slice(2), name: body.properties.title, mine: true, owner: 'You', canEdit: true, perms: [], tabs: body.sheets.map((s, i) => ({ sheetId: i + 1, title: s.properties.title, rows: s.data[0].rowData.map(r => trim(r.values.map(val))) })) };
      world.files.unshift(f); return ok({ spreadsheetId: f.id });
    }
    m = path.match(/^\/v4\/spreadsheets\/([^/:]+)(.*)$/);
    const f = m && (u.searchParams.has('key') ? world.files.find(x => x.id === m[1] && x.perms.some(p => p.type === 'anyone')) : file(m[1])); if (!f) return bad(404);
    if (m[2] === '/values:batchGet') return ok({ valueRanges: u.searchParams.getAll('ranges').map(r => { const t = f.tabs.find(t => r.startsWith(`'${t.title.replace(/'/g, "''")}'!`)); return { values: t.rows.map(x => trim([...x])) }; }) });
    if (m[2] === '') return ok({ properties: { title: f.name }, sheets: f.tabs.map(({ sheetId, title }) => ({ properties: { sheetId, title } })) });
    if (m[2] !== ':batchUpdate') return bad(400);
    if (!f.canEdit) return bad(403);
    const tabs = structuredClone(f.tabs), at = id => { const t = tabs.find(t => t.sheetId === id); if (!t) throw 400; return t; };
    try {
      for (const q of body.requests) {
        const [kind, a] = Object.entries(q)[0];
        if (kind === 'addSheet') { if (tabs.some(t => t.title.toLowerCase() === a.properties.title.toLowerCase())) throw 400; tabs.push({ sheetId: a.properties.sheetId, title: a.properties.title, rows: [] }); }
        else if (kind === 'updateCells') a.rows.forEach((r, i) => { const t = at(a.start.sheetId), n = a.start.rowIndex + i; while (t.rows.length <= n) t.rows.push([]); r.values.forEach((c, k) => { const x = a.start.columnIndex + k; while (t.rows[n].length < x) t.rows[n].push(''); t.rows[n][x] = val(c); }); });
        else if (kind === 'appendCells') { const t = at(a.sheetId); while (t.rows.length && !trim([...t.rows.at(-1)]).length) t.rows.pop(); t.rows.push(...a.rows.map(r => r.values.map(val))); }
        else if (kind === 'deleteDimension') at(a.range.sheetId).rows.splice(a.range.startIndex, a.range.endIndex - a.range.startIndex);
        else if (kind === 'updateSheetProperties') at(a.properties.sheetId).title = a.properties.title;
        else if (kind === 'deleteSheet') tabs.splice(tabs.indexOf(at(a.sheetId)), 1);
        else if (kind !== 'repeatCell') throw 400;
      }
    } catch (e) { return bad(typeof e === 'number' ? e : 500); }
    f.tabs = tabs; return ok({});
  };
  run.world = world;
  return run;
}
return { start, sample };
})();
