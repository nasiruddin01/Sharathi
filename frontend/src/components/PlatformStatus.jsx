import { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api';
import { ChannelBadge } from '../lib/channels';
import { connectWhatsApp } from '../lib/whatsappSignup';

function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] text-mist/60">{label}</div>
        <div className="text-[11px] font-mono text-mist/90 break-all select-all">{value}</div>
      </div>
      <button
        onClick={copy}
        className="px-2.5 py-1 rounded-md text-[10px] font-semibold bg-white/5 hover:bg-white/10 text-frost border border-white/10"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

const buttonClass =
  'px-3.5 py-2 bg-white/10 hover:bg-white/15 border border-border text-frost rounded-lg text-xs font-semibold transition-colors disabled:opacity-60';

/** WhatsApp connects in Meta's popup on this page instead of a redirect. */
function EmbeddedConnect({ channel, isConnected, onConnected, onError }) {
  const [busy, setBusy] = useState(false);
  const run = async (existingAppNumber) => {
    setBusy(true);
    onError('');
    try {
      const result = await connectWhatsApp(channel.embeddedSignup, { existingAppNumber });
      onConnected(result);
    } catch (err) {
      onError(err.message);
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <button onClick={() => run(false)} disabled={busy} className={buttonClass}>
        {busy ? 'Waiting for Meta...' : isConnected ? 'Add number' : 'Connect'}
      </button>
      <button
        onClick={() => run(true)}
        disabled={busy}
        className="text-[10px] text-mist/60 hover:text-frost disabled:opacity-60"
      >
        Number already on WhatsApp Business app?
      </button>
    </div>
  );
}

function ChannelRow({ channel, onDisconnect, onConnected, onError }) {
  const { accounts, setupNeeded } = channel;
  const isConnected = accounts.some((account) => !account.managedByEnv);
  // Tokens from .env are not checked against the platform, so do not claim they work.
  const status = isConnected
    ? 'Connected'
    : accounts.length
      ? 'Set up by the platform team'
      : setupNeeded || !channel.canConnect
        ? 'Not available yet'
        : 'Ready to connect';

  return (
    <li className="py-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <ChannelBadge id={channel.id} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-frost">{channel.label}</div>
          <div className={`text-[11px] ${isConnected ? 'text-emerald-400' : 'text-mist/60'}`}>
            {status}
            {channel.kind === 'comment' && ' · post comments only'}
          </div>
        </div>
        {channel.canConnect && channel.embeddedSignup && (
          <EmbeddedConnect channel={channel} isConnected={isConnected} onConnected={onConnected} onError={onError} />
        )}
        {channel.canConnect && !channel.embeddedSignup && (
          <a
            href={`/api/platforms/${channel.id}/connect`}
            className={buttonClass}
          >
            {isConnected ? 'Reconnect' : 'Connect'}
          </a>
        )}
      </div>

      {accounts.map((account) => (
        <div key={account.accountId} className="ml-11 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-frost truncate">{account.name}</span>
            {account.managedByEnv ? (
              <span className="text-[10px] text-mist/60">Managed by platform</span>
            ) : (
              <button
                onClick={() => onDisconnect(channel, account)}
                className="text-[11px] text-red-400 hover:text-red-300"
              >
                Disconnect
              </button>
            )}
          </div>
          {account.warning && <p className="text-[11px] text-amber-300 break-words">{account.warning}</p>}
        </div>
      ))}

      <details className="ml-11 group">
        <summary className="text-[11px] text-mist/60 hover:text-frost cursor-pointer">Setup details</summary>
        <div className="mt-2 flex flex-col gap-2">
          {setupNeeded && (
            <p className="text-[11px] text-amber-300 break-words">
              The platform team has not finished setting up {channel.label} on this server yet.
            </p>
          )}
          <CopyRow label="Webhook URL" value={channel.webhookUrl} />
          {channel.redirectUri && <CopyRow label="OAuth redirect URL" value={channel.redirectUri} />}
        </div>
      </details>
    </li>
  );
}

function PlatformStatus() {
  const [channels, setChannels] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api('/api/platforms')
      .then((data) => {
        setChannels(data.channels);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, []);
  useEffect(load, [load]);

  const connected = (result) => {
    setNotice(
      result.taken?.length
        ? `Connected. Skipped, because another organization already connected them: ${result.taken.join(', ')}`
        : 'WhatsApp connected.',
    );
    load();
  };

  const disconnect = async (channel, account) => {
    if (!window.confirm(`Disconnect ${account.name}? The agent will stop answering there.`)) return;
    try {
      const result = await api(`/api/platforms/${channel.id}/accounts/${encodeURIComponent(account.accountId)}`, {
        method: 'DELETE',
      });
      if (result?.warning) setError(result.warning);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="p-6 rounded-2xl border border-border bg-surface-panel backdrop-blur-lg">
      <h2 className="text-base text-frost font-semibold">Channels</h2>
      <p className="text-xs text-mist/60 mt-1">The agent answers automatically on every connected account.</p>
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-400">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-xs text-emerald-400">
          {notice}
        </p>
      )}
      {channels === null ? (
        !error && <p className="py-6 text-xs text-mist/60">Loading channels...</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {channels.map((channel) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              onDisconnect={disconnect}
              onConnected={connected}
              onError={(message) => {
                setError(message);
                if (message) setNotice('');
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export default PlatformStatus;
