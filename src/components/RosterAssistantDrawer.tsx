import React, { useEffect, useRef, useState } from 'react';
import { X, Send, MessageSquare } from 'lucide-react';
import { api } from '../api';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface RosterAssistantDrawerProps {
  open: boolean;
  month: string;
  onClose: () => void;
}

const STARTER_QUESTIONS = [
  'Which single-resource brands have coverage gaps this month?',
  'Who are the best backup options for AeroStride on Dec 14–15?',
  'Which brands operate 365 days a year?',
  'How does Kabir Nair’s leave affect client accounts?',
];

export const RosterAssistantDrawer: React.FC<RosterAssistantDrawerProps> = ({
  open,
  month,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!open) return null;

  const sendQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || sending) return;
    setError(null);
    const nextHistory: ChatMessage[] = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    try {
      const res = await api.askRosterAssistant({
        month,
        question: trimmed,
        history: messages,
      });
      setMessages([...nextHistory, { role: 'assistant', text: res.answer }]);
    } catch (err) {
      setError((err as Error).message || 'Could not reach the Roster Assistant.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Roster Q&A Assistant"
      className="fixed inset-0 z-50 bg-slate-900/30 flex justify-end"
    >
      <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-blue-700" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Roster Assistant</h2>
              <p className="text-xs text-slate-500">
                Answers grounded in live {month} database records
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Roster Assistant"
              className="p-1.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-600 leading-relaxed">
                Ask questions about employee schedules, pod leads, brand working-day rules,
                approved leaves, or recommended backup specialists for{' '}
                <span className="font-mono font-semibold text-slate-900">{month}</span>.
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Suggested Questions</p>
                <div className="flex flex-col gap-2">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      className="text-left px-3.5 py-2.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-md hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-lg px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-800'
                }`}
              >
                {msg.text}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-500">
                Querying live roster data...
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-md p-3 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="p-4 bg-white border-t border-slate-200 flex items-center gap-2"
        >
          <input
            type="text"
            maxLength={1000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${month} roster, gaps, or backups...`}
            className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
};
