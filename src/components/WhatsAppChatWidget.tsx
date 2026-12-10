import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, MessageCircle, Receipt, Send, X } from 'lucide-react';

interface WhatsAppChatWidgetProps {
  lang?: 'en' | 'ta';
  endpoint?: string;
  source?: 'website-widget' | 'pos-receipt';
  receiptNumber?: string;
  defaultName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function WhatsAppChatWidget({
  lang = 'en',
  endpoint = '/api/wacrm/lead',
  source = 'website-widget',
  receiptNumber,
  defaultName = '',
  open: controlledOpen,
  onOpenChange,
}: WhatsAppChatWidgetProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (controlledOpen === undefined) {
      setInternalOpen(resolved);
    }
    onOpenChange?.(resolved);
  };

  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState('+91');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (defaultName && !name) {
      setName(defaultName);
    }
  }, [defaultName, name]);

  const isTamil = lang === 'ta';
  const isReceiptContext = source === 'pos-receipt' || Boolean(receiptNumber);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const cleanName = name.trim();
    const cleanPhone = phone.trim().replace(/[\s\-().]/g, '');
    const cleanMessage = message.trim();

    if (!cleanName) {
      setError(isTamil ? 'உங்கள் பெயரை உள்ளிடவும்.' : 'Please enter your name.');
      return;
    }
    if (!/^\+[1-9]\d{7,14}$/.test(cleanPhone)) {
      setError(
        isTamil
          ? 'நாட்டுக் குறியீட்டுடன் சரியான வாட்ஸ்அப் எண்ணை உள்ளிடவும் (எ.கா. +919488713616).'
          : 'Please enter a valid WhatsApp number with country code (e.g. +919488713616).'
      );
      return;
    }
    if (!cleanMessage) {
      setError(isTamil ? 'உங்கள் செய்தியை உள்ளிடவும்.' : 'Please enter your message.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          phone: cleanPhone,
          message: cleanMessage,
          source: isReceiptContext ? 'pos-receipt' : 'website-widget',
          ...(receiptNumber ? { receiptNumber } : {}),
          page: typeof window !== 'undefined' ? window.location.href : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error ||
            (isTamil
              ? 'செய்தியை அனுப்ப முடியவில்லை. மீண்டும் முயற்சிக்கவும்.'
              : 'Unable to send your message right now. Please try again.')
        );
      }

      setSuccessMessage(
        data.message ||
          (isTamil
            ? 'நன்றி! எங்கள் குழு வாட்ஸ்அப்பில் உங்களுக்கு விரைவில் பதிலளிக்கும்.'
            : 'Thanks! Our team has received your inquiry and will reply on WhatsApp.')
      );
      setName(defaultName);
      setPhone('+91');
      setMessage('');
    } catch (err: any) {
      setError(err?.message || 'Unable to send message.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed right-5 bottom-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label={
            isReceiptContext
              ? isTamil
                ? 'பில் உதவி வாட்ஸ்அப் உரையாடல்'
                : 'Receipt Support WhatsApp Chat'
              : isTamil
                ? 'வாட்ஸ்அப் உரையாடல்'
                : 'WhatsApp Chat'
          }
          className="w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[#E8DEC8] bg-[#FFFDF7] shadow-2xl overflow-hidden text-[#3E2723]"
        >
          <div className="bg-[#3B261C] text-[#FFF8E7] px-4 py-3.5 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-bold flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#D6A437]" />
                <span>
                  {isReceiptContext
                    ? isTamil
                      ? 'பில் உதவி & கருத்து'
                      : 'Receipt Help & Feedback'
                    : isTamil
                      ? 'வாட்ஸ்அப்பில் கேளுங்கள்'
                      : 'Chat on WhatsApp'}
                </span>
              </h3>
              {receiptNumber && (
                <p className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-mono text-[#F7E6C4]">
                  <Receipt className="w-3 h-3 text-[#D6A437]" />
                  <span>Bill #{receiptNumber}</span>
                </p>
              )}
              <p className="text-[11px] text-[#E8DEC8] leading-snug">
                {isReceiptContext
                  ? isTamil
                    ? 'இந்த பில் பற்றிய கேள்வி அல்லது கருத்தை அனுப்புங்கள் — வாட்ஸ்அப்பில் பதிலளிப்போம்.'
                    : 'Share feedback or ask about this order — our team will reply on WhatsApp.'
                  : isTamil
                    ? 'உங்கள் கேள்வியை அனுப்புங்கள் — எங்கள் குழு வாட்ஸ்அப்பில் பதிலளிக்கும்.'
                    : 'Send us a note and our team will reply directly on WhatsApp.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={isTamil ? 'மூடு' : 'Close chat'}
              className="p-1 rounded-lg hover:bg-white/10 text-[#FFF8E7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-4 space-y-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#3B261C]">
                {isTamil ? 'உங்கள் பெயர்' : 'Your Name'}
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isTamil ? 'எ.கா. கார்த்திக்' : 'e.g. Karthik'}
                className="w-full rounded-xl border border-[#D8CBB3] bg-white px-3 py-2 text-sm text-[#221712] focus:border-[#3B261C] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#3B261C]">
                {isTamil ? 'வாட்ஸ்அப் எண்' : 'WhatsApp Number'}
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919488713616"
                className="w-full rounded-xl border border-[#D8CBB3] bg-white px-3 py-2 text-sm text-[#221712] focus:border-[#3B261C] focus:outline-none"
              />
              <p className="text-[11px] text-[#7A6252]">
                {isTamil ? 'நாட்டுக் குறியீட்டுடன் (+91...)' : 'Include country code starting with +'}
              </p>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#3B261C]">
                {isTamil ? 'செய்தி' : 'Message'}
              </label>
              <textarea
                required
                rows={3}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  isReceiptContext
                    ? isTamil
                      ? 'உணவு சுவை, பில் அல்லது உதவி பற்றி எழுதுங்கள்...'
                      : 'Tell us how your order was or ask a question about this bill...'
                    : isTamil
                      ? 'ஆர்டர், மெனு அல்லது டேபிள் பற்றி கேளுங்கள்...'
                      : 'Ask about our menu, catering, or pickup timings...'
                }
                className="w-full rounded-xl border border-[#D8CBB3] bg-white px-3 py-2 text-sm text-[#221712] focus:border-[#3B261C] focus:outline-none resize-y"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {error}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{successMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#3B261C] hover:bg-[#2A1A13] disabled:opacity-60 text-[#FFF8E7] px-4 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isTamil ? 'அனுப்புகிறது...' : 'Sending...'}</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>{isTamil ? 'வாட்ஸ்அப்பில் அனுப்பு' : 'Send via WhatsApp'}</span>
                </>
              )}
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-full bg-[#3B261C] hover:bg-[#2A1A13] text-[#FFF8E7] px-4 py-3 text-sm font-semibold shadow-xl border border-[#D6A437]/40 cursor-pointer transition-transform hover:-translate-y-0.5"
      >
        <MessageCircle className="w-4 h-4 text-[#D6A437]" />
        <span>
          {isReceiptContext
            ? isTamil
              ? 'பில் உதவி (WhatsApp)'
              : 'Receipt Help (WhatsApp)'
            : isTamil
              ? 'வாட்ஸ்அப் உதவி'
              : 'Chat on WhatsApp'}
        </span>
      </button>
    </div>
  );
}
