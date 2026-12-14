// Shown on the Machines tab while any machine still has a long ID. Preview lists every
// old ID and its new short ID; the rename only happens when an admin presses Rename.
import React, { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../services/firebase';
import { Card, Button, ErrorNote, SuccessNote, friendlyError, MACHINE_ID_RE } from './ui';

// Kept outside the component: the Machines list reloads after a rename and remounts this card.
let lastDone = '';
const listeners = new Set();

export default function MachineIdFix({ machines }) {
  const longIds = machines.filter((m) => !MACHINE_ID_RE.test(m.id));
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(lastDone);
  useEffect(() => { listeners.add(setDone); return () => { listeners.delete(setDone); }; }, []);

  if (!longIds.length && !done) return null;
  const run = async (apply) => {
    setBusy(apply ? 'apply' : 'preview'); setError('');
    try {
      const r = await httpsCallable(functions, 'shortenMachineIds')({ apply });
      if (apply) { lastDone = `Renamed ${r.data.plan.length} machine${r.data.plan.length === 1 ? '' : 's'}.`; listeners.forEach((fn) => fn(lastDone)); setPlan(null); } else setPlan(r.data.plan);
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(''); }
  };

  return (
    <Card className="p-4 mb-4 border border-yellow-500/30" data-testid="machine-id-fix">
      {done ? <SuccessNote>{done}</SuccessNote> : (
        <>
          <p className="font-semibold">{longIds.length} machine{longIds.length === 1 ? ' has' : 's have'} a long ID</p>
          <p className="text-sm text-gray-400 mt-1">Short IDs look like VM101. Preview shows each old ID and its new one. Nothing changes until you press Rename.</p>
          {plan && (
            <div className="mt-3 text-sm" data-testid="machine-id-plan">
              <div className="grid grid-cols-[1fr_auto_1fr] gap-x-3 gap-y-1">
                {plan.map((p) => (
                  <React.Fragment key={p.oldId}>
                    <span className="font-mono text-gray-400 break-all">{p.oldId}</span><span className="text-gray-500">to</span>
                    <span><span className="font-mono font-semibold">{p.newId}</span>{(p.businessName || p.spot) && <span className="text-gray-400"> · {[p.businessName, p.spot].filter(Boolean).join(', ')}</span>}</span>
                  </React.Fragment>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-2">Links from businesses, client accounts, client requests and invites move to the new ID. The old ID is kept on the machine for reference.</p>
            </div>
          )}
          <ErrorNote>{error}</ErrorNote>
          <div className="flex gap-2 mt-3">
            <Button variant="secondary" onClick={() => run(false)} loading={busy === 'preview'} data-testid="machine-id-preview">Preview new IDs</Button>
            {plan && plan.length > 0 && <Button onClick={() => run(true)} loading={busy === 'apply'} data-testid="machine-id-apply">Rename {plan.length}</Button>}
          </div>
        </>
      )}
    </Card>
  );
}
