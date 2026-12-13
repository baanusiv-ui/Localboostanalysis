import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageSquare,
  Printer,
  QrCode,
  RotateCcw,
} from 'lucide-react';
import {
  buildWhatsAppChatLink,
  buildWhatsAppGreetingPresets,
  validateWhatsAppPhoneNumber,
} from '../lib/whatsapp-qr';

export interface WhatsAppQrGeneratorProps {
  restaurantName: string;
  initialPhone: string;
  compact?: boolean;
  lockPhone?: boolean;
}

export function WhatsAppQrGenerator({
  restaurantName,
  initialPhone,
  compact = false,
  lockPhone = false,
}: WhatsAppQrGeneratorProps) {
  const presets = useMemo(
    () => buildWhatsAppGreetingPresets(restaurantName),
    [restaurantName]
  );

  const [editablePhone, setPhoneInput] = useState<string>(initialPhone);
  const phoneInput = lockPhone ? initialPhone : editablePhone;
  const [prefilledMessage, setPrefilledMessage] = useState<string>(
    presets[0]?.message || `Vanakkam ${restaurantName}! I would like to chat with your team.`
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrSvg, setQrSvg] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);

  useEffect(() => {
    if (initialPhone) {
      setPhoneInput(initialPhone);
    }
  }, [initialPhone]);

  const phoneValidation = useMemo(
    () => validateWhatsAppPhoneNumber(phoneInput),
    [phoneInput]
  );

  const chatLink = useMemo(
    () => buildWhatsAppChatLink(phoneInput, prefilledMessage),
    [phoneInput, prefilledMessage]
  );

  useEffect(() => {
    let cancelled = false;

    if (!chatLink.valid || !chatLink.url) {
      setQrDataUrl('');
      setQrSvg('');
      setQrError(chatLink.error || 'Enter a valid WhatsApp number to generate a QR code.');
      return;
    }

    setQrError(null);

    Promise.all([
      QRCode.toDataURL(chatLink.url, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      }),
      QRCode.toString(chatLink.url, {
        type: 'svg',
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      }),
    ])
      .then(([pngUrl, svgMarkup]) => {
        if (!cancelled) {
          setQrDataUrl(pngUrl);
          setQrSvg(svgMarkup);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setQrDataUrl('');
          setQrSvg('');
          setQrError(err?.message || 'Unable to generate QR code.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [chatLink.valid, chatLink.url, chatLink.error]);

  const safeSlug = useMemo(
    () =>
      (restaurantName || 'restaurant')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'restaurant',
    [restaurantName]
  );

  const handleCopyLink = async () => {
    if (!chatLink.valid || !chatLink.url) return;
    try {
      await navigator.clipboard.writeText(chatLink.url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard blocked in restricted contexts; user can select the readonly link input
    }
  };

  const triggerDownload = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    triggerDownload(qrDataUrl, `${safeSlug}-whatsapp-qr.png`);
  };

  const handleDownloadSvg = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${safeSlug}-whatsapp-qr.svg`);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadTableCard = async () => {
    if (!qrDataUrl || !phoneValidation.valid) return;
    setDownloadingCard(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 1240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Clean white printable card background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle top emerald accent bar
      ctx.fillStyle = '#059669';
      ctx.fillRect(0, 0, canvas.width, 20);

      // Hairline outer frame
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(28, 44, canvas.width - 56, canvas.height - 72);

      // Restaurant heading
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
      ctx.fillText(restaurantName || 'WhatsApp Chat', canvas.width / 2, 138, canvas.width - 120);

      ctx.fillStyle = '#059669';
      ctx.font = '600 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('Scan to Chat on WhatsApp', canvas.width / 2, 192);

      // Draw QR code image centered
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = qrDataUrl;
      });
      const qrSize = 620;
      const qrX = (canvas.width - qrSize) / 2;
      const qrY = 240;
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

      // Phone number & instructions
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 32px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(phoneValidation.formatted, canvas.width / 2, 930);

      ctx.fillStyle = '#475569';
      ctx.font = '24px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        'Point your phone camera at the QR code to start a WhatsApp chat',
        canvas.width / 2,
        990,
        canvas.width - 140
      );

      if (prefilledMessage.trim()) {
        ctx.fillStyle = '#64748b';
        ctx.font = 'italic 22px system-ui, -apple-system, sans-serif';
        const snippet =
          prefilledMessage.trim().length > 74
            ? `${prefilledMessage.trim().slice(0, 74)}…`
            : prefilledMessage.trim();
        ctx.fillText(`"${snippet}"`, canvas.width / 2, 1055, canvas.width - 140);
      }

      ctx.fillStyle = '#94a3b8';
      ctx.font = '20px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(`wa.me/${phoneValidation.digits}`, canvas.width / 2, 1150);

      triggerDownload(canvas.toDataURL('image/png'), `${safeSlug}-whatsapp-table-card.png`);
    } finally {
      setDownloadingCard(false);
    }
  };

  return (
    <div
      className={
        compact
          ? 'space-y-4'
          : 'bg-white border border-slate-200 rounded-lg p-5 space-y-5'
      }
    >
      {!compact && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <QrCode className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                WhatsApp Customer Chat QR Code Generator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generate a scannable Click-to-Chat QR code for table tents, menus, counter stands, and takeaway packaging so guests start a WhatsApp conversation with {restaurantName} in one scan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPhoneInput(initialPhone);
              setPrefilledMessage(presets[0]?.message || '');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Controls */}
        <div className="lg:col-span-7 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="wa-qr-phone-input"
              className="block text-xs font-medium text-slate-800"
            >
              Restaurant WhatsApp Number (with country code)
            </label>
            <input
              id="wa-qr-phone-input"
              type="tel"
              value={phoneInput}
              readOnly={lockPhone}
              onChange={(e) => { if (!lockPhone) setPhoneInput(e.target.value); }}
              placeholder={lockPhone ? "Configure PBOS WhatsApp in Settings & Connections" : "Enter WhatsApp number with country code"}
              className={`w-full px-3 py-2 text-xs font-mono border rounded-md bg-white focus:outline-hidden focus:ring-2 ${
                phoneValidation.valid
                  ? 'border-slate-300 focus:ring-emerald-500'
                  : 'border-rose-300 focus:ring-rose-400'
              }`}
            />
            {phoneValidation.error ? (
              <p className="text-[11px] text-rose-700">{phoneValidation.error}</p>
            ) : (
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                Normalized E.164 target: {phoneValidation.formatted} ({phoneValidation.digits})
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="wa-qr-greeting-input"
                className="block text-xs font-medium text-slate-800"
              >
                Pre-filled Customer Greeting Message (Optional)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {prefilledMessage.length}/280
              </span>
            </div>
            <textarea
              id="wa-qr-greeting-input"
              rows={3}
              maxLength={280}
              value={prefilledMessage}
              onChange={(e) => setPrefilledMessage(e.target.value)}
              placeholder="Leave blank to open an empty chat, or enter a starter message guests can tap Send on..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 leading-relaxed"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setPrefilledMessage(preset.message)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    prefilledMessage === preset.message
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              {prefilledMessage && (
                <button
                  type="button"
                  onClick={() => setPrefilledMessage('')}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <label
              htmlFor="wa-qr-link-preview"
              className="block text-xs font-medium text-slate-800"
            >
              Scannable WhatsApp Click-to-Chat Link
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id="wa-qr-link-preview"
                type="text"
                readOnly
                value={chatLink.valid ? chatLink.url : ''}
                placeholder="Enter a valid WhatsApp number above..."
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 px-3 py-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md"
              />
              <button
                type="button"
                disabled={!chatLink.valid}
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              {chatLink.valid && (
                <a
                  href={chatLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Test Chat</span>
                </a>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              disabled={!qrSvg}
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download SVG</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl || downloadingCard}
              onClick={() => void handleDownloadTableCard()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{downloadingCard ? 'Preparing Card...' : 'Printable Table Card'}</span>
            </button>
          </div>
        </div>

        {/* Right Live Scannable QR Preview */}
        <div className="lg:col-span-5">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 flex flex-col items-center text-center space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Scan to Chat on WhatsApp</span>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-3 w-56 h-56 flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`WhatsApp QR code to chat with ${restaurantName}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-xs text-slate-500 px-3 text-center">
                  {qrError || 'Generating QR code...'}
                </div>
              )}
            </div>

            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900">{restaurantName}</p>
              <p className="text-xs font-mono tabular-nums text-slate-600">
                {phoneValidation.valid ? phoneValidation.formatted : 'Invalid phone number'}
              </p>
            </div>

            <p className="text-[11px] text-slate-500 max-w-xs leading-relaxed">
              Customers scan with any phone camera to open WhatsApp directly with {restaurantName}
              {prefilledMessage.trim() ? ' and a ready-to-send message.' : '.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
