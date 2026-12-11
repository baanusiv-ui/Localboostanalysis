# WhatsApp CRM Chat Widget Setup (`whcrm` / `wacrm`)

This guide explains how to connect the Paanagam Café storefront (`/web`)—or any external website—to your self-hosted `whcrm` (`wacrm`) instance through the server-side proxy at `POST /api/wacrm/lead`.

## 1. Server Environment Variables

Set these variables in your server environment (Settings → Secrets or `.env`). Never expose `WACRM_API_KEY` in client code.

```bash
WACRM_BASE_URL=https://YOUR_CRM_DOMAIN
WACRM_API_KEY=YOUR_API_KEY                 # Scopes required: contacts:write, messages:send
WIDGET_ORIGIN=https://YOUR_SITE_DOMAIN     # Comma-separated list of allowed external site origins
WHATSAPP_LEAD_TEMPLATE=YOUR_TEMPLATE_NAME  # Optional approved Meta template for first contact
WHATSAPP_LEAD_TEMPLATE_LANG=en             # Optional template language code (default: en)
```

Optional rate-limit tuning:

```bash
WACRM_LEAD_RATE_LIMIT_MAX=10               # Max requests per IP per window (default: 10)
WACRM_LEAD_RATE_LIMIT_WINDOW_MS=60000      # Window size in ms (default: 60000)

# Optional shared store for multi-instance deployments (Cloud Run / Kubernetes):
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

## 2. Built-in Storefront vs. External Website Embed

- **Built-in Paanagam Storefront (`/web` and `/valayapatty-cafe`)**: Already mounts `<WhatsAppChatWidget />` pointing to `/api/wacrm/lead`.
- **Any External Website**: Add your site origin to `WIDGET_ORIGIN`, then paste this tag before `</body>`:

```html
<script
  src="https://YOUR_APP_HOST/wacrm-widget.js"
  data-endpoint="https://YOUR_APP_HOST/api/wacrm/lead"
  data-title="Chat on WhatsApp"
  data-color="#3B261C"
  defer
></script>
```

## 3. Handling the 24-Hour WhatsApp Messaging Window

Meta rejects free-form text messages sent to new contacts outside a 24-hour customer-initiated session window. The proxy uses a **hybrid strategy**:

1. **Always tags & stores the lead first**: Calls `POST /api/v1/contacts` with `tags: ["website-lead"]`, so the visitor always appears in `whcrm` and can be filtered under the `website-lead` tag.
2. **If `WHATSAPP_LEAD_TEMPLATE` is configured**: Calls `POST /api/v1/messages` with `type: "template"` using your approved Meta template (passing visitor name and inquiry as template parameters) so the visitor receives an instant WhatsApp message even outside the 24-hour window.
3. **If `WHATSAPP_LEAD_TEMPLATE` is unset**: Attempts `POST /api/v1/messages` with `type: "text"`. If Meta/CRM rejects the message because the contact is outside the 24-hour window, the proxy gracefully confirms capture (`mode: "contact_captured_24h_window"`) so the lead is never lost and your team can initiate a template reply from the `whcrm` inbox.

**Trade-off**: Configuring `WHATSAPP_LEAD_TEMPLATE` gives immediate automated WhatsApp replies (small per-conversation utility/marketing fee from Meta), while omitting it keeps costs at zero until a team member initiates contact from the `whcrm` inbox.

## 4. Rate-Limiting Store Trade-Off

- **In-memory store (default)**: Zero external dependencies and sub-millisecond latency; suitable for single-instance deployments. Counts reset on restart and are not shared across multiple containers.
- **Shared Redis REST store (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`)**: Enforces a single global per-IP limit across horizontally scaled instances, at the cost of one small HTTPS call per lead submission.
