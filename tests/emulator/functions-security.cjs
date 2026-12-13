// Callable function abuse checks (emulators only).
const call = (name, data, token) => fetch(`http://127.0.0.1:5001/demo-innovend/us-central1/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const signIn = async (email, password) => (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json();
const out = [];
const check = (n, ok, x = '') => { out.push(ok); console.log(ok ? 'PASS' : 'FAIL', n, x); };
(async () => {
  let r = await call('sendAdmin2FACode', { email: 'admin@innovend.test' });
  check('2FA code cannot be requested without signing in', r.status !== 200, r.body.error?.status);
  r = await call('verifyAdmin2FACode', { email: 'admin@innovend.test', code: '123456' });
  check('2FA code cannot be checked without signing in', r.status !== 200, r.body.error?.status);
  r = await call('resetFailedLoginAttempts', { email: 'victim@test.test' });
  check('lockout reset needs sign in', r.status !== 200, r.body.error?.status);
  r = await call('recordFailedLogin', { email: 'victim@test.test' });
  check('failed login record needs a CAPTCHA token', r.status !== 200, r.body.error?.status);
  r = await call('sendServiceRequestConfirmation', { email: 'victim@test.test', firstName: '<b>spam</b>' });
  check('confirmation callable no longer sends mail', r.status === 200);
  await call('sendPasswordResetEmail', { email: 'admin@innovend.test', turnstileToken: 'x' });
  let last;
  for (let i = 0; i < 4; i++) last = await call('resetPasswordWithCode', { email: 'admin@innovend.test', resetCode: String(100000 + i), newPassword: 'NewPass!2345678' });
  check('reset code locks after 3 wrong tries', last.status !== 200 && /request a new|no active|expired/i.test(last.body.error?.message || ''), last.body.error?.message);
  let lock;
  for (let i = 0; i < 3; i++) lock = await call('recordFailedLogin', { email: 'locktest@test.test', turnstileToken: 'ok' });
  check('client account locks on the 3rd wrong password', lock.body.result?.isLocked === true, JSON.stringify(lock.body.result));
  const t = await signIn('admin@innovend.test', 'AdminPass123');
  r = await call('createClientCode', { firstName: 'X', lastName: 'Y', email: 'x@y.co' }, t.idToken);
  check('admin password-only session cannot create client codes', r.status !== 200, r.body.error?.message);
  process.exit(out.every(Boolean) ? 0 : 1);
})();
