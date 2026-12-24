// Everything that talks to Google: signing in, and reading and writing a group's sheet.
// There's no server in between. The browser calls Google directly with the signed-in person's own permission.
const Sheets = (() => {
const SCOPE = 'https://www.googleapis.com/auth/drive.file';   // only files made or picked with this app
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets', DRIVE = 'https://www.googleapis.com/drive/v3/files';
const TYPE = 'application/vnd.google-apps.spreadsheet', KEY = 'bragging-token';

class SheetError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }
const say = {
  auth: 'Google signed you out. Sign in to keep going.', gone: "Can't open that group. It may have been deleted, or it isn't shared with you.",
  denied: "You can look at this group, but you can't change it. Ask its owner.", busy: 'Google is busy. Try again in a minute.', offline: "Can't reach Google. Check your internet.", odd: 'Google sent back an error. Try again.',
};
let token = null, demo = null, client = null;
const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } };
const keep = t => { token = t; try { t ? sessionStorage.setItem(KEY, JSON.stringify(t)) : sessionStorage.removeItem(KEY); } catch {} };
const ready = () => { if (demo) return true; token ||= saved(); return !!token && token.until > Date.now(); };

const scripts = {};
const script = src => scripts[src] ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; s.remove(); no(new SheetError('offline', say.offline)); }; document.head.append(s); });
// Load Google's sign-in code early, so the window opens straight from the tap and isn't blocked.
const prepare = () => CONFIG.clientId ? script('https://accounts.google.com/gsi/client') : Promise.reject(new SheetError('setup', "Google sign-in isn't set up yet."));
async function signIn() {
  if (!window.google?.accounts) await prepare();
  return new Promise((ok, no) => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.clientId, scope: SCOPE,
      callback: r => {
        if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return no(new SheetError('auth', 'To save your wins, tick the box that lets this app use its own sheets.'));
        keep({ value: r.access_token, until: Date.now() + (Number(r.expires_in) - 60) * 1000 }); ok();
      },
      error_callback: e => no(new SheetError('auth', e?.type === 'popup_failed_to_open' ? 'Your browser blocked the Google window. Allow pop-ups, then try again.' : 'Sign-in was closed before it finished.')),
    });
    client.requestAccessToken();
  });
}
// Only forgets the sign-in here. Taking away the app's access for good could mean picking every shared sheet again.
function signOut() { keep(null); demo = null; }
const useDemo = fake => { demo = fake; };

async function call(method, url, body, { open = false } = {}) {
  if (!open && !ready()) throw new SheetError('auth', say.auth);
  for (let tries = 0; ; tries++) {
    let r;
    try {
      if (demo) r = await demo(method, url, body);
      else r = await fetch(url, { method, headers: { ...(open ? {} : { Authorization: `Bearer ${token.value}` }), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { throw new SheetError('offline', say.offline); }
    if (r.ok) return r.status === 204 ? null : r.json();
    const info = await r.json().catch(() => null), why = JSON.stringify(info || '');
    if (r.status === 401) { keep(null); throw new SheetError('auth', say.auth); }
    if (r.status === 429 || r.status >= 500 || /rateLimit/i.test(why)) {
      // Only repeat a request that can't add the same thing twice.
      if (method === 'GET' && tries < 2) { await new Promise(ok => setTimeout(ok, 800 * 2 ** tries)); continue; }
      throw new SheetError('busy', say.busy);
    }
    if (r.status === 404) throw new SheetError('gone', say.gone);
    if (r.status === 403) throw new SheetError('denied', say.denied);
    throw new SheetError('odd', say.odd);
  }
}

// ---- Groups ----
const FIELDS = 'id,name,ownedByMe,owners(displayName),capabilities(canEdit,canShare)';
const tidyFile = f => ({ id: f.id, name: f.name, mine: !!f.ownedByMe, owner: f.owners?.[0]?.displayName || '', canEdit: f.capabilities?.canEdit !== false });
async function groups() {
  const q = encodeURIComponent(`mimeType='${TYPE}' and trashed=false`), out = [];
  let page = '';
  do { const r = await call('GET', `${DRIVE}?q=${q}&orderBy=modifiedTime%20desc&pageSize=100&fields=nextPageToken,files(${FIELDS})${page && `&pageToken=${page}`}`); out.push(...(r.files || []).map(tidyFile)); page = r.nextPageToken || ''; } while (page);
  return out;
}
const group = async id => tidyFile(await call('GET', `${DRIVE}/${id}?fields=${FIELDS}`));
const rename = (id, name) => call('PATCH', `${DRIVE}/${id}?fields=id`, { name });

async function load(id, open = false) {
  const key = open ? `&key=${CONFIG.apiKey}` : '', opt = { open };
  const info = await call('GET', `${SHEETS}/${id}?fields=properties.title,sheets.properties(sheetId,title,sheetType)${key}`, null, opt);
  const tabs = (info.sheets || []).map(s => s.properties).filter(p => !p.sheetType || p.sheetType === 'GRID').slice(0, 150);
  const ranges = tabs.map(t => `&ranges=${encodeURIComponent(`'${t.title.replace(/'/g, "''")}'!A1:Z5000`)}`).join('');
  const values = tabs.length ? await call('GET', `${SHEETS}/${id}/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER${ranges}${key}`, null, opt) : { valueRanges: [] };
  return { title: info.properties.title, tabs: tabs.map((t, i) => ({ sheetId: t.sheetId, title: t.title, rows: values.valueRanges[i]?.values || [] })) };
}

// ---- Changes. Each one is a single request, so it either all happens or none of it does. ----
const cell = v => ({ userEnteredValue: v === '' || v == null ? undefined : typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) } });
const row = values => ({ values: values.map(cell) });
const change = (id, requests) => requests.length ? call('POST', `${SHEETS}/${id}:batchUpdate`, { requests }) : null;
const append = (sheetId, values) => ({ appendCells: { sheetId, rows: [row(values)], fields: 'userEnteredValue' } });
const setRow = (sheetId, n, values) => ({ updateCells: { start: { sheetId, rowIndex: n, columnIndex: 0 }, rows: [row(values)], fields: 'userEnteredValue' } });
const setCell = (sheetId, n, col, value) => ({ updateCells: { start: { sheetId, rowIndex: n, columnIndex: col }, rows: [row([value])], fields: 'userEnteredValue' } });
const dropRow = (sheetId, n) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: n, endIndex: n + 1 } } });
const retitle = (sheetId, title) => ({ updateSheetProperties: { properties: { sheetId, title }, fields: 'title' } });
const dropTab = sheetId => ({ deleteSheet: { sheetId } });
const headRow = head => ({ values: head.map(h => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: .984, green: .914, blue: .741 } } })) });
function newTab(title, head) {
  const sheetId = 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 2000000000;
  return [
    { addSheet: { properties: { sheetId, title, gridProperties: { rowCount: 500, columnCount: Math.max(8, head.length), frozenRowCount: 1 } } } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [headRow(head)], fields: 'userEnteredValue,userEnteredFormat' } },
    { repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'mmm d, yyyy' } } }, fields: 'userEnteredFormat.numberFormat' } },
  ];
}
async function create(name, players) {
  const tab = (title, head, rows) => ({ properties: { title, gridProperties: { rowCount: 500, columnCount: 8, frozenRowCount: 1 } }, data: [{ rowData: [headRow(head), ...rows.map(row)] }] });
  const r = await call('POST', `${SHEETS}?fields=spreadsheetId`, { properties: { title: name }, sheets: [tab('Games', Data.GAME_HEAD, []), tab('Players', Data.PLAYER_HEAD, players.map(p => [p]))] });
  return r.spreadsheetId;
}

// ---- Sharing ----
const people = async id => ((await call('GET', `${DRIVE}/${id}/permissions?fields=permissions(id,type,role,emailAddress,displayName)`)).permissions || []).filter(p => !p.deleted);
const invite = (id, email) => call('POST', `${DRIVE}/${id}/permissions?sendNotificationEmail=true`, { type: 'user', role: 'writer', emailAddress: email });
const uninvite = (id, who) => call('DELETE', `${DRIVE}/${id}/permissions/${who}`);
const openLook = id => call('POST', `${DRIVE}/${id}/permissions`, { type: 'anyone', role: 'reader' });
// Google's own file window. Picking a shared sheet here is what lets this app open it.
async function pick(id) {
  if (demo) return demo('PICK', id);
  if (!ready()) throw new SheetError('auth', say.auth);
  await script('https://apis.google.com/js/api.js');
  await new Promise((ok, no) => gapi.load('picker', { callback: ok, onerror: () => no(new SheetError('offline', say.offline)) }));
  return new Promise(ok => {
    const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMode(google.picker.DocsViewMode.LIST);
    if (id) view.setFileIds(id); else view.setOwnedByMe(false);
    new google.picker.PickerBuilder().addView(view).setOAuthToken(token.value).setDeveloperKey(CONFIG.apiKey).setAppId(CONFIG.appId)
      .setTitle('Pick the shared group').setCallback(r => { if (r.action === google.picker.Action.PICKED) ok(r.docs[0].id); else if (r.action === google.picker.Action.CANCEL) ok(null); }).build().setVisible(true);
  });
}
const link = id => `https://docs.google.com/spreadsheets/d/${id}/edit`;

return { SheetError, ready, prepare, signIn, signOut, useDemo, isDemo: () => !!demo, groups, group, rename, load, change, append, setRow, setCell, dropRow, retitle, dropTab, newTab, create, people, invite, uninvite, openLook, pick, link };
})();
