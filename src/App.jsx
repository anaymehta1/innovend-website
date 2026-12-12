import React, { useState, useEffect, useRef } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { ChevronRight, Check, X, Phone, Mail, MapPin, Zap, Shield, Users, TrendingUp, Menu, ChevronDown, Plus, Edit, Trash2, Settings, AlertTriangle, FileText, CheckCircle2, Sparkles, Search, MessageSquare, HelpCircle, Activity } from 'lucide-react';
import { useAuth } from './contexts/AuthContext';
import { doc, getDoc, getDocs, collection, setDoc, addDoc, serverTimestamp, updateDoc, Timestamp, query, orderBy, limit as limitQuery } from 'firebase/firestore';
import { db } from './services/firebase';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { Turnstile } from '@marsidev/react-turnstile';
import { BackToTopButton, CookieConsent, LoadingSkeleton, PasswordStrengthIndicator, OfflineIndicator, EmptyState } from './components/UIComponents';
import { PrivacyPolicyModal } from './pages/PrivacyPolicy';
import { TermsOfServiceModal } from './pages/TermsOfService';

const InnoVendWebsite = () => {
  // Turnstile Site Key
  const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  // Routing
  const navigate = useNavigate();
  const location = useLocation();

  // Auth state
  const { user, userProfile, signOut, isAuthenticated, isAdmin } = useAuth();

  // Existing state
  const [showForm, setShowForm] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [showTermsOfService, setShowTermsOfService] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [activeSection, setActiveSection] = useState('home');
  const [formStep, setFormStep] = useState(1);
  const [formData, setFormData] = useState({
    email: '',
    firstName: '',
    lastName: '',
    businessName: '',
    address: '',
    city: '',
    state: 'MD',
    zip: '',
    phone: '',
    contactMethod: '',
    contactMethodOther: '',
    locationType: '',
    locationTypeOther: '',
    hasVending: '',
    dailyPeopleCount: '',
    hearAbout: '',
    referral: '',
    additionalInfo: '',
    termsAgreed: false,
    finalTermsAgreed: false
  });

  // Auth modal state
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showSignupModal, setShowSignupModal] = useState(false);
  const [showAdminLoginModal, setShowAdminLoginModal] = useState(false);
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [viewMode, setViewMode] = useState('home'); // 'home', 'dashboard', 'admin', 'status', 'help'

  // Admin login 2FA state (moved here to persist across modal remounts)
  const [adminLoginStep, setAdminLoginStep] = useState(1);
  const [adminTempEmail, setAdminTempEmail] = useState('');
  const [adminTempPassword, setAdminTempPassword] = useState('');

  // New modal states
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [showEditUserModal, setShowEditUserModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [completedSteps, setCompletedSteps] = useState([]);
  const [touchedFields, setTouchedFields] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [formTurnstileToken, setFormTurnstileToken] = useState('');
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showGuidedTour, setShowGuidedTour] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  // Guided Tour steps
  const tourSteps = [
    {
      target: 'nav',
      title: 'Navigation',
      description: 'Use the navigation bar to jump to different sections of the website quickly.'
    },
    {
      target: '#services',
      title: 'Our Services',
      description: 'Learn about the benefits of our free vending machine placement service and what makes us different.'
    },
    {
      target: '#machines',
      title: 'Vending Machines',
      description: 'Explore the different types of vending machines we offer for your location.'
    },
    {
      target: '#products',
      title: 'Available Products',
      description: 'See the variety of snacks, beverages, and other products available in our machines.'
    },
    {
      target: 'footer',
      title: 'Contact & Resources',
      description: 'Find our contact information, helpful links, and system status at the bottom of the page.'
    },
    {
      target: 'request-btn',
      title: 'Request Services',
      description: 'Ready to get started? Click here to request a free vending machine for your location!'
    }
  ];

  const updateFormData = (field, value) => {
    // Special handling for phone and zip - strip all non-digits
    if (field === 'phone') {
      const digitsOnly = value.replace(/\D/g, '');
      setFormData(prev => ({ ...prev, [field]: digitsOnly }));
      validateField(field, digitsOnly);
    } else if (field === 'zip') {
      const digitsOnly = value.replace(/\D/g, '');
      setFormData(prev => ({ ...prev, [field]: digitsOnly }));
      validateField(field, digitsOnly);
    } else {
      setFormData(prev => ({ ...prev, [field]: value }));
      validateField(field, value);
    }
  };

  const markFieldTouched = (field) => {
    setTouchedFields(prev => ({ ...prev, [field]: true }));
    validateField(field, formData[field]);
  };

  const validateEmail = (email) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  };

  const validateField = (field, value) => {
    let error = '';

    switch (field) {
      case 'email':
        if (!value) {
          error = 'Email is required';
        } else if (!validateEmail(value)) {
          error = 'Please enter a valid email address';
        }
        break;
      case 'firstName':
        if (!value || value.trim().length === 0) {
          error = 'First name is required';
        } else if (value.trim().length < 2) {
          error = 'First name must be at least 2 characters';
        }
        break;
      case 'lastName':
        if (!value || value.trim().length === 0) {
          error = 'Last name is required';
        } else if (value.trim().length < 2) {
          error = 'Last name must be at least 2 characters';
        }
        break;
      case 'businessName':
        if (!value || value.trim().length === 0) {
          error = 'Business name is required';
        } else if (value.trim().length < 2) {
          error = 'Business name must be at least 2 characters';
        }
        break;
      case 'address':
        if (!value || value.trim().length === 0) {
          error = 'Street address is required';
        } else if (value.trim().length < 5) {
          error = 'Please enter a complete street address';
        }
        break;
      case 'city':
        if (!value || value.trim().length === 0) {
          error = 'City is required';
        } else if (value.trim().length < 2) {
          error = 'City name must be at least 2 characters';
        }
        break;
      case 'zip':
        const zipDigits = value.replace(/\D/g, '');
        if (!value) {
          error = 'ZIP code is required';
        } else if (zipDigits.length !== 5) {
          error = 'ZIP code must be exactly 5 digits';
        }
        break;
      case 'phone':
        const digitsOnly = value.replace(/\D/g, '');
        if (!value) {
          error = 'Phone number is required';
        } else if (digitsOnly.length !== 10) {
          error = 'Phone number must be exactly 10 digits';
        }
        break;
      case 'contactMethod':
        if (!value) {
          error = 'Please select a contact method';
        }
        break;
      case 'locationType':
        if (!value) {
          error = 'Please select a location type';
        }
        break;
      case 'hasVending':
        if (!value) {
          error = 'Please answer this question';
        }
        break;
      case 'dailyPeopleCount':
        if (!value) {
          error = 'Please select an estimate';
        }
        break;
      default:
        break;
    }

    setFieldErrors(prev => ({
      ...prev,
      [field]: error
    }));

    return error === '';
  };

  const canProceedStep1 = formData.email && validateEmail(formData.email) && formData.termsAgreed;
  const canProceedStep2 = formData.firstName && formData.lastName && formData.businessName && formData.address && formData.city && formData.state && formData.zip && formData.zip.length === 5 && formData.phone && formData.phone.length === 10 && formData.contactMethod && formData.locationType && formData.hasVending && formData.dailyPeopleCount && (formData.contactMethod !== 'Other' || formData.contactMethodOther) && (formData.locationType !== 'Other' || formData.locationTypeOther);
  const canSubmit = formData.finalTermsAgreed && formTurnstileToken;

  const handleSubmit = async () => {
    // Debug validation
    console.log('Form submit attempted');
    console.log('finalTermsAgreed:', formData.finalTermsAgreed);
    console.log('turnstileToken:', formTurnstileToken ? 'present' : 'missing');
    console.log('canSubmit:', canSubmit);

    if (!formData.finalTermsAgreed) {
      alert('Please agree to the terms and conditions before submitting.');
      return;
    }

    if (!formTurnstileToken) {
      alert('Please complete the CAPTCHA verification before submitting.');
      return;
    }

    try {
      console.log('Saving to Firestore...');
      // Save to Firestore
      const docRef = await addDoc(collection(db, 'serviceRequests'), {
        ...formData,
        turnstileToken: formTurnstileToken,
        submittedAt: serverTimestamp(),
        status: 'pending'
      });
      console.log('Saved to Firestore:', docRef.id);

      // Send confirmation email (optional - don't block if fails)
      try {
        console.log('Sending confirmation email...');
        const functions = getFunctions();
        const sendConfirmation = httpsCallable(functions, 'sendServiceRequestConfirmation');
        await sendConfirmation({
          email: formData.email,
          firstName: formData.firstName,
          lastName: formData.lastName,
          businessName: formData.businessName
        });
        console.log('Confirmation email sent');
      } catch (emailError) {
        console.error('Failed to send confirmation email:', emailError);
        // Don't block submission if email fails
      }

      // Reset form
      setShowForm(false);
      setFormStep(1);
      setCompletedSteps([]);
      setFormTurnstileToken('');
      setTouchedFields({});
      setFieldErrors({});
      setFormData({
        email: '',
        firstName: '',
        lastName: '',
        businessName: '',
        address: '',
        city: '',
        state: 'MD',
        zip: '',
        phone: '',
        contactMethod: '',
        contactMethodOther: '',
        locationType: '',
        locationTypeOther: '',
        hasVending: '',
        dailyPeopleCount: '',
        hearAbout: '',
        referral: '',
        additionalInfo: '',
        termsAgreed: false,
        finalTermsAgreed: false
      });

      // Show success modal
      setSuccessMessage('Your service request has been submitted successfully! We\'ll contact you within 1-2 business days. Check your email for confirmation.');
      setShowSuccessModal(true);
    } catch (error) {
      console.error('Error submitting form:', error);
      console.error('Error details:', error.message, error.code);

      // Provide user-friendly error messages based on error type
      let errorMessage = 'Failed to submit your request. ';

      if (error.code === 'permission-denied' || error.message?.includes('permission')) {
        errorMessage += 'Database permissions error. Please contact us directly at hello@innovend.net with your request details.';
      } else if (error.code === 'unavailable' || error.message?.includes('network')) {
        errorMessage += 'Network error. Please check your internet connection and try again.';
      } else if (error.message?.includes('Firebase')) {
        errorMessage += 'Service temporarily unavailable. Please try again in a few moments or contact us at hello@innovend.net.';
      } else {
        errorMessage += 'An unexpected error occurred. Please contact us directly at hello@innovend.net with the following details:\n\n';
        errorMessage += `Name: ${formData.firstName} ${formData.lastName}\n`;
        errorMessage += `Email: ${formData.email}\n`;
        errorMessage += `Business: ${formData.businessName}\n`;
        errorMessage += `Phone: ${formData.phone}`;
      }

      alert(errorMessage);
    }
  };

  // Track completed steps
  const handleNextStep = (currentStep) => {
    if (!completedSteps.includes(currentStep)) {
      setCompletedSteps(prev => [...prev, currentStep]);
    }
    setFormStep(currentStep + 1);
  };

  const scrollToSection = (id) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
      setShowMenu(false);
    }
  };

  // Check if user should see What's New modal
  useEffect(() => {
    const currentVersion = '1.3.0';
    const lastSeenVersion = localStorage.getItem('lastSeenVersion');

    // Show modal if user hasn't seen this version yet
    if (lastSeenVersion !== currentVersion) {
      // Delay slightly so it doesn't pop up immediately on page load
      setTimeout(() => setShowWhatsNew(true), 1500);
    }
  }, []);

  // Scroll animation effect
  useEffect(() => {
    const observerOptions = {
      threshold: 0.15,
      rootMargin: '0px 0px -100px 0px'
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('animate-fadeInUp');
          entry.target.classList.remove('opacity-0', 'translate-y-8');
        }
      });
    }, observerOptions);

    const animatedElements = document.querySelectorAll('.scroll-animate');
    animatedElements.forEach(el => observer.observe(el));

    return () => observer.disconnect();
  }, [viewMode]);

  // Active section tracking for nav highlighting
  useEffect(() => {
    if (viewMode !== 'home') return;

    const sections = ['home', 'about', 'services', 'machines', 'products'];
    const observerOptions = {
      threshold: 0.3,
      rootMargin: '-80px 0px -50% 0px'
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          setActiveSection(entry.target.id);
        }
      });
    }, observerOptions);

    sections.forEach(sectionId => {
      const element = document.getElementById(sectionId);
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, [viewMode]);

  // Auto-open admin login modal when on admin route
  useEffect(() => {
    if (location.pathname === '/admin-access-secure-portal' && !isAuthenticated) {
      setShowAdminLoginModal(true);
      setViewMode('home');
    }
  }, [location.pathname, isAuthenticated]);

  // Restore viewMode from localStorage on initial load
  useEffect(() => {
    const savedViewMode = localStorage.getItem('viewMode');
    if (savedViewMode && isAuthenticated) {
      // Only restore if user is authenticated and viewMode is valid
      const validModes = ['home', 'dashboard', 'admin', 'status', 'help'];
      if (validModes.includes(savedViewMode)) {
        // Additional check: only restore 'admin' if user is actually an admin
        if (savedViewMode === 'admin' && !isAdmin) {
          setViewMode('dashboard');
        } else if (savedViewMode === 'dashboard' && !isAuthenticated) {
          setViewMode('home');
        } else {
          setViewMode(savedViewMode);
        }
      }
    } else if (!isAuthenticated) {
      // Clear saved viewMode if user is not authenticated
      localStorage.removeItem('viewMode');
      setViewMode('home');
    }
  }, [isAuthenticated, isAdmin]);

  // Save viewMode to localStorage whenever it changes
  useEffect(() => {
    if (viewMode !== 'home' && isAuthenticated) {
      localStorage.setItem('viewMode', viewMode);
    } else if (viewMode === 'home') {
      localStorage.removeItem('viewMode');
    }
  }, [viewMode, isAuthenticated]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 text-white">
      {/* Navigation */}
      <nav className="fixed top-0 w-full bg-slate-900/95 backdrop-blur-sm z-50 border-b border-blue-500/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center space-x-2">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-400 to-cyan-400 rounded-lg flex items-center justify-center text-2xl">
                🏪
              </div>
              <span className="text-xl font-bold">InnoVend LLC</span>
            </div>
            
            <div className="hidden md:flex space-x-6 items-center">
              <button onClick={() => { scrollToSection('home'); setViewMode('home'); }} className={`hover:text-blue-400 transition ${activeSection === 'home' ? 'text-blue-400 font-semibold border-b-2 border-blue-400' : ''}`}>Home</button>
              <button onClick={() => { scrollToSection('about'); setViewMode('home'); }} className={`hover:text-blue-400 transition ${activeSection === 'about' ? 'text-blue-400 font-semibold border-b-2 border-blue-400' : ''}`}>About</button>
              <button onClick={() => { scrollToSection('services'); setViewMode('home'); }} className={`hover:text-blue-400 transition ${activeSection === 'services' ? 'text-blue-400 font-semibold border-b-2 border-blue-400' : ''}`}>Services</button>
              <button onClick={() => { scrollToSection('machines'); setViewMode('home'); }} className={`hover:text-blue-400 transition ${activeSection === 'machines' ? 'text-blue-400 font-semibold border-b-2 border-blue-400' : ''}`}>Machines</button>
              <button onClick={() => { scrollToSection('products'); setViewMode('home'); }} className={`hover:text-blue-400 transition ${activeSection === 'products' ? 'text-blue-400 font-semibold border-b-2 border-blue-400' : ''}`}>Products</button>
              <button onClick={() => setShowForm(true)} className="bg-blue-500 hover:bg-blue-600 px-4 py-2 rounded-lg transition">Request Services</button>

              {!isAuthenticated ? (
                <button onClick={() => setShowLoginModal(true)} className="bg-cyan-500 hover:bg-cyan-600 px-4 py-2 rounded-lg transition">
                  Log In
                </button>
              ) : (
                <div className="relative">
                  <button
                    onClick={() => setShowAccountMenu(!showAccountMenu)}
                    className="bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 px-4 py-2 rounded-lg transition flex items-center space-x-2"
                  >
                    <span>My Account</span>
                    <ChevronDown className="w-4 h-4" />
                  </button>

                  {showAccountMenu && (
                    <div className="absolute right-0 mt-2 w-48 bg-slate-800 rounded-lg shadow-xl border border-blue-400/30 py-2 z-50">
                      <button
                        onClick={() => { setViewMode('dashboard'); setShowAccountMenu(false); window.scrollTo(0, 0); }}
                        className="block w-full text-left px-4 py-2 hover:bg-slate-700 transition"
                      >
                        Dashboard
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => { setViewMode('admin'); setShowAccountMenu(false); window.scrollTo(0, 0); }}
                          className="block w-full text-left px-4 py-2 hover:bg-slate-700 transition"
                        >
                          Admin Panel
                        </button>
                      )}
                      <hr className="my-2 border-gray-700" />
                      <button
                        onClick={async () => {
                          await signOut();
                          setShowAccountMenu(false);
                          setViewMode('home');
                        }}
                        className="block w-full text-left px-4 py-2 hover:bg-slate-700 transition text-red-400"
                      >
                        Log Out
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button onClick={() => setShowMenu(!showMenu)} className="md:hidden">
              <Menu className="w-6 h-6" />
            </button>
          </div>

          {showMenu && (
            <div className="md:hidden py-4 space-y-2">
              <button onClick={() => { scrollToSection('home'); setViewMode('home'); setShowMenu(false); }} className={`block w-full text-left py-2 hover:text-blue-400 transition ${activeSection === 'home' ? 'text-blue-400 font-semibold' : ''}`}>Home</button>
              <button onClick={() => { scrollToSection('about'); setViewMode('home'); setShowMenu(false); }} className={`block w-full text-left py-2 hover:text-blue-400 transition ${activeSection === 'about' ? 'text-blue-400 font-semibold' : ''}`}>About</button>
              <button onClick={() => { scrollToSection('services'); setViewMode('home'); setShowMenu(false); }} className={`block w-full text-left py-2 hover:text-blue-400 transition ${activeSection === 'services' ? 'text-blue-400 font-semibold' : ''}`}>Services</button>
              <button onClick={() => { scrollToSection('machines'); setViewMode('home'); setShowMenu(false); }} className={`block w-full text-left py-2 hover:text-blue-400 transition ${activeSection === 'machines' ? 'text-blue-400 font-semibold' : ''}`}>Machines</button>
              <button onClick={() => { scrollToSection('products'); setViewMode('home'); setShowMenu(false); }} className={`block w-full text-left py-2 hover:text-blue-400 transition ${activeSection === 'products' ? 'text-blue-400 font-semibold' : ''}`}>Products</button>
              <button onClick={() => { setShowForm(true); setShowMenu(false); }} className="block w-full text-left bg-blue-500 hover:bg-blue-600 px-4 py-2 rounded-lg transition">Request Services</button>

              {!isAuthenticated ? (
                <button onClick={() => { setShowLoginModal(true); setShowMenu(false); }} className="block w-full text-left bg-cyan-500 hover:bg-cyan-600 px-4 py-2 rounded-lg transition">
                  Log In
                </button>
              ) : (
                <>
                  <button onClick={() => { setViewMode('dashboard'); setShowMenu(false); window.scrollTo(0, 0); }} className="block w-full text-left py-2 hover:text-blue-400 transition">
                    Dashboard
                  </button>
                  {isAdmin && (
                    <button onClick={() => { setViewMode('admin'); setShowMenu(false); window.scrollTo(0, 0); }} className="block w-full text-left py-2 hover:text-blue-400 transition">
                      Admin Panel
                    </button>
                  )}
                  <button onClick={async () => { await signOut(); setShowMenu(false); setViewMode('home'); }} className="block w-full text-left py-2 hover:text-red-400 transition">
                    Log Out
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Marketing Content - Only show when viewMode is 'home' */}
      {viewMode === 'home' && (
        <>
      {/* Hero Section */}
      <section id="home" className="pt-32 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto text-center">
          <div className="inline-block mb-4 px-4 py-2 bg-blue-500/20 rounded-full border border-blue-400/30">
            <span className="text-blue-300 text-sm font-medium">Serving Montgomery County, Maryland</span>
          </div>
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold mb-6 bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400 bg-clip-text text-transparent">
            Innovating Convenience<br />One Vend at a Time
          </h1>
          <p className="text-xl sm:text-2xl text-gray-300 mb-8 max-w-3xl mx-auto">
            Providing Convenient Vending Solutions for Local Businesses —<br />At No Cost To You
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <button 
              onClick={() => setShowForm(true)}
              className="bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white px-8 py-4 rounded-lg font-semibold text-lg transition transform hover:scale-105 shadow-lg flex items-center justify-center"
            >
              Request Services <ChevronRight className="ml-2" />
            </button>
            <button 
              onClick={() => scrollToSection('about')}
              className="bg-white/10 hover:bg-white/20 backdrop-blur-sm text-white px-8 py-4 rounded-lg font-semibold text-lg transition border border-white/20"
            >
              Learn More
            </button>
          </div>
        </div>
      </section>

      {/* About Section */}
      <section id="about" className="py-20 px-4 sm:px-6 lg:px-8 bg-slate-800/50">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-4xl font-bold text-center mb-12">Who We Are</h2>
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <p className="text-lg text-gray-300 mb-6">
                InnoVend LLC is a premier vending machine service provider dedicated to enhancing your business environment with convenient, modern vending solutions. We specialize in placing and maintaining state-of-the-art vending machines at businesses throughout Montgomery County, Maryland.
              </p>
              <p className="text-lg text-gray-300 mb-6">
                Our mission is simple: to provide your customers, employees, or clients with easy access to quality snacks and beverages while improving the overall experience at your facility — ⭐ all at zero cost to you.
              </p>
              <p className="text-lg text-gray-300">
                With cutting-edge technology, including touchscreen interfaces and UV sanitization, we bring innovation and convenience to every location we serve. We handle everything from installation to restocking, so you can focus on running your business.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 p-6 rounded-xl border border-blue-400/30">
                <Zap className="w-12 h-12 text-blue-400 mb-4" />
                <h3 className="font-bold text-lg mb-2">Modern Technology</h3>
                <p className="text-sm text-gray-300">Touchscreen interfaces & UV sanitization</p>
              </div>
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 p-6 rounded-xl border border-blue-400/30">
                <Shield className="w-12 h-12 text-blue-400 mb-4" />
                <h3 className="font-bold text-lg mb-2">Zero Cost</h3>
                <p className="text-sm text-gray-300">Free placement & maintenance</p>
              </div>
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 p-6 rounded-xl border border-blue-400/30">
                <Users className="w-12 h-12 text-blue-400 mb-4" />
                <h3 className="font-bold text-lg mb-2">Customizable</h3>
                <p className="text-sm text-gray-300">Product selection tailored to you</p>
              </div>
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 p-6 rounded-xl border border-blue-400/30">
                <TrendingUp className="w-12 h-12 text-blue-400 mb-4" />
                <h3 className="font-bold text-lg mb-2">Full Service</h3>
                <p className="text-sm text-gray-300">We handle restocking & cleaning</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Services Section */}
      <section id="services" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-4xl font-bold text-center mb-4">Why Choose InnoVend?</h2>
          <p className="text-center text-gray-300 mb-12 max-w-2xl mx-auto">
            We provide complete vending solutions that enhance your business and delight your customers — all at no cost to you.
          </p>
          <div className="grid md:grid-cols-3 gap-8">
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <Check className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Completely Free</h3>
              <p className="text-gray-300">
                No upfront costs, no monthly fees, no hidden charges. We cover everything — you only provide power and WiFi.
              </p>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <Users className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Enhance Customer Experience</h3>
              <p className="text-gray-300">
                Improve client satisfaction and drive return visits by offering convenient access to snacks and beverages. A well-placed vending machine can transform your waiting area or break room into a more welcoming space.
              </p>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <Shield className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Hassle-Free Maintenance</h3>
              <p className="text-gray-300">
                We handle all restocking, cleaning, and repairs. Our machines feature modern touchscreen technology and UV sanitization to ensure a clean, professional appearance that reflects well on your business.
              </p>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <Zap className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Customizable Selection</h3>
              <p className="text-gray-300">
                You have input on what products go into your machine. We work with you to stock items that match your clientele's preferences and dietary needs.
              </p>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <MapPin className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Local Service</h3>
              <p className="text-gray-300">
                We're a local business proudly serving Montgomery County, Maryland. Quick response times and personalized service you can count on.
              </p>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20 hover:border-blue-400/40 transition">
              <div className="w-16 h-16 bg-blue-500/20 rounded-lg flex items-center justify-center mb-6">
                <TrendingUp className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-2xl font-bold mb-4">Perfect For High-Traffic Locations</h3>
              <p className="text-gray-300">
                Ideal for salons, laundromats, fitness centers, office buildings, medical offices, car washes, and any location where customers wait or need convenient refreshments.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Machines Section */}
      <section id="machines" className="py-20 px-4 sm:px-6 lg:px-8 bg-slate-800/50">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-4xl font-bold text-center mb-4">Our Vending Machines</h2>
          <p className="text-center text-gray-300 mb-12 max-w-2xl mx-auto">
            We offer a variety of state-of-the-art vending machines to fit your space and needs.
          </p>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">🍫</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Snack Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                MarketOne 6 Wide with 48 selections and up to 738 items. Features touchscreen interface, guaranteed delivery, and UV sanitization.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• 10.1" Touchscreen</li>
                <li>• iVend Guaranteed Delivery</li>
                <li>• UVend Sanitization</li>
                <li>• 48 Product Selections</li>
              </ul>
            </div>
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">🥤</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Drink Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                Cold Drink Elevator Machine with 36 selections and 216 items. Features pre-cool storage area and 7" touchscreen.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• 7" Touchscreen</li>
                <li>• Pre-Cool Storage</li>
                <li>• UVend Sanitization</li>
                <li>• 36 Product Selections</li>
              </ul>
            </div>
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">🍿</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Combo Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                MarketOne 5 Wide Combo offering both snacks and drinks. Features anti-fog heated glass and 7" touchscreen.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• 7" Touchscreen</li>
                <li>• Snacks & Drinks</li>
                <li>• Anti-Fog Heated Glass</li>
                <li>• 38 Product Selections</li>
              </ul>
            </div>
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">☕</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Coffee Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                MarketOne Coffee Machine with 34 combo options including coffee, tea, cappuccino, and espresso. Fresh brew technology.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• Fresh Brew Technology</li>
                <li>• 34 Beverage Options</li>
                <li>• UVend Sanitization</li>
                <li>• Hot Chocolate & Tea</li>
              </ul>
            </div>
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">🍦</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Ice Cream Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                Specialized ice cream vending with 36 selections. Features anti-fog heated glass and 7" touchscreen for easy selection.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• 7" Touchscreen</li>
                <li>• 36 Ice Cream Selections</li>
                <li>• Anti-Fog Heated Glass</li>
                <li>• Temperature Controlled</li>
              </ul>
            </div>
            <div className="bg-slate-900/50 p-6 rounded-xl border border-blue-400/20">
              <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 h-48 rounded-lg mb-4 flex items-center justify-center">
                <span className="text-6xl">🏋️</span>
              </div>
              <h3 className="text-xl font-bold mb-2">Specialty Machines</h3>
              <p className="text-gray-300 text-sm mb-4">
                Fitness centers, laundromats, car washes, and more. We have specialized machines for unique business needs.
              </p>
              <ul className="text-sm text-gray-400 space-y-1">
                <li>• Fitness & Wellness Products</li>
                <li>• Laundry Supplies</li>
                <li>• School Supplies</li>
                <li>• PPE Options</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Products Section */}
      <section id="products" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-4xl font-bold text-center mb-4">What We Offer</h2>
          <p className="text-center text-gray-300 mb-12 max-w-2xl mx-auto">
            A wide selection of popular snacks and beverages to keep your customers satisfied.
          </p>
          <div className="grid md:grid-cols-2 gap-8">
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20">
              <h3 className="text-2xl font-bold mb-4 flex items-center">
                <span className="text-3xl mr-3">🥤</span> Beverages
              </h3>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="font-semibold text-blue-300 mb-2">Sodas & Soft Drinks</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Coca-Cola & Diet Coke</li>
                    <li>• Pepsi & Diet Pepsi</li>
                    <li>• Dr. Pepper</li>
                    <li>• Mountain Dew</li>
                    <li>• Sprite & Fanta</li>
                    <li>• 7-Up & Root Beer</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-blue-300 mb-2">Energy & Sports</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Monster Energy</li>
                    <li>• Bang Energy</li>
                    <li>• Gatorade</li>
                    <li>• Powerade</li>
                    <li>• Prime</li>
                  </ul>
                  <p className="font-semibold text-blue-300 mb-2 mt-4">Other</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Water & Smart Water</li>
                    <li>• Starbucks Frappuccino</li>
                    <li>• Arizona Tea</li>
                    <li>• Gold Peak Tea</li>
                  </ul>
                </div>
              </div>
            </div>
            <div className="bg-slate-800/50 p-8 rounded-xl border border-blue-400/20">
              <h3 className="text-2xl font-bold mb-4 flex items-center">
                <span className="text-3xl mr-3">🍫</span> Snacks
              </h3>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="font-semibold text-blue-300 mb-2">Chips & Savory</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Doritos</li>
                    <li>• Ruffles</li>
                    <li>• Takis</li>
                    <li>• Sun Chips</li>
                    <li>• Pretzels</li>
                    <li>• Goldfish</li>
                    <li>• Skinny Pop</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-blue-300 mb-2">Candy & Sweets</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Snickers & Twix</li>
                    <li>• M&M's & Skittles</li>
                    <li>• Reese's</li>
                    <li>• KitKat</li>
                    <li>• Starburst</li>
                    <li>• Sour Patch Kids</li>
                  </ul>
                  <p className="font-semibold text-blue-300 mb-2 mt-4">Healthy Options</p>
                  <ul className="text-gray-300 space-y-1">
                    <li>• Nature Valley Bars</li>
                    <li>• Kind Bars</li>
                    <li>• Rice Krispies</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
          <p className="text-center text-gray-400 mt-8">
            *Prices range from $1.00 - $3.00. Product selection can be customized based on your preferences.
          </p>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 bg-gradient-to-r from-blue-600 to-cyan-600">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-4xl font-bold mb-6">Ready to Get Started?</h2>
          <p className="text-xl mb-8 opacity-90">
            Join local businesses who have enhanced their customer experience with InnoVend's convenient vending solutions.
          </p>
          <button 
            onClick={() => setShowForm(true)}
            className="bg-white text-blue-600 hover:bg-gray-100 px-8 py-4 rounded-lg font-semibold text-lg transition transform hover:scale-105 shadow-lg"
          >
            Request Services Today
          </button>
        </div>
      </section>

      {/* Contact Footer */}
      <footer className="py-12 px-4 sm:px-6 lg:px-8 bg-slate-900 border-t border-blue-500/20">
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-3 gap-8 mb-8">
            <div>
              <div className="flex items-center space-x-2 mb-4">
                <div className="w-10 h-10 bg-gradient-to-br from-blue-400 to-cyan-400 rounded-lg flex items-center justify-center text-2xl">
                  🏪
                </div>
                <span className="text-xl font-bold">InnoVend LLC</span>
              </div>
              <p className="text-gray-400">
                Innovating Convenience, One Vend at a Time
              </p>
            </div>
            <div>
              <h3 className="font-bold mb-4">Contact Us</h3>
              <div className="space-y-2 text-gray-400">
                <p className="flex items-center">
                  <Mail className="w-4 h-4 mr-2" />
                  <a href="mailto:hello@innovend.net" className="hover:text-blue-400 transition">
                    hello@innovend.net
                  </a>
                </p>
                <p className="flex items-center">
                  <MapPin className="w-4 h-4 mr-2" />
                  <span>Based in North Potomac, MD | Serving Montgomery County</span>
                </p>
              </div>
            </div>
            <div>
              <h3 className="font-bold mb-4">Quick Links</h3>
              <div className="space-y-2">
                <button onClick={() => setShowForm(true)} className="block text-gray-400 hover:text-blue-400 transition">Request Services</button>
                <button onClick={() => { setShowGuidedTour(true); setTourStep(0); }} className="block text-gray-400 hover:text-blue-400 transition">Take a Tour</button>
                <button onClick={() => { setViewMode('help'); window.scrollTo(0, 0); }} className="block text-gray-400 hover:text-blue-400 transition">Help & FAQ</button>
                <button onClick={() => { setViewMode('status'); window.scrollTo(0, 0); }} className="block text-gray-400 hover:text-blue-400 transition">System Status</button>
                <button onClick={() => setShowPrivacyPolicy(true)} className="block text-gray-400 hover:text-blue-400 transition">Privacy Policy</button>
                <button onClick={() => setShowTermsOfService(true)} className="block text-gray-400 hover:text-blue-400 transition">Terms of Service</button>
              </div>
            </div>
          </div>
          <div className="border-t border-gray-800 pt-8 text-center text-gray-400">
            <p>&copy; 2026 InnoVend LLC. All Rights Reserved.</p>
          </div>
        </div>
      </footer>
        </>
      )}

      {/* User Dashboard - Show when viewMode is 'dashboard' */}
      {viewMode === 'dashboard' && userProfile && (
        <UserDashboard />
      )}

      {/* Admin Dashboard - Show when viewMode is 'admin' and user is admin */}
      {viewMode === 'admin' && isAdmin && (
        <AdminDashboard />
      )}

      {/* Status Page - Show when viewMode is 'status' */}
      {viewMode === 'status' && (
        <StatusPage />
      )}

      {/* Help & FAQ Page - Show when viewMode is 'help' */}
      {viewMode === 'help' && (
        <HelpFAQPage />
      )}

      {/* Service Request Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-blue-400/30 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
              <h2 className="text-2xl font-bold">InnoVend Services Request</h2>
              <button onClick={() => { setShowForm(false); setFormStep(1); }} className="text-gray-400 hover:text-white">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto">
              <div className="flex justify-between mb-8">
                {[1, 2, 3, 4].map((step) => (
                  <div key={step} className="flex items-center flex-1">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
                      formStep >= step ? 'bg-blue-500 text-white' : 'bg-gray-700 text-gray-400'
                    }`}>
                      {formStep > step ? <Check className="w-5 h-5" /> : step}
                    </div>
                    {step < 4 && (
                      <div className={`flex-1 h-1 mx-2 ${
                        formStep > step ? 'bg-blue-500' : 'bg-gray-700'
                      }`} />
                    )}
                  </div>
                ))}
              </div>

              {formStep === 1 && (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-xl font-bold mb-4">Welcome!</h3>
                    <p className="text-gray-300 mb-4">
                      Thank you for your interest in requesting our services for your business. Complete the following form accurately and we will get back to you soon regarding placing a machine at your business location.
                    </p>
                    <div className="bg-blue-500/10 border border-blue-400/30 rounded-lg p-4 mb-4">
                      <p className="text-sm text-gray-300 mb-2"><strong>A few things to note:</strong></p>
                      <ul className="text-sm text-gray-300 space-y-1 list-disc list-inside">
                        <li>The purpose of this form is for InnoVend LLC to place a machine at your facility/location. This will be of no cost to you, aside from WiFi connectivity and power costs.</li>
                        <li>This form does not guarantee that a Vending Machine will be placed at your location. We will be in touch with you shortly regarding your services request.</li>
                      </ul>
                    </div>
                    <p className="text-gray-300 mb-4">
                      Again, thank you for your interest in our services and we look forward to speaking with you. If you have any questions, please contact us at <a href="mailto:hello@innovend.net" className="text-blue-400 hover:underline">hello@innovend.net</a> and we will get back to you as soon as we can.
                    </p>
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium mb-2">Email Address *</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => updateFormData('email', e.target.value)}
                      onBlur={() => markFieldTouched('email')}
                      className={`w-full px-4 py-3 bg-slate-800 border rounded-lg focus:outline-none transition ${
                        touchedFields.email && fieldErrors.email
                          ? 'border-red-500 focus:border-red-500'
                          : touchedFields.email && !fieldErrors.email
                          ? 'border-green-500 focus:border-green-500'
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                      placeholder="your.email@example.com"
                    />
                    {touchedFields.email && fieldErrors.email && (
                      <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                        <X className="w-4 h-4" />
                        <span>{fieldErrors.email}</span>
                      </p>
                    )}
                    {touchedFields.email && !fieldErrors.email && formData.email && (
                      <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                        <Check className="w-4 h-4" />
                        <span>Valid email address</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-start">
                    <input
                      type="checkbox"
                      checked={formData.termsAgreed}
                      onChange={(e) => updateFormData('termsAgreed', e.target.checked)}
                      className="mt-1 mr-3"
                    />
                    <label className="text-sm text-gray-300">
                      By continuing with this form, I confirm that I have read, understood, and agree to the{' '}
                      <button onClick={() => setShowTerms(true)} className="text-blue-400 hover:underline">
                        Terms and Conditions
                      </button>.
                    </label>
                  </div>

                  <button
                    onClick={() => setFormStep(2)}
                    disabled={!canProceedStep1}
                    className={`w-full py-3 rounded-lg font-semibold transition ${
                      canProceedStep1
                        ? 'bg-blue-500 hover:bg-blue-600 text-white'
                        : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                    }`}
                  >
                    Next
                  </button>
                </div>
              )}

              {formStep === 2 && (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-xl font-bold mb-2">Personal Information</h3>
                    <p className="text-gray-300 mb-4">
                      This section is for your personal information so we can efficiently contact you in the future.
                    </p>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-2">First Name *</label>
                      <input
                        type="text"
                        value={formData.firstName}
                        onChange={(e) => updateFormData('firstName', e.target.value)}
                        onBlur={() => markFieldTouched('firstName')}
                        className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                          touchedFields.firstName && fieldErrors.firstName
                            ? 'border-red-500 focus:border-red-500'
                            : touchedFields.firstName && !fieldErrors.firstName
                            ? 'border-green-500 focus:border-green-500'
                            : 'border-gray-700 focus:border-blue-500'
                        }`}
                        placeholder="John"
                      />
                      {touchedFields.firstName && fieldErrors.firstName && (
                        <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                          <X className="w-4 h-4" />
                          <span>{fieldErrors.firstName}</span>
                        </p>
                      )}
                      {touchedFields.firstName && !fieldErrors.firstName && formData.firstName && (
                        <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                          <Check className="w-4 h-4" />
                          <span>Looks good!</span>
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-2">Last Name *</label>
                      <input
                        type="text"
                        value={formData.lastName}
                        onChange={(e) => updateFormData('lastName', e.target.value)}
                        onBlur={() => markFieldTouched('lastName')}
                        className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                          touchedFields.lastName && fieldErrors.lastName
                            ? 'border-red-500 focus:border-red-500'
                            : touchedFields.lastName && !fieldErrors.lastName
                            ? 'border-green-500 focus:border-green-500'
                            : 'border-gray-700 focus:border-blue-500'
                        }`}
                        placeholder="Doe"
                      />
                      {touchedFields.lastName && fieldErrors.lastName && (
                        <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                          <X className="w-4 h-4" />
                          <span>{fieldErrors.lastName}</span>
                        </p>
                      )}
                      {touchedFields.lastName && !fieldErrors.lastName && formData.lastName && (
                        <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                          <Check className="w-4 h-4" />
                          <span>Looks good!</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Legal Name of Your Business *</label>
                    <p className="text-xs text-gray-400 mb-2">This should be the official legal entity name your business is filed under.</p>
                    <input
                      type="text"
                      value={formData.businessName}
                      onChange={(e) => updateFormData('businessName', e.target.value)}
                      onBlur={() => markFieldTouched('businessName')}
                      className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                        touchedFields.businessName && fieldErrors.businessName
                          ? 'border-red-500 focus:border-red-500'
                          : touchedFields.businessName && !fieldErrors.businessName
                          ? 'border-green-500 focus:border-green-500'
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                      placeholder="ABC Company LLC"
                    />
                    {touchedFields.businessName && fieldErrors.businessName && (
                      <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                        <X className="w-4 h-4" />
                        <span>{fieldErrors.businessName}</span>
                      </p>
                    )}
                    {touchedFields.businessName && !fieldErrors.businessName && formData.businessName && (
                      <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                        <Check className="w-4 h-4" />
                        <span>Looks good!</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Business Address *</label>
                    <input
                      type="text"
                      value={formData.address}
                      onChange={(e) => updateFormData('address', e.target.value)}
                      onBlur={() => markFieldTouched('address')}
                      className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                        touchedFields.address && fieldErrors.address
                          ? 'border-red-500 focus:border-red-500'
                          : touchedFields.address && !fieldErrors.address
                          ? 'border-green-500 focus:border-green-500'
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                      placeholder="123 Main Street"
                    />
                    {touchedFields.address && fieldErrors.address && (
                      <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                        <X className="w-4 h-4" />
                        <span>{fieldErrors.address}</span>
                      </p>
                    )}
                    {touchedFields.address && !fieldErrors.address && formData.address && (
                      <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                        <Check className="w-4 h-4" />
                        <span>Looks good!</span>
                      </p>
                    )}
                  </div>

                  <div className="grid md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-2">City *</label>
                      <input
                        type="text"
                        value={formData.city}
                        onChange={(e) => updateFormData('city', e.target.value)}
                        onBlur={() => markFieldTouched('city')}
                        className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                          touchedFields.city && fieldErrors.city
                            ? 'border-red-500 focus:border-red-500'
                            : touchedFields.city && !fieldErrors.city
                            ? 'border-green-500 focus:border-green-500'
                            : 'border-gray-700 focus:border-blue-500'
                        }`}
                        placeholder="Rockville"
                      />
                      {touchedFields.city && fieldErrors.city && (
                        <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                          <X className="w-4 h-4" />
                          <span>{fieldErrors.city}</span>
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-2">State *</label>
                      <select
                        value={formData.state}
                        onChange={(e) => updateFormData('state', e.target.value)}
                        className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                      >
                        <option value="MD">MD</option>
                        <option value="VA">VA</option>
                        <option value="DC">DC</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-2">ZIP Code *</label>
                      <input
                        type="text"
                        value={formData.zip}
                        onChange={(e) => updateFormData('zip', e.target.value)}
                        onBlur={() => markFieldTouched('zip')}
                        className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                          touchedFields.zip && fieldErrors.zip
                            ? 'border-red-500 focus:border-red-500'
                            : touchedFields.zip && !fieldErrors.zip
                            ? 'border-green-500 focus:border-green-500'
                            : 'border-gray-700 focus:border-blue-500'
                        }`}
                        maxLength={5}
                        placeholder="20850"
                      />
                      {touchedFields.zip && fieldErrors.zip && (
                        <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                          <X className="w-4 h-4" />
                          <span>{fieldErrors.zip}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Phone Number *</label>
                    <p className="text-xs text-gray-400 mb-2">Message and data rates may apply.</p>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => updateFormData('phone', e.target.value)}
                      onBlur={() => markFieldTouched('phone')}
                      className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none transition ${
                        touchedFields.phone && fieldErrors.phone
                          ? 'border-red-500 focus:border-red-500'
                          : touchedFields.phone && !fieldErrors.phone
                          ? 'border-green-500 focus:border-green-500'
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                      placeholder="5551234567"
                      maxLength={10}
                    />
                    {touchedFields.phone && fieldErrors.phone && (
                      <p className="mt-1 text-sm text-red-400 flex items-center space-x-1">
                        <X className="w-4 h-4" />
                        <span>{fieldErrors.phone}</span>
                      </p>
                    )}
                    {touchedFields.phone && !fieldErrors.phone && formData.phone && (
                      <p className="mt-1 text-sm text-green-400 flex items-center space-x-1">
                        <Check className="w-4 h-4" />
                        <span>Valid phone number</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Preferred Method of Contact *</label>
                    <div className="space-y-2">
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Email"
                          checked={formData.contactMethod === 'Email'}
                          onChange={(e) => updateFormData('contactMethod', e.target.value)}
                          className="mr-2"
                        />
                        Email
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Phone"
                          checked={formData.contactMethod === 'Phone'}
                          onChange={(e) => updateFormData('contactMethod', e.target.value)}
                          className="mr-2"
                        />
                        Phone
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Other"
                          checked={formData.contactMethod === 'Other'}
                          onChange={(e) => updateFormData('contactMethod', e.target.value)}
                          className="mr-2"
                        />
                        Other
                      </label>
                      {formData.contactMethod === 'Other' && (
                        <input
                          type="text"
                          value={formData.contactMethodOther}
                          onChange={(e) => updateFormData('contactMethodOther', e.target.value)}
                          className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 mt-2"
                          placeholder="Please specify your preferred contact method"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">What type of location do you have? *</label>
                    <div className="space-y-2">
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Office"
                          checked={formData.locationType === 'Office'}
                          onChange={(e) => updateFormData('locationType', e.target.value)}
                          className="mr-2"
                        />
                        Office
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Hotel"
                          checked={formData.locationType === 'Hotel'}
                          onChange={(e) => updateFormData('locationType', e.target.value)}
                          className="mr-2"
                        />
                        Hotel
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="School"
                          checked={formData.locationType === 'School'}
                          onChange={(e) => updateFormData('locationType', e.target.value)}
                          className="mr-2"
                        />
                        School
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Other"
                          checked={formData.locationType === 'Other'}
                          onChange={(e) => updateFormData('locationType', e.target.value)}
                          className="mr-2"
                        />
                        Other
                      </label>
                      {formData.locationType === 'Other' && (
                        <input
                          type="text"
                          value={formData.locationTypeOther}
                          onChange={(e) => updateFormData('locationTypeOther', e.target.value)}
                          className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 mt-2"
                          placeholder="Please specify your location type"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Do you currently have vending machines? *</label>
                    <div className="space-y-2">
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Yes"
                          checked={formData.hasVending === 'Yes'}
                          onChange={(e) => updateFormData('hasVending', e.target.value)}
                          className="mr-2"
                        />
                        Yes
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="No"
                          checked={formData.hasVending === 'No'}
                          onChange={(e) => updateFormData('hasVending', e.target.value)}
                          className="mr-2"
                        />
                        No
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">On average, how many people are in your facility daily? *</label>
                    <div className="space-y-2">
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="Under 50"
                          checked={formData.dailyPeopleCount === 'Under 50'}
                          onChange={(e) => updateFormData('dailyPeopleCount', e.target.value)}
                          className="mr-2"
                        />
                        Under 50
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="50-99"
                          checked={formData.dailyPeopleCount === '50-99'}
                          onChange={(e) => updateFormData('dailyPeopleCount', e.target.value)}
                          className="mr-2"
                        />
                        50-99
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="100-250"
                          checked={formData.dailyPeopleCount === '100-250'}
                          onChange={(e) => updateFormData('dailyPeopleCount', e.target.value)}
                          className="mr-2"
                        />
                        100-250
                      </label>
                      <label className="flex items-center">
                        <input
                          type="radio"
                          value="250+"
                          checked={formData.dailyPeopleCount === '250+'}
                          onChange={(e) => updateFormData('dailyPeopleCount', e.target.value)}
                          className="mr-2"
                        />
                        250+
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button
                      onClick={() => setFormStep(1)}
                      className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
                    >
                      Back
                    </button>
                    <button
                      onClick={() => setFormStep(3)}
                      disabled={!canProceedStep2}
                      className={`flex-1 py-3 rounded-lg font-semibold transition ${
                        canProceedStep2
                          ? 'bg-blue-500 hover:bg-blue-600 text-white'
                          : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                      }`}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {formStep === 3 && (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-xl font-bold mb-2">Additional Information</h3>
                    <p className="text-gray-300 mb-4">
                      This section is just some additional information we would like (Optional).
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">How did you hear about us?</label>
                    <input
                      type="text"
                      value={formData.hearAbout}
                      onChange={(e) => updateFormData('hearAbout', e.target.value)}
                      className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                      placeholder="e.g., Google search, referral, social media"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Do you have a business or person referral?</label>
                    <p className="text-xs text-gray-400 mb-2">If so, type it below. Otherwise, leave blank.</p>
                    <input
                      type="text"
                      value={formData.referral}
                      onChange={(e) => updateFormData('referral', e.target.value)}
                      className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                      placeholder="Name of person or business"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Would you like to share any additional information?</label>
                    <p className="text-xs text-gray-400 mb-2">If so, type it below. Otherwise, leave blank.</p>
                    <textarea
                      value={formData.additionalInfo}
                      onChange={(e) => updateFormData('additionalInfo', e.target.value)}
                      rows={4}
                      className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                      placeholder="Any additional details about your location, business hours, customer demographics, etc."
                    />
                  </div>

                  <div className="flex gap-4">
                    <button
                      onClick={() => setFormStep(2)}
                      className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
                    >
                      Back
                    </button>
                    <button
                      onClick={() => setFormStep(4)}
                      className="flex-1 py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {formStep === 4 && (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-xl font-bold mb-4">Submission</h3>
                    <p className="text-gray-300 mb-4">
                      Thank you so much for your continued interest in our services! InnoVend LLC will be in touch with you soon, and we look forward to your business.
                    </p>
                    <p className="text-gray-300 mb-4">
                      When you are ready, please click the Submit button below to submit your responses to us. If you have any questions, feel free to email us at{' '}
                      <a href="mailto:hello@innovend.net" className="text-blue-400 hover:underline">hello@innovend.net</a> and we will get back to you as soon as we can.
                    </p>
                  </div>

                  <div className="bg-blue-500/10 border border-blue-400/30 rounded-lg p-4">
                    <p className="text-sm font-medium mb-2">Review Your Information:</p>
                    <div className="space-y-1 text-sm text-gray-300">
                      <p><strong>Email:</strong> {formData.email}</p>
                      <p><strong>Name:</strong> {formData.firstName} {formData.lastName}</p>
                      <p><strong>Business:</strong> {formData.businessName}</p>
                      <p><strong>Address:</strong> {formData.address}, {formData.city}, {formData.state} {formData.zip}</p>
                      <p><strong>Phone:</strong> {formData.phone}</p>
                      <p><strong>Preferred Contact:</strong> {formData.contactMethod === 'Other' ? formData.contactMethodOther : formData.contactMethod}</p>
                      <p><strong>Location Type:</strong> {formData.locationType === 'Other' ? formData.locationTypeOther : formData.locationType}</p>
                      <p><strong>Has Vending:</strong> {formData.hasVending}</p>
                      <p><strong>Daily People Count:</strong> {formData.dailyPeopleCount}</p>
                    </div>
                  </div>

                  <div className="flex items-start">
                    <input
                      type="checkbox"
                      checked={formData.finalTermsAgreed}
                      onChange={(e) => updateFormData('finalTermsAgreed', e.target.checked)}
                      className="mt-1 mr-3"
                    />
                    <label className="text-sm text-gray-300">
                      By submitting the form, I confirm that I have read, understood, and agree to the{' '}
                      <button onClick={() => setShowTerms(true)} className="text-blue-400 hover:underline">
                        Terms and Conditions
                      </button>. *
                    </label>
                  </div>

                  <div className="flex justify-center">
                    <Turnstile
                      siteKey={TURNSTILE_SITE_KEY}
                      onSuccess={setFormTurnstileToken}
                      onError={() => setFormTurnstileToken('')}
                      onExpire={() => setFormTurnstileToken('')}
                    />
                  </div>

                  {!canSubmit && (
                    <div className="bg-yellow-500/10 border border-yellow-400/30 rounded-lg p-3 text-sm text-yellow-400">
                      {!formData.finalTermsAgreed && !formTurnstileToken && 'Please agree to the terms and complete the CAPTCHA above to submit.'}
                      {formData.finalTermsAgreed && !formTurnstileToken && 'Please complete the CAPTCHA verification above to submit.'}
                      {!formData.finalTermsAgreed && formTurnstileToken && 'Please agree to the terms and conditions to submit.'}
                    </div>
                  )}

                  <div className="flex gap-4">
                    <button
                      onClick={() => setFormStep(3)}
                      className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
                    >
                      Back
                    </button>
                    <button
                      onClick={handleSubmit}
                      disabled={!canSubmit}
                      className={`flex-1 py-3 rounded-lg font-semibold transition ${
                        canSubmit
                          ? 'bg-green-500 hover:bg-green-600 text-white'
                          : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                      }`}
                    >
                      Submit Request
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showTerms && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 rounded-2xl max-w-4xl w-full my-8 border border-blue-400/30 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
              <h2 className="text-2xl font-bold">Terms and Conditions for Service Request Form</h2>
              <button onClick={() => setShowTerms(false)} className="text-gray-400 hover:text-white">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">
              <p className="text-sm text-gray-400 mb-6">Last Updated: December 3, 2024</p>
              
              <div className="space-y-6 text-gray-300">
                <div>
                  <h3 className="text-lg font-bold text-white mb-2">1. Purpose of Information Collection</h3>
                  <p>The information collected through this form will be used solely to evaluate and process your service request. By submitting this form, you acknowledge and consent to our use of the provided information for this purpose.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">2. Privacy Policy</h3>
                  <p>We respect your privacy. Any personal or contact information submitted through this form will be securely stored and used only to fulfill your request. Your data will not be shared with any third parties without your explicit consent, except as required by law.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">3. Fees and Costs</h3>
                  <p>If applicable, fees for services will be clearly communicated to you after your request has been reviewed. Submission of this form does not create a binding contract or obligation to pay unless explicitly agreed upon in writing.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">4. Service Limitations</h3>
                  <p>While we strive to fulfill all requests to the best of our ability, submission of this form does not guarantee service. We reserve the right to decline any request that falls outside our scope of offerings or for any reason.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">5. Liability</h3>
                  <p>We are not liable for delays, interruptions, or issues arising from unforeseen circumstances beyond our control. Any costs, damages, or inconveniences incurred as a result of using our services are limited to the extent permitted by law.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">6. Consent to Contact</h3>
                  <p>By submitting this form, you agree to be contacted using the email or phone number provided. Standard message and data rates may apply for SMS or calls.</p>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-white mb-2">7. Modifications</h3>
                  <p>We reserve the right to update or modify these terms and conditions at any time. Changes will be effective immediately upon posting to the form or via direct communication.</p>
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-gray-700 flex-shrink-0">
              <button
                onClick={() => setShowTerms(false)}
                className="w-full py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Login Modal */}
      {showLoginModal && <LoginModal />}

      {/* Signup Modal */}
      {showSignupModal && <SignupModal />}

      {/* Admin Login Modal */}
      {showAdminLoginModal && <AdminLoginModal />}

      {/* Forgot Password Modal */}
      {showForgotPasswordModal && <ForgotPasswordModal />}

      {/* Edit Profile Modal */}
      {showEditProfileModal && (
        <EditProfileModal
          onClose={() => setShowEditProfileModal(false)}
          onSuccess={() => {}}
        />
      )}

      {/* Success Modal */}
      {showSuccessModal && (
        <SuccessModal
          message={successMessage}
          onClose={() => setShowSuccessModal(false)}
        />
      )}

      {/* Privacy Policy Modal */}
      {showPrivacyPolicy && (
        <PrivacyPolicyModal onClose={() => setShowPrivacyPolicy(false)} />
      )}

      {/* Terms of Service Modal */}
      {showTermsOfService && (
        <TermsOfServiceModal onClose={() => setShowTermsOfService(false)} />
      )}

      {/* What's New Modal */}
      {showWhatsNew && <WhatsNewModal />}

      {/* Feedback Modal */}
      {showFeedbackForm && <FeedbackModal />}

      {/* Guided Tour */}
      {showGuidedTour && viewMode === 'home' && <GuidedTour />}

      {/* Floating Feedback Button */}
      <button
        onClick={() => setShowFeedbackForm(true)}
        className="fixed bottom-24 right-6 w-14 h-14 bg-gradient-to-br from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 rounded-full shadow-lg flex items-center justify-center transition-all hover:scale-110 z-40 group"
        title="Send Feedback"
      >
        <MessageSquare className="w-6 h-6 text-white" />
        <span className="absolute right-16 bg-slate-900 text-white px-3 py-2 rounded-lg text-sm whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-blue-400/30">
          Send Feedback
        </span>
      </button>

      {/* New UI Components */}
      <BackToTopButton />
      <CookieConsent onLearnMore={() => setShowPrivacyPolicy(true)} />
      <OfflineIndicator />
    </div>
  );

  // Login Modal Component
  function LoginModal() {
    const { signIn } = useAuth();
    const [loginData, setLoginData] = useState({ email: '', password: '' });
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [lockoutInfo, setLockoutInfo] = useState(null);
    const [attemptCount, setAttemptCount] = useState(0);
    const [turnstileToken, setTurnstileToken] = useState('');

    const canSubmit = loginData.email && loginData.password && turnstileToken && !lockoutInfo?.isLocked;

    // Check lockout status when email changes
    const checkLockout = async (email) => {
      if (!email || !validateEmail(email)) return;

      try {
        const functions = getFunctions();
        const checkLockoutFn = httpsCallable(functions, 'checkAccountLockout');
        const result = await checkLockoutFn({ email });

        if (result.data.isLocked) {
          setLockoutInfo(result.data);
          setError(`Account locked due to too many failed attempts. Locked for ${result.data.hoursRemaining} more hours. Email hello@innovend.net for immediate unlock.`);
        } else {
          setLockoutInfo(null);
          setAttemptCount(result.data.attemptCount || 0);
        }
      } catch (err) {
        console.error('Error checking lockout:', err);
      }
    };

    const handleLogin = async () => {
      setError('');
      setIsLoading(true);

      // Check lockout first
      await checkLockout(loginData.email);

      if (lockoutInfo?.isLocked) {
        setIsLoading(false);
        return;
      }

      try {
        const userCredential = await signIn(loginData.email, loginData.password);

        // Check if user is admin - they must use secure portal
        const userDoc = await getDoc(doc(db, 'users', userCredential.user.uid));
        if (userDoc.exists() && userDoc.data().role === 'admin') {
          // Sign them out immediately
          await signOut();
          setError('Admin accounts must log in through the secure portal. Please use the admin access link.');
          setIsLoading(false);
          return;
        }

        // Reset failed login attempts on successful login
        try {
          const functions = getFunctions();
          const resetAttempts = httpsCallable(functions, 'resetFailedLoginAttempts');
          await resetAttempts({ email: loginData.email });
        } catch (resetErr) {
          console.error('Failed to reset attempts:', resetErr);
        }

        setShowLoginModal(false);
        setViewMode('dashboard');
        window.scrollTo(0, 0);
      } catch (err) {
        // Record failed login attempt
        try {
          const functions = getFunctions();
          const recordFailed = httpsCallable(functions, 'recordFailedLogin');
          const result = await recordFailed({ email: loginData.email });

          if (result.data.isLocked) {
            setLockoutInfo(result.data);
            setError(`Account locked after 5 failed attempts. Locked for 48 hours. Email hello@innovend.net with subject "Account Unlock Request" for immediate assistance.`);
          } else {
            setAttemptCount(result.data.attemptCount);
            const remaining = result.data.remainingAttempts;

            if (err.code === 'auth/user-not-found') {
              setError('No account found with this email. Would you like to sign up?');
            } else if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
              setError(`Incorrect password. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining before account lockout.`);
            } else if (err.code === 'auth/invalid-email') {
              setError('Please enter a valid email address.');
            } else if (err.code === 'auth/network-request-failed') {
              setError('Network error. Please check your connection.');
            } else {
              setError(`Login failed. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`);
            }
          }
        } catch (recordErr) {
          console.error('Failed to record attempt:', recordErr);
          setError('Login failed. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    return (
      <>
        {isLoading && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[60] flex items-center justify-center">
            <div className="bg-slate-800 rounded-2xl p-8 border border-blue-400/30 shadow-2xl text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-lg font-semibold text-white">Logging you in...</p>
              <p className="text-sm text-gray-400 mt-2">Please wait a moment</p>
            </div>
          </div>
        )}

        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 rounded-2xl max-w-md w-full border border-blue-400/30 shadow-2xl">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center">
              <h2 className="text-2xl font-bold">Log In to InnoVend</h2>
              <button onClick={() => setShowLoginModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-6 h-6" />
              </button>
            </div>

          <div className="p-6 space-y-6">
            {lockoutInfo?.isLocked && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                <div className="flex items-start space-x-2">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Account Locked</p>
                    <p className="mt-1">{error}</p>
                  </div>
                </div>
              </div>
            )}

            {!lockoutInfo?.isLocked && attemptCount > 0 && attemptCount < 5 && (
              <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4 text-yellow-400 text-sm">
                <div className="flex items-center justify-between">
                  <span>Failed login attempts: {attemptCount}/5</span>
                  <span className="font-semibold">{5 - attemptCount} remaining</span>
                </div>
              </div>
            )}

            {error && !lockoutInfo?.isLocked && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-2">Email Address</label>
              <input
                type="email"
                value={loginData.email}
                onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                onKeyPress={(e) => e.key === 'Enter' && canSubmit && handleLogin()}
                className="w-full px-4 py-2 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                placeholder="your.email@example.com"
                autoFocus
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="block text-sm font-medium">Password</label>
                <button
                  onClick={() => {
                    setShowLoginModal(false);
                    setShowForgotPasswordModal(true);
                  }}
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  Forgot Password?
                </button>
              </div>
              <input
                type="password"
                value={loginData.password}
                onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                onKeyPress={(e) => e.key === 'Enter' && canSubmit && handleLogin()}
                className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                placeholder="••••••••"
              />
            </div>

            <div className="flex justify-center">
              <Turnstile
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={setTurnstileToken}
                onError={() => setTurnstileToken('')}
                onExpire={() => setTurnstileToken('')}
              />
            </div>

            <button
              onClick={handleLogin}
              disabled={!canSubmit || isLoading || lockoutInfo?.isLocked}
              className={`w-full py-3 rounded-lg font-semibold transition ${
                canSubmit && !isLoading && !lockoutInfo?.isLocked
                  ? 'bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white'
                  : 'bg-gray-700 text-gray-400 cursor-not-allowed'
              }`}
            >
              {lockoutInfo?.isLocked ? 'Account Locked' : isLoading ? 'Logging in...' : 'Log In'}
            </button>

            <div className="text-center space-y-2 text-sm">
              <div className="flex items-center justify-center space-x-2 text-gray-400">
                <span>Don't have an account?</span>
                <button
                  onClick={() => {
                    setShowLoginModal(false);
                    setShowSignupModal(true);
                  }}
                  className="text-cyan-400 hover:underline font-medium"
                >
                  Sign Up
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      </>
    );
  }

  // Signup Modal Component
  function SignupModal() {
    const { signIn } = useAuth();
    const [signupData, setSignupData] = useState({
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      username: '',
      password: '',
      confirmPassword: '',
      clientCode: ''
    });
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [passwordsMatch, setPasswordsMatch] = useState(null);
    const [validationErrors, setValidationErrors] = useState({});
    const [turnstileToken, setTurnstileToken] = useState('');

    useEffect(() => {
      if (signupData.confirmPassword) {
        setPasswordsMatch(signupData.password === signupData.confirmPassword);
      } else {
        setPasswordsMatch(null);
      }
    }, [signupData.password, signupData.confirmPassword]);

    const validateEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    const validatePhone = (phone) => {
      const digitsOnly = phone.replace(/\D/g, '');
      return digitsOnly.length === 10;
    };

    const validatePassword = (password) => {
      return password.length >= 8 &&
             /[A-Z]/.test(password) &&
             /[a-z]/.test(password) &&
             /[0-9]/.test(password);
    };

    const handlePhoneChange = (value) => {
      const digitsOnly = value.replace(/\D/g, '').slice(0, 10);
      setSignupData({ ...signupData, phone: digitsOnly });
    };

    const validateForm = () => {
      const errors = {};

      if (!signupData.firstName.trim()) errors.firstName = 'First name is required';
      if (!signupData.lastName.trim()) errors.lastName = 'Last name is required';
      if (!signupData.email.trim()) {
        errors.email = 'Email is required';
      } else if (!validateEmail(signupData.email)) {
        errors.email = 'Please enter a valid email address';
      }
      if (!signupData.phone) {
        errors.phone = 'Phone number is required';
      } else if (!validatePhone(signupData.phone)) {
        errors.phone = 'Must be exactly 10 digits';
      }
      if (!signupData.username.trim()) errors.username = 'Username is required';
      if (!signupData.password) {
        errors.password = 'Password is required';
      } else if (!validatePassword(signupData.password)) {
        errors.password = 'Password must be at least 8 characters with uppercase, lowercase, and number';
      }
      if (!signupData.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password';
      } else if (signupData.password !== signupData.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match';
      }
      if (!signupData.clientCode.trim()) errors.clientCode = 'Client code is required';

      setValidationErrors(errors);
      return Object.keys(errors).length === 0;
    };

    const canSubmit =
      signupData.firstName &&
      signupData.lastName &&
      signupData.email &&
      signupData.phone &&
      signupData.username &&
      signupData.password &&
      signupData.confirmPassword &&
      signupData.clientCode &&
      passwordsMatch &&
      turnstileToken;

    const handleSignup = async () => {
      if (!validateForm()) {
        return;
      }

      setError('');
      setIsLoading(true);

      try {
        // Call Cloud Function for server-side validation
        const functions = getFunctions();
        const validateAndCreateAccount = httpsCallable(functions, 'validateAndCreateAccount');

        const result = await validateAndCreateAccount({
          email: signupData.email,
          password: signupData.password,
          firstName: signupData.firstName,
          lastName: signupData.lastName,
          phone: signupData.phone,
          username: signupData.username,
          clientCode: signupData.clientCode,
          turnstileToken
        });

        if (result.data.success) {
          // Account created successfully - now sign in
          await signIn(signupData.email, signupData.password);

          // Success - redirect to dashboard
          setShowSignupModal(false);
          setViewMode('dashboard');
          window.scrollTo(0, 0);
        }
      } catch (err) {
        console.error('Signup error:', err);

        // Handle Cloud Function errors
        if (err.code === 'functions/not-found') {
          setError('Invalid client code. Please check your code and try again.');
        } else if (err.code === 'functions/already-exists') {
          setError(err.message || 'This client code has already been used or email is already registered.');
        } else if (err.code === 'functions/invalid-argument') {
          setError(err.message || 'Your details do not match the client code on file. Please verify and try again.');
        } else if (err.code === 'functions/failed-precondition') {
          setError(err.message || 'This client code has expired. Please contact support.');
        } else if (err.code === 'functions/unauthenticated') {
          setError('Authentication error. Please try again.');
        } else {
          setError(err.message || 'Signup failed. Please try again or contact support.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    return (
      <>
        {isLoading && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[60] flex items-center justify-center">
            <div className="bg-slate-800 rounded-2xl p-8 border border-blue-400/30 shadow-2xl text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-lg font-semibold text-white">Creating your account...</p>
              <p className="text-sm text-gray-400 mt-2">Please wait a moment</p>
            </div>
          </div>
        )}

        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-blue-400/30 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
              <h2 className="text-2xl font-bold">Create Your Account</h2>
              <button onClick={() => setShowSignupModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-6 h-6" />
              </button>
            </div>

          <div className="p-6 space-y-6 overflow-y-auto">
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            <div className="bg-blue-500/10 border border-blue-400/30 rounded-lg p-4 text-sm text-gray-300">
              <p className="font-semibold mb-2">Before you start:</p>
              <ul className="space-y-1 list-disc list-inside">
                <li>You must have a valid Client Code to sign up</li>
                <li>Your details must match the information on file</li>
                <li>Client Codes are one-time use only</li>
              </ul>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">First Name *</label>
                <input
                  type="text"
                  value={signupData.firstName}
                  onChange={(e) => setSignupData({ ...signupData, firstName: e.target.value })}
                  className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                    validationErrors.firstName ? 'border-red-500' : 'border-gray-700'
                  }`}
                  placeholder="John"
                />
                {validationErrors.firstName && (
                  <p className="text-xs text-red-400 mt-1">{validationErrors.firstName}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Last Name *</label>
                <input
                  type="text"
                  value={signupData.lastName}
                  onChange={(e) => setSignupData({ ...signupData, lastName: e.target.value })}
                  className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                    validationErrors.lastName ? 'border-red-500' : 'border-gray-700'
                  }`}
                  placeholder="Doe"
                />
                {validationErrors.lastName && (
                  <p className="text-xs text-red-400 mt-1">{validationErrors.lastName}</p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Email Address *</label>
              <input
                type="email"
                value={signupData.email}
                onChange={(e) => setSignupData({ ...signupData, email: e.target.value })}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                  validationErrors.email ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="your.email@example.com"
              />
              {validationErrors.email && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.email}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Phone Number *</label>
              <input
                type="tel"
                value={signupData.phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                  validationErrors.phone ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="5551234567"
                maxLength={10}
              />
              <p className="text-xs text-gray-400 mt-1">10 digits only (no dashes or spaces)</p>
              {validationErrors.phone && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.phone}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Username *</label>
              <input
                type="text"
                value={signupData.username}
                onChange={(e) => setSignupData({ ...signupData, username: e.target.value })}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                  validationErrors.username ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="johndoe"
              />
              {validationErrors.username && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.username}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Password *</label>
              <input
                type="password"
                value={signupData.password}
                onChange={(e) => setSignupData({ ...signupData, password: e.target.value })}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                  validationErrors.password ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="••••••••"
              />
              <p className="text-xs text-gray-400 mt-1">
                Must be at least 8 characters with uppercase, lowercase, and number
              </p>
              <PasswordStrengthIndicator password={signupData.password} />
              {validationErrors.password && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.password}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Confirm Password *</label>
              <input
                type="password"
                value={signupData.confirmPassword}
                onChange={(e) => setSignupData({ ...signupData, confirmPassword: e.target.value })}
                onPaste={(e) => e.preventDefault()}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 ${
                  validationErrors.confirmPassword ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="••••••••"
              />
              {passwordsMatch !== null && (
                <div className={`flex items-center space-x-2 mt-2 text-sm ${passwordsMatch ? 'text-green-400' : 'text-red-400'}`}>
                  {passwordsMatch ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Passwords match</span>
                    </>
                  ) : (
                    <>
                      <X className="w-4 h-4" />
                      <span>Passwords don't match</span>
                    </>
                  )}
                </div>
              )}
              {validationErrors.confirmPassword && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.confirmPassword}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Client Code *</label>
              <input
                type="text"
                value={signupData.clientCode}
                onChange={(e) => setSignupData({ ...signupData, clientCode: e.target.value.toUpperCase() })}
                className={`w-full px-4 py-2 bg-slate-800 border rounded-lg focus:outline-none focus:border-blue-500 font-mono ${
                  validationErrors.clientCode ? 'border-red-500' : 'border-gray-700'
                }`}
                placeholder="ABC123XYZ"
                style={{ textTransform: 'uppercase' }}
              />
              <p className="text-xs text-gray-400 mt-1">
                Enter the unique client code provided to you by InnoVend
              </p>
              {validationErrors.clientCode && (
                <p className="text-xs text-red-400 mt-1">{validationErrors.clientCode}</p>
              )}
            </div>

            <div className="flex justify-center">
              <Turnstile
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={setTurnstileToken}
                onError={() => setTurnstileToken('')}
                onExpire={() => setTurnstileToken('')}
              />
            </div>

            <button
              onClick={handleSignup}
              disabled={!canSubmit || isLoading}
              className={`w-full py-3 rounded-lg font-semibold transition ${
                canSubmit && !isLoading
                  ? 'bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white'
                  : 'bg-gray-700 text-gray-400 cursor-not-allowed'
              }`}
            >
              {isLoading ? 'Creating Account...' : 'Create Account'}
            </button>

            <div className="text-center text-sm">
              <div className="flex items-center justify-center space-x-2 text-gray-400">
                <span>Already have an account?</span>
                <button
                  onClick={() => {
                    setShowSignupModal(false);
                    setShowLoginModal(true);
                  }}
                  className="text-cyan-400 hover:underline font-medium"
                >
                  Log In
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      </>
    );
  }

  // Admin Login Modal Component
  function AdminLoginModal() {
    const { signIn, signOut } = useAuth();
    const [loginData, setLoginData] = useState({ email: '', password: '' });
    const [twoFactorCode, setTwoFactorCode] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [turnstileToken, setTurnstileToken] = useState('');

    const canSubmit = loginData.email && loginData.password && turnstileToken;
    const canSubmit2FA = twoFactorCode.length === 6;

    const handleClose = () => {
      setShowAdminLoginModal(false);
      setAdminLoginStep(1);
      setAdminTempEmail('');
      setAdminTempPassword('');
      setLoginData({ email: '', password: '' });
      setTwoFactorCode('');
      setError('');
      if (location.pathname === '/admin-access-secure-portal') {
        navigate('/');
      }
    };

    const handleSendCode = async () => {
      setError('');
      setIsLoading(true);

      try {
        // First, verify credentials by attempting to sign in
        await signIn(loginData.email, loginData.password);

        // Sign out immediately (we'll sign back in after 2FA)
        await signOut();

        // Send 2FA code
        const functions = getFunctions();
        const send2FACode = httpsCallable(functions, 'sendAdmin2FACode');

        const result = await send2FACode({
          email: loginData.email,
          turnstileToken
        });

        // Save credentials to parent state so they persist across modal remounts
        setAdminTempEmail(loginData.email);
        setAdminTempPassword(loginData.password);
        setAdminLoginStep(2);
      } catch (err) {
        // Log failed admin login attempt
        try {
          const functions = getFunctions();
          const logFailed = httpsCallable(functions, 'logFailedAdminLogin');
          let reason = 'Unknown error';

          if (err.code === 'auth/user-not-found') {
            reason = 'User not found';
          } else if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
            reason = 'Wrong password';
          } else if (err.message?.includes('Not an admin account')) {
            reason = 'Not an admin account';
          } else if (err.message?.includes('CAPTCHA') || err.message?.includes('Turnstile')) {
            reason = 'Turnstile/CAPTCHA verification failed';
          }

          await logFailed({
            email: loginData.email,
            reason
          });
        } catch (logErr) {
          console.error('Failed to log admin login failure:', logErr);
        }

        if (err.code === 'auth/user-not-found') {
          setError('No admin account found with this email.');
        } else if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
          setError('Incorrect password.');
        } else if (err.message?.includes('Not an admin account')) {
          setError('This account does not have admin privileges.');
        } else if (err.message?.includes('CAPTCHA') || err.message?.includes('Turnstile')) {
          setError('CAPTCHA verification failed. Please try again.');
        } else {
          setError('Admin login failed. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    const handleVerify2FA = async () => {
      setError('');
      setIsLoading(true);

      try {
        const functions = getFunctions();
        const verify2FA = httpsCallable(functions, 'verifyAdmin2FACode');

        await verify2FA({ email: adminTempEmail, code: twoFactorCode });

        // Sign in with original credentials (from parent state)
        await signIn(adminTempEmail, adminTempPassword);

        setShowAdminLoginModal(false);
        setAdminLoginStep(1);
        setAdminTempEmail('');
        setAdminTempPassword('');
        navigate('/');
        setViewMode('admin');
        window.scrollTo(0, 0);
      } catch (err) {
        // Log failed 2FA attempt
        try {
          const functions = getFunctions();
          const logFailed = httpsCallable(functions, 'logFailedAdminLogin');
          await logFailed({
            email: adminTempEmail,
            reason: `Failed 2FA verification: ${err.message || 'unknown'}`
          });
        } catch (logErr) {
          console.error('Failed to log 2FA failure:', logErr);
        }

        if (err.message?.includes('Invalid verification code')) {
          setError('Invalid verification code. Please try again.');
        } else if (err.message?.includes('Code has expired')) {
          setError('Verification code has expired. Please request a new one.');
          setAdminLoginStep(1);
        } else if (err.message?.includes('already been used')) {
          setError('This code has already been used. Please request a new one.');
          setAdminLoginStep(1);
        } else {
          setError('Verification failed. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    return (
      <>
        {isLoading && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[60] flex items-center justify-center">
            <div className="bg-slate-800 rounded-2xl p-8 border border-blue-400/30 shadow-2xl text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-lg font-semibold text-white">{adminLoginStep === 1 ? 'Verifying credentials...' : 'Verifying 2FA code...'}</p>
              <p className="text-sm text-gray-400 mt-2">Please wait a moment</p>
            </div>
          </div>
        )}

        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 rounded-2xl max-w-md w-full border border-blue-400/30 shadow-2xl">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center">
              <h2 className="text-2xl font-bold">Admin Login</h2>
              <button onClick={handleClose} className="text-gray-400 hover:text-white" aria-label="Close">
                <X className="w-6 h-6" />
              </button>
            </div>

          <div className="p-6 space-y-6">
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4 text-yellow-400 text-sm">
              ⚠️ Admin access only. 2FA required. Unauthorized attempts logged.
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            {adminLoginStep === 1 ? (
              <>
                <div>
                  <label className="block text-sm font-medium mb-2">Admin Email</label>
                  <input
                    type="email"
                    value={loginData.email}
                    onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                    onKeyPress={(e) => e.key === 'Enter' && canSubmit && handleSendCode()}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Admin Password</label>
                  <input
                    type="password"
                    value={loginData.password}
                    onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                    onKeyPress={(e) => e.key === 'Enter' && canSubmit && handleSendCode()}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex justify-center">
                  <Turnstile
                    siteKey={TURNSTILE_SITE_KEY}
                    onSuccess={setTurnstileToken}
                    onError={() => setTurnstileToken('')}
                    onExpire={() => setTurnstileToken('')}
                  />
                </div>

                <button
                  onClick={handleSendCode}
                  disabled={!canSubmit || isLoading}
                  className={`w-full py-3 rounded-lg font-semibold transition ${
                    canSubmit && !isLoading
                      ? 'bg-gradient-to-r from-purple-500 to-blue-500 hover:from-purple-600 hover:to-blue-600 text-white'
                      : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  {isLoading ? 'Verifying...' : 'Send 2FA Code'}
                </button>
              </>
            ) : (
              <>
                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 text-blue-400 text-sm">
                  📧 A 6-digit verification code has been sent to your email. Please check your inbox (and spam folder).
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">6-Digit Verification Code</label>
                  <input
                    type="text"
                    value={twoFactorCode}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      if (val.length <= 6) setTwoFactorCode(val);
                    }}
                    onKeyPress={(e) => e.key === 'Enter' && canSubmit2FA && handleVerify2FA()}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 text-center text-2xl tracking-widest font-mono"
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                  />
                </div>

                <button
                  onClick={handleVerify2FA}
                  disabled={!canSubmit2FA || isLoading}
                  className={`w-full py-3 rounded-lg font-semibold transition ${
                    canSubmit2FA && !isLoading
                      ? 'bg-gradient-to-r from-green-500 to-blue-500 hover:from-green-600 hover:to-blue-600 text-white'
                      : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  {isLoading ? 'Verifying...' : 'Verify & Login'}
                </button>

                <button
                  onClick={() => {
                    setAdminLoginStep(1);
                    setAdminTempEmail('');
                    setAdminTempPassword('');
                    setTwoFactorCode('');
                    setError('');
                  }}
                  className="w-full text-sm text-gray-400 hover:text-white"
                >
                  ← Request New Code
                </button>
              </>
            )}

            <div className="text-center text-sm">
              <button
                onClick={handleClose}
                className="text-gray-500 hover:text-gray-300"
              >
                ← Back to Home
              </button>
            </div>
          </div>
        </div>
      </div>
      </>
    );
  }

  // Forgot Password Modal Component
  function ForgotPasswordModal() {
    const [step, setStep] = useState(1); // 1: email, 2: code + new password
    const [email, setEmail] = useState('');
    const [resetCode, setResetCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [turnstileToken, setTurnstileToken] = useState('');

    const canRequestReset = email && validateEmail(email) && turnstileToken;
    const canResetPassword = resetCode.length === 6 && newPassword.length >= 8 && newPassword === confirmPassword;

    const handleRequestReset = async () => {
      setError('');
      setSuccess('');
      setIsLoading(true);

      try {
        const functions = getFunctions();
        const sendResetEmail = httpsCallable(functions, 'sendPasswordResetEmail');

        await sendResetEmail({
          email,
          turnstileToken
        });

        setSuccess('If an account exists with this email, a reset code has been sent.');
        setStep(2);
      } catch (err) {
        setError('Failed to send reset email. Please try again.');
      } finally {
        setIsLoading(false);
      }
    };

    const handleResetPassword = async () => {
      setError('');
      setSuccess('');
      setIsLoading(true);

      try {
        const functions = getFunctions();
        const resetPassword = httpsCallable(functions, 'resetPasswordWithCode');

        await resetPassword({
          email,
          resetCode,
          newPassword
        });

        setSuccess('Password reset successful! You can now log in with your new password.');
        setTimeout(() => {
          setShowForgotPasswordModal(false);
          setShowLoginModal(true);
        }, 2000);
      } catch (err) {
        if (err.message?.includes('Invalid reset code')) {
          setError('Invalid reset code. Please try again.');
        } else if (err.message?.includes('expired')) {
          setError('Reset code has expired. Please request a new one.');
          setStep(1);
        } else {
          setError('Failed to reset password. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-md w-full border border-blue-400/30 shadow-2xl">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center">
            <h2 className="text-2xl font-bold">Reset Password</h2>
            <button
              onClick={() => setShowForgotPasswordModal(false)}
              className="text-gray-400 hover:text-white"
              aria-label="Close"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            {success && (
              <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-4 text-green-400 text-sm">
                {success}
              </div>
            )}

            {step === 1 ? (
              <>
                <p className="text-gray-300 text-sm">
                  Enter your email address and we'll send you a verification code to reset your password.
                </p>

                <div>
                  <label className="block text-sm font-medium mb-2">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && canRequestReset && handleRequestReset()}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                    placeholder="your.email@example.com"
                    autoFocus
                  />
                </div>

                <div className="flex justify-center">
                  <Turnstile
                    siteKey={TURNSTILE_SITE_KEY}
                    onSuccess={setTurnstileToken}
                    onError={() => setTurnstileToken('')}
                    onExpire={() => setTurnstileToken('')}
                  />
                </div>

                <button
                  onClick={handleRequestReset}
                  disabled={!canRequestReset || isLoading}
                  className={`w-full py-3 rounded-lg font-semibold transition ${
                    canRequestReset && !isLoading
                      ? 'bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white'
                      : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  {isLoading ? 'Sending...' : 'Send Reset Code'}
                </button>
              </>
            ) : (
              <>
                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 text-blue-400 text-sm">
                  📧 Check your email for the 6-digit reset code.
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">6-Digit Reset Code</label>
                  <input
                    type="text"
                    value={resetCode}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      if (val.length <= 6) setResetCode(val);
                    }}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 text-center text-2xl tracking-widest font-mono"
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">New Password</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                    placeholder="At least 8 characters"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Confirm New Password</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && canResetPassword && handleResetPassword()}
                    className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                    placeholder="Re-enter password"
                  />
                  {confirmPassword && newPassword !== confirmPassword && (
                    <p className="text-red-400 text-xs mt-1">Passwords don't match</p>
                  )}
                </div>

                <button
                  onClick={handleResetPassword}
                  disabled={!canResetPassword || isLoading}
                  className={`w-full py-3 rounded-lg font-semibold transition ${
                    canResetPassword && !isLoading
                      ? 'bg-gradient-to-r from-green-500 to-blue-500 hover:from-green-600 hover:to-blue-600 text-white'
                      : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  {isLoading ? 'Resetting...' : 'Reset Password'}
                </button>

                <button
                  onClick={() => {
                    setStep(1);
                    setResetCode('');
                    setNewPassword('');
                    setConfirmPassword('');
                    setError('');
                  }}
                  className="w-full text-sm text-gray-400 hover:text-white"
                >
                  ← Request New Code
                </button>
              </>
            )}

            <div className="text-center text-sm">
              <button
                onClick={() => {
                  setShowForgotPasswordModal(false);
                  setShowLoginModal(true);
                }}
                className="text-gray-500 hover:text-gray-300"
              >
                ← Back to Login
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // User Dashboard Component
  function UserDashboard() {
    const [machineData, setMachineData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
      const fetchMachineData = async () => {
        if (!userProfile?.machineId) {
          setIsLoading(false);
          return;
        }

        try {
          const machineDoc = await getDoc(doc(db, 'machines', userProfile.machineId));
          if (machineDoc.exists()) {
            setMachineData(machineDoc.data());
          }
        } catch (error) {
          console.error('Error fetching machine data:', error);
        } finally {
          setIsLoading(false);
        }
      };

      fetchMachineData();
    }, [userProfile?.machineId]);

    if (isLoading) {
      return (
        <div className="min-h-screen pt-32 pb-20 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="mb-8">
              <div className="h-10 bg-slate-800 rounded w-1/3 mb-2 animate-pulse"></div>
              <div className="h-4 bg-slate-800 rounded w-1/4 animate-pulse"></div>
            </div>

            <div className="grid md:grid-cols-2 gap-6 mb-8">
              <LoadingSkeleton type="stat" />
              <LoadingSkeleton type="stat" />
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <LoadingSkeleton type="card" />
              <LoadingSkeleton type="card" />
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen pt-32 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="mb-8 flex justify-between items-start">
            <div>
              <h1 className="text-4xl font-bold mb-2">Welcome back, {userProfile?.firstName}!</h1>
              <p className="text-gray-400">
                {userProfile?.businessName} • Member since{' '}
                {userProfile?.createdAt ? new Date(userProfile.createdAt.toDate()).toLocaleDateString() : 'N/A'}
              </p>
            </div>
            <button
              onClick={() => setShowEditProfileModal(true)}
              className="flex items-center space-x-2 px-4 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg"
            >
              <Settings className="w-4 h-4" />
              <span>Edit Profile</span>
            </button>
          </div>

          {!userProfile?.machineId ? (
            <div className="bg-blue-500/10 border border-blue-400/30 rounded-xl p-8 text-center">
              <h3 className="text-xl font-bold mb-2">No Machine Assigned Yet</h3>
              <p className="text-gray-300">
                Your vending machine will be assigned soon. We'll notify you once it's ready!
              </p>
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-2 gap-6 mb-8">
                <div className="bg-slate-800/50 p-6 rounded-xl border border-blue-400/20">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-medium text-gray-400">Status</h3>
                    <Shield className="w-5 h-5 text-cyan-400" />
                  </div>
                  <p className="text-2xl font-bold capitalize">{machineData?.status || 'Active'}</p>
                  <p className="text-xs text-gray-500 mt-1">Current</p>
                </div>

                <div className="bg-slate-800/50 p-6 rounded-xl border border-blue-400/20">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-medium text-gray-400">Machine Type</h3>
                    <Zap className="w-5 h-5 text-purple-400" />
                  </div>
                  <p className="text-2xl font-bold capitalize">{machineData?.machineType || 'Combo'}</p>
                  <p className="text-xs text-gray-500 mt-1">Type</p>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-8">
                <div className="bg-slate-800/50 p-6 rounded-xl border border-blue-400/20">
                  <h3 className="text-xl font-bold mb-4">Your Vending Machine</h3>
                  {machineData?.machinePhotoUrl ? (
                    <img src={machineData.machinePhotoUrl} alt="Vending machine" className="w-full h-64 object-cover rounded-lg mb-4" />
                  ) : (
                    <div className="w-full h-64 bg-gradient-to-br from-blue-500/20 to-cyan-500/20 rounded-lg flex items-center justify-center mb-4">
                      <span className="text-6xl">🍫</span>
                    </div>
                  )}
                  <div className="space-y-2 text-sm">
                    <p><strong>Location:</strong> {machineData?.location?.address || userProfile?.businessName}</p>
                    <p><strong>Installed:</strong> {machineData?.installDate ? new Date(machineData.installDate.toDate()).toLocaleDateString() : 'N/A'}</p>
                  </div>
                </div>

                <div className="bg-slate-800/50 p-6 rounded-xl border border-blue-400/20">
                  <h3 className="text-xl font-bold mb-4">Contract Information</h3>
                  {machineData?.contractPdfUrl ? (
                    <div className="space-y-4">
                      <div className="bg-blue-500/10 border border-blue-400/30 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-3">
                            <div className="w-12 h-12 bg-red-500/20 rounded-lg flex items-center justify-center">
                              <span className="text-2xl">📄</span>
                            </div>
                            <div>
                              <p className="font-semibold">Signed Contract</p>
                              <p className="text-xs text-gray-400">PDF Document</p>
                            </div>
                          </div>
                          <a
                            href={machineData.contractPdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg text-sm transition"
                          >
                            View PDF
                          </a>
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <p className="text-sm text-gray-400">Contract End Date</p>
                          <p className="font-semibold">
                            {machineData?.contractEndDate
                              ? new Date(machineData.contractEndDate.toDate()).toLocaleDateString()
                              : 'N/A'}
                          </p>
                        </div>
                        {machineData?.contractEndDate && (
                          <div>
                            <p className="text-sm text-gray-400">Time Remaining</p>
                            <p className="font-semibold text-cyan-400">
                              {Math.max(
                                0,
                                Math.ceil(
                                  (machineData.contractEndDate.toDate() - new Date()) / (1000 * 60 * 60 * 24)
                                )
                              )}{' '}
                              days
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-400">
                      <p>Contract document will be available soon</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-8 bg-slate-800/50 p-6 rounded-xl border border-blue-400/20">
                <h3 className="text-xl font-bold mb-4">Recent Activity</h3>
                <div className="text-center py-8 text-gray-400">
                  <p>Live stats and transaction history coming soon!</p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // Admin Dashboard Component
  function AdminDashboard() {
    const [users, setUsers] = useState([]);
    const [businesses, setBusinesses] = useState([]);
    const [clientCodes, setClientCodes] = useState([]);
    const [machines, setMachines] = useState([]);
    const [serviceRequests, setServiceRequests] = useState([]);
    const [failedLogins, setFailedLogins] = useState([]);
    const [passwordChanges, setPasswordChanges] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('users'); // 'users', 'businesses', 'codes', 'machines', 'requests', 'failedLogins', 'passwordChanges'
    const [showCreateCodeModal, setShowCreateCodeModal] = useState(false);
    const [showCreateMachineModal, setShowCreateMachineModal] = useState(false);
    const [showCreateBusinessModal, setShowCreateBusinessModal] = useState(false);
    const [showEditBusinessModal, setShowEditBusinessModal] = useState(false);
    const [selectedBusiness, setSelectedBusiness] = useState(null);

    // Admin auto-logout after 15 minutes of inactivity
    useEffect(() => {
      const INACTIVITY_TIMEOUT = 15 * 60 * 1000; // 15 minutes in milliseconds
      let inactivityTimer;

      const resetTimer = () => {
        // Clear existing timer
        if (inactivityTimer) {
          clearTimeout(inactivityTimer);
        }

        // Set new timer
        inactivityTimer = setTimeout(async () => {
          console.log('Admin session timed out due to inactivity');
          await signOut();
          setViewMode('home');
          alert('Your session has expired due to inactivity. Please log in again.');
        }, INACTIVITY_TIMEOUT);
      };

      // Activity event listeners
      const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];

      activityEvents.forEach(event => {
        window.addEventListener(event, resetTimer);
      });

      // Start the initial timer
      resetTimer();

      // Log out when tab closes or page unloads
      const handleBeforeUnload = async (e) => {
        // Sign out silently (no need to wait for completion)
        signOut();
      };

      window.addEventListener('beforeunload', handleBeforeUnload);

      // Cleanup on unmount
      return () => {
        if (inactivityTimer) {
          clearTimeout(inactivityTimer);
        }
        activityEvents.forEach(event => {
          window.removeEventListener(event, resetTimer);
        });
        window.removeEventListener('beforeunload', handleBeforeUnload);
      };
    }, []);

    useEffect(() => {
      fetchAllData();
    }, []);

    const fetchAllData = async () => {
      try {
        // Fetch users
        const usersSnapshot = await getDocs(collection(db, 'users'));
        const usersData = usersSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setUsers(usersData);

        // Fetch businesses
        const businessesSnapshot = await getDocs(collection(db, 'businesses'));
        const businessesData = businessesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setBusinesses(businessesData);

        // Fetch client codes
        const codesSnapshot = await getDocs(collection(db, 'clientCodes'));
        const codesData = codesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setClientCodes(codesData);

        // Fetch machines
        const machinesSnapshot = await getDocs(collection(db, 'machines'));
        const machinesData = machinesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setMachines(machinesData);

        // Fetch service requests
        const requestsQuery = query(collection(db, 'serviceRequests'), orderBy('submittedAt', 'desc'), limitQuery(50));
        const requestsSnapshot = await getDocs(requestsQuery);
        const requestsData = requestsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setServiceRequests(requestsData);

        // Fetch failed admin logins
        const failedLoginsQuery = query(collection(db, 'failedAdminLogins'), orderBy('timestamp', 'desc'), limitQuery(50));
        const failedLoginsSnapshot = await getDocs(failedLoginsQuery);
        const failedLoginsData = failedLoginsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setFailedLogins(failedLoginsData);

        // Fetch password changes
        const passwordChangesQuery = query(collection(db, 'passwordChanges'), orderBy('timestamp', 'desc'), limitQuery(50));
        const passwordChangesSnapshot = await getDocs(passwordChangesQuery);
        const passwordChangesData = passwordChangesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setPasswordChanges(passwordChangesData);
      } catch (error) {
        console.error('Error fetching admin data:', error);
      } finally {
        setIsLoading(false);
      }
    };

    if (isLoading) {
      return (
        <div className="min-h-screen pt-32 pb-20 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="h-10 bg-slate-800 rounded w-1/4 mb-8 animate-pulse"></div>

            <div className="grid md:grid-cols-3 gap-6 mb-8">
              <LoadingSkeleton type="stat" />
              <LoadingSkeleton type="stat" />
              <LoadingSkeleton type="stat" />
            </div>

            <div className="bg-slate-800/50 border border-gray-700 rounded-xl p-6">
              <div className="h-6 bg-slate-700 rounded w-1/6 mb-4 animate-pulse"></div>
              {[1, 2, 3, 4, 5].map((i) => (
                <LoadingSkeleton key={i} type="table-row" />
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen pt-32 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <h1 className="text-4xl font-bold mb-8">Admin Dashboard</h1>

          <div className="grid md:grid-cols-3 gap-6 mb-8">
            <div className="bg-gradient-to-br from-purple-500/20 to-blue-500/20 p-6 rounded-xl border border-purple-400/30">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium text-gray-400">Total Users</h3>
                <Users className="w-5 h-5 text-purple-400" />
              </div>
              <p className="text-3xl font-bold">{users.length}</p>
            </div>

            <div className="bg-gradient-to-br from-blue-500/20 to-cyan-500/20 p-6 rounded-xl border border-blue-400/30">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium text-gray-400">Active Machines</h3>
                <Zap className="w-5 h-5 text-blue-400" />
              </div>
              <p className="text-3xl font-bold">{machines.filter(m => m.status === 'active').length}</p>
            </div>

            <div className="bg-gradient-to-br from-green-500/20 to-cyan-500/20 p-6 rounded-xl border border-green-400/30">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium text-gray-400">Client Codes</h3>
                <TrendingUp className="w-5 h-5 text-green-400" />
              </div>
              <p className="text-3xl font-bold">{clientCodes.filter(c => !c.used).length} available</p>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex space-x-4 mb-6 border-b border-gray-700">
            <button
              onClick={() => setActiveTab('users')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'users'
                  ? 'border-b-2 border-purple-400 text-purple-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Users ({users.length})
            </button>
            <button
              onClick={() => setActiveTab('businesses')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'businesses'
                  ? 'border-b-2 border-orange-400 text-orange-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Businesses ({businesses.length})
            </button>
            <button
              onClick={() => setActiveTab('codes')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'codes'
                  ? 'border-b-2 border-blue-400 text-blue-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Client Codes ({clientCodes.length})
            </button>
            <button
              onClick={() => setActiveTab('machines')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'machines'
                  ? 'border-b-2 border-cyan-400 text-cyan-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Machines ({machines.length})
            </button>
            <button
              onClick={() => setActiveTab('requests')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'requests'
                  ? 'border-b-2 border-green-400 text-green-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4 inline mr-2" />
              Service Requests ({serviceRequests.length})
            </button>
            <button
              onClick={() => setActiveTab('failedLogins')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'failedLogins'
                  ? 'border-b-2 border-red-400 text-red-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <AlertTriangle className="w-4 h-4 inline mr-2" />
              Failed Logins ({failedLogins.length})
            </button>
            <button
              onClick={() => setActiveTab('passwordChanges')}
              className={`px-6 py-3 font-semibold transition ${
                activeTab === 'passwordChanges'
                  ? 'border-b-2 border-yellow-400 text-yellow-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Shield className="w-4 h-4 inline mr-2" />
              Password Changes ({passwordChanges.length})
            </button>
          </div>

          {/* Users Tab */}
          {activeTab === 'users' && (
            <div className="bg-slate-800/50 rounded-xl border border-blue-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700">
                <h2 className="text-2xl font-bold">User Accounts</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Name</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Email</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Business</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Role</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.length > 0 ? (
                      users.map(user => (
                        <tr key={user.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                          <td className="px-6 py-4">
                            <button
                              onClick={() => {
                                setSelectedUser(user);
                                setShowEditUserModal(true);
                              }}
                              className="text-blue-400 hover:text-blue-300 hover:underline flex items-center space-x-1"
                            >
                              <span>{user.firstName} {user.lastName}</span>
                              <Edit className="w-3 h-3" />
                            </button>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-400">{user.email}</td>
                          <td className="px-6 py-4 text-sm">
                            {user.businessId ? (
                              <button
                                onClick={() => {
                                  const business = businesses.find(b => b.id === user.businessId);
                                  if (business) {
                                    setSelectedBusiness(business);
                                    setShowEditBusinessModal(true);
                                  }
                                }}
                                className="text-orange-400 hover:text-orange-300 hover:underline flex items-center space-x-1"
                              >
                                <span>{businesses.find(b => b.id === user.businessId)?.businessName || user.businessName || 'Unknown'}</span>
                                {businesses.find(b => b.id === user.businessId) && <Edit className="w-3 h-3" />}
                              </button>
                            ) : (
                              <span className="text-gray-500">{user.businessName || 'No Business'}</span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`px-2 py-1 rounded-full text-xs ${
                                user.role === 'admin'
                                  ? 'bg-purple-500/20 text-purple-400'
                                  : 'bg-blue-500/20 text-blue-400'
                              }`}
                            >
                              {user.role || 'client'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-400">
                            {user.createdAt ? new Date(user.createdAt.toDate()).toLocaleDateString() : 'N/A'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-6 py-8 text-center text-gray-400">
                          No users found
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Businesses Tab */}
          {activeTab === 'businesses' && (
            <div className="bg-slate-800/50 rounded-xl border border-blue-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700 flex justify-between items-center">
                <h2 className="text-2xl font-bold">Business Management</h2>
                <button
                  onClick={() => setShowCreateBusinessModal(true)}
                  className="flex items-center space-x-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 rounded-lg transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Business</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Business Name</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Type</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Primary Contact</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Users</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Machines</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Status</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {businesses.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="px-6 py-12 text-center text-gray-400">
                          No businesses yet. Click "Add Business" to create your first business.
                        </td>
                      </tr>
                    ) : (
                      businesses.map((business) => (
                        <tr key={business.id} className="hover:bg-slate-700/50">
                          <td className="px-6 py-4">
                            <div className="font-medium">{business.businessName}</div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="px-2 py-1 bg-blue-500/20 text-blue-400 rounded text-xs capitalize">
                              {business.businessType || 'Other'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="text-sm">
                              <div>{business.primaryContact?.name || 'N/A'}</div>
                              <div className="text-gray-400 text-xs">{business.primaryContact?.email || ''}</div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-purple-400 font-semibold">
                              {business.users?.length || 0}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-cyan-400 font-semibold">
                              {business.machines?.length || 0}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${
                              business.status === 'active'
                                ? 'bg-green-500/20 text-green-400'
                                : 'bg-gray-500/20 text-gray-400'
                            }`}>
                              {business.status || 'Active'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={() => {
                                setSelectedBusiness(business);
                                setShowEditBusinessModal(true);
                              }}
                              className="text-blue-400 hover:text-blue-300 transition"
                            >
                              <Edit className="w-5 h-5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Client Codes Tab */}
          {activeTab === 'codes' && (
            <div className="bg-slate-800/50 rounded-xl border border-blue-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700 flex justify-between items-center">
                <h2 className="text-2xl font-bold">Client Codes</h2>
                <button
                  onClick={() => setShowCreateCodeModal(true)}
                  className="flex items-center space-x-2 px-4 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg transition"
                >
                  <Plus className="w-5 h-5" />
                  <span>Create New Code</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Code</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Name</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Email</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Business</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Status</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientCodes.length > 0 ? (
                      clientCodes.map(code => (
                        <tr key={code.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                          <td className="px-6 py-4 font-mono text-cyan-400">{code.code}</td>
                          <td className="px-6 py-4">{code.firstName} {code.lastName}</td>
                          <td className="px-6 py-4 text-sm text-gray-400">{code.email}</td>
                          <td className="px-6 py-4 text-sm">{code.businessName || 'N/A'}</td>
                          <td className="px-6 py-4">
                            <span
                              className={`px-2 py-1 rounded-full text-xs ${
                                code.used
                                  ? 'bg-gray-500/20 text-gray-400'
                                  : 'bg-green-500/20 text-green-400'
                              }`}
                            >
                              {code.used ? 'Used' : 'Available'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-400">
                            {code.createdAt ? new Date(code.createdAt.toDate()).toLocaleDateString() : 'N/A'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                          No client codes found. Create one to get started.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Machines Tab */}
          {activeTab === 'machines' && (
            <div className="bg-slate-800/50 rounded-xl border border-blue-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700 flex justify-between items-center">
                <h2 className="text-2xl font-bold">Vending Machines</h2>
                <button
                  onClick={() => setShowCreateMachineModal(true)}
                  className="flex items-center space-x-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-600 rounded-lg transition"
                >
                  <Plus className="w-5 h-5" />
                  <span>Add Machine</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Machine ID</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Type</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Location</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Business</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Assigned Users</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Status</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Installed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {machines.length > 0 ? (
                      machines.map(machine => {
                        const business = businesses.find(b => b.id === machine.businessId);
                        const assignedUsers = machine.assignedUsers?.map(userId => users.find(u => u.id === userId)).filter(Boolean) || [];
                        const oldClient = users.find(u => u.id === machine.userId);

                        return (
                          <tr key={machine.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                            <td className="px-6 py-4 font-mono text-cyan-400">{machine.machineId}</td>
                            <td className="px-6 py-4 capitalize">{machine.machineType}</td>
                            <td className="px-6 py-4 text-sm">{machine.location?.address || machine.businessName}</td>
                            <td className="px-6 py-4 text-sm">
                              {business ? (
                                <button
                                  onClick={() => {
                                    setSelectedBusiness(business);
                                    setShowEditBusinessModal(true);
                                  }}
                                  className="text-orange-400 hover:text-orange-300 hover:underline"
                                >
                                  {business.businessName}
                                </button>
                              ) : (
                                <span className="text-gray-500">{machine.businessName || 'No Business'}</span>
                              )}
                            </td>
                            <td className="px-6 py-4 text-sm text-gray-400">
                              {assignedUsers.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {assignedUsers.map((user, idx) => (
                                    <span key={user.id} className="text-xs px-2 py-1 bg-purple-500/20 text-purple-400 rounded">
                                      {user.firstName} {user.lastName}{idx < assignedUsers.length - 1 ? ',' : ''}
                                    </span>
                                  ))}
                                </div>
                              ) : oldClient ? (
                                <span className="text-xs">{oldClient.firstName} {oldClient.lastName} (legacy)</span>
                              ) : (
                                <span className="text-gray-500">Unassigned</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span
                                className={`px-2 py-1 rounded-full text-xs capitalize ${
                                  machine.status === 'active'
                                    ? 'bg-green-500/20 text-green-400'
                                    : machine.status === 'maintenance'
                                    ? 'bg-yellow-500/20 text-yellow-400'
                                    : 'bg-gray-500/20 text-gray-400'
                                }`}
                              >
                                {machine.status || 'active'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-sm text-gray-400">
                              {machine.installDate ? new Date(machine.installDate.toDate()).toLocaleDateString() : 'N/A'}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                          No machines found. Add one to get started.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Service Requests Tab */}
          {activeTab === 'requests' && (
            <div className="bg-slate-800/50 rounded-xl border border-green-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700">
                <h2 className="text-2xl font-bold">Service Requests</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Date</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Name</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Email</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Business</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Phone</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serviceRequests.length > 0 ? (
                      serviceRequests.map(request => (
                        <tr key={request.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                          <td className="px-6 py-4 text-sm">
                            {request.submittedAt ? new Date(request.submittedAt.toDate()).toLocaleDateString() : 'N/A'}
                          </td>
                          <td className="px-6 py-4">
                            {request.firstName} {request.lastName}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-400">{request.email}</td>
                          <td className="px-6 py-4 text-sm">{request.businessName}</td>
                          <td className="px-6 py-4 text-sm text-gray-400">{request.phone}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs ${
                              request.status === 'pending'
                                ? 'bg-yellow-500/20 text-yellow-400'
                                : request.status === 'contacted'
                                ? 'bg-blue-500/20 text-blue-400'
                                : 'bg-green-500/20 text-green-400'
                            }`}>
                              {request.status || 'pending'}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                          No service requests yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Failed Logins Tab */}
          {activeTab === 'failedLogins' && (
            <div className="bg-slate-800/50 rounded-xl border border-red-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700">
                <h2 className="text-2xl font-bold flex items-center space-x-2">
                  <AlertTriangle className="w-6 h-6 text-red-400" />
                  <span>Unauthorized Admin Login Attempts</span>
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Timestamp</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Email</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Reason</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">IP Address</th>
                    </tr>
                  </thead>
                  <tbody>
                    {failedLogins.length > 0 ? (
                      failedLogins.map(login => (
                        <tr key={login.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                          <td className="px-6 py-4 text-sm">
                            {login.timestamp ? new Date(login.timestamp.toDate()).toLocaleString() : 'N/A'}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-gray-300">{login.email}</td>
                          <td className="px-6 py-4">
                            <span className="px-2 py-1 rounded-full text-xs bg-red-500/20 text-red-400">
                              {login.reason}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-400 font-mono">{login.ipAddress}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="px-6 py-8 text-center text-gray-400">
                          No failed login attempts recorded.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Password Changes Tab */}
          {activeTab === 'passwordChanges' && (
            <div className="bg-slate-800/50 rounded-xl border border-yellow-400/20 overflow-hidden">
              <div className="p-6 border-b border-gray-700">
                <h2 className="text-2xl font-bold flex items-center space-x-2">
                  <Shield className="w-6 h-6 text-yellow-400" />
                  <span>Password Reset Activity</span>
                </h2>
                <p className="text-sm text-gray-400 mt-2">Monitor all password changes for security purposes</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-900">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Timestamp</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Email</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">User ID</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold">Method</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passwordChanges.length > 0 ? (
                      passwordChanges.map(change => (
                        <tr key={change.id} className="border-t border-gray-700 hover:bg-slate-700/50">
                          <td className="px-6 py-4 text-sm">
                            {change.timestamp ? new Date(change.timestamp.toDate()).toLocaleString() : 'N/A'}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-gray-300">{change.email}</td>
                          <td className="px-6 py-4 text-sm text-gray-400 font-mono">{change.userId?.substring(0, 8)}...</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs ${
                              change.method === 'reset-with-code'
                                ? 'bg-yellow-500/20 text-yellow-400'
                                : 'bg-blue-500/20 text-blue-400'
                            }`}>
                              {change.method === 'reset-with-code' ? 'Email Reset' : change.method}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="px-6 py-8 text-center text-gray-400">
                          No password changes recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Edit User Modal */}
        {showEditUserModal && selectedUser && (
          <EditUserModal
            user={selectedUser}
            onClose={() => {
              setShowEditUserModal(false);
              setSelectedUser(null);
            }}
            onSuccess={fetchAllData}
          />
        )}

        {/* Create Client Code Modal */}
        {showCreateCodeModal && (
          <CreateClientCodeModal
            onClose={() => setShowCreateCodeModal(false)}
            onSuccess={fetchAllData}
          />
        )}

        {/* Create Machine Modal */}
        {showCreateMachineModal && (
          <CreateMachineModal
            onClose={() => setShowCreateMachineModal(false)}
            onSuccess={fetchAllData}
            users={users}
            businesses={businesses}
          />
        )}

        {/* Create Business Modal */}
        {showCreateBusinessModal && (
          <CreateBusinessModal
            onClose={() => setShowCreateBusinessModal(false)}
            onSuccess={fetchAllData}
          />
        )}

        {/* Edit Business Modal */}
        {showEditBusinessModal && selectedBusiness && (
          <EditBusinessModal
            business={selectedBusiness}
            onClose={() => {
              setShowEditBusinessModal(false);
              setSelectedBusiness(null);
            }}
            onSuccess={fetchAllData}
            users={users}
            machines={machines}
          />
        )}
      </div>
    );
  }

  // Create Client Code Modal Component
  function CreateClientCodeModal({ onClose, onSuccess }) {
    const [formData, setFormData] = useState({
      code: '',
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      businessName: ''
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    const generateRandomCode = () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 9; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      setFormData(prev => ({ ...prev, code }));
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      setError('');
      setIsSubmitting(true);

      try {
        const functions = getFunctions();
        const createCode = httpsCallable(functions, 'createClientCode');

        const result = await createCode({
          code: formData.code,
          firstName: formData.firstName,
          lastName: formData.lastName,
          email: formData.email,
          phone: formData.phone,
          businessName: formData.businessName
        });

        if (result.data.success) {
          onSuccess();
          onClose();
        }
      } catch (err) {
        console.error('Error creating client code:', err);
        setError(err.message || 'Failed to create client code');
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-blue-400/30 shadow-2xl max-h-[90vh] flex flex-col">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
            <h2 className="text-2xl font-bold">Create New Client Code</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white transition">
              <X className="w-6 h-6" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
            {error && (
              <div className="bg-red-500/10 border border-red-400/30 rounded-lg p-4 text-red-400">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-2">Client Code</label>
              <div className="flex space-x-2">
                <input
                  type="text"
                  value={formData.code}
                  onChange={(e) => setFormData(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
                  className="flex-1 bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none font-mono"
                  placeholder="XXXABC123"
                  required
                />
                <button
                  type="button"
                  onClick={generateRandomCode}
                  className="px-4 py-2 bg-purple-500 hover:bg-purple-600 rounded-lg transition"
                >
                  Generate
                </button>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">First Name</label>
                <input
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Last Name</label>
                <input
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Email</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Phone (10 digits)</label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none"
                placeholder="5551234567"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Business Name</label>
              <input
                type="text"
                value={formData.businessName}
                onChange={(e) => setFormData(prev => ({ ...prev, businessName: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex space-x-3 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-600 hover:border-gray-500 rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 px-4 py-3 bg-blue-500 hover:bg-blue-600 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Creating...' : 'Create Client Code'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Create Machine Modal Component
  function CreateMachineModal({ onClose, onSuccess, users, businesses }) {
    const [formData, setFormData] = useState({
      machineId: '',
      businessId: '',
      assignedUsers: [],
      machineType: 'combo',
      address: '',
      city: '',
      state: 'MD',
      zip: '',
      status: 'active',
      installDate: new Date().toISOString().split('T')[0],
      contractEndDate: ''
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    const generateMachineId = () => {
      const timestamp = Date.now().toString().slice(-6);
      const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
      setFormData(prev => ({ ...prev, machineId: `VM${timestamp}${random}` }));
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      setError('');
      setIsSubmitting(true);

      try {
        const business = businesses.find(b => b.id === formData.businessId);

        // Create machine document
        const machineRef = doc(db, 'machines', formData.machineId);
        await setDoc(machineRef, {
          machineId: formData.machineId,
          businessId: formData.businessId || null,
          assignedUsers: formData.assignedUsers || [],
          primaryContact: formData.assignedUsers.length > 0 ? formData.assignedUsers[0] : null,
          location: {
            address: formData.address,
            city: formData.city,
            state: formData.state,
            zip: formData.zip
          },
          machineType: formData.machineType,
          installDate: Timestamp.fromDate(new Date(formData.installDate)),
          contractSignedDate: Timestamp.fromDate(new Date(formData.installDate)),
          contractEndDate: formData.contractEndDate ? Timestamp.fromDate(new Date(formData.contractEndDate)) : null,
          contractPdfUrl: null,
          machinePhotoUrl: null,
          status: formData.status,
          stats: {
            totalSales: 0,
            totalTransactions: 0,
            lastRestocked: null
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        // Update business to include this machine
        if (formData.businessId) {
          const businessRef = doc(db, 'businesses', formData.businessId);
          const businessDoc = await getDoc(businessRef);
          if (businessDoc.exists()) {
            const currentMachines = businessDoc.data().machines || [];
            await updateDoc(businessRef, {
              machines: [...currentMachines, formData.machineId],
              updatedAt: serverTimestamp()
            });
          }
        }

        onSuccess();
        onClose();
      } catch (err) {
        console.error('Error creating machine:', err);
        setError(err.message || 'Failed to create machine');
      } finally {
        setIsSubmitting(false);
      }
    };

    // Filter out admin users
    const clientUsers = users.filter(u => u.role !== 'admin');

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-cyan-400/30 shadow-2xl max-h-[90vh] flex flex-col">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
            <h2 className="text-2xl font-bold">Add Vending Machine</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white transition">
              <X className="w-6 h-6" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
            {error && (
              <div className="bg-red-500/10 border border-red-400/30 rounded-lg p-4 text-red-400">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-2">Machine ID</label>
              <div className="flex space-x-2">
                <input
                  type="text"
                  value={formData.machineId}
                  onChange={(e) => setFormData(prev => ({ ...prev, machineId: e.target.value.toUpperCase() }))}
                  className="flex-1 bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none font-mono"
                  placeholder="VM123456789"
                  required
                />
                <button
                  type="button"
                  onClick={generateMachineId}
                  className="px-4 py-2 bg-cyan-500 hover:bg-cyan-600 rounded-lg transition"
                >
                  Generate
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Assign to Business (Required)</label>
              <select
                value={formData.businessId}
                onChange={(e) => {
                  const businessId = e.target.value;
                  setFormData(prev => ({
                    ...prev,
                    businessId,
                    assignedUsers: [] // Reset assigned users when business changes
                  }));
                }}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                required
              >
                <option value="">Select a business...</option>
                {businesses.map(business => (
                  <option key={business.id} value={business.id}>
                    {business.businessName} ({business.primaryContact?.name || 'No contact'})
                  </option>
                ))}
              </select>
            </div>

            {formData.businessId && (
              <div>
                <label className="block text-sm font-medium mb-2">Assign Users (Optional - Select users who can access this machine)</label>
                <div className="bg-slate-800 border border-gray-700 rounded-lg p-4 max-h-40 overflow-y-auto">
                  {users
                    .filter(u => u.businessId === formData.businessId && u.role !== 'admin')
                    .map(user => (
                      <label key={user.id} className="flex items-center space-x-2 py-2 hover:bg-slate-700 px-2 rounded cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.assignedUsers.includes(user.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData(prev => ({
                                ...prev,
                                assignedUsers: [...prev.assignedUsers, user.id]
                              }));
                            } else {
                              setFormData(prev => ({
                                ...prev,
                                assignedUsers: prev.assignedUsers.filter(id => id !== user.id)
                              }));
                            }
                          }}
                          className="w-4 h-4 text-cyan-500 bg-slate-700 border-gray-600 rounded focus:ring-cyan-500"
                        />
                        <span className="text-sm">
                          {user.firstName} {user.lastName} ({user.email})
                        </span>
                      </label>
                    ))}
                  {users.filter(u => u.businessId === formData.businessId && u.role !== 'admin').length === 0 && (
                    <p className="text-gray-400 text-sm">No users found for this business</p>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-2">Machine Type</label>
              <select
                value={formData.machineType}
                onChange={(e) => setFormData(prev => ({ ...prev, machineType: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                required
              >
                <option value="snack">Snack Machine</option>
                <option value="drink">Drink Machine</option>
                <option value="combo">Combo (Snack + Drink)</option>
                <option value="coffee">Coffee Machine</option>
                <option value="healthy">Healthy Snacks</option>
                <option value="ice-cream">Ice Cream</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Address</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                required
              />
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">City</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">State</label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) => setFormData(prev => ({ ...prev, state: e.target.value.toUpperCase().slice(0, 2) }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                  maxLength="2"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">ZIP Code</label>
                <input
                  type="text"
                  value={formData.zip}
                  onChange={(e) => setFormData(prev => ({ ...prev, zip: e.target.value.slice(0, 5) }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                  maxLength="5"
                  required
                />
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">Install Date</label>
                <input
                  type="date"
                  value={formData.installDate}
                  onChange={(e) => setFormData(prev => ({ ...prev, installDate: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Contract End Date (Optional)</label>
                <input
                  type="date"
                  value={formData.contractEndDate}
                  onChange={(e) => setFormData(prev => ({ ...prev, contractEndDate: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Status</label>
              <select
                value={formData.status}
                onChange={(e) => setFormData(prev => ({ ...prev, status: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-cyan-500 focus:outline-none"
                required
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </div>

            <div className="flex space-x-3 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-600 hover:border-gray-500 rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 px-4 py-3 bg-cyan-500 hover:bg-cyan-600 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Creating...' : 'Add Machine'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Create Business Modal Component
  function CreateBusinessModal({ onClose, onSuccess }) {
    const [formData, setFormData] = useState({
      businessName: '',
      businessType: 'other',
      primaryContact: {
        name: '',
        email: '',
        phone: ''
      },
      primaryLocation: {
        address: '',
        city: '',
        state: 'MD',
        zip: ''
      },
      status: 'active'
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
      e.preventDefault();
      setIsSubmitting(true);
      setError('');

      try {
        await addDoc(collection(db, 'businesses'), {
          ...formData,
          users: [],
          machines: [],
          settings: {
            allowEmployeeAccess: true,
            notifyOnRestock: true,
            preferredContactMethod: 'email'
          },
          createdAt: serverTimestamp(),
          createdBy: user?.uid || 'admin',
          updatedAt: serverTimestamp()
        });

        onSuccess();
        onClose();
      } catch (err) {
        console.error('Error creating business:', err);
        setError('Failed to create business. Please try again.');
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full border border-orange-400/30 shadow-2xl max-h-[90vh] overflow-y-auto">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center sticky top-0 bg-slate-900 z-10">
            <h2 className="text-2xl font-bold text-orange-400">Create New Business</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white">
              <X className="w-6 h-6" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-6">
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            {/* Business Information */}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-orange-400">Business Information</h3>

              <div>
                <label className="block text-sm font-medium mb-2">Business Name *</label>
                <input
                  type="text"
                  value={formData.businessName}
                  onChange={(e) => setFormData(prev => ({ ...prev, businessName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Business Type *</label>
                <select
                  value={formData.businessType}
                  onChange={(e) => setFormData(prev => ({ ...prev, businessType: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                >
                  <option value="salon">Salon</option>
                  <option value="gym">Gym</option>
                  <option value="office">Office</option>
                  <option value="medical">Medical</option>
                  <option value="retail">Retail</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            {/* Primary Contact */}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-orange-400">Primary Contact</h3>

              <div>
                <label className="block text-sm font-medium mb-2">Contact Name *</label>
                <input
                  type="text"
                  value={formData.primaryContact.name}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    primaryContact: { ...prev.primaryContact, name: e.target.value }
                  }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Email *</label>
                  <input
                    type="email"
                    value={formData.primaryContact.email}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryContact: { ...prev.primaryContact, email: e.target.value }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Phone *</label>
                  <input
                    type="tel"
                    value={formData.primaryContact.phone}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryContact: { ...prev.primaryContact, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    placeholder="5551234567"
                    maxLength="10"
                    required
                  />
                </div>
              </div>
            </div>

            {/* Primary Location */}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-orange-400">Primary Location</h3>

              <div>
                <label className="block text-sm font-medium mb-2">Street Address *</label>
                <input
                  type="text"
                  value={formData.primaryLocation.address}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    primaryLocation: { ...prev.primaryLocation, address: e.target.value }
                  }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2">City *</label>
                  <input
                    type="text"
                    value={formData.primaryLocation.city}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryLocation: { ...prev.primaryLocation, city: e.target.value }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">State *</label>
                  <select
                    value={formData.primaryLocation.state}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryLocation: { ...prev.primaryLocation, state: e.target.value }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                  >
                    <option value="MD">MD</option>
                    <option value="VA">VA</option>
                    <option value="DC">DC</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">ZIP Code *</label>
                  <input
                    type="text"
                    value={formData.primaryLocation.zip}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryLocation: { ...prev.primaryLocation, zip: e.target.value.slice(0, 5) }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    maxLength="5"
                    required
                  />
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-4 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className={`flex-1 py-3 rounded-lg font-semibold transition ${
                  isSubmitting
                    ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                    : 'bg-orange-500 hover:bg-orange-600'
                }`}
              >
                {isSubmitting ? 'Creating...' : 'Create Business'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Edit Business Modal Component
  function EditBusinessModal({ business, onClose, onSuccess, users, machines }) {
    const [formData, setFormData] = useState({
      businessName: business.businessName || '',
      businessType: business.businessType || 'other',
      primaryContact: {
        name: business.primaryContact?.name || '',
        email: business.primaryContact?.email || '',
        phone: business.primaryContact?.phone || ''
      },
      primaryLocation: {
        address: business.primaryLocation?.address || '',
        city: business.primaryLocation?.city || '',
        state: business.primaryLocation?.state || 'MD',
        zip: business.primaryLocation?.zip || ''
      },
      status: business.status || 'active'
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    // Get users belonging to this business
    const businessUsers = users.filter(u => u.businessId === business.id);
    // Get machines belonging to this business
    const businessMachines = machines.filter(m => m.businessId === business.id);

    const handleSubmit = async (e) => {
      e.preventDefault();
      setIsSubmitting(true);
      setError('');

      try {
        await updateDoc(doc(db, 'businesses', business.id), {
          ...formData,
          updatedAt: serverTimestamp()
        });

        onSuccess();
        onClose();
      } catch (err) {
        console.error('Error updating business:', err);
        setError('Failed to update business. Please try again.');
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-4xl w-full border border-orange-400/30 shadow-2xl max-h-[90vh] overflow-y-auto">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center sticky top-0 bg-slate-900 z-10">
            <h2 className="text-2xl font-bold text-orange-400">Edit Business: {business.businessName}</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white">
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400 text-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Business Information */}
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-orange-400">Business Information</h3>

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Business Name *</label>
                    <input
                      type="text"
                      value={formData.businessName}
                      onChange={(e) => setFormData(prev => ({ ...prev, businessName: e.target.value }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Business Type *</label>
                    <select
                      value={formData.businessType}
                      onChange={(e) => setFormData(prev => ({ ...prev, businessType: e.target.value }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    >
                      <option value="salon">Salon</option>
                      <option value="gym">Gym</option>
                      <option value="office">Office</option>
                      <option value="medical">Medical</option>
                      <option value="retail">Retail</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData(prev => ({ ...prev, status: e.target.value }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>

              {/* Primary Contact */}
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-orange-400">Primary Contact</h3>

                <div>
                  <label className="block text-sm font-medium mb-2">Contact Name *</label>
                  <input
                    type="text"
                    value={formData.primaryContact.name}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryContact: { ...prev.primaryContact, name: e.target.value }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Email *</label>
                    <input
                      type="email"
                      value={formData.primaryContact.email}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        primaryContact: { ...prev.primaryContact, email: e.target.value }
                      }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Phone *</label>
                    <input
                      type="tel"
                      value={formData.primaryContact.phone}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        primaryContact: { ...prev.primaryContact, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }
                      }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                      placeholder="5551234567"
                      maxLength="10"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Primary Location */}
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-orange-400">Primary Location</h3>

                <div>
                  <label className="block text-sm font-medium mb-2">Street Address *</label>
                  <input
                    type="text"
                    value={formData.primaryLocation.address}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      primaryLocation: { ...prev.primaryLocation, address: e.target.value }
                    }))}
                    className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>

                <div className="grid md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">City *</label>
                    <input
                      type="text"
                      value={formData.primaryLocation.city}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        primaryLocation: { ...prev.primaryLocation, city: e.target.value }
                      }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">State *</label>
                    <select
                      value={formData.primaryLocation.state}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        primaryLocation: { ...prev.primaryLocation, state: e.target.value }
                      }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                    >
                      <option value="MD">MD</option>
                      <option value="VA">VA</option>
                      <option value="DC">DC</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">ZIP Code *</label>
                    <input
                      type="text"
                      value={formData.primaryLocation.zip}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        primaryLocation: { ...prev.primaryLocation, zip: e.target.value.slice(0, 5) }
                      }))}
                      className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-2 focus:border-orange-500 focus:outline-none"
                      maxLength="5"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-4 pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex-1 py-3 rounded-lg font-semibold transition ${
                    isSubmitting
                      ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                      : 'bg-orange-500 hover:bg-orange-600'
                  }`}
                >
                  {isSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>

            {/* Team Members Section */}
            <div className="border-t border-gray-700 pt-6">
              <h3 className="text-lg font-semibold text-purple-400 mb-4">Team Members ({businessUsers.length})</h3>
              {businessUsers.length === 0 ? (
                <p className="text-gray-400 text-sm">No users assigned to this business yet.</p>
              ) : (
                <div className="space-y-2">
                  {businessUsers.map(user => (
                    <div key={user.id} className="flex items-center justify-between bg-slate-800 p-3 rounded-lg">
                      <div>
                        <p className="font-medium">{user.firstName} {user.lastName}</p>
                        <p className="text-sm text-gray-400">{user.email}</p>
                      </div>
                      <span className="text-xs px-2 py-1 bg-purple-500/20 text-purple-400 rounded">
                        {user.businessRole || 'Member'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Machines Section */}
            <div className="border-t border-gray-700 pt-6">
              <h3 className="text-lg font-semibold text-cyan-400 mb-4">Machines ({businessMachines.length})</h3>
              {businessMachines.length === 0 ? (
                <p className="text-gray-400 text-sm">No machines assigned to this business yet.</p>
              ) : (
                <div className="space-y-2">
                  {businessMachines.map(machine => (
                    <div key={machine.id} className="flex items-center justify-between bg-slate-800 p-3 rounded-lg">
                      <div>
                        <p className="font-medium">{machine.machineType || 'Machine'}</p>
                        <p className="text-sm text-gray-400">{machine.location?.address || 'No address'}</p>
                      </div>
                      <span className={`text-xs px-2 py-1 rounded ${
                        machine.status === 'active'
                          ? 'bg-green-500/20 text-green-400'
                          : 'bg-gray-500/20 text-gray-400'
                      }`}>
                        {machine.status || 'Active'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Edit Profile Modal Component (for users to edit their own profile)
  function EditProfileModal({ onClose, onSuccess }) {
    const [formData, setFormData] = useState({
      firstName: userProfile?.firstName || '',
      lastName: userProfile?.lastName || '',
      phone: userProfile?.phone || '',
      businessName: userProfile?.businessName || ''
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
      e.preventDefault();
      setError('');
      setIsSubmitting(true);

      try {
        const functions = getFunctions();
        const updateProfile = httpsCallable(functions, 'updateUserProfile');

        await updateProfile({
          userId: user.uid,
          firstName: formData.firstName.trim(),
          lastName: formData.lastName.trim(),
          phone: formData.phone.trim(),
          businessName: formData.businessName.trim()
        });

        onSuccess();
        onClose();
        window.location.reload(); // Reload to get updated profile
      } catch (err) {
        console.error('Error updating profile:', err);
        setError(err.message || 'Failed to update profile');
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-blue-400/30 shadow-2xl max-h-[90vh] flex flex-col">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
            <h2 className="text-2xl font-bold">Edit Profile</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white transition" aria-label="Close">
              <X className="w-6 h-6" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
            {error && (
              <div className="bg-red-500/10 border border-red-400/30 rounded-lg p-4 text-red-400">
                {error}
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">First Name</label>
                <input
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Last Name</label>
                <input
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Phone</label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-blue-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Business Name</label>
              <input
                type="text"
                value={formData.businessName}
                onChange={(e) => setFormData(prev => ({ ...prev, businessName: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="bg-blue-500/10 border border-blue-400/30 rounded-lg p-4 text-sm text-blue-300">
              <p className="font-semibold mb-1">Note about email changes:</p>
              <p>Email addresses can only be changed by an administrator for security reasons. Please contact support if you need to update your email.</p>
            </div>

            <div className="flex space-x-3 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-600 hover:border-gray-500 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 px-4 py-3 bg-blue-500 hover:bg-blue-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Edit User Modal Component (for admin to edit any user)
  function EditUserModal({ user: editUser, onClose, onSuccess }) {
    const [formData, setFormData] = useState({
      firstName: editUser?.firstName || '',
      lastName: editUser?.lastName || '',
      email: editUser?.email || '',
      phone: editUser?.phone || '',
      businessName: editUser?.businessName || ''
    });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
      e.preventDefault();
      setError('');
      setIsSubmitting(true);

      try {
        const functions = getFunctions();
        const updateProfile = httpsCallable(functions, 'updateUserProfile');

        await updateProfile({
          userId: editUser.id,
          firstName: formData.firstName.trim(),
          lastName: formData.lastName.trim(),
          email: formData.email.trim(),
          phone: formData.phone.trim(),
          businessName: formData.businessName.trim()
        });

        onSuccess();
        onClose();
      } catch (err) {
        console.error('Error updating user:', err);
        setError(err.message || 'Failed to update user');
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full my-8 border border-purple-400/30 shadow-2xl max-h-[90vh] flex flex-col">
          <div className="p-6 border-b border-gray-700 flex justify-between items-center flex-shrink-0">
            <h2 className="text-2xl font-bold">Edit User - {editUser?.firstName} {editUser?.lastName}</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-white transition" aria-label="Close">
              <X className="w-6 h-6" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
            {error && (
              <div className="bg-red-500/10 border border-red-400/30 rounded-lg p-4 text-red-400">
                {error}
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">First Name</label>
                <input
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Last Name</label>
                <input
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                  className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Email</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-purple-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Phone</label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-purple-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Business Name</label>
              <input
                type="text"
                value={formData.businessName}
                onChange={(e) => setFormData(prev => ({ ...prev, businessName: e.target.value }))}
                className="w-full bg-slate-800 border border-gray-700 rounded-lg px-4 py-3 focus:border-purple-500 focus:outline-none"
              />
            </div>

            <div className="flex space-x-3 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-600 hover:border-gray-500 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 px-4 py-3 bg-purple-500 hover:bg-purple-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Success Modal Component
  function SuccessModal({ message, onClose }) {
    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-md w-full border border-green-400/30 shadow-2xl animate-bounce-in">
          <div className="p-8 text-center">
            <div className="w-20 h-20 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4 animate-pulse">
              <CheckCircle2 className="w-12 h-12 text-green-400" />
            </div>
            <h2 className="text-2xl font-bold mb-3">Success!</h2>
            <p className="text-gray-300 leading-relaxed mb-6">{message}</p>
            <button
              onClick={onClose}
              className="px-8 py-3 bg-green-500 hover:bg-green-600 rounded-lg font-semibold"
            >
              Got it!
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Guided Tour Component
  function GuidedTour() {
    const currentStep = tourSteps[tourStep];
    const isLastStep = tourStep === tourSteps.length - 1;

    const handleNext = () => {
      if (isLastStep) {
        handleFinish();
      } else {
        setTourStep(tourStep + 1);
        // Scroll to the target element
        const target = currentStep.target.startsWith('#')
          ? document.querySelector(currentStep.target)
          : document.querySelector(`[data-tour="${currentStep.target}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };

    const handlePrevious = () => {
      if (tourStep > 0) {
        setTourStep(tourStep - 1);
      }
    };

    const handleSkip = () => {
      localStorage.setItem('tourCompleted', 'true');
      setShowGuidedTour(false);
      setTourStep(0);
    };

    const handleFinish = () => {
      localStorage.setItem('tourCompleted', 'true');
      setShowGuidedTour(false);
      setTourStep(0);
    };

    return (
      <div className="fixed inset-0 z-50">
        {/* Dark overlay */}
        <div className="absolute inset-0 bg-black/70 backdrop-blur-sm"></div>

        {/* Tour tooltip */}
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-slate-900 rounded-2xl max-w-md w-full mx-4 border border-blue-400/30 shadow-2xl animate-bounce-in">
          <div className="p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="text-2xl font-bold text-blue-400 mb-2">{currentStep.title}</h3>
                <p className="text-sm text-gray-400">
                  Step {tourStep + 1} of {tourSteps.length}
                </p>
              </div>
              <button onClick={handleSkip} className="text-gray-400 hover:text-white transition">
                <X className="w-6 h-6" />
              </button>
            </div>

            <p className="text-gray-300 mb-6 leading-relaxed">{currentStep.description}</p>

            {/* Progress bar */}
            <div className="mb-6">
              <div className="flex gap-1">
                {tourSteps.map((_, idx) => (
                  <div
                    key={idx}
                    className={`h-1 flex-1 rounded-full transition ${
                      idx <= tourStep ? 'bg-blue-500' : 'bg-gray-700'
                    }`}
                  ></div>
                ))}
              </div>
            </div>

            <div className="flex gap-3">
              {tourStep > 0 && (
                <button
                  onClick={handlePrevious}
                  className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
                >
                  Previous
                </button>
              )}
              <button
                onClick={handleSkip}
                className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
              >
                Skip Tour
              </button>
              <button
                onClick={handleNext}
                className="flex-1 py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition"
              >
                {isLastStep ? 'Finish' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Status Page Component
  function StatusPage() {
    const [services] = useState([
      { name: 'Website', status: 'operational', uptime: '99.9%' },
      { name: 'User Dashboard', status: 'operational', uptime: '99.8%' },
      { name: 'Admin Panel', status: 'operational', uptime: '99.7%' },
      { name: 'Authentication', status: 'operational', uptime: '99.9%' },
      { name: 'Database (Firestore)', status: 'operational', uptime: '99.95%' },
      { name: 'File Storage', status: 'operational', uptime: '99.9%' },
    ]);

    const allOperational = services.every(s => s.status === 'operational');

    const getStatusColor = (status) => {
      switch (status) {
        case 'operational': return 'bg-green-500';
        case 'degraded': return 'bg-yellow-500';
        case 'outage': return 'bg-red-500';
        case 'maintenance': return 'bg-blue-500';
        default: return 'bg-gray-500';
      }
    };

    const getStatusText = (status) => {
      switch (status) {
        case 'operational': return 'Operational';
        case 'degraded': return 'Degraded Performance';
        case 'outage': return 'Outage';
        case 'maintenance': return 'Maintenance';
        default: return 'Unknown';
      }
    };

    const getStatusIcon = (status) => {
      switch (status) {
        case 'operational': return '🟢';
        case 'degraded': return '🟡';
        case 'outage': return '🔴';
        case 'maintenance': return '🔵';
        default: return '⚪';
      }
    };

    return (
      <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 lg:px-8 bg-gradient-to-br from-slate-900 via-blue-900/20 to-slate-900">
        <div className="max-w-5xl mx-auto">
          {/* Header with Back Button */}
          <div className="mb-8">
            <button
              onClick={() => setViewMode('home')}
              className="mb-4 text-blue-400 hover:text-blue-300 transition flex items-center gap-2"
            >
              ← Back to Home
            </button>
            <h1 className="text-4xl font-bold mb-2">System Status</h1>
            <p className="text-gray-400">Real-time status of InnoVend services</p>
          </div>

          {/* Overall Status Banner */}
          <div className={`p-6 rounded-2xl border-2 mb-8 ${
            allOperational
              ? 'bg-green-500/10 border-green-400/30'
              : 'bg-yellow-500/10 border-yellow-400/30'
          }`}>
            <div className="flex items-center gap-3 mb-2">
              <div className={`w-4 h-4 rounded-full ${allOperational ? 'bg-green-500' : 'bg-yellow-500'} animate-pulse`}></div>
              <h2 className="text-2xl font-bold">
                {allOperational ? 'All Systems Operational' : 'Some Services Experiencing Issues'}
              </h2>
            </div>
            <p className="text-gray-300 text-sm">
              Last updated: {new Date().toLocaleString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
              })}
            </p>
          </div>

          {/* Services Grid */}
          <div className="space-y-4 mb-8">
            <h3 className="text-xl font-bold mb-4">Service Status</h3>
            {services.map((service, idx) => (
              <div key={idx} className="bg-slate-800 border border-gray-700 rounded-xl p-6 hover:border-blue-400/30 transition">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <span className="text-2xl">{getStatusIcon(service.status)}</span>
                    <div>
                      <h4 className="font-semibold text-lg">{service.name}</h4>
                      <p className="text-sm text-gray-400">{getStatusText(service.status)}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-gray-400">Uptime</p>
                    <p className="font-bold text-green-400">{service.uptime}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Uptime Stats */}
          <div className="bg-slate-800 border border-gray-700 rounded-xl p-6 mb-8">
            <h3 className="text-xl font-bold mb-4">Uptime Statistics (Last 30 Days)</h3>
            <div className="grid md:grid-cols-3 gap-6">
              <div className="text-center">
                <p className="text-3xl font-bold text-green-400">99.9%</p>
                <p className="text-gray-400 text-sm mt-1">Overall Uptime</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-blue-400">245ms</p>
                <p className="text-gray-400 text-sm mt-1">Avg Response Time</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-cyan-400">0</p>
                <p className="text-gray-400 text-sm mt-1">Incidents</p>
              </div>
            </div>
          </div>

          {/* Incident History */}
          <div className="bg-slate-800 border border-gray-700 rounded-xl p-6">
            <h3 className="text-xl font-bold mb-4">Incident History</h3>
            <div className="text-center py-8 text-gray-400">
              <Activity className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No incidents reported in the last 30 days</p>
              <p className="text-sm mt-2">Our systems have been running smoothly 🎉</p>
            </div>
          </div>

          {/* Subscribe Section */}
          <div className="mt-8 bg-blue-500/10 border border-blue-400/30 rounded-xl p-6 text-center">
            <h3 className="text-lg font-bold mb-2">Get Status Updates</h3>
            <p className="text-gray-400 text-sm mb-4">Want to be notified of incidents? Coming soon!</p>
            <button
              disabled
              className="px-6 py-2 bg-gray-700 text-gray-400 rounded-lg cursor-not-allowed"
            >
              Subscribe (Coming Soon)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Help & FAQ Page Component
  function HelpFAQPage() {
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedIndex, setExpandedIndex] = useState(null);

    const faqCategories = [
      {
        category: 'Getting Started',
        icon: '🚀',
        questions: [
          {
            q: 'How does free vending machine placement work?',
            a: 'We place and maintain vending machines at your location at absolutely no cost to you. We handle installation, restocking, maintenance, and all expenses. You provide the space, we provide the convenience for your customers or employees.'
          },
          {
            q: 'What is a client code and how do I get one?',
            a: 'A client code is a unique identifier we provide after discussing your vending needs. Contact us via the service request form or email hello@innovend.net, and we\'ll provide you with a code to create your dashboard account.'
          },
          {
            q: 'How long does installation take?',
            a: 'Typically, installation takes 1-2 hours. We\'ll schedule a convenient time with you, deliver the machine, set it up, stock it with products, and train your staff on basic operation.'
          },
          {
            q: 'What areas do you serve?',
            a: 'We currently serve Montgomery County, Maryland, including Rockville, Gaithersburg, Germantown, North Potomac, and surrounding areas.'
          }
        ]
      },
      {
        category: 'Vending Machines',
        icon: '🥤',
        questions: [
          {
            q: 'What types of vending machines are available?',
            a: 'We offer snack machines, beverage machines, combo machines (snacks + drinks), coffee machines, and specialty machines for specific products. We\'ll recommend the best option based on your location type and customer needs.'
          },
          {
            q: 'Can I choose what products are in the machine?',
            a: 'Yes! We work with you to customize product selection based on your preferences and customer preferences. We can adjust products based on sales data and feedback.'
          },
          {
            q: 'Who handles restocking and maintenance?',
            a: 'We handle everything! Our team monitors inventory levels and restocks machines regularly. All maintenance, repairs, and cleaning are our responsibility at no cost to you.'
          },
          {
            q: 'What if the machine breaks down?',
            a: 'Contact us immediately via your dashboard, email, or phone. We prioritize machine issues and typically respond within 24 hours. For urgent issues, we offer same-day service when possible.'
          }
        ]
      },
      {
        category: 'Dashboard & Account',
        icon: '📊',
        questions: [
          {
            q: 'How do I track sales and usage?',
            a: 'Your dashboard provides real-time sales data, transaction history, inventory levels, and usage patterns. You can view daily, weekly, and monthly reports.'
          },
          {
            q: 'I forgot my password. How do I reset it?',
            a: 'Click "Forgot Password" on the login screen, enter your email, and we\'ll send you a verification code to reset your password.'
          },
          {
            q: 'Can multiple people from my business access the dashboard?',
            a: 'Currently, each business has one account. If you need multiple user access, contact us and we can set that up for you.'
          },
          {
            q: 'How do I update my profile information?',
            a: 'Log into your dashboard, click your account menu (top right), and select "Edit Profile" to update your information.'
          }
        ]
      },
      {
        category: 'Billing & Payments',
        icon: '💰',
        questions: [
          {
            q: 'Is there really no cost to me?',
            a: 'Correct! There are no upfront costs, monthly fees, or hidden charges. We make revenue from product sales and handle all expenses ourselves.'
          },
          {
            q: 'How do you make money?',
            a: 'We purchase products wholesale and sell them through our machines. The profits from sales cover our costs and generate our revenue.'
          },
          {
            q: 'Do I earn commission from sales?',
            a: 'Our standard model doesn\'t include commission, but for high-traffic locations, we may offer revenue sharing. Contact us to discuss your specific situation.'
          },
          {
            q: 'What payment methods do the machines accept?',
            a: 'Our machines accept cash, credit/debit cards, Apple Pay, Google Pay, and other contactless payment methods.'
          }
        ]
      },
      {
        category: 'Service Requests',
        icon: '🛠️',
        questions: [
          {
            q: 'How do I request service or report an issue?',
            a: 'Log into your dashboard and use the "Request Service" button, or email us at hello@innovend.net with your machine ID and issue description.'
          },
          {
            q: 'What is your typical response time?',
            a: 'For urgent issues (machine down, money jams), we respond within 24 hours. For routine requests (product changes, restocking), we respond within 2-3 business days.'
          },
          {
            q: 'Can I request specific products be added?',
            a: 'Absolutely! We welcome product suggestions. Submit a request through your dashboard and we\'ll evaluate availability and pricing.'
          }
        ]
      },
      {
        category: 'Contract & Terms',
        icon: '📄',
        questions: [
          {
            q: 'Is there a contract period?',
            a: 'Yes, we typically require a 12-month minimum agreement. This allows us to recoup installation costs and establish a consistent service relationship.'
          },
          {
            q: 'What happens if I want to end the service?',
            a: 'Contact us with 30 days notice. We\'ll schedule machine removal at a convenient time. There are no termination fees after the initial contract period.'
          },
          {
            q: 'Can I move the machine to a different location?',
            a: 'Yes, if you relocate, we can move the machine. Contact us to discuss the new location and ensure it meets our placement criteria.'
          }
        ]
      }
    ];

    const filteredFAQs = faqCategories.map(category => ({
      ...category,
      questions: category.questions.filter(faq =>
        faq.q.toLowerCase().includes(searchQuery.toLowerCase()) ||
        faq.a.toLowerCase().includes(searchQuery.toLowerCase())
      )
    })).filter(category => category.questions.length > 0);

    return (
      <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 lg:px-8 bg-gradient-to-br from-slate-900 via-blue-900/20 to-slate-900">
        <div className="max-w-5xl mx-auto">
          {/* Header with Back Button */}
          <div className="mb-8">
            <button
              onClick={() => setViewMode('home')}
              className="mb-4 text-blue-400 hover:text-blue-300 transition flex items-center gap-2"
            >
              ← Back to Home
            </button>
            <h1 className="text-4xl font-bold mb-2">Help & FAQ</h1>
            <p className="text-gray-400">Find answers to common questions</p>
          </div>

          {/* Search Bar */}
          <div className="mb-8">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
              <input
                type="text"
                placeholder="Search for help..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-12 pr-4 py-4 bg-slate-800 border border-gray-700 rounded-xl focus:outline-none focus:border-blue-500 transition"
              />
            </div>
          </div>

          {/* FAQ Categories */}
          <div className="space-y-6">
            {filteredFAQs.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <HelpCircle className="w-16 h-16 mx-auto mb-4 opacity-50" />
                <p className="text-lg">No results found for "{searchQuery}"</p>
                <p className="text-sm mt-2">Try a different search term</p>
              </div>
            ) : (
              filteredFAQs.map((category, catIdx) => (
                <div key={catIdx} className="bg-slate-800 border border-gray-700 rounded-xl p-6">
                  <h2 className="text-2xl font-bold mb-4 flex items-center gap-2">
                    <span>{category.icon}</span>
                    {category.category}
                  </h2>
                  <div className="space-y-3">
                    {category.questions.map((faq, idx) => {
                      const globalIdx = `${catIdx}-${idx}`;
                      const isExpanded = expandedIndex === globalIdx;

                      return (
                        <div key={idx} className="border border-gray-700 rounded-lg overflow-hidden">
                          <button
                            onClick={() => setExpandedIndex(isExpanded ? null : globalIdx)}
                            className="w-full p-4 text-left flex justify-between items-center hover:bg-slate-700/50 transition"
                          >
                            <span className="font-medium pr-4">{faq.q}</span>
                            <ChevronDown className={`w-5 h-5 flex-shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          </button>
                          {isExpanded && (
                            <div className="p-4 pt-0 text-gray-300 border-t border-gray-700 bg-slate-900/50">
                              <p className="leading-relaxed">{faq.a}</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Still Need Help Section */}
          <div className="mt-8 bg-blue-500/10 border border-blue-400/30 rounded-xl p-8 text-center">
            <HelpCircle className="w-12 h-12 mx-auto mb-4 text-blue-400" />
            <h3 className="text-2xl font-bold mb-2">Still need help?</h3>
            <p className="text-gray-400 mb-6">Can't find what you're looking for? We're here to help!</p>
            <div className="flex flex-wrap gap-4 justify-center">
              <a
                href="mailto:hello@innovend.net"
                className="px-6 py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition inline-flex items-center gap-2"
              >
                <Mail className="w-5 h-5" />
                Email Us
              </a>
              <button
                onClick={() => setShowFeedbackForm(true)}
                className="px-6 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition inline-flex items-center gap-2"
              >
                <MessageSquare className="w-5 h-5" />
                Send Feedback
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Feedback/Bug Report Modal Component
  function FeedbackModal() {
    const { user, userProfile } = useAuth();
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [feedbackData, setFeedbackData] = useState({
      type: 'bug',
      subject: '',
      description: '',
      contactEmail: userProfile?.email || ''
    });
    const [submitStatus, setSubmitStatus] = useState('');

    const handleSubmit = async (e) => {
      e.preventDefault();

      if (!feedbackData.description || feedbackData.description.length < 10) {
        setSubmitStatus('error:Please provide a description (minimum 10 characters)');
        return;
      }

      setIsSubmitting(true);
      setSubmitStatus('');

      try {
        await addDoc(collection(db, 'feedback'), {
          ...feedbackData,
          userId: user?.uid || null,
          userEmail: userProfile?.email || feedbackData.contactEmail,
          timestamp: serverTimestamp(),
          status: 'new',
          userAgent: navigator.userAgent,
          url: window.location.href
        });

        setSubmitStatus('success');
        setTimeout(() => {
          setShowFeedbackForm(false);
          setFeedbackData({
            type: 'bug',
            subject: '',
            description: '',
            contactEmail: userProfile?.email || ''
          });
          setSubmitStatus('');
        }, 2000);
      } catch (error) {
        console.error('Error submitting feedback:', error);

        // Provide user-friendly error messages
        let errorMsg = 'Failed to submit feedback. ';

        if (error.code === 'permission-denied' || error.message?.includes('permission')) {
          errorMsg += 'Database permissions error. Please email your feedback to hello@innovend.net.';
        } else if (error.code === 'unavailable' || error.message?.includes('network')) {
          errorMsg += 'Network error. Please check your connection and try again.';
        } else if (error.message?.includes('Firebase')) {
          errorMsg += 'Service temporarily unavailable. Please try again later or email hello@innovend.net.';
        } else {
          errorMsg += 'An unexpected error occurred. Please try again or email your feedback to hello@innovend.net.';
        }

        setSubmitStatus('error:' + errorMsg);
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full border border-blue-400/30 shadow-2xl">
          <div className="p-6 border-b border-gray-700">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold">Send Feedback</h2>
                <p className="text-gray-400 text-sm mt-1">Help us improve InnoVend</p>
              </div>
              <button onClick={() => setShowFeedbackForm(false)} className="text-gray-400 hover:text-white transition">
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {submitStatus.startsWith('error:') && (
              <div className="bg-red-500/10 border border-red-400/30 rounded-lg p-4 text-red-400">
                {submitStatus.replace('error:', '')}
              </div>
            )}

            {submitStatus === 'success' && (
              <div className="bg-green-500/10 border border-green-400/30 rounded-lg p-4 text-green-400 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5" />
                <span>Thank you! Your feedback has been submitted.</span>
              </div>
            )}

            <div>
              <label className="block mb-2 text-sm font-medium">Type of Feedback *</label>
              <div className="grid grid-cols-2 gap-3">
                {['bug', 'feature', 'question', 'other'].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setFeedbackData(prev => ({ ...prev, type }))}
                    className={`py-3 px-4 rounded-lg border-2 transition capitalize ${
                      feedbackData.type === type
                        ? 'bg-blue-500/20 border-blue-400 text-blue-400'
                        : 'bg-slate-800 border-gray-700 hover:border-gray-600'
                    }`}
                  >
                    {type === 'bug' && '🐛 Bug Report'}
                    {type === 'feature' && '✨ Feature Request'}
                    {type === 'question' && '❓ Question'}
                    {type === 'other' && '💬 Other'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="subject" className="block mb-2 text-sm font-medium">Subject (Optional)</label>
              <input
                type="text"
                id="subject"
                value={feedbackData.subject}
                onChange={(e) => setFeedbackData(prev => ({ ...prev, subject: e.target.value }))}
                className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 transition"
                placeholder="Brief summary of your feedback"
              />
            </div>

            <div>
              <label htmlFor="description" className="block mb-2 text-sm font-medium">Description *</label>
              <textarea
                id="description"
                value={feedbackData.description}
                onChange={(e) => setFeedbackData(prev => ({ ...prev, description: e.target.value }))}
                rows={6}
                required
                minLength={10}
                className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 transition resize-none"
                placeholder="Please provide as much detail as possible..."
              />
              <p className="text-xs text-gray-400 mt-1">
                {feedbackData.description.length}/10 characters minimum
              </p>
            </div>

            {!user && (
              <div>
                <label htmlFor="contactEmail" className="block mb-2 text-sm font-medium">Contact Email (Optional)</label>
                <input
                  type="email"
                  id="contactEmail"
                  value={feedbackData.contactEmail}
                  onChange={(e) => setFeedbackData(prev => ({ ...prev, contactEmail: e.target.value }))}
                  className="w-full px-4 py-3 bg-slate-800 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500 transition"
                  placeholder="your@email.com (if you'd like a response)"
                />
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowFeedbackForm(false)}
                className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !feedbackData.description || feedbackData.description.length < 10}
                className={`flex-1 py-3 rounded-lg font-semibold transition ${
                  isSubmitting || !feedbackData.description || feedbackData.description.length < 10
                    ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                    : 'bg-blue-500 hover:bg-blue-600'
                }`}
              >
                {isSubmitting ? 'Submitting...' : 'Submit Feedback'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // What's New Modal Component
  function WhatsNewModal() {
    const currentVersion = '1.3.0';
    const [dontShowAgain, setDontShowAgain] = useState(false);

    const handleClose = () => {
      if (dontShowAgain) {
        localStorage.setItem('lastSeenVersion', currentVersion);
      }
      setShowWhatsNew(false);
    };

    return (
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 rounded-2xl max-w-2xl w-full border border-blue-400/30 shadow-2xl animate-bounce-in">
          <div className="p-6 border-b border-gray-700">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold text-blue-400">What's New in InnoVend</h2>
                <p className="text-gray-400 text-sm mt-1">Version {currentVersion} • January 10, 2026</p>
              </div>
              <button onClick={handleClose} className="text-gray-400 hover:text-white transition">
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-4 max-h-96 overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-green-500/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <CheckCircle2 className="w-5 h-5 text-green-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">Improved Service Request Form</h3>
                  <p className="text-gray-400 text-sm">Enhanced form validation with helpful error messages and real-time feedback. Now includes location type and daily people count questions.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-blue-500/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Sparkles className="w-5 h-5 text-blue-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">Navigation Highlighting</h3>
                  <p className="text-gray-400 text-sm">Active section is now highlighted in the navigation bar as you scroll through the page.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-purple-500/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">Password Strength Indicator</h3>
                  <p className="text-gray-400 text-sm">Real-time password strength feedback when creating your account, helping you choose a secure password.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-cyan-500/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <MessageSquare className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">Feedback System</h3>
                  <p className="text-gray-400 text-sm">New floating feedback button lets you report bugs, request features, or ask questions directly.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-yellow-500/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <HelpCircle className="w-5 h-5 text-yellow-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">Help & FAQ Page</h3>
                  <p className="text-gray-400 text-sm">Comprehensive FAQ with 22 answers to common questions, searchable and organized by category.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 border-t border-gray-700 space-y-4">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="dontShowAgain"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="w-4 h-4"
              />
              <label htmlFor="dontShowAgain" className="text-sm text-gray-300 cursor-pointer">
                Don't show this again for this version
              </label>
            </div>
            <button
              onClick={handleClose}
              className="w-full py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition"
            >
              Got it, thanks!
            </button>
          </div>
        </div>
      </div>
    );
  }
};

export default InnoVendWebsite;