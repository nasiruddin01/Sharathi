import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { io } from 'socket.io-client';
import { api } from '../lib/api';
import { CHANNELS, ChannelBadge, channelMeta } from '../lib/channels';

function displayName(conversation) {
  const { contactName, contactId = '' } = conversation;
  if (contactName) return contactName;
  if (conversation.platform === 'whatsapp') return `+${contactId}`;
  const shortId = contactId.split(':').pop();
  return shortId.length > 14 ? `User ${shortId.slice(0, 4)}...${shortId.slice(-4)}` : shortId;
}

function timeAgo(ts) {
  if (!ts) return '';
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function formatMsgTime(ts) {
  const d = ts ? new Date(ts) : new Date();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function ConversationsPanel({ fullHeight = false }) {
  const [conversations, setConversations] = useState({});
  const [selected, setSelected] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');

  const scrollRef = useRef(null);

  const loadConversations = useCallback(() => {
    api('/api/messages')
      .then((data) => {
        // Threads reload on demand, so messages missed while offline show up.
        setConversations(
          Object.fromEntries(data.conversations.map((item) => [item.id, { ...item, messages: null }])),
        );
        setSelected((current) => current ?? data.conversations[0]?.id ?? null);
        setError('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingList(false));
  }, []);

  useEffect(() => {
    const socket = io();

    const onNewMessage = ({ conversation, message }) => {
      setConversations((prev) => {
        const messages = prev[conversation.id]?.messages;
        return {
          ...prev,
          [conversation.id]: {
            ...conversation,
            lastMessage: message,
            messages: messages && !messages.some((item) => item.id === message.id) ? [...messages, message] : messages ?? null,
          },
        };
      });
      setSelected((current) => current ?? conversation.id);
    };
    const onClearAll = () => {
      setConversations({});
      setSelected(null);
    };
    const onClearOne = ({ id }) => {
      setConversations(({ [id]: removed, ...rest }) => rest);
      setSelected((current) => (current === id ? null : current));
    };

    socket.on('connect', loadConversations); // First load, and again after every reconnect.
    socket.on('connect_error', loadConversations);
    socket.on('new_message', onNewMessage);
    socket.on('clear_all_messages', onClearAll);
    socket.on('clear_conversation', onClearOne);
    return () => socket.disconnect();
  }, [loadConversations]);

  const needsHistory = selected !== null && conversations[selected]?.messages === null;
  useEffect(() => {
    if (!needsHistory) return;
    const setMessages = (messages) =>
      setConversations((prev) => (prev[selected] ? { ...prev, [selected]: { ...prev[selected], messages } } : prev));
    api(`/api/messages/${selected}/history`)
      .then((data) => setMessages(data.history))
      .catch((err) => {
        setMessages([]);
        setError(err.message);
      });
  }, [selected, needsHistory]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [selected, conversations[selected]?.messages?.length]);

  // The server confirms deletions to every open dashboard over the socket.
  const clearAllHistory = async () => {
    if (!window.confirm('Delete every conversation? This cannot be undone.')) return;
    await api('/api/messages', { method: 'DELETE' }).catch((err) => setError(err.message));
  };

  const clearThreadHistory = async (id) => {
    if (!window.confirm('Delete this conversation? This cannot be undone.')) return;
    await api(`/api/messages/${id}`, { method: 'DELETE' }).catch((err) => setError(err.message));
  };

  const filteredList = useMemo(() => {
    return Object.values(conversations)
      .filter((c) => {
        if (platformFilter !== 'all' && c.platform !== platformFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return displayName(c).toLowerCase().includes(q) || c.contactId.toLowerCase().includes(q) || c.lastMessage?.content?.toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [conversations, platformFilter, searchQuery]);

  const active = selected ? conversations[selected] : null;
  const activeMeta = active ? channelMeta(active.platform) : null;

  return (
    <div
      className={`flex flex-col md:flex-row rounded-2xl bg-[#081410]/80 backdrop-blur-md overflow-hidden transition-all ${
        fullHeight ? 'h-full min-h-0' : 'h-[600px]'
      }`}
    >
      {/* Sidebar: Conversation List */}
      <div className="w-full max-h-[45%] md:max-h-none md:w-[300px] flex-shrink-0 bg-black/20 flex flex-col">
        {/* Header & Search */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-mist/80 tracking-wider uppercase">Conversations</h2>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-lime font-mono px-2 py-0.5 rounded-full bg-lime/10">
                {Object.keys(conversations).length} active
              </span>
              {Object.keys(conversations).length > 0 && (
                <button
                  onClick={clearAllHistory}
                  className="text-[10px] text-red-400/80 hover:text-red-400 hover:bg-red-500/10 px-2 py-0.5 rounded transition-all font-medium"
                  title="Clear all message history"
                >
                  Clear All
                </button>
              )}
            </div>
          </div>

          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search user or message..."
              className="w-full pl-8 pr-3 py-1.5 bg-white/5 rounded-lg text-xs text-frost placeholder:text-mist/40 focus:outline-none focus:bg-white/10 transition-all"
            />
            <svg className="w-3.5 h-3.5 text-mist/40 absolute left-2.5 top-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-1">
            {['all', ...Object.keys(CHANNELS)].map((tab) => (
              <button
                key={tab}
                onClick={() => setPlatformFilter(tab)}
                className={`px-2.5 py-1 text-[10px] font-medium rounded-md transition-all ${
                  platformFilter === tab
                    ? 'bg-lime text-forest font-semibold'
                    : 'text-mist/60 hover:text-frost hover:bg-white/5'
                }`}
              >
                {tab === 'all' ? 'All' : channelMeta(tab).label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="px-4 pb-2 text-[11px] text-red-400">
            {error}
          </p>
        )}

        {/* Thread List Items */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingList ? (
            <div className="p-6 text-center text-xs text-mist/40">Loading conversations...</div>
          ) : filteredList.length === 0 ? (
            <div className="p-6 text-center text-xs text-mist/40">No messages found</div>
          ) : (
            filteredList.map((c) => {
              const isSelected = selected === c.id;
              const preview = c.lastMessage
                ? `${c.lastMessage.role === 'assistant' ? 'AI: ' : ''}${c.lastMessage.content}`
                : '';

              return (
                <button
                  key={c.id}
                  onClick={() => setSelected(c.id)}
                  className={`w-full text-left p-2.5 rounded-xl flex items-center gap-3 transition-all ${
                    isSelected ? 'bg-lime/15 text-frost' : 'hover:bg-white/5 text-mist/70'
                  }`}
                >
                  <ChannelBadge id={c.platform} />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-xs truncate ${isSelected ? 'text-lime font-bold' : 'text-frost font-medium'}`}>
                        {displayName(c)}
                      </span>
                      <span className="text-[10px] text-mist/40 flex-shrink-0">{timeAgo(c.updatedAt)}</span>
                    </div>
                    <p className="text-[11px] text-mist/50 truncate mt-0.5">{preview}</p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Chat Thread Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-black/10">
        {active ? (
          <>
            {/* Header */}
            <div className="px-6 py-4 flex items-center justify-between flex-shrink-0 bg-black/20">
              <div className="flex items-center gap-3">
                <ChannelBadge id={active.platform} />
                <div>
                  <h3 className="text-sm font-bold text-frost">{displayName(active)}</h3>
                  <div className="flex items-center gap-2 text-[11px] text-mist/50">
                    <span>{activeMeta.label}</span>
                    <span>•</span>
                    <span className="text-lime flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-lime animate-pulse" />
                      Answered by AI
                    </span>
                  </div>
                </div>
              </div>

              {/* Clear active thread button */}
              <button
                onClick={() => clearThreadHistory(active.id)}
                className="text-xs text-mist/50 hover:text-red-400 hover:bg-white/5 px-2.5 py-1 rounded-lg transition-all"
                title="Delete this conversation thread"
              >
                Clear Thread
              </button>
            </div>

            {/* Message Stream */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
              {active.messages === null ? (
                <div className="p-8 text-center text-xs text-mist/40">Loading thread history...</div>
              ) : active.messages.length === 0 ? (
                <div className="p-8 text-center text-xs text-mist/40">No messages in this thread yet.</div>
              ) : (
                active.messages.map((m) => {
                  const isAssistant = m.role === 'assistant';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col max-w-[80%] md:max-w-[70%] animate-msg-in ${
                        isAssistant ? 'self-end items-end' : 'self-start items-start'
                      }`}
                    >
                      {/* Sender label and time */}
                      <div className="flex items-center gap-1.5 text-[10px] text-mist/50 mb-1 px-1">
                        <span className={`font-semibold ${isAssistant ? 'text-lime' : 'text-mist/70'}`}>
                          {isAssistant ? 'Sharathi AI Agent' : 'User'}
                        </span>
                        <span>•</span>
                        <span>{formatMsgTime(m.timestamp)}</span>
                      </div>

                      {/* Message Bubble */}
                      <div
                        className={`px-4 py-2.5 rounded-2xl text-xs md:text-sm leading-relaxed ${
                          isAssistant
                            ? 'bg-lime text-forest font-medium rounded-tr-xs shadow-md'
                            : 'bg-white/10 text-frost rounded-tl-xs'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.content}</p>
                      </div>
                      {m.status === 'failed' && (
                        <p className="mt-1 px-1 text-[11px] text-red-400 break-words">Not delivered. {m.error}</p>
                      )}
                      {m.status === 'simulated' && (
                        <p className="mt-1 px-1 text-[10px] text-mist/60">Test message</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-mist/40 p-6 text-center">
            Select a conversation thread to view messages
          </div>
        )}
      </div>
    </div>
  );
}

export default ConversationsPanel;
