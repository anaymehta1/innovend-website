// Firestore. Kept out of services/firebase.js so the public home page can draw before this
// (large) library downloads; pop-ups, the chat box and the portals load it when needed.
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { app } from './firebase';

export const db = getFirestore(app);
if (import.meta.env.VITE_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 8080);
