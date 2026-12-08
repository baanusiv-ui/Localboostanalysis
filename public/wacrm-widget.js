/**
 * Self-contained WhatsApp CRM Website Chat Widget (Shadow DOM isolated, zero innerHTML).
 *
 * Embed on any site:
 *   <script
 *     src="https://YOUR_HOST/wacrm-widget.js"
 *     data-endpoint="https://YOUR_HOST/api/wacrm/lead"
 *     data-title="Chat with us on WhatsApp"
 *     data-color="#3B261C"
 *     defer
 *   ></script>
 */
(function initWacrmWidget() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (document.getElementById('wacrm-widget-host')) return;

  var scriptEl = document.currentScript;
  var rawEndpoint = (scriptEl && scriptEl.getAttribute('data-endpoint')) || '/api/wacrm/lead';
  var rawTitle = (scriptEl && scriptEl.getAttribute('data-title')) || 'Chat on WhatsApp';
  var rawSubtitle =
    (scriptEl && scriptEl.getAttribute('data-subtitle')) ||
    'Send your question and our team will reply on WhatsApp.';
  var rawColor = (scriptEl && scriptEl.getAttribute('data-color')) || '#3B261C';

  function isSafeEndpoint(url) {
    if (typeof url !== 'string') return false;
    var trimmed = url.trim();
    if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
    try {
      var parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (_e) {
      return false;
    }
  }

  var endpoint = isSafeEndpoint(rawEndpoint) ? rawEndpoint.trim() : '/api/wacrm/lead';
  var accentColor = /^#[0-9a-fA-F]{3,8}$/.test(rawColor.trim()) ? rawColor.trim() : '#3B261C';

  var host = document.createElement('div');
  host.id = 'wacrm-widget-host';
  host.style.position = 'fixed';
  host.style.right = '20px';
  host.style.bottom = '20px';
  host.style.zIndex = '2147483000';
  document.body.appendChild(host);

  var shadow = host.attachShadow({ mode: 'open' });

  var style = document.createElement('style');
  style.textContent =
    ':host{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#221712;}' +
    '.wrap{display:flex;flex-direction:column;align-items:flex-end;gap:12px;}' +
    '.fab{display:inline-flex;align-items:center;gap:8px;border:none;border-radius:999px;padding:12px 18px;font-size:14px;font-weight:600;color:#FFF8E7;background:' +
    accentColor +
    ';cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.22);transition:transform .15s ease;}' +
    '.fab:hover{transform:translateY(-1px);}' +
    '.panel{width:340px;max-width:calc(100vw - 32px);background:#FFFDF7;border:1px solid #E8DEC8;border-radius:16px;box-shadow:0 16px 40px rgba(0,0,0,0.22);overflow:hidden;display:none;}' +
    '.panel.open{display:block;}' +
    '.hdr{background:' +
    accentColor +
    ';color:#FFF8E7;padding:14px 16px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;}' +
    '.hdr h3{margin:0;font-size:15px;font-weight:700;}' +
    '.hdr p{margin:4px 0 0;font-size:12px;opacity:.9;line-height:1.4;}' +
    '.close{background:transparent;border:none;color:#FFF8E7;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px;}' +
    'form{padding:14px 16px;display:flex;flex-direction:column;gap:10px;}' +
    'label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:#3B261C;}' +
    'input,textarea{font:inherit;font-size:13px;padding:9px 11px;border-radius:10px;border:1px solid #D8CBB3;background:#FFFFFF;color:#221712;outline:none;}' +
    'input:focus,textarea:focus{border-color:' +
    accentColor +
    ';}' +
    'textarea{min-height:84px;resize:vertical;}' +
    '.hint{font-size:11px;font-weight:400;color:#7A6252;}' +
    '.submit{border:none;border-radius:10px;padding:11px 14px;font-size:13px;font-weight:600;color:#FFF8E7;background:' +
    accentColor +
    ';cursor:pointer;}' +
    '.submit:disabled{opacity:.6;cursor:not-allowed;}' +
    '.status{font-size:12px;line-height:1.45;padding:9px 11px;border-radius:10px;display:none;}' +
    '.status.ok{display:block;background:#ECFDF5;color:#065F46;border:1px solid #A7F3D0;}' +
    '.status.err{display:block;background:#FEF2F2;color:#991B1B;border:1px solid #FECACA;}';
  shadow.appendChild(style);

  var wrap = document.createElement('div');
  wrap.className = 'wrap';

  var panel = document.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', rawTitle);

  var hdr = document.createElement('div');
  hdr.className = 'hdr';
  var hdrText = document.createElement('div');
  var titleEl = document.createElement('h3');
  titleEl.textContent = rawTitle;
  var subEl = document.createElement('p');
  subEl.textContent = rawSubtitle;
  hdrText.appendChild(titleEl);
  hdrText.appendChild(subEl);

  var closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'close';
  closeBtn.setAttribute('aria-label', 'Close chat');
  closeBtn.textContent = '×';
  hdr.appendChild(hdrText);
  hdr.appendChild(closeBtn);
  panel.appendChild(hdr);

  var form = document.createElement('form');

  function makeField(labelText, type, name, placeholder, required, hintText) {
    var label = document.createElement('label');
    label.textContent = labelText;
    var input =
      type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
    if (type !== 'textarea') input.type = type;
    input.name = name;
    input.placeholder = placeholder;
    input.required = required;
    label.appendChild(input);
    if (hintText) {
      var hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = hintText;
      label.appendChild(hint);
    }
    return { label: label, input: input };
  }

  var nameField = makeField('Your Name', 'text', 'name', 'e.g. Karthik', true);
  var phoneField = makeField(
    'WhatsApp Number',
    'tel',
    'phone',
    '+919843677065',
    true,
    'Include country code starting with +'
  );
  var msgField = makeField(
    'Message',
    'textarea',
    'message',
    'How can we help you today?',
    true
  );

  var statusEl = document.createElement('div');
  statusEl.className = 'status';
  statusEl.setAttribute('aria-live', 'polite');

  var submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'submit';
  submitBtn.textContent = 'Send via WhatsApp';

  form.appendChild(nameField.label);
  form.appendChild(phoneField.label);
  form.appendChild(msgField.label);
  form.appendChild(statusEl);
  form.appendChild(submitBtn);
  panel.appendChild(form);

  var fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'fab';
  fab.setAttribute('aria-expanded', 'false');
  fab.textContent = rawTitle;

  function setOpen(open) {
    if (open) {
      panel.classList.add('open');
      fab.setAttribute('aria-expanded', 'true');
      nameField.input.focus();
    } else {
      panel.classList.remove('open');
      fab.setAttribute('aria-expanded', 'false');
    }
  }

  fab.addEventListener('click', function () {
    setOpen(!panel.classList.contains('open'));
  });
  closeBtn.addEventListener('click', function () {
    setOpen(false);
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    statusEl.className = 'status';
    statusEl.textContent = '';

    var payload = {
      name: nameField.input.value.trim(),
      phone: phoneField.input.value.trim(),
      message: msgField.input.value.trim(),
      page: window.location.href,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending...';

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        if (!result.ok || !result.data || !result.data.ok) {
          throw new Error(
            (result.data && result.data.error) || 'Could not send your message. Please try again.'
          );
        }
        statusEl.className = 'status ok';
        statusEl.textContent =
          result.data.message || 'Thanks! Our team will reply to you on WhatsApp shortly.';
        form.reset();
      })
      .catch(function (err) {
        statusEl.className = 'status err';
        statusEl.textContent = (err && err.message) || 'Network error. Please try again.';
      })
      .finally(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send via WhatsApp';
      });
  });

  wrap.appendChild(panel);
  wrap.appendChild(fab);
  shadow.appendChild(wrap);
})();
