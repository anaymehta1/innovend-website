process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
const admin = require('../../functions/node_modules/firebase-admin');
admin.initializeApp({ projectId: 'demo-innovend' });
const db = admin.firestore(); const auth = admin.auth();
(async () => {
  const a = await auth.createUser({ email: 'admin@innovend.test', password: 'AdminPass123', displayName: 'Anay Test' });
  await db.collection('users').doc(a.uid).set({ uid: a.uid, email: 'admin@innovend.test', firstName: 'Anay', lastName: 'Test', role: 'admin', createdAt: admin.firestore.FieldValue.serverTimestamp() });
  const b = await db.collection('businesses').add({ businessName: 'Rainbow Laundry', businessType: 'other', status: 'active', primaryContact: { name: 'Pat Lee', email: 'pat@rainbow.test', phone: '3015550000' }, primaryLocation: { address: '1 Main St', city: 'Rockville', state: 'MD', zip: '20850' }, users: [], machines: ['VM100001'], notes: 'old legacy note', createdAt: admin.firestore.FieldValue.serverTimestamp() });
  await db.collection('machines').doc('VM100001').set({ machineId: 'VM100001', businessId: b.id, machineType: 'combo', status: 'active', facilityLocation: 'Lobby', location: { address: '1 Main St', city: 'Rockville', state: 'MD', zip: '20850' }, assignedUsers: [], stats: { lastRestocked: null }, createdAt: admin.firestore.FieldValue.serverTimestamp() });
  await db.collection('serviceRequests').add({ businessName: 'Westleigh HOA', firstName: 'Tom', lastName: 'Nagel', email: 'tom@westleigh.test', phone: '3015551111', address: '10 Westleigh Dr', city: 'North Potomac', state: 'MD', zip: '20878', locationType: 'Other', locationTypeOther: 'Clubhouse', hasVending: 'No', dailyPeopleCount: '50-99', contactMethod: 'Phone', submittedAt: admin.firestore.FieldValue.serverTimestamp(), status: 'pending' });
  await db.collection('feedback').add({ type: 'bug', subject: 'Menu broken', description: 'The mobile menu does not close', submittedAt: admin.firestore.FieldValue.serverTimestamp(), status: 'new' });
  // old page views, to prove history past 7 days is kept and shown (no location: logged before geo)
  const y = new Date().getFullYear();
  for (const d of [new Date(y - 1, 5, 15), new Date(y - 1, 8, 1), new Date(y - 2, 2, 3)]) {
    await db.collection('analytics').add({ page: '/', section: 'Home', sessionId: `session_old_${d.getTime()}`, referrer: 'google.com', userAgent: 'seed', timestamp: admin.firestore.Timestamp.fromDate(d), date: d.toISOString().split('T')[0] });
  }
  // a pre-existing "attacker" client to test the role escalation fix
  const c = await auth.createUser({ email: 'mallory@test.test', password: 'Mallory12345' });
  await db.collection('users').doc(c.uid).set({ uid: c.uid, email: 'mallory@test.test', firstName: 'Mal', lastName: 'Lory', role: 'client', businessId: null });
  console.log('seeded', a.uid, b.id);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
