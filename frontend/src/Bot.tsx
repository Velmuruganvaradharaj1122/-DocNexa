import React, { useState } from 'react';
import { Bot, Send, Sparkles, X } from 'lucide-react';
import { api } from './store';

type Source = { id: number; title: string };
type ChatMessage = { role: 'user' | 'bot'; text: string; sources?: Source[] };

export function BotDrawer({
  open,
  onToggle,
  scopedDoc,
  onClearScope,
  onOpenDocument,
}: {
  open: boolean;
  onToggle: () => void;
  scopedDoc: Source | null;
  onClearScope: () => void;
  onOpenDocument: (doc: Source) => void;
}) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [write, { isLoading }] = api.useWriteMutation();

  const send = async (text: string) => {
    const query = text.trim();
    if (!query || isLoading) return;
    setMessages(prev => [...prev, { role: 'user', text: query }]);
    setInput('');
    try {
      const res: any = await write({
        url: 'bot/chat/',
        body: { message: query, ...(scopedDoc ? { doc_id: scopedDoc.id } : {}) },
      }).unwrap();
      setMessages(prev => [...prev, { role: 'bot', text: res.answer, sources: res.sources || [] }]);
    } catch (e: any) {
      const detail = e?.data?.detail || 'Could not reach the bot service.';
      setMessages(prev => [...prev, { role: 'bot', text: detail }]);
    }
  };

  return (
    <>
      {open && (
        <section className="bot-panel" role="dialog" aria-label="Bijili AI Bot">
          <div className="bot-panel-head">
            <div className="bot-panel-title">
              <Bot size={17} />
              <strong>Bijili</strong>
            </div>
            <button className="bot-close" aria-label="Close Bijili" onClick={onToggle}>
              <X size={16} />
            </button>
          </div>

          {scopedDoc && (
            <div className="bot-scope">
              <span title={scopedDoc.title}>Doc: {scopedDoc.title}</span>
              <div className="bot-scope-actions">
                <button type="button" onClick={() => void send('summarize')} disabled={isLoading}>
                  <Sparkles size={13} /> Summarize
                </button>
                <button type="button" aria-label="Clear document scope" onClick={onClearScope}>
                  All docs
                </button>
              </div>
            </div>
          )}

          <div className="bot-messages">
            {messages.length === 0 && (
              <p className="bot-empty">
                {scopedDoc
                  ? `Ask a question about "${scopedDoc.title}" or click Summarize.`
                  : 'Ask anything about your accessible documents.'}
              </p>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className={'bot-msg ' + m.role}>
                <p>{m.text}</p>
                {m.sources && m.sources.length > 0 && (
                  <div className="bot-sources">
                    {m.sources.map(src => (
                      <button key={src.id} type="button" onClick={() => onOpenDocument(src)}>
                        {src.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {isLoading && <p className="bot-thinking">Searching documents…</p>}
          </div>

          <form
            className="bot-form"
            onSubmit={e => {
              e.preventDefault();
              void send(input);
            }}
          >
            <input
              aria-label="Ask Bijili"
              placeholder={scopedDoc ? 'Ask Bijili about this document…' : 'Ask Bijili about your documents…'}
              value={input}
              onChange={e => setInput(e.target.value)}
            />
            <button type="submit" disabled={isLoading || !input.trim()} aria-label="Send">
              <Send size={15} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="bot-launcher"
        aria-label="Toggle Bijili AI Bot"
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? <X size={20} /> : <Bot size={20} />}
        <span>{open ? 'Close' : 'Bijili'}</span>
      </button>
    </>
  );
}
