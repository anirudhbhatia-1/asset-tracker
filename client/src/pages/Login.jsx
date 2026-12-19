import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Mail, Lock, Loader2, Eye, EyeOff } from 'lucide-react';
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import api from '../api/axiosInstance';
import { getGoogleButtonWidth, getGoogleLoginError, isGoogleLoginConfigured } from '../utils/googleAuth';
import { getPostLoginPath } from '../utils/redirect';
import { loginErrorMessage } from '../utils/authErrors';

const Login = ({ googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID }) => {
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
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || isGoogleSubmitting) return;
    if (!email || !password) {
      setFormError('Please enter both email and password');
      return;
    }
    
    setFormError(null);
    setGoogleError(null);
    setIsSubmitting(true);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(loginErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleGoogleSuccess = async ({ credential }) => {
    if (isGoogleSubmitting || isSubmitting) return;
    setFormError(null);
    setGoogleError(null);
    setIsGoogleSubmitting(true);
    try {
      const res = await api.post('/google/login', { credential }, { skipAuthRedirect: true });
      const { token, user } = res.data.data;
      loginWithToken(token, user);
      navigate(from, { replace: true });
    } catch (err) {
      setGoogleError(getGoogleLoginError(err.response?.status, err.response?.data?.message));
    } finally {
      setIsGoogleSubmitting(false);
    }
  };
  return (
    <main className="min-h-dvh grid place-items-center bg-base p-4 sm:p-8 bg-[radial-gradient(var(--theme-border)_1px,transparent_1px)] bg-size-[22px_22px]">
      <div className="w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_16px_56px_rgb(15_30_65/0.09)]">
        <header className="flex items-center gap-3 px-5 sm:px-8 py-5 border-b border-dashed border-border">
          <img src="/logo.png" alt="" className="size-10 object-contain rounded-xl dark:bg-white dark:p-1" />
          <div>
            <div className="font-bold text-lg tracking-tight text-primary">Thinkvibes</div>
            <div className="text-xs text-secondary">Asset Management</div>
          </div>
          <div aria-hidden="true" className="ml-auto w-14 h-8 opacity-65 bg-[repeating-linear-gradient(90deg,var(--theme-text-primary)_0_2px,transparent_2px_5px,var(--theme-text-primary)_5px_6px,transparent_6px_8px,var(--theme-text-primary)_8px_12px,transparent_12px_15px)]" />
        </header>
        <div className="px-5 py-6 sm:p-8">
          <h1 className="text-2xl font-bold text-primary tracking-tight mb-5">Sign in</h1>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="text-sm font-medium text-primary ml-1" htmlFor="email">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary" />
              <input
                id="email" name="email" autoCapitalize="none" spellCheck={false}
                type="email"
                value={email}
                onChange={e => { setEmail(e.target.value); setFormError(null); }}
                placeholder="you@company.com"
                autoComplete="username"
                className="w-full pl-10 pr-4 py-3 bg-base/50 border border-border rounded-xl text-primary placeholder:text-secondary focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/50 transition duration-200"
                required
              />
            </div>
          </div>
          
          <div className="space-y-2">
            <label className="text-sm font-medium text-primary ml-1" htmlFor="password">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary" />
              <input
                id="password" name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => { setPassword(e.target.value); setFormError(null); }}
                aria-invalid={formError ? true : undefined}
                aria-describedby={formError ? 'login-error' : undefined}
                className="w-full pl-10 pr-12 py-3 bg-base/50 border border-border rounded-xl text-primary placeholder:text-secondary focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/50 transition duration-200"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-controls="password"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 size-11 inline-flex items-center justify-center rounded-lg text-secondary hover:text-primary hover:bg-raised transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          {formError && (
            <div id="login-error" role="alert" className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger">
              {formError}
            </div>
          )}
          <button
            type="submit"
            disabled={isSubmitting || isGoogleSubmitting}
            className="w-full flex items-center justify-center gap-2 py-3 bg-accent hover:bg-accent/90 text-on-accent rounded-xl font-semibold shadow-sm active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed transition duration-200 mt-4"
          >
            {isSubmitting ? <><Loader2 aria-hidden="true" className="size-5 animate-spin" />Signing in…</> : 'Sign In'}
          </button>
        </form>
        {isGoogleLoginEnabled && googleStatus === 'failed' && (
          <div role="status" className="mt-5 text-sm text-secondary text-center">
            Google sign-in is unavailable.
            <button type="button" className="px-2 text-accent underline underline-offset-2"
              onClick={() => { setGoogleError(null); setGoogleStatus('loading'); }}>Retry</button>
          </div>
        )}
        {isGoogleLoginEnabled && googleStatus !== 'failed' && (
        <GoogleOAuthProvider clientId={googleClientId}
          onScriptLoadSuccess={() => setGoogleStatus('ready')}
          onScriptLoadError={() => setGoogleStatus('failed')}>
        <div className="mt-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-px bg-border" />
            <span className="text-xs text-secondary font-medium px-2">OR</span>
            <div className="flex-1 h-px bg-border" />
          </div>
          {googleError && (
            <div role="alert" className="mb-3 p-3 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger">
              {googleError}
            </div>
          )}
          <div
            className={`flex justify-center transition-opacity ${isGoogleSubmitting ? 'pointer-events-none opacity-60' : ''}`}
            inert={isSubmitting || isGoogleSubmitting}
            aria-busy={isGoogleSubmitting}
          >
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => {
                setIsGoogleSubmitting(false);
                setGoogleError('Google sign-in failed. Please try again.');
              }}
              theme="outline"
              size="large"
              text="signin_with_google"
              shape="rectangular"
              width={googleButtonWidth}
            />
          </div>
          <p className="text-center text-sm text-secondary mt-3" aria-live="polite">
            {googleStatus === 'loading' ? 'Loading Google sign-in…' :
              isGoogleSubmitting ? 'Signing in with Google…' : 'Use a Google account that your admin has approved.'}
          </p>
        </div>
        </GoogleOAuthProvider>
        )}
      </div>
      </div>
    </main>
  );
};
export default Login;
