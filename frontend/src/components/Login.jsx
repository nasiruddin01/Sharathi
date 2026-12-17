import { useState } from 'react';
import { api } from '../lib/api';
import RiverbornMark from './RiverbornMark';

const inputClass =
  'px-4 py-3 bg-black/20 border border-white/10 rounded-lg text-sm text-frost outline-none focus:border-lime transition-colors';

function Field({ label, ...props }) {
  return (
    <label className="flex flex-col gap-2 text-xs text-mist/80">
      {label}
      <input required className={inputClass} {...props} />
    </label>
  );
}

/** Sign in for everyone; sign up creates a new organization with the person as its admin. */
function Login({ onSuccess, allowSignup }) {
  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState({ organization: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isSignup = mode === 'signup';
  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const body = isSignup ? form : { email: form.email, password: form.password };
      await api(isSignup ? '/api/auth/signup' : '/api/auth/login', { method: 'POST', body });
      onSuccess();
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(isSignup ? 'signin' : 'signup');
    setError('');
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-midnight p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm flex flex-col gap-5 p-8 rounded-2xl border border-border bg-surface-panel"
      >
        <div className="flex items-center gap-3">
          <RiverbornMark size={38} className="rounded-[10px]" />
          <h1 className="text-xl font-bold text-frost">{isSignup ? 'Create your organization' : 'Sign in to Sharathi'}</h1>
        </div>
        {isSignup && (
          <Field label="Organization name" value={form.organization} onChange={update('organization')} autoFocus />
        )}
        <Field
          label="Email"
          type="text"
          value={form.email}
          onChange={update('email')}
          autoComplete="username"
          autoFocus={!isSignup}
        />
        <Field
          label={isSignup ? 'Password (at least 10 characters)' : 'Password'}
          type="password"
          value={form.password}
          onChange={update('password')}
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          minLength={isSignup ? 10 : undefined}
        />
        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-3 bg-lime text-forest rounded-lg text-sm font-semibold disabled:opacity-60"
        >
          {loading ? 'Please wait...' : isSignup ? 'Create organization' : 'Sign in'}
        </button>
        {allowSignup && (
          <button type="button" onClick={switchMode} className="text-xs text-mist/70 hover:text-frost">
            {isSignup ? 'Already have an account? Sign in' : 'New here? Create an organization'}
          </button>
        )}
      </form>
    </main>
  );
}

export default Login;
