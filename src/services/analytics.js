// Page view analytics and "live viewers" presence.
// Ported from the live site bundle (Mar 2026) whose source was missing.
// Data is written only through Cloud Functions (trackAnalytics, updateLiveViewer, removeLiveViewer).
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

const trackFn = httpsCallable(functions, 'trackAnalytics');
const liveFn = httpsCallable(functions, 'updateLiveViewer');
const removeFn = httpsCallable(functions, 'removeLiveViewer');

export const getSessionId = () => {
  let id = sessionStorage.getItem('innovend_session_id');
  if (!id) {
    id = `session_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    sessionStorage.setItem('innovend_session_id', id);
  }
  return id;
};

const getReferrer = () => {
  const ref = document.referrer;
  if (!ref) return 'Direct';
  try {
    const url = new URL(ref);
    return url.hostname === window.location.hostname ? 'Internal' : url.hostname;
  } catch {
    return ref || 'Direct';
  }
};

const MODAL_NAMES = {
  serviceRequest: 'Request Services Form',
  feedback: 'Report a Website Issue',
  login: 'Login Modal',
  signup: 'Sign Up Modal',
  adminLogin: 'Admin Login',
  forgotPassword: 'Forgot Password',
  terms: 'Terms & Conditions',
  privacy: 'Privacy Policy',
  termsOfService: 'Terms of Service',
};

const VIEW_NAMES = {
  dashboard: 'Client Portal',
  admin: 'Admin Dashboard',
};

const PATH_NAMES = {
  '/': 'Home',
  '/home': 'Home',
  '/#home': 'Hero Section',
  '/#about': 'Who We Are',
  '/#services': 'Our Services',
  '/#machines': 'Our Machines',
  '/#products': 'Products',
  '/#faq': 'FAQ',
  '/admin-access-secure-portal': 'Admin Login Page',
  '/welcome': 'Client Onboarding',
  '/interested': 'Interested page (from email)',
  '/unsubscribe': 'Unsubscribe page',
};

export const describeSection = (path, viewMode, modal) => {
  if (modal) return MODAL_NAMES[modal] || modal;
  if (viewMode && viewMode !== 'home') return VIEW_NAMES[viewMode] || viewMode;
  return PATH_NAMES[path] || 'Home';
};

const isAdminPath = (path) => !!path && path.includes('/admin');

// Visitors who choose "Decline" on the cookie banner are not counted at all.
export const analyticsDeclined = () => {
  try { return localStorage.getItem('cookieConsent') === 'declined'; } catch { return false; }
};

export const trackPageView = async (path, section, isAdminUser = false) => {
  if (isAdminUser || isAdminPath(path) || analyticsDeclined()) return;
  try {
    const page = path || window.location.pathname || '/';
    await trackFn({
      page,
      section: section || describeSection(page),
      referrer: getReferrer(),
      sessionId: getSessionId(),
      userAgent: navigator.userAgent,
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
    });
  } catch (e) {
    console.error('Failed to track page view:', e);
  }
};

let heartbeat = null;
let currentSection = 'Home';
let currentPage = '/';

const pushPresence = async (isAdminUser) => {
  if (isAdminUser || isAdminPath(currentPage) || analyticsDeclined()) return;
  try {
    await liveFn({ sessionId: getSessionId(), page: currentPage, section: currentSection });
  } catch (e) {
    console.error('Failed to update live status:', e);
  }
};

export const updatePresence = (path, section, isAdminUser = false) => {
  currentPage = path;
  currentSection = section;
  if (isAdminUser || analyticsDeclined()) {
    if (heartbeat) stopPresence();
    return;
  }
  pushPresence(false);
  if (!heartbeat) heartbeat = setInterval(() => pushPresence(false), 30000);
};

export const stopPresence = async () => {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
  try {
    await removeFn({ sessionId: getSessionId() });
  } catch (e) {
    console.error('Failed to remove live viewer:', e);
  }
};
