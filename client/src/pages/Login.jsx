import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Mail, LockKeyhole, Loader2, Eye, EyeOff, ArrowRight, Sun, Moon, ChevronDown, CircleAlert } from 'lucide-react';
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import api from '../api/axiosInstance';
import { getGoogleButtonWidth, getGoogleLoginError, isGoogleLoginConfigured } from '../utils/googleAuth';
import { getPostLoginPath, takeReturnPath } from '../utils/redirect';
import { loginErrorMessage } from '../utils/authErrors';
import { useTheme } from '../context/ThemeContext';
import DeviceArtwork from '../components/login/DeviceArtwork';
import './Login.css';

const Login = ({ googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID }) => {
  const { theme, toggleTheme } = useTheme();
  const [capsLock, setCapsLock] = useState(false);
  const busyRef = useRef(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleError, setGoogleError] = useState(null);
  // Sign-in failures are shown inline (role="alert") next to the form.
  const [formError, setFormError] = useState(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [googleButtonWidth, setGoogleButtonWidth] = useState(() => (
    getGoogleButtonWidth(typeof window === 'undefined' ? undefined : window.innerWidth)
  ));
  const busy = isSubmitting || isGoogleSubmitting;
  const { login, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Back to the page that required sign-in, query string included.
  const from = getPostLoginPath(location.state?.from);
  const isGoogleLoginEnabled = isGoogleLoginConfigured(googleClientId);
  const [googleStatus, setGoogleStatus] = useState('loading');
  useEffect(() => {
    if (!isGoogleLoginEnabled || googleStatus !== 'loading') return;
    const timer = setTimeout(() => setGoogleStatus('failed'), 10000);
    return () => clearTimeout(timer);
  }, [isGoogleLoginEnabled, googleStatus]);
  useEffect(() => {
    const updateGoogleButtonWidth = () => setGoogleButtonWidth(getGoogleButtonWidth(window.innerWidth));
    window.addEventListener('resize', updateGoogleButtonWidth);
    return () => window.removeEventListener('resize', updateGoogleButtonWidth);
  }, []);
  // Back to the page they opened or, after an expired session, were on.
  const goAfterLogin = signedInUser => {
    const remembered = takeReturnPath(signedInUser?.id);
    navigate(from !== '/' ? from : remembered || '/', { replace: true });
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!email || !password) {
      setFormError('Please enter both email and password');
      return;
    }

    busyRef.current = true;
    setFormError(null);
    setGoogleError(null);
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      goAfterLogin(JSON.parse(sessionStorage.getItem('user') || 'null'));
    } catch (err) {
      setFormError(loginErrorMessage(err));
    } finally {
      busyRef.current = false;
      setIsSubmitting(false);
    }
  };
  const handleGoogleSuccess = async ({ credential }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setFormError(null);
    setGoogleError(null);
    setIsGoogleSubmitting(true);
    try {
      const res = await api.post('/google/login', { credential }, { skipAuthRedirect: true });
      const { token, user } = res.data.data;
      loginWithToken(token, user);
      goAfterLogin(user);
    } catch (err) {
      setGoogleError(getGoogleLoginError(err.response?.status, err.response?.data?.message));
    } finally {
      busyRef.current = false;
      setIsGoogleSubmitting(false);
    }
  };
  return (
    <main className="sign-in">
      <section className="sign-in__workspace" aria-labelledby="sign-in-title">
        <header className="sign-in__header">
          <div className="sign-in__brand">
            <img src="/logo.png" alt="" width="42" height="42" />
            Thinkvibes
          </div>
          <button type="button" className="sign-in__theme"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </header>
        <div className="sign-in__content">
          <h1 id="sign-in-title">Welcome back</h1>
          <p className="sign-in__intro">Sign in to your AssetTrack workspace.</p>

          <form onSubmit={handleSubmit} aria-busy={busy}>
            <div>
              <label htmlFor="email">Email</label>
              <div className="sign-in__field">
                <Mail size={19} aria-hidden="true" />
                <input id="email" name="email" type="email" autoComplete="username"
                  autoCapitalize="none" spellCheck={false} placeholder="you@company.com"
                  value={email} onChange={event => { setEmail(event.target.value); setFormError(null); }}
                  aria-describedby={formError ? 'login-error' : undefined} required readOnly={busy} />
              </div>
            </div>
            <div>
              <label htmlFor="password">Password</label>
              <div className="sign-in__field">
                <LockKeyhole size={19} aria-hidden="true" />
                <input id="password" name="password" type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password" autoCapitalize="none" spellCheck={false}
                  placeholder="Enter your password" value={password}
                  onChange={event => { setPassword(event.target.value); setFormError(null); }}
                  onKeyUp={event => setCapsLock(event.getModifierState('CapsLock'))}
                  onBlur={() => setCapsLock(false)} aria-describedby={formError ? 'login-error' : undefined}
                  required readOnly={busy} />
                <button type="button" onClick={() => setShowPassword(current => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'} aria-controls="password">
                  {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
              {capsLock && <p role="status" className="mt-2 text-sm text-warning">Caps Lock is on.</p>}
            </div>
            {formError && (
              <div role="alert" id="login-error" className="sign-in__error">
                <CircleAlert aria-hidden="true" size={18} />{formError}
              </div>
            )}
            <button type="submit" disabled={busy} className="sign-in__submit">
              {isSubmitting ? <><Loader2 aria-hidden="true" size={18} className="animate-spin" />Signing in…</>
                : <>Sign in <ArrowRight size={19} aria-hidden="true" /></>}
            </button>
          </form>

          {isGoogleLoginEnabled && googleStatus === 'failed' && (
            <div role="status" className="sign-in__retry">
              Google sign-in is unavailable.
              <button type="button" disabled={busy}
                onClick={() => { setGoogleError(null); setGoogleStatus('loading'); }}>Retry</button>
            </div>
          )}
          {isGoogleLoginEnabled && googleStatus !== 'failed' && (
            <GoogleOAuthProvider clientId={googleClientId}
              onScriptLoadSuccess={() => setGoogleStatus('ready')}
              onScriptLoadError={() => setGoogleStatus('failed')}>
              <div className="sign-in__divider">or</div>
              {googleError && <div role="alert" className="sign-in__error">{googleError}</div>}
              <div inert={busy} aria-busy={isGoogleSubmitting} className="sign-in__google">
                <GoogleLogin onSuccess={handleGoogleSuccess}
                  onError={() => setGoogleError('Google sign-in failed. Please try again.')}
                  theme={theme === 'dark' ? 'filled_black' : 'outline'}
                  size="large" text="signin_with_google" shape="pill" width={googleButtonWidth} />
              </div>
              {googleStatus === 'loading' && <p role="status" className="text-center text-sm text-secondary">Loading Google sign-in…</p>}
              {isGoogleSubmitting && <p role="status" className="text-center text-sm text-secondary">Signing in with Google…</p>}
            </GoogleOAuthProvider>
          )}
          <details className="sign-in__help">
            <summary>Need help signing in? <ChevronDown size={15} aria-hidden="true" /></summary>
            <p>Ask your IT administrator to reset your password or unlock your account.
              {isGoogleLoginEnabled && ' For Google sign-in, use the work account approved by your administrator.'}</p>
          </details>
        </div>
        <footer>Thinkvibes <span aria-hidden="true">/</span> IT Asset Management</footer>
      </section>
      <div className="sign-in__art" aria-hidden="true">
        <DeviceArtwork />
      </div>
    </main>
  );
};

export default Login;
