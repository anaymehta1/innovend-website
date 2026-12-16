// Cloud Storage, used only inside the portals. Kept out of services/firebase.js so the
// public home page does not download it.
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { app } from './firebase';

export const storage = getStorage(app);
if (import.meta.env.VITE_USE_EMULATORS === 'true') connectStorageEmulator(storage, '127.0.0.1', 9199);
