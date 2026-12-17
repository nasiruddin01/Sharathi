import { useState } from 'react';
import { api } from '../lib/api';
import RiverbornMark from './RiverbornMark';

function Login({ onSuccess }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api('/api/auth/login', { method: 'POST', body: { password } });
      onSuccess();
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-midnight p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm flex flex-col gap-5 p-8 rounded-2xl border border-border bg-surface-panel"
      >
        <div className="flex items-center gap-3">
          <RiverbornMark size={38} className="rounded-[10px]" />
          <h1 className="text-xl font-bold text-frost">Sign in to Sharathi</h1>
        </div>
        <label className="flex flex-col gap-2 text-xs text-mist/80">
          Admin password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
            className="px-4 py-3 bg-black/20 border border-white/10 rounded-lg text-sm text-frost outline-none focus:border-lime transition-colors"
          />
        </label>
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
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}

export default Login;
