// Documents vault: signed agreements, insurance certificates and other PDFs per client business.
// Admins upload and choose whether the client can see each file; clients download their own.
// Files live in Storage under contracts/ (PDF only); the Firestore doc carries the download link,
// and Firestore rules decide who can read that doc.
import React, { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { FileText, Upload, Download, Eye, EyeOff, Trash2, PenLine, CheckCircle2 } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { db, storage, functions } from '../services/firebase';
import { Field, Input, Select, Button, ErrorNote, Card, Empty, Modal, fmtDate, friendlyError, cx } from './ui';
import { busy } from '../components/BusyOverlay';

export const DOC_CATEGORIES = [
  { value: 'agreement', label: 'Signed agreement' },
  { value: 'insurance', label: 'Insurance certificate' },
  { value: 'statement', label: 'Statement or invoice' },
  { value: 'other', label: 'Other' },
];
const catLabel = (v) => DOC_CATEGORIES.find((c) => c.value === v)?.label || 'Document';
const MAX_MB = 15;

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
  const [f, setF] = useState({ title: '', category: 'agreement', visibleToClient: true, needsSignature: false, file: null });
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
      const url = await getDownloadURL(r);
      await addDoc(collection(db, 'clientDocuments'), {
        businessId,
        businessName: businessName || '',
        title: f.title.trim().slice(0, 120),
        category: f.category,
        visibleToClient: !!f.visibleToClient,
        signatureRequired: !!(f.visibleToClient && f.needsSignature),
        signatureStatus: f.visibleToClient && f.needsSignature ? 'awaiting' : null,
        storagePath: path,
        url,
        fileName: f.file.name.slice(0, 120),
        size: f.file.size,
        uploadedBy: me?.uid || null,
        uploadedAt: serverTimestamp(),
      });
      setF({ title: '', category: f.category, visibleToClient: true, needsSignature: false, file: null });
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
            <a href={d.url} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline truncate flex-1">{d.title}</a>
            {d.signatureRequired && <SigBadge d={d} />}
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
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.visibleToClient} onChange={(e) => setF({ ...f, visibleToClient: e.target.checked })} />
          Client can see and download it in their portal
        </label>
        {f.visibleToClient && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.needsSignature} onChange={(e) => setF({ ...f, needsSignature: e.target.checked })} data-testid="doc-needs-signature" />
            Needs their signature (they sign it in the portal, and you get the signed PDF)
          </label>
        )}
        <ErrorNote>{error}</ErrorNote>
        <Button variant="secondary" onClick={upload} loading={uploading} className="sm:col-span-2" data-testid="doc-upload"><Upload className="w-4 h-4" /> Upload</Button>
      </div>
    </div>
  );
}

function SigBadge({ d }) {
  const signed = d.signatureStatus === 'signed';
  return (
    <span className={cx('text-[11px] px-1.5 py-0.5 rounded whitespace-nowrap', signed ? 'bg-green-500/20 text-green-200' : 'bg-yellow-500/20 text-yellow-200')}
      title={signed && d.signature ? `Signed by ${d.signature.typedName}` : ''}>
      {signed ? 'Signed' : 'Awaiting signature'}
    </span>
  );
}

function SignModal({ d, onClose }) {
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const sign = async () => {
    setError('');
    if (!opened) { setError('Please open and read the document first.'); return; }
    if (name.trim().split(/\s+/).length < 2) { setError('Type your full name (first and last).'); return; }
    if (!agree) { setError('Tick the box to agree.'); return; }
    setSaving(true);
    busy.show('Signing and saving your copy...');
    try {
      const r = await httpsCallable(functions, 'signClientDocument')({ docId: d.id, typedName: name.trim(), agree: true });
      setDone(r.data);
    } catch (e) { setError(friendlyError(e)); } finally { busy.hide(); setSaving(false); }
  };
  if (done) {
    return (
      <Modal title="Signed" onClose={onClose}>
        <div className="text-center space-y-3 py-2">
          <CheckCircle2 className="w-12 h-12 text-green-400 mx-auto" />
          <p>Thanks, {name.trim().split(' ')[0]}. Your signed copy is saved under Documents and was emailed to you.</p>
          <a href={done.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-blue-300"><Download className="w-4 h-4" /> Download signed copy</a>
          <div><Button onClick={onClose}>Done</Button></div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`Sign: ${d.title}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={sign} loading={saving} data-testid="sign-submit"><PenLine className="w-4 h-4" /> Sign</Button></>}>
      <div className="space-y-4 text-sm">
        <a href={d.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)} className="flex items-center gap-2 p-3 rounded-lg bg-slate-800 text-blue-300" data-testid="sign-open">
          <FileText className="w-5 h-5" /> 1. Open and read the document {opened && <CheckCircle2 className="w-4 h-4 text-green-400 ml-auto" />}
        </a>
        <Field label="2. Type your full name to sign">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="First Last" autoComplete="name" data-testid="sign-name" />
        </Field>
        {name.trim() && <p className="text-2xl italic font-serif text-blue-200 border-b border-gray-600 pb-1">{name}</p>}
        <label className="flex gap-3 items-start">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="sign-agree" />
          <span>I have read this document, I agree to it, and I am authorized to sign for {d.businessName || 'this business'}. I understand typing my name is my electronic signature.</span>
        </label>
        <p className="text-xs text-gray-500">We record your name, the time, your IP address and browser, and attach a signature certificate to the PDF.</p>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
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
  const [signing, setSigning] = useState(null);
  if (!businessId) return null;
  const toSign = docs.items.filter((d) => d.signatureRequired && d.signatureStatus !== 'signed');
  return (
    <Card className="p-4" data-testid="client-documents">
      <h2 className="font-bold mb-3 flex items-center gap-2"><FileText className="w-5 h-5 text-blue-300" /> Documents</h2>
      {docs.error && <ErrorNote>{docs.error}</ErrorNote>}
      {!docs.loading && docs.items.length === 0 && <Empty icon={FileText} title="No documents yet" text="Your signed agreement and other paperwork will show up here." />}
      {toSign.map((d) => (
        <div key={`sign-${d.id}`} className="flex items-center gap-3 p-3 mb-2 rounded-lg bg-yellow-500/10 border border-yellow-400/40">
          <PenLine className="w-5 h-5 text-yellow-300 flex-shrink-0" />
          <p className="flex-1 text-sm"><b>{d.title}</b> needs your signature.</p>
          <Button onClick={() => setSigning(d)} data-testid="sign-start">Review and sign</Button>
        </div>
      ))}
      {signing && <SignModal d={signing} onClose={() => setSigning(null)} />}
      <div className="divide-y divide-gray-700/60">
        {docs.items.map((d) => (
          <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-3 hover:bg-slate-800/50 rounded px-1">
            <FileText className="w-5 h-5 text-gray-400 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">{d.title}</p>
              <p className="text-xs text-gray-500">{catLabel(d.category)} · added {fmtDate(d.uploadedAt)}</p>
            </div>
            <Download className="w-4 h-4 text-blue-300" />
          </a>
        ))}
      </div>
    </Card>
  );
}
