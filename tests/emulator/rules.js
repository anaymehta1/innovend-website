const signIn = async (email, password) => {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return r.json();
};
const fs = (path, method, token, body, mask) => fetch(`http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/${path}${mask ? `?updateMask.fieldPaths=${mask}` : ''}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => `${r.status}`);
(async () => {
  const m = await signIn('mallory@test.test', 'Mallory12345');
  console.log('mallory -> set own role admin:', await fs(`users/${m.localId}`, 'PATCH', m.idToken, { fields: { role: { stringValue: 'admin' } } }, 'role'), '(403 expected)');
  console.log('mallory -> set own businessId:', await fs(`users/${m.localId}`, 'PATCH', m.idToken, { fields: { businessId: { stringValue: 'x' } } }, 'businessId'), '(403 expected)');
  console.log('mallory -> change own phone:', await fs(`users/${m.localId}`, 'PATCH', m.idToken, { fields: { phone: { stringValue: '3015550000' } } }, 'phone'), '(200 expected)');
  console.log('mallory -> list businesses:', await fs('businesses', 'GET', m.idToken), '(403 expected)');
  console.log('mallory -> read machine VM100001:', await fs('machines/VM100001', 'GET', m.idToken), '(403 expected)');
  console.log('mallory -> list onboardingInvites:', await fs('onboardingInvites', 'GET', m.idToken), '(403 expected)');
  console.log('mallory -> write analytics:', await fs('analytics', 'POST', m.idToken, { fields: { page: { stringValue: '/' } } }), '(403 expected)');
  const t = await signIn('tom@westleigh.test', 'Westleigh2026');
  console.log('tom -> list all users:', await fs('users', 'GET', t.idToken), '(403 expected)');
  console.log('tom -> read his own user doc:', await fs(`users/${t.localId}`, 'GET', t.idToken), '(200 expected)');
  console.log('tom -> read Rainbow machine:', await fs('machines/VM100001', 'GET', t.idToken), '(403 expected)');
  console.log('tom -> read adminNotes:', await fs('adminNotes', 'GET', t.idToken), '(403 expected)');
})();
