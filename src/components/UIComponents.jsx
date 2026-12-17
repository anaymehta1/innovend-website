import React, { useState, useEffect, useRef } from 'react';
import { ChevronUp, Cookie, X } from 'lucide-react';

// Back to Top Button Component
export function BackToTopButton() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const toggleVisibility = () => {
      if (window.pageYOffset > 300) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    window.addEventListener('scroll', toggleVisibility);
    return () => window.removeEventListener('scroll', toggleVisibility);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  };

  return (
    <>
      {isVisible && (
        <button
          onClick={scrollToTop}
          className="fixed bottom-24 right-6 z-40 bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white p-4 rounded-full shadow-lg transition-all duration-300 hover:scale-110 focus:outline-none focus:ring-2 focus:ring-blue-400"
          aria-label="Back to top"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
      )}
    </>
  );
}

// Cookie Consent Banner Component
export function CookieConsent({ onLearnMore, onDecline }) {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    const consent = localStorage.getItem('cookieConsent');
    if (!consent) {
      // Show banner after 2 seconds
      const t = setTimeout(() => setShowBanner(true), 2000);
      return () => clearTimeout(t);
    }
  }, []);

  const acceptCookies = () => {
    localStorage.setItem('cookieConsent', 'accepted');
    setShowBanner(false);
  };

  const declineCookies = () => {
    localStorage.setItem('cookieConsent', 'declined');
    setShowBanner(false);
    if (onDecline) onDecline();
  };

  // While the banner shows, pad the bottom of the page by its height so the footer links
  // underneath it can still be reached and tapped.
  const bannerRef = useRef(null);
  useEffect(() => {
    const el = bannerRef.current;
    if (!showBanner || !el) return undefined;
    const pad = () => { document.body.style.paddingBottom = `${el.offsetHeight}px`; };
    pad();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(pad) : null;
    if (ro) ro.observe(el);
    return () => { if (ro) ro.disconnect(); document.body.style.paddingBottom = ''; };
  }, [showBanner]);

  if (!showBanner) return null;

  return (
    <div ref={bannerRef} className="fixed bottom-0 left-0 right-0 z-[45] animate-slide-up">
      <div className="bg-slate-900/98 backdrop-blur-md border-t border-blue-400/30 shadow-2xl">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start space-x-4 flex-1">
              <Cookie className="w-8 h-8 text-blue-400 flex-shrink-0 mt-1" />
              <div>
                <h3 className="font-bold text-lg mb-1">Your privacy</h3>
                <p className="text-gray-300 text-sm leading-relaxed">
                  We use browser storage to keep you signed in and to count visits to this site. We do not use advertising cookies. Choose Decline to turn off visit counting.{' '}
                  <button
                    onClick={() => { onLearnMore(); setShowBanner(false); }}
                    className="text-blue-400 hover:text-blue-300 underline"
                  >
                    Learn more
                  </button>
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-3 flex-shrink-0">
              <button
                onClick={declineCookies}
                className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-medium transition"
              >
                Decline
              </button>
              <button
                onClick={acceptCookies}
                className="px-6 py-2 bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white rounded-lg font-semibold transition shadow-lg"
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Loading Skeleton Component
export function LoadingSkeleton({ type = 'card' }) {
  if (type === 'card') {
    return (
      <div className="bg-slate-800/50 p-6 rounded-xl border border-blue-400/20 animate-pulse">
        <div className="h-4 bg-slate-700 rounded w-3/4 mb-4"></div>
        <div className="h-4 bg-slate-700 rounded w-1/2 mb-3"></div>
        <div className="h-4 bg-slate-700 rounded w-5/6"></div>
      </div>
    );
  }

  if (type === 'table-row') {
    return (
      <tr className="border-b border-gray-700 animate-pulse">
        <td className="p-4"><div className="h-4 bg-slate-700 rounded w-full"></div></td>
        <td className="p-4"><div className="h-4 bg-slate-700 rounded w-full"></div></td>
        <td className="p-4"><div className="h-4 bg-slate-700 rounded w-full"></div></td>
        <td className="p-4"><div className="h-4 bg-slate-700 rounded w-full"></div></td>
      </tr>
    );
  }

  if (type === 'stat') {
    return (
      <div className="bg-gradient-to-br from-blue-500/10 to-cyan-500/10 p-6 rounded-xl border border-blue-400/20 animate-pulse">
        <div className="h-6 bg-slate-700 rounded w-1/3 mb-4"></div>
        <div className="h-10 bg-slate-700 rounded w-1/2"></div>
      </div>
    );
  }

  return null;
}

// Password Strength Indicator Component
export function PasswordStrengthIndicator({ password }) {
  const getStrength = () => {
    if (!password) return { score: 0, label: '', color: '' };

    let score = 0;
    if (password.length >= 8) score++;
    if (password.length >= 12) score++;
    if (/[a-z]/.test(password)) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^a-zA-Z0-9]/.test(password)) score++;

    if (score <= 2) return { score: 1, label: 'Weak', color: 'bg-red-500' };
    if (score <= 4) return { score: 2, label: 'Fair', color: 'bg-yellow-500' };
    if (score <= 5) return { score: 3, label: 'Good', color: 'bg-blue-500' };
    return { score: 4, label: 'Strong', color: 'bg-green-500' };
  };

  const strength = getStrength();

  if (!password) return null;

  return (
    <div className="mt-2">
      <div className="flex items-center space-x-2 mb-1">
        <span className="text-sm text-gray-400">Password strength:</span>
        <span className={`text-sm font-semibold ${
          strength.label === 'Weak' ? 'text-red-400' :
          strength.label === 'Fair' ? 'text-yellow-400' :
          strength.label === 'Good' ? 'text-blue-400' :
          'text-green-400'
        }`}>
          {strength.label}
        </span>
      </div>
      <div className="flex space-x-1">
        {[1, 2, 3, 4].map((level) => (
          <div
            key={level}
            className={`h-2 flex-1 rounded-full transition-all ${
              level <= strength.score ? strength.color : 'bg-slate-700'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// Offline Indicator Component
export function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div className="fixed top-16 left-0 right-0 z-40 animate-slide-down">
      <div className="bg-red-600 text-white px-4 py-3 text-center font-medium shadow-lg">
        ⚠️ No internet connection. Some features may not work.
      </div>
    </div>
  );
}

// Empty State Component
export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="text-center py-12">
      <div className="inline-flex items-center justify-center w-20 h-20 bg-slate-800 rounded-full mb-4">
        {Icon && <Icon className="w-10 h-10 text-gray-400" />}
      </div>
      <h3 className="text-xl font-bold mb-2">{title}</h3>
      <p className="text-gray-400 mb-6 max-w-md mx-auto">{description}</p>
      {action && action}
    </div>
  );
}

// Add custom CSS animations to index.css
export const customAnimations = `
  @keyframes slide-up {
    from {
      transform: translateY(100%);
    }
    to {
      transform: translateY(0);
    }
  }

  @keyframes slide-down {
    from {
      transform: translateY(-100%);
    }
    to {
      transform: translateY(0);
    }
  }

  @keyframes bounce-in {
    0% {
      transform: scale(0.3);
      opacity: 0;
    }
    50% {
      transform: scale(1.05);
    }
    70% {
      transform: scale(0.9);
    }
    100% {
      transform: scale(1);
      opacity: 1;
    }
  }

  .animate-slide-up {
    animation: slide-up 0.3s ease-out;
  }

  .animate-slide-down {
    animation: slide-down 0.3s ease-out;
  }

  .animate-bounce-in {
    animation: bounce-in 0.5s ease-out;
  }
`;
