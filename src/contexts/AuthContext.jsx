import React, { createContext, useCallback, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth } from '../services/firebase';

const AuthContext = createContext({});

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

// An admin session counts only after the emailed 2FA code was accepted for THIS sign in:
// the server stores the session's auth_time in the "a2f" custom claim (see verifyAdmin2FACode).
// The database rules check the same thing, so this flag only decides what the UI shows.
async function readAdmin2FA(firebaseUser, forceRefresh = false) {
  try {
    const t = await firebaseUser.getIdTokenResult(forceRefresh);
    const verified = Array.isArray(t.claims.a2f) ? t.claims.a2f : [];
    return verified.includes(Number(t.claims.auth_time));
  } catch {
    return false;
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [admin2FA, setAdmin2FA] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    // Listen for auth state changes
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setError(null);

      if (firebaseUser) {
        // Load the profile BEFORE exposing the user, so the app never sees a
        // signed-in user with an unknown role (that used to send admins to the
        // client dashboard on reload).
        let profile = null;
        try {
          // Firestore loads only once someone is signed in (keeps the home page light).
          const [{ doc, getDoc }, { db }] = await Promise.all([import('firebase/firestore'), import('../services/db')]);
          const userDoc = await getDoc(doc(db, 'users', firebaseUser.uid));
          if (userDoc.exists()) {
            profile = { uid: firebaseUser.uid, ...userDoc.data() };
          } else {
            console.warn('User profile not found in Firestore');
          }
        } catch (err) {
          console.error('Error fetching user profile:', err);
          setError('Failed to load user profile');
        }
        const verified = profile?.role === 'admin' ? await readAdmin2FA(firebaseUser) : false;
        setUserProfile(profile);
        setAdmin2FA(verified);
        setUser(firebaseUser);
      } else {
        setUser(null);
        setUserProfile(null);
        setAdmin2FA(false);
      }

      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const signIn = useCallback(async (email, password) => {
    setError(null);
    try {
      const result = await signInWithEmailAndPassword(auth, email, password);
      return result;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await firebaseSignOut(auth);
      setUser(null);
      setUserProfile(null);
      setAdmin2FA(false);
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  /** After the 2FA code is accepted: pull a fresh ID token that carries the new claim. */
  const refreshAdmin2FA = useCallback(async () => {
    if (!auth.currentUser) return false;
    const verified = await readAdmin2FA(auth.currentUser, true);
    setAdmin2FA(verified);
    return verified;
  }, []);

  const isAdminRole = userProfile?.role === 'admin';

  const value = {
    user,
    userProfile,
    loading,
    error,
    signIn,
    signOut,
    refreshAdmin2FA,
    // Admin role, but 2FA not done for this sign in yet: no admin rights anywhere.
    isAdminRole,
    isAdmin: isAdminRole && admin2FA,
    isAuthenticated: !!user
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
