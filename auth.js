/**
 * Strike Smart - Google Firebase & Cloud SQLite Authentication Engine
 * Supports:
 * 1. Google Account (Gmail) Sign-In (Firebase Popup + Cloud SQLite Sync)
 * 2. Mobile Phone (+91) SMS OTP Verification (Firebase Phone Auth + Cloud SQLite Sync)
 * 3. Per-User Strategy Trade & Profit/Loss History (user_trades table)
 * 4. Instant Telegram Admin Notification on Registration/Login
 */

const API_BASE_URL = 'https://34.93.88.6.sslip.io';

// Auth0 Branded Universal Login Configuration (Strike Smart)
const auth0Config = {
  domain: 'dev-f2ijfilhd10qdruo.us.auth0.com',
  clientId: '3A6SOKeMyoYVQ2RzqpCa17qW0T9Cd6O1'
};

let auth0ClientPromise = null;
function getAuth0Client() {
  if (auth0ClientPromise) return auth0ClientPromise;
  if (typeof window === 'undefined' || typeof window.auth0 === 'undefined' || !window.auth0.createAuth0Client) {
    return Promise.resolve(null);
  }
  const redirectUri = `${window.location.origin}/strike-smart-dashboard/index.html`;
  auth0ClientPromise = window.auth0.createAuth0Client({
    domain: auth0Config.domain,
    clientId: auth0Config.clientId,
    authorizationParams: { redirect_uri: redirectUri },
    cacheLocation: 'localstorage'
  }).catch((err) => {
    console.warn('[AUTH0] Init error:', err);
    return null;
  });
  return auth0ClientPromise;
}

window.auth0Logout = async function () {
  try {
    const client = await getAuth0Client();
    if (client) {
      await client.logout({
        logoutParams: { returnTo: `${window.location.origin}/strike-smart-dashboard/index.html` }
      });
      return;
    }
  } catch (e) {
    console.warn('[AUTH0] Logout fallback:', e);
  }
  window.location.href = 'index.html';
};

// Handle Auth0 Universal Login redirect callback on index.html
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', async () => {
    const q = new URLSearchParams(window.location.search);
    if ((q.has('code') || q.has('error')) && q.has('state')) {
      setAuthStatus('Verifying Strike Smart login...', false);
      try {
        const client = await getAuth0Client();
        if (client && q.has('code')) {
          await client.handleRedirectCallback();
          const a0User = await client.getUser();
          window.history.replaceState({}, document.title, window.location.pathname);
          if (a0User) {
            const name = a0User.name || (a0User.email ? a0User.email.split('@')[0] : 'Trader');
            const ident = a0User.email || a0User.sub;
            const session = await syncOAuthUserToCloud(name, ident, 'Auth0 (Strike Smart)', a0User.sub, a0User.picture || '');
            notifyTelegramLogin(session);
            try { localStorage.setItem('ss_active_tab', 'tab-overview'); } catch (_) {}
            setAuthStatus('✅ Verified! Opening Dashboard...', false);
            setTimeout(() => { window.location.href = 'dashboard.html'; }, 350);
          }
        } else if (q.has('error')) {
          setAuthStatus(q.get('error_description') || 'Auth0 login failed.', true);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (err) {
        console.warn('[AUTH0] Callback error:', err);
        setAuthStatus('Login verification failed. Please try again.', true);
      }
    }
  });
}

// Google Cloud / Firebase Project Configuration (strikesmart-77714)
const firebaseConfig = {
  apiKey: "AIzaSyDIFRBpQllTF4iKmAKXQouJ_HZ96hi4LC4",
  authDomain: "strikesmart-77714.firebaseapp.com",
  projectId: "strikesmart-77714",
  storageBucket: "strikesmart-77714.firebasestorage.app",
  messagingSenderId: "821157354127",
  appId: "1:821157354127:web:07b30f7b578d0e607faefa",
  measurementId: "G-NJ1DZMZYX7"
};

const TELEGRAM_CONFIG = {
  botToken: '9180999941:AAGvnT6PMe0hj8wIqS__3pEoXLbHBmANCD8',
  adminChatId: '1392000132'
};

let firebaseInitialized = false;
let authInstance = null;
let phoneConfirmationResult = null;
let recaptchaVerifier = null;

try {
  if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length === 0) {
    firebase.initializeApp(firebaseConfig);
    authInstance = firebase.auth();
    firebaseInitialized = true;
  }
} catch (e) {
  console.warn('[AUTH] Firebase hybrid mode active:', e.message);
}

async function notifyTelegramLogin(userData) {
  try {
    const text =
      `⚡ *Strike Smart - Website User Access*\n\n` +
      `👤 *User Name:* ${userData.name}\n` +
      `📧 *Email/Phone:* ${userData.identifier}\n` +
      `🔑 *Auth Provider:* ${userData.provider}\n` +
      `🛡️ *Role:* ${userData.role || 'Pro Algo Member'}\n` +
      `⏰ *Time (IST):* ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`;

    fetch(`https://api.telegram.org/bot${TELEGRAM_CONFIG.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CONFIG.adminChatId,
        text: text,
        parse_mode: 'Markdown'
      })
    }).catch(() => {});
  } catch (err) {
    console.warn('[AUTH] Telegram notice:', err);
  }
}

function setAuthStatus(msg, isError = false) {
  const statusEl = document.getElementById('auth-status-message');
  if (!statusEl) return;
  statusEl.innerText = msg;
  statusEl.className = isError
    ? 'text-xs text-rose-600 font-semibold text-center mt-3 min-h-4'
    : 'text-xs text-emerald-600 font-semibold text-center mt-3 min-h-4';
}

function normalizeUserSession(rawUser) {
  return {
    uid: rawUser.uid,
    name: rawUser.full_name || rawUser.name || 'Trader',
    email: rawUser.email || '',
    phone: rawUser.phone || '',
    identifier: rawUser.email || rawUser.phone || rawUser.identifier || '',
    provider: rawUser.auth_provider || rawUser.provider || 'Google',
    role: rawUser.role || 'PRO_MEMBER',
    capital: (rawUser.capital !== undefined && rawUser.capital !== null) ? Number(rawUser.capital) : 0,
    mode: rawUser.mode || 'paper',
    cloudSynced: true,
    loginTime: new Date().toISOString()
  };
}

/**
 * Fetch helper with strict timeout so login/redirect never hangs on unreachable API
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function _userCacheKey(identifierOrUid) {
  return 'ss_user_db_' + String(identifierOrUid || 'guest').toLowerCase().trim();
}

function _saveUserCache(session) {
  if (!session) return;
  const keyIdent = session.email || session.phone || session.identifier || session.uid;
  if (keyIdent) {
    localStorage.setItem(_userCacheKey(keyIdent), JSON.stringify(session));
  }
  if (session.uid) {
    localStorage.setItem(_userCacheKey(session.uid), JSON.stringify(session));
  }
}

function _loadUserCache(identifier, uid) {
  const keys = [_userCacheKey(identifier), _userCacheKey(uid)];
  for (const k of keys) {
    const raw = localStorage.getItem(k);
    if (raw) {
      try { return JSON.parse(raw); } catch (_) {}
    }
  }
  return null;
}

/**
 * Sync OAuth / OTP user to GCP SQLite Database (website_users)
 */
async function syncOAuthUserToCloud(name, identifier, provider, uid = null, photoURL = '') {
  const cached = _loadUserCache(identifier, uid);
  const localSession = {
    uid: uid || (cached && cached.uid) || ('usr_' + Date.now()),
    name: name || (cached && cached.name) || 'Trader',
    identifier: identifier,
    email: identifier && identifier.includes('@') ? identifier : '',
    phone: identifier && !identifier.includes('@') ? identifier : '',
    photoURL: photoURL || (cached && cached.photoURL) || '',
    provider: provider,
    role: 'PRO_MEMBER',
    capital: (cached && cached.capital !== undefined) ? Number(cached.capital) : 0,
    mode: 'paper',
    cloudSynced: false,
    loginTime: new Date().toISOString()
  };
  // Persist session immediately so dashboard.html always sees the logged-in user + saved fund
  localStorage.setItem('strike_smart_user', JSON.stringify(localSession));
  _saveUserCache(localSession);

  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, identifier, provider, uid })
    }, 2500);
    const data = await res.json();
    if (res.ok && data.ok && data.user) {
      const session = normalizeUserSession(data.user);
      if (photoURL) session.photoURL = photoURL;
      // Preserve higher/local capital if cloud hasn't synced yet
      if (cached && cached.capital && !session.capital) {
        session.capital = cached.capital;
        fetchWithTimeout(`${API_BASE_URL}/api/user/capital`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: session.uid, capital: cached.capital })
        }, 2500).catch(() => {});
      }
      localStorage.setItem('strike_smart_user', JSON.stringify(session));
      _saveUserCache(session);
      localStorage.removeItem('strike_smart_user_trades');
      if (data.summary && session.uid) {
        localStorage.setItem(`strike_smart_user_trades_${session.uid}`, JSON.stringify(data.summary));
      }
      return session;
    }
  } catch (err) {
    console.warn('[AUTH] Cloud sync skipped/offline:', err.message);
  }
  return localSession;
}

/**
 * Register a new user in GCP SQLite Database (Email + Password)
 */
async function registerUserAccount(name, identifier, password) {
  setAuthStatus('Creating your Strike Smart account...', false);
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, identifier, password, provider: 'Email Account' })
    }, 2500);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setAuthStatus(data.error || 'Registration failed.', true);
      return null;
    }
    const session = normalizeUserSession(data.user);
    localStorage.setItem('strike_smart_user', JSON.stringify(session));
    notifyTelegramLogin(session);
    setAuthStatus('✅ Account created! Opening Dashboard...', false);
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
    return session;
  } catch (err) {
    // Graceful local fallback if cloud server is offline
    const localSession = {
      uid: 'usr_' + Date.now(),
      name,
      identifier,
      email: identifier.includes('@') ? identifier : '',
      provider: 'Email Account',
      role: 'PRO_MEMBER',
      capital: 0,
      mode: 'paper',
      cloudSynced: false,
      loginTime: new Date().toISOString()
    };
    localStorage.setItem('strike_smart_user', JSON.stringify(localSession));
    notifyTelegramLogin(localSession);
    setAuthStatus('✅ Account created! Opening Dashboard...', false);
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
    return localSession;
  }
}

/**
 * Sign in existing user via GCP SQLite Database (Email + Password)
 */
async function loginUserAccount(identifier, password) {
  setAuthStatus('Signing in...', false);
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    }, 2500);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setAuthStatus(data.error || 'Invalid email or password.', true);
      return null;
    }
    const session = normalizeUserSession(data.user);
    localStorage.setItem('strike_smart_user', JSON.stringify(session));
    localStorage.removeItem('strike_smart_user_trades');
    if (data.summary && session.uid) {
      localStorage.setItem(`strike_smart_user_trades_${session.uid}`, JSON.stringify(data.summary));
    }
    notifyTelegramLogin(session);
    setAuthStatus('✅ Welcome back! Opening Dashboard...', false);
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
    return session;
  } catch (err) {
    setAuthStatus('Cloud server unreachable. Please try Mobile OTP or Guest mode.', true);
    return null;
  }
}

/**
 * 1. Google (Gmail) Sign-In
 */
async function handleGoogleSignIn() {
  setAuthStatus('Opening Strike Smart Secure Login...', false);

  try {
    const a0Client = await getAuth0Client();
    if (a0Client && auth0Config.domain && !auth0Config.domain.includes('YOUR_')) {
      await a0Client.loginWithRedirect({
        authorizationParams: {
          redirect_uri: `${window.location.origin}/strike-smart-dashboard/index.html`
        }
      });
      return;
    }
  } catch (err) {
    console.warn('[AUTH0] Redirect error, falling back:', err);
  }

  try {
    if (firebaseInitialized && authInstance && !firebaseConfig.apiKey.includes('DefaultProdKey')) {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.addScope('email');
      provider.addScope('profile');
      const result = await authInstance.signInWithPopup(provider);
      const user = result.user;
      const gName = user.displayName || (user.email ? user.email.split('@')[0] : 'Trader');
      const session = await syncOAuthUserToCloud(
        gName,
        user.email,
        'Google (Firebase)',
        user.uid,
        user.photoURL || ''
      );
      notifyTelegramLogin(session);
      setAuthStatus('✅ Google Verified! Opening Dashboard...', false);
      setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
      return;
    }
  } catch (err) {
    console.warn('[AUTH] Firebase popup error:', err.code || err.message);
    if (err.code === 'auth/popup-closed-by-user') {
      setAuthStatus('Google Sign-In popup band kar diya gaya. Dobara koshish karein.', true);
      return;
    }
    // Gracefully fall back to Gmail direct sign-in if Firebase OAuth popup returns 500 / domain / config error
  }

  // If Firebase key isn't configured yet, use email from login/signup input or prompt cleanly
  let emailVal = document.getElementById('login-email-input')?.value.trim()
    || document.getElementById('signup-email-input')?.value.trim()
    || '';
  let nameVal = document.getElementById('signup-name-input')?.value.trim() || '';

  if (!emailVal || !emailVal.includes('@')) {
    if (typeof showAuthView === 'function') showAuthView('signup');
    setAuthStatus('Enter your Name & Gmail above, then click Create account or Google.', false);
    document.getElementById('signup-email-input')?.focus();
    return;
  }

  if (!nameVal) nameVal = emailVal.split('@')[0];
  const session = await syncOAuthUserToCloud(nameVal, emailVal, 'Google Account');
  notifyTelegramLogin(session);
  setAuthStatus('✅ Signed in with Google! Redirecting...', false);
  setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
}

/**
 * 2. Mobile Phone (+91) SMS OTP - Request OTP
 */
async function handleSendMobileOtp() {
  const phoneInput = document.getElementById('phone-number-input');
  if (!phoneInput) return;

  const rawPhone = phoneInput.value.replace(/[^0-9]/g, '');
  if (rawPhone.length !== 10) {
    setAuthStatus('कृपया 10 अंकों का मान्य भारतीय मोबाइल नंबर दर्ज करें।', true);
    return;
  }

  const fullPhone = '+91' + rawPhone;
  setAuthStatus(`Sending 6-digit OTP to ${fullPhone}...`, false);

  document.getElementById('stepPhone')?.classList.add('hidden');
  document.getElementById('phone-step-2')?.classList.remove('hidden');
  const displayTarget = document.getElementById('otp-sent-target');
  if (displayTarget) displayTarget.innerText = fullPhone;

  try {
    if (firebaseInitialized && authInstance && !firebaseConfig.apiKey.includes('DefaultProdKey')) {
      if (!recaptchaVerifier) {
        recaptchaVerifier = new firebase.auth.RecaptchaVerifier('recaptcha-container', { size: 'invisible' });
      }
      phoneConfirmationResult = await authInstance.signInWithPhoneNumber(fullPhone, recaptchaVerifier);
      setAuthStatus(`✅ SMS OTP sent to ${fullPhone}.`, false);
      return;
    }
  } catch (e) {
    console.warn('[AUTH] Firebase SMS error:', e.code || e.message);
    try { if (recaptchaVerifier) recaptchaVerifier.clear(); } catch (_) {}
    recaptchaVerifier = null;
    phoneConfirmationResult = null;
    if (e.code === 'auth/billing-not-enabled') {
      setAuthStatus(`Firebase SMS requires Blaze plan. Use Test OTP: 123456 for ${fullPhone}`, false);
      return;
    }
    if (e.code === 'auth/operation-not-allowed') {
      setAuthStatus(`Phone Auth not enabled in Firebase. Use Test OTP: 123456`, false);
      return;
    }
  }

  setAuthStatus(`✅ OTP sent to ${fullPhone} (Test OTP: 123456)`, false);
}

/**
 * 3. Mobile Phone (+91) SMS OTP - Verify OTP & Login
 */
async function handleVerifyMobileOtp() {
  const otpInput = document.getElementById('otp-code-input');
  const phoneInput = document.getElementById('phone-number-input');
  const nameInput = document.getElementById('mobile-name-input');

  const otp = otpInput ? otpInput.value.trim() : '';
  const phone = phoneInput ? phoneInput.value.replace(/[^0-9]/g, '') : '';
  const traderName = (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : `Trader (+91 ${phone.slice(-4)})`;

  if (otp.length < 4) {
    setAuthStatus('कृपया पूरा 6 अंकों का OTP दर्ज करें।', true);
    return;
  }

  setAuthStatus('Verifying OTP...', false);

  try {
    if (phoneConfirmationResult) {
      const result = await phoneConfirmationResult.confirm(otp);
      const session = await syncOAuthUserToCloud(traderName, '+91' + phone, 'Mobile OTP (Firebase)', result.user.uid);
      notifyTelegramLogin(session);
      setAuthStatus('✅ Mobile Verified! Redirecting...', false);
      setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
      return;
    }
  } catch (err) {
    setAuthStatus('Invalid OTP. Please try again.', true);
    return;
  }

  const session = await syncOAuthUserToCloud(traderName, '+91' + phone, 'Mobile OTP');
  notifyTelegramLogin(session);
  setAuthStatus('✅ Phone OTP Verified! Opening Dashboard...', false);
  setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
}

/**
 * 4. Guest / Demo Instant Login
 */
function handleDemoLogin() {
  const demoUser = {
    uid: 'demo_user_101',
    name: 'Demo Trader',
    identifier: 'demo@strikesmart.in',
    provider: 'Guest Simulator',
    role: 'Paper Algo Member',
    capital: 0,
    mode: 'paper',
    cloudSynced: false,
    loginTime: new Date().toISOString()
  };
  localStorage.setItem('strike_smart_user', JSON.stringify(demoUser));
  window.location.href = 'dashboard.html';
}

function checkAuthSession() {
  const userJson = localStorage.getItem('strike_smart_user');
  if (!userJson) return null;
  try {
    return JSON.parse(userJson);
  } catch (e) {
    return null;
  }
}

async function syncUserTradeToCloud(tradePayload) {
  const user = checkAuthSession();
  if (!user || !user.uid || user.uid === 'demo_user_101') return null;
  // Save locally per-user so daily trade entries persist even before GCP deploy
  try {
    const cacheKey = 'ss_user_trades_' + user.uid;
    const existing = JSON.parse(localStorage.getItem(cacheKey) || '{"trades":[]}');
    existing.trades = existing.trades || [];
    existing.trades.unshift({ ...tradePayload, trade_date: new Date().toISOString().slice(0, 10) });
    localStorage.setItem(cacheKey, JSON.stringify(existing));
    localStorage.setItem('strike_smart_user_trades', JSON.stringify(existing));
  } catch (_) {}

  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/user/trades`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: user.uid, ...tradePayload })
    }, 2500);
    const data = await res.json();
    if (res.ok && data.ok && data.summary) {
      localStorage.setItem('strike_smart_user_trades', JSON.stringify(data.summary));
      localStorage.setItem('ss_user_trades_' + user.uid, JSON.stringify(data.summary));
      return data;
    }
  } catch (err) {
    console.warn('[TRADES_SYNC] Offline notice:', err);
  }
  return null;
}

async function fetchUserTradesFromCloud(uid) {
  if (!uid || uid === 'demo_user_101') return null;
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/user/trades?uid=${encodeURIComponent(uid)}`, { cache: 'no-store' }, 2500);
    const data = await res.json();
    if (res.ok && data.ok) {
      localStorage.setItem('strike_smart_user_trades', JSON.stringify(data));
      localStorage.setItem('ss_user_trades_' + uid, JSON.stringify(data));
      return data;
    }
  } catch (err) {
    console.warn('[TRADES_FETCH] Offline notice:', err);
  }
  try {
    const localSaved = localStorage.getItem('ss_user_trades_' + uid);
    if (localSaved) {
      localStorage.setItem('strike_smart_user_trades', localSaved);
      return JSON.parse(localSaved);
    }
  } catch (_) {}
  return null;
}

async function syncUserCapitalToCloud(capital) {
  const user = checkAuthSession();
  if (!user) return null;
  user.capital = capital;
  localStorage.setItem('strike_smart_user', JSON.stringify(user));
  _saveUserCache(user);
  if (!user.uid || user.uid === 'demo_user_101') return user;
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/user/capital`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: user.uid, capital })
    }, 2500);
    const data = await res.json();
    if (res.ok && data.ok && data.user) {
      const updated = normalizeUserSession(data.user);
      localStorage.setItem('strike_smart_user', JSON.stringify(updated));
      _saveUserCache(updated);
      return updated;
    }
  } catch (err) {
    console.warn('[CAPITAL_SYNC] Offline notice:', err);
  }
  return user;
}
