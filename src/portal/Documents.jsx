// Documents vault: signed agreements, insurance certificates and other PDFs per client business.
// Admins upload and choose whether the client can see each file; clients download their own.
// Files live in Storage under contracts/ (PDF only) with no public link. They open through the
// fileDownload function, which checks the signed in user every time (see functions/files.js).
import React, { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, deleteObject } from 'firebase/storage';
import { FileText, Upload, Download, Eye, EyeOff, Trash2 } from 'lucide-react';
import { db } from '../services/db';
import { storage } from '../services/storage';
import { Field, Input, Select, Button, ErrorNote, Card, Empty, fmtDate, friendlyError, cx } from './ui';
import { busy } from '../components/BusyOverlay';
import { openFile } from '../services/files';

export const DOC_CATEGORIES = [
  { value: 'agreement', label: 'Signed agreement' },
  { value: 'insurance', label: 'Insurance certificate' },
  { value: 'statement', label: 'Statement or invoice' },
  { value: 'other', label: 'Other' },
];
const catLabel = (v) => DOC_CATEGORIES.find((c) => c.value === v)?.label || 'Document';
const MAX_MB = 9;

function useDocuments(businessId, clientOnly) {
  const [state, setState] = useState({ items: [], loading: true, error: '' });
  useEffect(() => {
    if (!businessId) { setState({ items: [], loading: false, error: '' }); return undefined; }
    const clauses = [where('businessId', '==', businessId)];
    if (clientOnly) clauses.push(where('visibleToClient', '==', true));
    return onSnapshot(query(collection(db, 'clientDocuments'), ...clauses), (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.uploadedAt?.toMillis?.() || 0) - (a.uploadedAt?.toMillis?.() || 0));
      setState({ items, loading: false, error: '' });
    }, (e) => setState({ items: [], loading: false, error: friendlyError(e) }));
  }, [businessId, clientOnly]);
  return state;
}

/** Admin: inside the business profile. */
export function AdminDocuments({ businessId, businessName, me, flash }) {
  const docs = useDocuments(businessId, false);
  const [f, setF] = useState({ title: '', category: 'agreement', visibleToClient: true, file: null });
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  const pick = (e) => {
    const file = e.target.files?.[0] || null;
    setError('');
    if (file && file.type !== 'application/pdf') { setError('Please choose a PDF file.'); return; }
    if (file && file.size > MAX_MB * 1024 * 1024) { setError(`PDF must be under ${MAX_MB} MB.`); return; }
    setF((prev) => ({ ...prev, file, title: prev.title || (file ? file.name.replace(/\.pdf$/i, '') : '') }));
  };

  const upload = async () => {
    if (!f.file) { setError('Choose a PDF first.'); return; }
    if (!f.title.trim()) { setError('Give it a title, like "Placement Agreement (signed)".'); return; }
    setUploading(true); setError('');
    busy.show('Uploading document...', 1, 2);
    try {
      const safe = f.file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
      const path = `contracts/doc_${businessId}_${Date.now()}_${safe}`;
      const r = storageRef(storage, path);
      await uploadBytes(r, f.file, { contentType: 'application/pdf' });
      busy.show('Saving to the client file...', 2, 2);
      await addDoc(collection(db, 'clientDocuments'), {
        businessId,
        businessName: businessName || '',
        title: f.title.trim().slice(0, 120),
        category: f.category,
        visibleToClient: !!f.visibleToClient,
        storagePath: path,
        fileName: f.file.name.slice(0, 120),
        size: f.file.size,
        uploadedBy: me?.uid || null,
        uploadedAt: serverTimestamp(),
      });
      setF({ title: '', category: f.category, visibleToClient: true, file: null });
      setInputKey((k) => k + 1);
      flash && flash(f.visibleToClient ? 'Uploaded. The client can see it now.' : 'Uploaded (admins only).');
    } catch (e) { setError(`Upload failed: ${friendlyError(e)}`); } finally { busy.hide(); setUploading(false); }
  };

  const toggle = async (d) => {
    try { await updateDoc(doc(db, 'clientDocuments', d.id), { visibleToClient: !d.visibleToClient }); } catch (e) { setError(friendlyError(e)); }
  };
  const remove = async (d) => {
    try {
      await deleteDoc(doc(db, 'clientDocuments', d.id));
      if (d.storagePath) await deleteObject(storageRef(storage, d.storagePath)).catch(() => {});
      flash && flash('Document deleted');
    } catch (e) { setError(friendlyError(e)); }
  };

  return (
    <div className="bg-slate-800 rounded-lg p-3" data-testid="admin-documents">
      <p className="text-xs uppercase text-gray-500 mb-2">Documents</p>
      {docs.error && <ErrorNote>{docs.error}</ErrorNote>}
      {!docs.loading && docs.items.length === 0 && <p className="text-sm text-gray-500 mb-2">No documents yet.</p>}
      <div className="space-y-1 mb-3">
        {docs.items.map((d) => (
          <div key={d.id} className="flex items-center gap-2 text-sm">
            <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <FileLink kind="doc" id={d.id} name={d.title} className="text-blue-300 hover:underline truncate flex-1 text-left">{d.title}</FileLink>
            <span className="text-xs text-gray-500 hidden sm:inline">{catLabel(d.category)} · {fmtDate(d.uploadedAt)}</span>
            <button type="button" onClick={() => toggle(d)} title={d.visibleToClient ? 'Client can see this. Tap to hide.' : 'Admins only. Tap to share with the client.'}
              className={cx('p-1 rounded', d.visibleToClient ? 'text-green-300' : 'text-gray-500')}>
              {d.visibleToClient ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
            <DeleteIcon onConfirm={() => remove(d)} />
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-2 border-t border-gray-700 pt-3">
        <Field label="PDF" className="sm:col-span-2">
          <input key={inputKey} type="file" accept="application/pdf" onChange={pick} className="text-sm text-gray-300" data-testid="doc-file" />
        </Field>
        <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Placement Agreement (signed)" data-testid="doc-title" /></Field>
        <Field label="Type"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOC_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <div className="flex items-center gap-2 text-sm sm:col-span-2">
          <input id="doc-visible" type="checkbox" className="cursor-pointer" checked={f.visibleToClient} onChange={(e) => setF({ ...f, visibleToClient: e.target.checked })} />
          <label htmlFor="doc-visible" className="cursor-pointer">Client can see and download it in their portal</label>
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button variant="secondary" onClick={upload} loading={uploading} className="sm:col-span-2" data-testid="doc-upload"><Upload className="w-4 h-4" /> Upload</Button>
      </div>
    </div>
  );
}

function DeleteIcon({ onConfirm }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return undefined; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return (
    <button type="button" onClick={() => (armed ? onConfirm() : setArmed(true))} title={armed ? 'Tap again to delete' : 'Delete'}
      className={cx('p-1 rounded text-xs', armed ? 'bg-red-600 text-white px-2' : 'text-gray-500 hover:text-red-300')}>
      {armed ? 'Delete?' : <Trash2 className="w-4 h-4" />}
    </button>
  );
}

/** Client portal: their business's shared documents. */
export function ClientDocuments({ businessId }) {
  const docs = useDocuments(businessId, true);
  if (!businessId) return null;
  return (
    <Card className="p-4" data-testid="client-documents">
      <h2 className="font-bold mb-3 flex items-center gap-2"><FileText className="w-5 h-5 text-blue-300" /> Documents</h2>
      {docs.error && <ErrorNote>{docs.error}</ErrorNote>}
      {!docs.loading && docs.items.length === 0 && <Empty icon={FileText} title="No documents yet" text="Your signed agreement and other paperwork will show up here." />}
      <div className="divide-y divide-gray-700/60">
        {docs.items.map((d) => (
          <FileLink key={d.id} kind="doc" id={d.id} name={d.title} className="w-full text-left flex items-center gap-3 py-3 hover:bg-slate-800/50 rounded px-1">
            <FileText className="w-5 h-5 text-gray-400 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">{d.title}</p>
              <p className="text-xs text-gray-500">{catLabel(d.category)} · added {fmtDate(d.uploadedAt)}</p>
            </div>
            <Download className="w-4 h-4 text-blue-300" />
          </FileLink>
        ))}
      </div>
    </Card>
  );
}

/** A button that downloads a contract or document through fileDownload, with a busy and error state. */
export function FileLink({ kind, id, name, className, children, testId }) {
  const [state, setState] = useState({ busy: false, error: '' });
  const go = async () => {
    setState({ busy: true, error: '' });
    try { await openFile(kind, id, name); setState({ busy: false, error: '' }); } catch (e) { setState({ busy: false, error: e.message || 'Could not open the file.' }); }
  };
  return (
    <>
      <button type="button" onClick={go} disabled={state.busy} className={cx(className, state.busy && 'opacity-60')} data-testid={testId || `file-${kind}-${id}`}>
        {children}{state.busy && <span className="text-xs text-gray-400 ml-2">Opening...</span>}
      </button>
      {state.error && <span className="text-xs text-red-300 block" role="alert">{state.error}</span>}
    </>
  );
}
