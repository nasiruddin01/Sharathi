import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { channelMeta } from '../lib/channels';

const inputClass =
  'px-3 py-2 bg-black/20 border border-white/10 rounded-lg text-xs text-frost outline-none focus:border-lime transition-colors';
const buttonClass =
  'px-3 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 border border-border text-frost disabled:opacity-60';

function CreateOrganization({ onCreated }) {
  const empty = { name: '', adminEmail: '', adminPassword: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/orgs', { method: 'POST', body: form });
      setForm(empty);
      onCreated();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="p-6 rounded-2xl border border-border bg-surface-panel flex flex-col gap-3">
      <h2 className="text-base text-frost font-semibold">New organization</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <input required placeholder="Organization name" value={form.name} onChange={update('name')} className={inputClass} />
        <input required placeholder="Admin email" value={form.adminEmail} onChange={update('adminEmail')} className={inputClass} />
        <input
          required
          type="password"
          minLength={10}
          placeholder="Admin password (10+ characters)"
          autoComplete="new-password"
          value={form.adminPassword}
          onChange={update('adminPassword')}
          className={inputClass}
        />
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <button type="submit" disabled={busy} className="self-start px-4 py-2 bg-lime text-forest rounded-lg text-xs font-semibold disabled:opacity-60">
        Create organization
      </button>
    </form>
  );
}

/** Sets the first admin of an organization that has none, or resets the admin's password. */
function AdminCredentials({ org, onDone }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const hasAdmin = Boolean(org.adminEmail);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    try {
      if (hasAdmin) {
        await api(`/api/admin/orgs/${org.id}/admin/password`, { method: 'POST', body: { password } });
      } else {
        await api(`/api/admin/orgs/${org.id}/admin`, { method: 'POST', body: { email, password } });
      }
      setOpen(false);
      setPassword('');
      onDone();
    } catch (err) {
      setError(err.message);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={buttonClass}>
        {hasAdmin ? 'Reset password' : 'Add admin'}
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      {!hasAdmin && (
        <input required placeholder="Admin email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      )}
      <input
        required
        type="password"
        minLength={10}
        autoComplete="new-password"
        placeholder="New password (10+)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={inputClass}
      />
      <button type="submit" className={buttonClass}>Save</button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-mist/70 hover:text-frost">Cancel</button>
      {error && <p role="alert" className="w-full text-xs text-red-400">{error}</p>}
    </form>
  );
}

function OrganizationRow({ org, onChange, onError }) {
  const isActive = org.status === 'active';
  const channels = Object.entries(org.channels);

  const setStatus = async () => {
    try {
      await api(`/api/admin/orgs/${org.id}`, { method: 'PATCH', body: { status: isActive ? 'suspended' : 'active' } });
      onChange();
    } catch (err) {
      onError(err.message);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${org.name}? Its accounts are disconnected and all its data is deleted. This cannot be undone.`)) return;
    try {
      const result = await api(`/api/admin/orgs/${org.id}`, { method: 'DELETE' });
      if (result.warnings?.length) onError(result.warnings.join(' '));
      onChange();
    } catch (err) {
      onError(err.message);
    }
  };

  return (
    <li className="py-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-frost">{org.name}</span>
            {org.isDefault && <span className="text-[10px] px-2 py-0.5 rounded-full bg-lime/15 text-lime">default</span>}
            <span className={`text-[10px] px-2 py-0.5 rounded-full ${isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
              {org.status}
            </span>
          </div>
          <div className="text-[11px] text-mist/60 mt-1">
            Admin: {org.adminEmail || 'none yet'} · Created {new Date(org.createdAt).toLocaleDateString()}
          </div>
          <div className="text-[11px] text-mist/60 mt-1">
            {channels.length
              ? channels.map(([id, count]) => `${channelMeta(id).label} ${count}`).join(' · ')
              : 'No accounts connected'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminCredentials org={org} onDone={onChange} />
          <button onClick={setStatus} className={buttonClass}>{isActive ? 'Suspend' : 'Activate'}</button>
          {!org.isDefault && (
            <button onClick={remove} className="px-3 py-2 rounded-lg text-xs font-semibold text-red-300 hover:bg-red-500/10">
              Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/** The platform owner's view: organizations only, never their conversations. */
function SuperAdmin() {
  const [organizations, setOrganizations] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api('/api/admin/orgs')
      .then((data) => setOrganizations(data.organizations))
      .catch((err) => setError(err.message));
  }, []);
  useEffect(load, [load]);

  return (
    <main className="flex-1 flex flex-col gap-6 p-6 md:p-8 max-w-[1000px] mx-auto w-full overflow-y-auto">
      <CreateOrganization onCreated={load} />
      <section className="p-6 rounded-2xl border border-border bg-surface-panel">
        <h2 className="text-base text-frost font-semibold">Organizations</h2>
        <p className="text-xs text-mist/60 mt-1">
          Suspended organizations cannot sign in and their agents stay silent. Conversations are visible only to each organization's admin.
        </p>
        {error && (
          <p role="alert" className="mt-3 text-xs text-red-400">
            {error} <button onClick={() => setError('')} className="underline">Dismiss</button>
          </p>
        )}
        {organizations === null ? (
          <p className="py-6 text-xs text-mist/60">Loading...</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {organizations.map((org) => (
              <OrganizationRow key={org.id} org={org} onChange={load} onError={setError} />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default SuperAdmin;
