// Security tab card: one time clean up of contract files uploaded before files went private.
// Check shows what would change; Turn off old links does it (secureContractFiles function).
import React, { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../services/firebase';
import { Card, Button, ErrorNote, SuccessNote, friendlyError } from './ui';

export default function SecureFiles() {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (apply) => {
    setBusy(apply ? 'apply' : 'check'); setError('');
    try { setResult((await httpsCallable(functions, 'secureContractFiles')({ apply })).data); } catch (e) { setError(friendlyError(e)); } finally { setBusy(''); }
  };
  const r = result;
  const pending = r && !r.applied && (r.linksTurnedOff || r.machinesUpdated || r.documentsUpdated);
  return (
    <Card className="p-4" data-testid="secure-files">
      <h3 className="font-bold">Contract and document links</h3>
      <p className="text-sm text-gray-400 mt-1">Files uploaded before December 14, 2026 had permanent links that kept working for anyone who had them. Check, then turn those links off. Afterwards files only open for you and for the client they belong to, while their access is on.</p>
      {r && (
        <div className="text-sm mt-3 space-y-1" data-testid="secure-files-result">
          {r.applied ? <SuccessNote>Done. {r.linksTurnedOff} old link{r.linksTurnedOff === 1 ? '' : 's'} turned off.</SuccessNote> : (
            <p>{r.files} file{r.files === 1 ? '' : 's'} stored. {r.linksTurnedOff} still {r.linksTurnedOff === 1 ? 'has' : 'have'} a permanent link. {r.machinesUpdated} machine{r.machinesUpdated === 1 ? '' : 's'} and {r.documentsUpdated} document{r.documentsUpdated === 1 ? '' : 's'} will be updated.</p>
          )}
          {r.unusedFiles?.length > 0 && (
            <details className="text-gray-400"><summary className="cursor-pointer">{r.unusedFiles.length} old file{r.unusedFiles.length === 1 ? '' : 's'} no machine or document uses (kept, not deleted)</summary>
              <ul className="mt-1 font-mono text-xs break-all">{r.unusedFiles.map((f) => <li key={f}>{f}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2 mt-3">
        <Button variant="secondary" onClick={() => run(false)} loading={busy === 'check'} data-testid="secure-files-check">Check</Button>
        {pending ? <Button onClick={() => run(true)} loading={busy === 'apply'} data-testid="secure-files-apply">Turn off old links</Button> : null}
      </div>
    </Card>
  );
}
