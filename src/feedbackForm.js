// Feedback goes to a Google Form, which saves each response as a row in its linked Google Sheet.
//
// Setup: make a Google Form with four questions (Type, Message, Contact, Context: short answer or
// paragraph), then in the form's ⋮ menu choose "Get pre-filled link", fill the four answers with the
// words  type  message  contact  context  and copy the link. Put it in VITE_FEEDBACK_FORM_URL.
// The field ids (entry.123…) are read from that link, so no other setup is needed.
const PREFILLED = import.meta.env.VITE_FEEDBACK_FORM_URL || '';
const FIELDS = ['type', 'message', 'contact', 'context'];

function parse(link) {
  try {
    const u = new URL(link);
    const m = u.pathname.match(/\/forms\/d\/e\/([^/]+)\//);
    if (!m) return null;
    const ids = {};
    for (const [k, v] of u.searchParams) {
      if (k.startsWith('entry.') && FIELDS.includes(v.trim().toLowerCase())) ids[v.trim().toLowerCase()] = k;
    }
    if (!ids.message) return null;
    return { action: `https://docs.google.com/forms/d/e/${m[1]}/formResponse`, ids };
  } catch {
    return null;
  }
}

const form = PREFILLED ? parse(PREFILLED) : null;
export const feedbackEnabled = !!form;

// Google Forms doesn't allow reading the reply from another site (no CORS), so the request is sent
// "no-cors": it's delivered, but the response can't be inspected. Network failures still throw.
export async function sendFeedback(values) {
  if (!form) throw new Error('Feedback form is not set up.');
  const body = new URLSearchParams();
  for (const f of FIELDS) {
    if (form.ids[f] && values[f]) body.append(form.ids[f], values[f]);
  }
  await fetch(form.action, { method: 'POST', mode: 'no-cors', body });
}
