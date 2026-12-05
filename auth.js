/**
 * Strike Smart - Real Cloud Authentication & User Trade Ledger Engine
 * Connects to GCP SQLite Backend (trades.db) for:
 * 1. User Registration & Sign-In (Email / +91 Mobile + Password)
 * 2. Persistent User Database (website_users table)
 * 3. Per-User Strategy Trade & Profit/Loss History (user_trades table)
 * 4. Instant Telegram Admin Notification on Registration/Login
 */

const API_BASE_URL = (typeof window !== 'undefined' && window.location.protocol === 'https:')
  ? 'https://34-93-88-6.sslip.io'
  : 'http://34.93.88.6:8080';

const TELEGRAM_CONFIG = {
  botToken: '9180999941:AAGvnT6PMe0hj8wIqS__3pEoXLbHBmANCD8',
  adminChatId: '1392000132'
};

/**
 * Send Instant Telegram Notification when user signs up or logs in
 */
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
    ? 'text-xs text-rose-600 font-semibold text-center mt-2 min-h-4'
    : 'text-xs text-emerald-600 font-semibold text-center mt-2 min-h-4';
}

function normalizeUserSession(rawUser) {
  return {
    uid: rawUser.uid,
    name: rawUser.full_name || rawUser.name || 'Trader',
    email: rawUser.email || '',
    phone: rawUser.phone || '',
    identifier: rawUser.email || rawUser.phone || rawUser.identifier || '',
    provider: rawUser.auth_provider || rawUser.provider || 'Email/Mobile',
    role: rawUser.role || 'PRO_MEMBER',
    capital: rawUser.capital || 200000,
    mode: rawUser.mode || 'paper',
    cloudSynced: true,
    loginTime: new Date().toISOString()
  };
}

/**
 * Register a new user in GCP SQLite Database
 */
async function registerUserAccount(name, identifier, password) {
  setAuthStatus('Creating your Strike Smart account...', false);
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, identifier, password, provider: 'Website Account' })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setAuthStatus(data.error || 'Registration failed.', true);
      return null;
    }
    const session = normalizeUserSession(data.user);
    localStorage.setItem('strike_smart_user', JSON.stringify(session));
    notifyTelegramLogin(session);
    setAuthStatus('✅ Account created! Opening dashboard...', false);
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
    return session;
  } catch (err) {
    setAuthStatus('Cloud server unreachable. Please check server status or try Demo mode.', true);
    return null;
  }
}

/**
 * Sign in existing user via GCP SQLite Database
 */
async function loginUserAccount(identifier, password) {
  setAuthStatus('Verifying credentials...', false);
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setAuthStatus(data.error || 'Invalid email/mobile or password.', true);
      return null;
    }
    const session = normalizeUserSession(data.user);
    localStorage.setItem('strike_smart_user', JSON.stringify(session));
    if (data.summary) {
      localStorage.setItem('strike_smart_user_trades', JSON.stringify(data.summary));
    }
    notifyTelegramLogin(session);
    setAuthStatus('✅ Signed in! Redirecting to Dashboard...', false);
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
    return session;
  } catch (err) {
    setAuthStatus('Cloud server unreachable. Please check server status or try Demo mode.', true);
    return null;
  }
}

/**
 * Handle Unified Auth Form Submit (Sign In or Sign Up)
 */
async function handleAuthFormSubmit(mode) {
  const identifierEl = document.getElementById('auth-identifier-input');
  const passwordEl = document.getElementById('auth-password-input');
  const nameEl = document.getElementById('auth-name-input');

  const identifier = identifierEl ? identifierEl.value.trim() : '';
  const password = passwordEl ? passwordEl.value : '';
  const name = nameEl ? nameEl.value.trim() : '';

  if (!identifier || !password) {
    setAuthStatus('कृपया Email/Mobile और Password दर्ज करें।', true);
    return;
  }
  if (mode === 'register') {
    if (!name) {
      setAuthStatus('कृपया अपना पूरा नाम दर्ज करें।', true);
      return;
    }
    await registerUserAccount(name, identifier, password);
  } else {
    await loginUserAccount(identifier, password);
  }
}

/**
 * Guest / Demo Instant Login
 */
function handleDemoLogin() {
  const demoUser = {
    uid: 'demo_user_101',
    name: 'Demo Trader',
    identifier: 'demo@strikesmart.in',
    provider: 'Guest Simulator',
    role: 'Paper Algo Member',
    capital: 200000,
    mode: 'paper',
    cloudSynced: false,
    loginTime: new Date().toISOString()
  };
  localStorage.setItem('strike_smart_user', JSON.stringify(demoUser));
  window.location.href = 'dashboard.html';
}

/**
 * Check existing authentication session on dashboard/index load
 */
function checkAuthSession() {
  const userJson = localStorage.getItem('strike_smart_user');
  if (!userJson) return null;
  try {
    return JSON.parse(userJson);
  } catch (e) {
    return null;
  }
}

/**
 * Record a strategy trade for the logged-in user in GCP SQLite Database
 */
async function syncUserTradeToCloud(tradePayload) {
  const user = checkAuthSession();
  if (!user || !user.uid || user.uid === 'demo_user_101') {
    return null;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/user/trades`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: user.uid, ...tradePayload })
    });
    const data = await res.json();
    if (res.ok && data.ok && data.summary) {
      localStorage.setItem('strike_smart_user_trades', JSON.stringify(data.summary));
      return data;
    }
  } catch (err) {
    console.warn('[TRADES_SYNC] Offline notice:', err);
  }
  return null;
}

/**
 * Fetch user's real trade & P&L history from GCP SQLite Database
 */
async function fetchUserTradesFromCloud(uid) {
  if (!uid || uid === 'demo_user_101') return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/user/trades?uid=${encodeURIComponent(uid)}`, {
      cache: 'no-store'
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      localStorage.setItem('strike_smart_user_trades', JSON.stringify(data));
      return data;
    }
  } catch (err) {
    console.warn('[TRADES_FETCH] Offline notice:', err);
  }
  return null;
}
