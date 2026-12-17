import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const textareaClass =
  'w-full px-4 py-3 bg-black/20 border border-white/10 rounded-lg text-frost text-[13px] leading-relaxed resize-y outline-none focus:border-lime transition-colors';

/** What this organization's agent knows (company and products) and how it talks. */
function AgentEditor() {
  const [agent, setAgent] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api('/api/settings/agent')
      .then((data) => setAgent({ prompt: data.prompt, knowledge: data.knowledge }))
      .catch((err) => setStatus({ error: true, text: err.message }));
  }, []);

  const update = (key) => (event) => {
    setAgent({ ...agent, [key]: event.target.value });
    setStatus(null);
  };

  const save = async () => {
    try {
      await api('/api/settings/agent', { method: 'PUT', body: agent });
      setStatus({ text: 'Saved. The next reply uses it.' });
    } catch (err) {
      setStatus({ error: true, text: err.message });
    }
  };

  return (
    <div className="flex flex-col gap-4 p-6 rounded-2xl border border-border bg-surface-panel backdrop-blur-lg">
      <div>
        <h2 className="text-base text-frost font-semibold">Company and products</h2>
        <p className="text-xs text-mist/60 mt-1 leading-relaxed">
          Everything the agent may tell customers: what you sell, prices, delivery, opening hours, contact details. It
          answers only from this.
        </p>
      </div>
      <textarea
        aria-label="Company and products"
        value={agent?.knowledge ?? ''}
        disabled={!agent}
        onChange={update('knowledge')}
        placeholder={'Example:\nWe are Fresh Bakery in Dhanmondi, open 9am-9pm.\nChocolate cake 1 kg: 1,200 Tk. Home delivery in Dhaka: 80 Tk.\nOrders: call 01XXXXXXXXX.'}
        className={`${textareaClass} h-[260px]`}
      />
      <details>
        <summary className="text-xs text-mist/70 hover:text-frost cursor-pointer">Agent behaviour (tone and rules)</summary>
        <textarea
          aria-label="Agent behaviour"
          value={agent?.prompt ?? ''}
          disabled={!agent}
          onChange={update('prompt')}
          className={`${textareaClass} h-[220px] mt-3`}
        />
      </details>
      <button
        onClick={save}
        disabled={!agent || !agent.prompt.trim()}
        className="px-4 py-3 bg-lime text-forest rounded-lg text-sm font-semibold disabled:opacity-60"
      >
        Save
      </button>
      {status && (
        <p role="status" className={`text-xs ${status.error ? 'text-red-400' : 'text-emerald-400'}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}

export default AgentEditor;
