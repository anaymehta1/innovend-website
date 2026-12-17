// Contract and document PDFs. Files are never shared by a permanent link: every open goes
// through fileDownload, which checks who is asking each time.
//   - admins (role admin + email 2FA in this sign in) can open any file
//   - a client can open a document shared with their business, or the contract of a machine
//     they can see, only while their portal access is active
// Hiding a document, disabling a client or replacing a contract takes effect at once.
const functions = require('firebase-functions');
const admin = require('firebase-admin');
const { FieldValue } = require('firebase-admin/firestore');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
const bucket = () => admin.storage().bucket();

const ALLOWED_ORIGINS = new Set([
  'https://innovend.net', 'https://www.innovend.net',
  'https://innovend-980b3.web.app', 'https://innovend-980b3.firebaseapp.com',
  'http://localhost:5173', 'http://127.0.0.1:5173',
]);
const MAX_BYTES = 9 * 1024 * 1024; // function responses are capped at 10 MB

function isAdminToken(t) {
  return !!t && Array.isArray(t.a2f) && t.a2f.includes(t.auth_time);
}

/** Storage path from an old token link (…/o/contracts%2Ffile.pdf?alt=media&token=…). */
function pathFromUrl(url) {
  const m = /\/o\/([^?]+)/.exec(String(url || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return ''; }
}

// Rewrite the file without its permanent download token. Writing a fresh copy (instead of
// editing metadata) also works in the local emulator, and makes every old link fail.
async function dropLinks(file) {
  const [meta] = await file.getMetadata();
  const custom = { ...((meta && meta.metadata) || {}) };
  if (!custom.firebaseStorageDownloadTokens) return false;
  delete custom.firebaseStorageDownloadTokens;
  const [buf] = await file.download();
  await file.save(buf, { resumable: false, contentType: meta.contentType || 'application/pdf', metadata: { metadata: custom } });
  return true;
}

function safeName(s) {
  return String(s || 'document').replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) || 'document';
}

// Decide which file the caller may open. Returns { path, name } or throws a status code.
async function resolveFile(decoded, kind, id) {
  const userSnap = await db.collection('users').doc(decoded.uid).get();
  const user = userSnap.exists ? userSnap.data() : null;
  const admin2fa = user && user.role === 'admin' && isAdminToken(decoded);
  const activeClient = user && user.role !== 'admin' && user.status !== 'disabled';
  if (!admin2fa && !activeClient) throw 403;

  if (kind === 'doc') {
    const snap = await db.collection('clientDocuments').doc(id).get();
    if (!snap.exists) throw 404;
    const d = snap.data();
    if (!admin2fa && !(d.visibleToClient === true && user.businessId && d.businessId === user.businessId)) throw 403;
    const path = d.storagePath || pathFromUrl(d.url);
    if (!path) throw 404;
    return { path, name: `${safeName(d.title)}.pdf` };
  }
  if (kind === 'machine') {
    const snap = await db.collection('machines').doc(id).get();
    if (!snap.exists) throw 404;
    const m = snap.data();
    const canSee = admin2fa || (
      (m.businessId && user.businessId && m.businessId === user.businessId) ||
      (Array.isArray(m.assignedUsers) && m.assignedUsers.includes(decoded.uid)) ||
      m.userId === decoded.uid);
    if (!canSee) throw 403;
    const path = m.contractPath || pathFromUrl(m.contractPdfUrl);
    if (!path) throw 404;
    return { path, name: `Contract ${safeName(m.machineId || id)}.pdf` };
  }
  throw 400;
}

exports.fileDownload = functions.runWith({ memory: '256MB', timeoutSeconds: 60 }).https.onRequest(async (req, res) => {
  const origin = req.get('origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
  if (req.method !== 'POST') { res.status(405).send('Method not allowed'); return; }

  const kind = String((req.body && req.body.kind) || '');
  const id = String((req.body && req.body.id) || '').slice(0, 200);
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || !id || !/^[A-Za-z0-9_-]+$/.test(id)) { res.status(400).send('Bad request'); return; }

  let decoded;
  try { decoded = await admin.auth().verifyIdToken(token, true); } catch { res.status(401).send('Please sign in again.'); return; }

  try {
    const { path, name } = await resolveFile(decoded, kind, id);
    if (!path.startsWith('contracts/')) throw 404;
    const file = bucket().file(path);
    const [meta] = await file.getMetadata().catch(() => [null]);
    if (!meta) throw 404;
    if (Number(meta.size) > MAX_BYTES) { res.status(413).send('This file is too large to open here. Ask InnoVend for a copy.'); return; }
    const [buf] = await file.download();
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${name}"`);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.status(200).send(buf);
  } catch (e) {
    const code = typeof e === 'number' ? e : 500;
    if (code === 500) console.error('fileDownload failed', e);
    res.status(code).send(code === 403 ? 'You do not have access to this file.' : code === 404 ? 'File not found.' : 'Could not open the file.');
  }
});

// A new upload gets a permanent download token from Firebase. Remove it, so the only way to
// open the file is through fileDownload.
exports.stripFileLinks = functions.runWith({ memory: '512MB' }).storage.object().onFinalize(async (object) => {
  if (!object.name || !/^(contracts|refunds)\//.test(object.name)) return null;
  if (!object.metadata || !object.metadata.firebaseStorageDownloadTokens) return null;
  await dropLinks(bucket().file(object.name));
  return null;
});

/**
 * One time clean up of files uploaded before this change (admin only):
 * turns off every old permanent link, moves machines and documents to a stored file path,
 * and reports files no machine or document points to any more. Dry run unless apply: true.
 */
exports.secureContractFiles = functions.runWith({ timeoutSeconds: 300, memory: '512MB' }).https.onCall(async (data, context) => {
  const t = context.auth && context.auth.token;
  if (!t || !isAdminToken(t)) throw new functions.https.HttpsError('permission-denied', 'Sign in to the admin portal again (2FA needed).');
  const me = await db.collection('users').doc(context.auth.uid).get();
  if (!me.exists || me.data().role !== 'admin') throw new functions.https.HttpsError('permission-denied', 'Only InnoVend admins can do this.');
  const apply = !!(data && data.apply === true);

  const used = new Set();
  const machineFixes = [];
  (await db.collection('machines').get()).forEach((d) => {
    const m = d.data();
    const path = m.contractPath || pathFromUrl(m.contractPdfUrl);
    if (path) used.add(path);
    if (m.contractPdfUrl) machineFixes.push({ ref: d.ref, path });
  });
  const docFixes = [];
  (await db.collection('clientDocuments').get()).forEach((d) => {
    const x = d.data();
    const path = x.storagePath || pathFromUrl(x.url);
    if (path) used.add(path);
    if (x.url) docFixes.push({ ref: d.ref, path });
  });
  const [files] = await bucket().getFiles({ prefix: 'contracts/' });
  const withLinks = files.filter((f) => f.metadata && f.metadata.metadata && f.metadata.metadata.firebaseStorageDownloadTokens);
  const unused = files.filter((f) => !used.has(f.name)).map((f) => f.name);

  if (apply) {
    for (const f of withLinks) await dropLinks(f);
    for (const x of machineFixes) await x.ref.update({ contractPath: x.path || null, contractPdfUrl: FieldValue.delete() });
    for (const x of docFixes) await x.ref.update({ storagePath: x.path || null, url: FieldValue.delete() });
  }
  return {
    applied: apply,
    files: files.length,
    linksTurnedOff: withLinks.length,
    machinesUpdated: machineFixes.length,
    documentsUpdated: docFixes.length,
    unusedFiles: unused,
  };
});
