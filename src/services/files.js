// Opens a contract or document PDF. Files have no public link: the fileDownload function
// checks the signed in user every time, then sends the file, which is saved to the device.
import { auth } from './firebase';

const BASE = import.meta.env.VITE_USE_EMULATORS === 'true'
  ? `http://127.0.0.1:5001/${import.meta.env.VITE_FIREBASE_PROJECT_ID}/us-central1`
  : `https://us-central1-${import.meta.env.VITE_FIREBASE_PROJECT_ID}.cloudfunctions.net`;

/** kind: 'doc' (clientDocuments id) or 'machine' (machine id). Resolves when the save starts. */
export async function openFile(kind, id, fileName = 'document.pdf') {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in again.');
  const token = await user.getIdToken();
  const res = await fetch(`${BASE}/fileDownload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, id }),
  });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || 'Could not open the file.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
