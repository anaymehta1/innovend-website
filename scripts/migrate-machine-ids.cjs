// Renames machines whose ID is not "VM" + 3 to 5 digits (VM101) to the next free short ID,
// and updates every reference: businesses.machines, users.machineId, clientRequests.machineId,
// onboardingInvites.machineIds. The old ID is kept on the machine as legacyMachineId.
//
// Dry run (default, changes nothing):  node scripts/migrate-machine-ids.cjs
// Apply:                               node scripts/migrate-machine-ids.cjs --apply
// Credentials: GOOGLE_APPLICATION_CREDENTIALS=<service account json>  (or emulator env vars)
const path = require('path');
const admin = require(path.join(__dirname, '../functions/node_modules/firebase-admin'));

const APPLY = process.argv.includes('--apply');
admin.initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: process.env.GCLOUD_PROJECT || 'demo-innovend' } : undefined);
const db = admin.firestore();
const GOOD = /^VM\d{3,5}$/;

(async () => {
  const machines = await db.collection('machines').get();
  const nums = machines.docs.map((d) => /^VM(\d{3,5})$/.exec(d.id)).filter(Boolean).map((m) => Number(m[1]));
  let next = Math.max(100, ...nums) + 1;
  const bad = machines.docs.filter((d) => !GOOD.test(d.id)).sort((a, b) => a.id.localeCompare(b.id));
  console.log(`${machines.size} machines, ${bad.length} need a new ID.${APPLY ? '' : ' (dry run, nothing changed)'}`);
  for (const d of bad) {
    const oldId = d.id;
    const newId = `VM${String(next++).padStart(3, '0')}`;
    const data = d.data();
    const refs = {
      businesses: await db.collection('businesses').where('machines', 'array-contains', oldId).get(),
      users: await db.collection('users').where('machineId', '==', oldId).get(),
      clientRequests: await db.collection('clientRequests').where('machineId', '==', oldId).get(),
      invites: await db.collection('onboardingInvites').where('machineIds', 'array-contains', oldId).get(),
    };
    console.log(`  ${oldId} -> ${newId}${data.facilityLocation ? ` (${data.facilityLocation})` : ''}: ${refs.businesses.size} business, ${refs.users.size} users, ${refs.clientRequests.size} requests, ${refs.invites.size} invites`);
    if (!APPLY) continue;
    const batch = db.batch();
    batch.create(db.collection('machines').doc(newId), { ...data, machineId: newId, legacyMachineId: oldId, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    refs.businesses.forEach((b) => batch.update(b.ref, { machines: (b.data().machines || []).map((x) => (x === oldId ? newId : x)) }));
    refs.users.forEach((u) => batch.update(u.ref, { machineId: newId }));
    refs.clientRequests.forEach((r) => batch.update(r.ref, { machineId: newId }));
    refs.invites.forEach((i) => batch.update(i.ref, { machineIds: (i.data().machineIds || []).map((x) => (x === oldId ? newId : x)) }));
    batch.delete(d.ref);
    await batch.commit();
    console.log(`    done`);
  }
  process.exit(0);
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
