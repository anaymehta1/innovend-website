import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { BackToTopButton, CookieConsent, OfflineIndicator } from './components/UIComponents';
import SiteNav from './components/SiteNav';
import ErrorBoundary from './components/ErrorBoundary';
import PublicHome from './pages/PublicHome';
import { BusyOverlay } from './components/BusyOverlay';
import { useScrollSpy } from './hooks/useScrollSpy';
import { trackPageView, updatePresence, stopPresence, describeSection } from './services/analytics';
import { captureOutreachToken, trackOutreachVisit } from './services/outreach';

// Outreach emails: remember ?r={token} before anything else reads the URL.
captureOutreachToken();

// Portals load on demand so the public home page stays fast on phones.
const AdminPortal = React.lazy(() => import('./portal/AdminPortal'));
const ClientPortal = React.lazy(() => import('./portal/ClientPortal'));
const WelcomePage = React.lazy(() => import('./portal/WelcomePage'));
// Pop-ups, the chat box and the email landing pages also load on demand: they are not needed
// to draw the home page. They are fetched in the background right after the page appears.
const pick = (load, name) => React.lazy(() => load().then((m) => ({ default: m[name] })));
const loadAuth = () => import('./components/AuthModals');
const loadRequest = () => import('./components/ServiceRequestModal');
const loadChat = () => import('./components/ChatWidget');
const loadOutreachPages = () => import('./pages/OutreachPages');
const LoginModal = pick(loadAuth, 'LoginModal');
const SignupModal = pick(loadAuth, 'SignupModal');
const AdminLoginModal = pick(loadAuth, 'AdminLoginModal');
const ForgotPasswordModal = pick(loadAuth, 'ForgotPasswordModal');
const SuccessModal = pick(loadAuth, 'SuccessModal');
const ServiceRequestModal = pick(loadRequest, 'default');
const RequestTermsModal = pick(loadRequest, 'RequestTermsModal');
const FeedbackModal = React.lazy(() => import('./components/FeedbackModal'));
const RefundModal = React.lazy(() => import('./components/RefundModal'));
const PrivacyPolicyModal = pick(() => import('./pages/PrivacyPolicy'), 'PrivacyPolicyModal');
const TermsOfServiceModal = pick(() => import('./pages/TermsOfService'), 'TermsOfServiceModal');
const ChatWidget = React.lazy(loadChat);
const InterestPage = pick(loadOutreachPages, 'InterestPage');
const UnsubscribePage = pick(loadOutreachPages, 'UnsubscribePage');
const NotFoundPage = React.lazy(() => import('./pages/NotFound'));
if (typeof window !== 'undefined') {
  const warm = () => { [loadRequest, loadAuth, loadChat].forEach((load) => load().catch(() => { /* tried again when opened */ })); };
  window.addEventListener('load', () => (window.requestIdleCallback ? window.requestIdleCallback(warm, { timeout: 3000 }) : setTimeout(warm, 1500)), { once: true });
}
// Paths the site knows; anything else shows the "page not found" page.
const KNOWN_PATHS = new Set(['/', '/index.html', '/welcome', '/interested', '/unsubscribe', '/admin-access-secure-portal', '/refund']);

const PortalLoading = () => (
  <div className="flex min-h-screen items-center justify-center pt-16 text-slate-400" role="status">Loading...</div>
);

const SECTION_IDS = ['home', 'about', 'services', 'machines', 'products', 'faq'];
const ADMIN_ROUTE = '/admin-access-secure-portal';

const InnoVendWebsite = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userProfile, signOut, isAuthenticated, isAdmin, isAdminRole } = useAuth();

  // 'home' (public site), 'dashboard' (client portal) or 'admin' (admin portal).
  const [viewMode, setViewMode] = useState(() => {
    const saved = sessionStorage.getItem('viewMode');
    return saved === 'dashboard' || saved === 'admin' ? saved : 'home';
  });

  // One dialog at a time (plus the small terms/privacy/success dialogs that can sit on top).
  const [modal, setModal] = useState(null); // 'request' | 'login' | 'signup' | 'admin' | 'forgot' | 'feedback'
  const [showRequestTerms, setShowRequestTerms] = useState(false);
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [showTermsOfService, setShowTermsOfService] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const closeModal = useCallback(() => setModal(null), []);

  const isWelcomeRoute = location.pathname === '/welcome';
  const isInterestRoute = location.pathname === '/interested';
  const isUnsubscribeRoute = location.pathname === '/unsubscribe';
  const isOutreachRoute = isInterestRoute || isUnsubscribeRoute;
  const isNotFound = !KNOWN_PATHS.has(location.pathname.replace(/\/+$/, '') || '/');
  const inviteParam = new URLSearchParams(location.search).get('invite');
  const onPublic = !isWelcomeRoute && !isOutreachRoute && !isNotFound && viewMode === 'home';

  const activeSection = useScrollSpy(SECTION_IDS, { enabled: onPublic });

  // ---- Section navigation --------------------------------------------------------------
  const pendingSection = useRef(null);
  const scrollToId = useCallback((id, smooth = true) => {
    const el = document.getElementById(id);
    if (!el) return false;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (id === 'home') window.scrollTo({ top: 0, behavior: smooth && !reduce ? 'smooth' : 'auto' });
    else el.scrollIntoView({ behavior: smooth && !reduce ? 'smooth' : 'auto', block: 'start' });
    const hash = id === 'home' ? '' : `#${id}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    return true;
  }, []);

  const goToSection = useCallback((id) => {
    if (isWelcomeRoute || isOutreachRoute || isNotFound || viewMode !== 'home') {
      // Coming back from a portal (or the invite page): switch views first, then scroll.
      pendingSection.current = id;
      if (isWelcomeRoute || isOutreachRoute || isNotFound) navigate('/');
      setViewMode('home');
      return;
    }
    scrollToId(id);
  }, [isWelcomeRoute, isOutreachRoute, isNotFound, viewMode, navigate, scrollToId]);

  useEffect(() => {
    if (!onPublic) return;
    const id = pendingSection.current || (window.location.hash ? window.location.hash.slice(1) : null);
    pendingSection.current = null;
    if (!id || !SECTION_IDS.concat('how-it-works').includes(id)) { if (!window.location.hash) window.scrollTo(0, 0); return; }
    // Wait a frame so the home page is in the DOM.
    const r = requestAnimationFrame(() => scrollToId(id, false));
    return () => cancelAnimationFrame(r);
  }, [onPublic, scrollToId]);

  const openPortal = useCallback((mode) => {
    if (isWelcomeRoute) navigate('/');
    setViewMode(mode);
    window.scrollTo(0, 0);
  }, [isWelcomeRoute, navigate]);

  const handleSignOut = useCallback(async () => {
    try { await signOut(); } finally { setViewMode('home'); }
  }, [signOut]);

  // ---- Keep the view consistent with who is signed in ------------------------------------
  useEffect(() => {
    if (viewMode === 'home') sessionStorage.removeItem('viewMode');
    else sessionStorage.setItem('viewMode', viewMode);
  }, [viewMode]);

  useEffect(() => {
    if (viewMode === 'admin' && !isAdmin) setViewMode('home');
    else if (viewMode === 'dashboard' && (!isAuthenticated || isAdminRole)) setViewMode(isAdmin ? 'admin' : 'home');
  }, [viewMode, isAdmin, isAdminRole, isAuthenticated]);

  // An admin account signed in without the emailed code (for example a session from before
  // the 2FA claim existed) has no admin rights anywhere, so end that session and ask again.
  useEffect(() => {
    if (isAuthenticated && isAdminRole && !isAdmin && modal !== 'admin') {
      signOut().catch(() => {});
    }
  }, [isAuthenticated, isAdminRole, isAdmin, modal, signOut]);

  // /admin-access-secure-portal opens the admin sign in.
  useEffect(() => {
    if (location.pathname === ADMIN_ROUTE) {
      if (isAdmin) { navigate('/', { replace: true }); setViewMode('admin'); }
      else setModal('admin');
    }
  }, [location.pathname, isAdmin, navigate]);

  // /refund (the QR code on machine signs) opens the refund form over the home page.
  useEffect(() => {
    if (location.pathname.replace(/\/+$/, '') === '/refund') setModal('refund');
  }, [location.pathname]);
  const closeRefund = useCallback(() => {
    setModal(null);
    if (location.pathname.replace(/\/+$/, '') === '/refund') navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  // ?login=1 (used by password reset emails) opens the client log in.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('login') === '1' && !isAuthenticated) setModal('login');
  }, [location.search, isAuthenticated]);

  // ---- Analytics (admins are never tracked; "Decline" on the banner turns it off) --------
  useEffect(() => {
    const modalName = { request: 'serviceRequest', feedback: 'feedback', login: 'login', signup: 'signup', admin: 'adminLogin', forgot: 'forgotPassword' }[modal]
      || (showRequestTerms ? 'terms' : showPrivacyPolicy ? 'privacy' : showTermsOfService ? 'termsOfService' : null);
    const path = location.pathname;
    const section = isWelcomeRoute ? describeSection('/welcome') : describeSection(path, viewMode, modalName);
    trackPageView(path, section, isAdmin);
    updatePresence(path, section, isAdmin);
    trackOutreachVisit(path, section, isAdmin);
  }, [location.pathname, viewMode, isAdmin, modal, showRequestTerms, showPrivacyPolicy, showTermsOfService, isWelcomeRoute]);

  useEffect(() => {
    const leave = () => { stopPresence(); };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  // Escape closes the legal pages (the other dialogs handle Escape themselves).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (showPrivacyPolicy) setShowPrivacyPolicy(false);
      else if (showTermsOfService) setShowTermsOfService(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPrivacyPolicy, showTermsOfService]);

  const afterLogin = useCallback((mode) => {
    setModal(null);
    if (location.pathname === ADMIN_ROUTE || new URLSearchParams(location.search).get('login')) navigate('/', { replace: true });
    setViewMode(mode);
    window.scrollTo(0, 0);
  }, [location.pathname, location.search, navigate]);

  const closeAdminLogin = useCallback(() => {
    setModal(null);
    if (location.pathname === ADMIN_ROUTE) navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  const navView = isWelcomeRoute ? 'welcome' : viewMode === 'home' ? 'public' : viewMode;
  const inPortal = !isWelcomeRoute && viewMode !== 'home';

  return (
    <div className={`min-h-screen text-white ${inPortal || isWelcomeRoute ? 'bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900' : 'bg-slate-950'}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-cyan-400 focus:px-4 focus:py-2 focus:font-semibold focus:text-slate-950">
        Skip to content
      </a>
      <SiteNav
        view={navView}
        activeSection={activeSection}
        onSection={goToSection}
        onRequest={() => setModal('request')}
        onLogin={() => setModal('login')}
        onPortal={openPortal}
        onSignOut={handleSignOut}
        isAuthenticated={isAuthenticated}
        isAdmin={isAdmin}
      />

      <main id="main">
        {isWelcomeRoute && (
          <React.Suspense fallback={<PortalLoading />}>
            <WelcomePage
              inviteParam={inviteParam}
              onShowTerms={() => setShowTermsOfService(true)}
              onShowPrivacy={() => setShowPrivacyPolicy(true)}
              onDone={(mode) => { navigate('/'); setViewMode(mode === 'dashboard' ? 'dashboard' : 'home'); window.scrollTo(0, 0); }}
            />
          </React.Suspense>
        )}

        {onPublic && (
          <PublicHome
            onRequest={() => setModal('request')}
            onSection={goToSection}
            onLogin={() => (isAuthenticated ? openPortal(isAdmin ? 'admin' : 'dashboard') : setModal('login'))}
            onShowPrivacy={() => setShowPrivacyPolicy(true)}
            onShowTerms={() => setShowTermsOfService(true)}
            onFeedback={() => setModal('feedback')}
            onRefund={() => setModal('refund')}
          />
        )}

        {isOutreachRoute && viewMode === 'home' && (
          <React.Suspense fallback={<PortalLoading />}>{isInterestRoute
            ? <InterestPage onRequest={() => setModal('request')} onHome={() => goToSection('machines')} />
            : <UnsubscribePage onHome={() => goToSection('home')} />}</React.Suspense>)}
        {isNotFound && viewMode === 'home' && (
          <React.Suspense fallback={<PortalLoading />}><NotFoundPage onHome={() => goToSection('home')} onRequest={() => setModal('request')} /></React.Suspense>
        )}

        {!isWelcomeRoute && viewMode === 'dashboard' && userProfile && !isAdminRole && (
          <React.Suspense fallback={<PortalLoading />}><ClientPortal onExit={() => setViewMode('home')} /></React.Suspense>
        )}

        {!isWelcomeRoute && viewMode === 'admin' && isAdmin && (
          <React.Suspense fallback={<PortalLoading />}><AdminPortal onExit={() => setViewMode('home')} /></React.Suspense>
        )}
      </main>

      <ErrorBoundary>
      <React.Suspense fallback={null}>
      {modal === 'request' && (
        <ServiceRequestModal
          onClose={closeModal}
          onShowTerms={() => setShowRequestTerms(true)}
          onSubmitted={(msg) => { setModal(null); setSuccessMessage(msg); }}
        />
      )}
      {modal === 'login' && (
        <LoginModal onClose={closeModal} onForgot={() => setModal('forgot')} onSignup={() => setModal('signup')} onDone={afterLogin} />
      )}
      {modal === 'signup' && <SignupModal onClose={closeModal} onLogin={() => setModal('login')} onDone={afterLogin} />}
      {modal === 'admin' && <AdminLoginModal onClose={closeAdminLogin} onDone={afterLogin} />}
      {modal === 'forgot' && <ForgotPasswordModal onClose={closeModal} onBackToLogin={() => setModal('login')} />}
      {modal === 'feedback' && <FeedbackModal onClose={closeModal} />}
      {modal === 'refund' && <RefundModal onClose={closeRefund} />}

      {showRequestTerms && <RequestTermsModal onClose={() => setShowRequestTerms(false)} />}
      {successMessage && <SuccessModal message={successMessage} onClose={() => setSuccessMessage('')} />}
      {showPrivacyPolicy && <PrivacyPolicyModal onClose={() => setShowPrivacyPolicy(false)} />}
      {showTermsOfService && <TermsOfServiceModal onClose={() => setShowTermsOfService(false)} />}
      </React.Suspense>
      </ErrorBoundary>

      {!isWelcomeRoute && !inPortal && !isUnsubscribeRoute && !isNotFound && (
        <ErrorBoundary silent><React.Suspense fallback={null}><ChatWidget
          section={isInterestRoute ? describeSection('/interested') : describeSection(activeSection === 'home' ? '/' : `/#${activeSection}`)}
          onRequest={() => setModal('request')}
        /></React.Suspense></ErrorBoundary>
      )}
      <BusyOverlay />
      <BackToTopButton />
      {!isWelcomeRoute && <CookieConsent onLearnMore={() => setShowPrivacyPolicy(true)} onDecline={() => stopPresence()} />}
      <OfflineIndicator />
    </div>
  );
};

export default InnoVendWebsite;
