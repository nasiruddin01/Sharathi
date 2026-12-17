import { useEffect, useState } from 'react';
import { api } from '../lib/api';

function PromptEditor() {
  const [prompt, setPrompt] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api('/api/settings/prompt')
      .then((data) => {
        setPrompt(data.prompt);
        setLoaded(true);
      })
      .catch((err) => setStatus({ error: true, text: err.message }));
  }, []);

  const save = async () => {
    try {
      await api('/api/settings/prompt', { method: 'POST', body: { newPrompt: prompt } });
      setStatus({ text: 'Saved. The next reply uses it.' });
    } catch (err) {
      setStatus({ error: true, text: err.message });
    }
  };

  return (
    <div className="flex flex-col gap-4 p-6 rounded-2xl border border-border bg-surface-panel backdrop-blur-lg">
      <div>
        <h2 className="text-base text-frost font-semibold">Agent behaviour</h2>
        <p className="text-xs text-mist/60 mt-1 leading-relaxed">
          How the agent talks. Riverborn facts live in backend/src/knowledge/riverborn.md.
        </p>
      </div>
      <textarea
        aria-label="Agent behaviour"
        value={prompt}
        disabled={!loaded}
        onChange={(e) => {
          setPrompt(e.target.value);
          setStatus(null);
        }}
        className="w-full h-[240px] px-4 py-3 bg-black/20 border border-white/10 rounded-lg text-frost text-[13px] leading-relaxed resize-y outline-none focus:border-lime transition-colors"
      />
      <button
        onClick={save}
        disabled={!loaded || !prompt.trim()}
        className="px-4 py-3 bg-lime text-forest rounded-lg text-sm font-semibold disabled:opacity-60"
      >
        Save behaviour
      </button>
      {status && (
        <p role="status" className={`text-xs ${status.error ? 'text-red-400' : 'text-emerald-400'}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}

export default PromptEditor;
