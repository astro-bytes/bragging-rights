// Writes config.js from the repo's private secrets while the site is being published, so the values never go in the repo.
// With no secrets saved yet, the site still publishes, with only the demo working.
const fs = require('fs');
const clean = v => (v || '').trim().replace(/^['"]|['"]$/g, '');
const c = { clientId: clean(process.env.GOOGLE_CLIENT_ID), apiKey: clean(process.env.GOOGLE_API_KEY), appId: clean(process.env.GOOGLE_PROJECT_NUMBER) };
const wrong = [];
const check = (name, value, ok, hint) => { if (value ? !ok.test(value) : Object.values(c).some(Boolean)) wrong.push(`${name} ${value ? "doesn't look right" : 'is missing'}: ${hint}`); };
check('GOOGLE_CLIENT_ID', c.clientId, /^[\w-]+\.apps\.googleusercontent\.com$/, 'it ends in .apps.googleusercontent.com');
check('GOOGLE_API_KEY', c.apiKey, /^[\w.-]{20,}$/, 'copy it from Credentials, not the client secret');
if (/^GOCSPX/.test(c.apiKey)) wrong.push('GOOGLE_API_KEY is the client secret. Use the API key instead.');
check('GOOGLE_PROJECT_NUMBER', c.appId, /^\d+$/, 'it is all digits');
if (wrong.length) { for (const w of wrong) console.log(`::error::${w}`); process.exit(1); }
fs.writeFileSync(process.argv[2] || 'config.js', `const CONFIG = ${JSON.stringify(c)};\n`);
console.log(c.clientId ? 'Google sign-in is set up.' : 'No secrets yet, so only the demo will work.');
