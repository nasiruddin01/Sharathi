import { useState } from 'react';
import { api } from '../lib/api';
import { CHANNELS } from '../lib/channels';

const inputClass =
  'px-4 py-3 bg-black/20 border border-white/10 rounded-lg text-sm text-frost outline-none focus:border-lime transition-colors';

function MessageSimulator() {
  const [platform, setPlatform] = useState('facebook');
  const [userId, setUserId] = useState('demo_user');
  const [messageText, setMessageText] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const data = await api('/api/chat', { method: 'POST', body: { platform, userId, messageText } });
      setResult({ text: data.reply || 'The agent chose not to reply to this public comment.' });
      setMessageText('');
    } catch (err) {
      setResult({ error: true, text: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 p-6 rounded-2xl border border-border bg-surface-panel backdrop-blur-lg"
    >
      <div>
        <h2 className="text-base text-frost font-semibold">Test the agent</h2>
        <p className="text-xs text-mist/60 mt-1">Nothing is sent to the real platform.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <select
          aria-label="Channel"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className={inputClass}
        >
          {Object.entries(CHANNELS).map(([id, channel]) => (
            <option key={id} value={id} className="text-black">
              {channel.label}
            </option>
          ))}
        </select>
        <input
          aria-label="Test customer name"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          required
          className={inputClass}
        />
      </div>
      <input
        aria-label="Message"
        placeholder="Riverborn কী কী সার্ভিস দেয়?"
        value={messageText}
        onChange={(e) => setMessageText(e.target.value)}
        autoComplete="off"
        required
        className={inputClass}
      />
      <button
        type="submit"
        disabled={loading}
        className="px-4 py-3 bg-lime text-forest rounded-lg text-sm font-semibold disabled:opacity-60"
      >
        {loading ? 'Waiting for reply...' : 'Send test message'}
      </button>
      {result && (
        <p
          role="status"
          className={`text-sm leading-relaxed whitespace-pre-wrap ${result.error ? 'text-red-400' : 'text-frost'}`}
        >
          {result.text}
        </p>
      )}
    </form>
  );
}

export default MessageSimulator;
