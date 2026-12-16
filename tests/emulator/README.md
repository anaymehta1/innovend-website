# Local end to end tests (Firebase emulators)

Runs the whole site against a throwaway local Firebase (project `demo-innovend`), so nothing touches production.

```bash
npm i -g firebase-tools            # once
node tests/emulator/mock-resend.cjs &   # captures emails in /tmp/emails.jsonl
printf 'RESEND_API_KEY=test-key\n' > functions/.secret.local
RESEND_API_BASE=http://127.0.0.1:3999 firebase emulators:start --config firebase.test.json --project demo-innovend &
node tests/emulator/seed.cjs
npx vite --mode emulator --port 5173 --host 127.0.0.1 &
node tests/emulator/e2e.cjs     # (Dec 12 access code flow, superseded by e2e-v2) client portal, inbox, notifications
node tests/emulator/e2e2.cjs    # (Dec 12 flow) resend, cancel, disable access
node tests/emulator/rules.cjs   # database security rules
node tests/emulator/e2e-v2.cjs  # one time link + emailed code flow, admin invites
node tests/emulator/e2e-audit.cjs           # public page, nav highlight, forms, admin 2FA, phone/tablet layout
node tests/emulator/functions-security.cjs  # callable abuse checks (2FA, lockout, reset code limits)
```

Admin sign in needs the emailed code (the tests read it from /tmp/emails.jsonl); a password-only
session has no admin rights in the rules. Without the full `playwright` package, install
`playwright-core` anywhere and run with `NODE_PATH=<that>/node_modules PW_CHANNEL=chrome`.
The Firestore emulator needs Java 11+ on PATH.

Vending Ops (Dec 16 2026): `node tests/emulator/vendops.cjs` loads the catalog, sets up a planogram,
records a purchase, logs a service visit and checks stock, reports and screenshots (Turnstile is stubbed in the test).
