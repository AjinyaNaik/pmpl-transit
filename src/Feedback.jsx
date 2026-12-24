import { useEffect, useRef, useState } from 'react';
import { sendFeedback } from './feedbackForm.js';

const TYPES = ['Bug', 'Wrong bus time or route', 'Missing stop or place', 'Idea', 'Other'];
const MAX_LEN = 2000;

// Feedback dialog. `context` is a short description of what's on screen (search, selected trip), sent
// only if the box is ticked, so a report like "wrong route" can be checked.
export default function Feedback({ context, onClose }) {
  const [type, setType] = useState(TYPES[0]);
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [withContext, setWithContext] = useState(true);
  const [trap, setTrap] = useState(''); // hidden field: only bots fill it
  const [state, setState] = useState('idle'); // idle | sending | sent | error
  const first = useRef(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async e => {
    e.preventDefault();
    if (!message.trim() || state === 'sending') return;
    if (trap) { setState('sent'); return; }
    setState('sending');
    try {
      await sendFeedback({
        type,
        message: message.trim().slice(0, MAX_LEN),
        contact: contact.trim().slice(0, 200),
        context: withContext ? context : '',
      });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  return (
    <div className="welcome-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="welcome feedback" role="dialog" aria-modal="true" aria-labelledby="fb-title">
        <div className="welcome-head"><h2 id="fb-title">Send feedback</h2></div>
        {state === 'sent' ? (
          <>
            <div className="welcome-body">
              <p>Thanks! Your feedback was sent.</p>
            </div>
            <button type="button" className="welcome-ok" onClick={onClose} autoFocus>Close</button>
          </>
        ) : (
          <form onSubmit={submit}>
            <div className="welcome-body">
              <label className="fb-field">
                <span>What is it about?</span>
                <select ref={first} value={type} onChange={e => setType(e.target.value)}>
                  {TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className="fb-field">
                <span>Your feedback</span>
                <textarea value={message} onChange={e => setMessage(e.target.value)} maxLength={MAX_LEN} rows={5} required
                  placeholder="What happened, or what would make the app better? For a wrong time or route, mention the bus number and stop." />
              </label>
              <label className="fb-field">
                <span>Contact (optional)</span>
                <input value={contact} onChange={e => setContact(e.target.value)} maxLength={200}
                  placeholder="Email or phone, if you'd like a reply" />
              </label>
              {context && (
                <label className="fb-check">
                  <input type="checkbox" checked={withContext} onChange={e => setWithContext(e.target.checked)} />
                  <span>Include what's on screen: <span className="muted">{context}</span></span>
                </label>
              )}
              <input className="fb-trap" tabIndex={-1} autoComplete="off" aria-hidden="true"
                value={trap} onChange={e => setTrap(e.target.value)} />
              {state === 'error' && <p className="err">Couldn't send. Check your connection and try again.</p>}
            </div>
            <div className="fb-actions">
              <button type="button" className="fb-cancel" onClick={onClose}>Cancel</button>
              <button type="submit" className="welcome-ok" disabled={!message.trim() || state === 'sending'}>
                {state === 'sending' ? 'Sending…' : 'Send'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
