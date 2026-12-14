// Contract and document file access (emulators only). Run after seed.cjs.
// Seeds its own businesses, users, files and documents, then checks who can open what.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
const admin = require('../../functions/node_modules/firebase-admin');
admin.initializeApp({ projectId: 'demo-innovend', storageBucket: 'demo-innovend.appspot.com' });
const db = admin.firestore(); const auth = admin.auth(); const bucket = admin.storage().bucket();

const FN = 'http://127.0.0.1:5001/demo-innovend/us-central1';
const signIn = async (email, password) => (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json();
const refresh = async (rt) => (await fetch('http://127.0.0.1:9099/securetoken.googleapis.com/v1/token?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${rt}` })).json();
const open = (token, kind, id) => fetch(`${FN}/fileDownload`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ kind, id }) });
const call = (name, data, token) => fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ data }) }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const check = (n, ok, x = '') => { out.push(ok); console.log(ok ? 'PASS' : 'FAIL', n, x); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

async function makeUser(email, data) {
  const u = await auth.createUser({ email, password: 'Passw0rd!2345' });
  await db.collection('users').doc(u.uid).set({ uid: u.uid, email, role: 'client', ...data });
  return (await signIn(email, 'Passw0rd!2345')).idToken;
}
// An upload carrying a permanent download token (what the browser upload creates).
// stripFileLinks removes it right away; this waits until it has.
async function oldUpload(path) {
  await bucket.file(path).save(PDF, { contentType: 'application/pdf', metadata: { metadata: { firebaseStorageDownloadTokens: 'oldtoken123' } } });
  const url = `http://127.0.0.1:9199/v0/b/demo-innovend.appspot.com/o/${encodeURIComponent(path)}?alt=media&token=oldtoken123`;
  let status = 200;
  for (let i = 0; i < 30 && status === 200; i++) { await sleep(300); status = (await fetch(url)).status; }
  linkStatuses.push(status);
  return url;
}
const linkStatuses = [];

(async () => {
  const bizA = (await db.collection('businesses').add({ businessName: 'Files A' })).id;
  const bizB = (await db.collection('businesses').add({ businessName: 'Files B' })).id;
  const tA = await makeUser('filesa@test.test', { businessId: bizA, status: 'active' });
  const tB = await makeUser('filesb@test.test', { businessId: bizB, status: 'active' });
  const tOff = await makeUser('filesoff@test.test', { businessId: bizA, status: 'disabled' });

  const docUrl = await oldUpload('contracts/doc_a_1.pdf');
  const shared = (await db.collection('clientDocuments').add({ businessId: bizA, title: 'Signed agreement', visibleToClient: true, storagePath: 'contracts/doc_a_1.pdf', url: docUrl })).id;
  await bucket.file('contracts/doc_a_2.pdf').save(PDF, { contentType: 'application/pdf' });
  const hidden = (await db.collection('clientDocuments').add({ businessId: bizA, title: 'Internal note', visibleToClient: false, storagePath: 'contracts/doc_a_2.pdf' })).id;
  const contractUrl = await oldUpload('contracts/VM900_1.pdf');
  await db.collection('machines').doc('VM900').set({ machineId: 'VM900', businessId: bizA, contractPdfUrl: contractUrl });
  await oldUpload('contracts/VM900_old.pdf'); // a replaced file nothing points to

  let r = await open(null, 'doc', shared);
  check('no sign in: refused', r.status === 400 || r.status === 401, r.status);
  r = await open(tA, 'doc', shared);
  const body = Buffer.from(await r.arrayBuffer());
  check('client opens a document shared with their business', r.status === 200 && body.slice(0, 5).toString() === '%PDF-' && r.headers.get('cache-control').includes('no-store'), r.status);
  check('only the site origin may read the response', r.headers.get('access-control-allow-origin') === 'http://127.0.0.1:5173');
  check('client cannot open a hidden document', (await open(tA, 'doc', hidden)).status === 403);
  check('another business cannot open it', (await open(tB, 'doc', shared)).status === 403);
  check('disabled client cannot open it', (await open(tOff, 'doc', shared)).status === 403);
  check('client opens their machine contract (old link field)', (await open(tA, 'machine', 'VM900')).status === 200);
  check('another business cannot open that contract', (await open(tB, 'machine', 'VM900')).status === 403);
  await db.collection('clientDocuments').doc(shared).update({ visibleToClient: false });
  check('hiding a document cuts the client off at once', (await open(tA, 'doc', shared)).status === 403);
  await db.collection('clientDocuments').doc(shared).update({ visibleToClient: true });

  // Admin with password only (no 2FA claim) cannot open or run the clean up
  const adm = await signIn('admin@innovend.test', 'AdminPass123');
  check('admin without 2FA cannot open files', (await open(adm.idToken, 'doc', hidden)).status === 403);
  // Admin with 2FA: add the a2f claim for this sign in, then refresh the token
  const authTime = JSON.parse(Buffer.from(adm.idToken.split('.')[1], 'base64url').toString()).auth_time;
  const au = await auth.getUserByEmail('admin@innovend.test');
  await auth.setCustomUserClaims(au.uid, { a2f: [authTime] });
  const at = (await refresh(adm.refreshToken)).id_token;
  check('admin with 2FA opens a hidden document', (await open(at, 'doc', hidden)).status === 200);

  check('a new upload stops working by its permanent link', linkStatuses.every((x) => x >= 400), linkStatuses.join(','));
  // (The emulator cannot hold a file with a token from before this change, so the clean up's
  // link step runs on nothing here; it uses the same code as stripFileLinks above.)
  let s = await call('secureContractFiles', { apply: false }, at);
  check('clean up dry run reports the unused file', s.result && s.result.unusedFiles.includes('contracts/VM900_old.pdf') && !s.result.applied, JSON.stringify(s.result || s.error));
  check('dry run changed nothing', (await db.collection('machines').doc('VM900').get()).data().contractPdfUrl === contractUrl);
  check('a client cannot run the clean up', !!(await call('secureContractFiles', { apply: true }, tA)).error);
  s = await call('secureContractFiles', { apply: true }, at);
  check('clean up applied', s.result && s.result.applied, JSON.stringify(s.result || s.error));
  const m = (await db.collection('machines').doc('VM900').get()).data();
  check('machine now stores the file path, not a link', m.contractPath === 'contracts/VM900_1.pdf' && m.contractPdfUrl === undefined);
  const d = (await db.collection('clientDocuments').doc(shared).get()).data();
  check('document no longer stores a link', d.url === undefined && d.storagePath === 'contracts/doc_a_1.pdf');
  check('client still opens the contract after the clean up', (await open(tA, 'machine', 'VM900')).status === 200);

  // New uploads lose their permanent link automatically
  await bucket.file('contracts/new_upload.pdf').save(PDF, { contentType: 'application/pdf', metadata: { metadata: { firebaseStorageDownloadTokens: 'newtoken456' } } });
  let meta;
  for (let i = 0; i < 20; i++) { await sleep(500); [meta] = await bucket.file('contracts/new_upload.pdf').getMetadata(); if (!meta.metadata?.firebaseStorageDownloadTokens) break; }
  check('a new upload has its permanent link removed', !meta.metadata?.firebaseStorageDownloadTokens, JSON.stringify(meta.metadata || {}));

  process.exit(out.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
