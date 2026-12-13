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
```
