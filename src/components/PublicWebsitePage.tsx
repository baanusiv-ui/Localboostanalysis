import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coffee,
  Gift,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  QrCode,
  ShoppingBag,
  Star,
} from 'lucide-react';
import { WhatsAppChatWidget } from './WhatsAppChatWidget';

interface PublicWebsitePageProps {
  receiptToken?: string | null;
}

export function PublicWebsitePage({ receiptToken }: PublicWebsitePageProps) {
  const [lang, setLang] = useState<'en' | 'ta'>('en');
  const [receiptChatOpen, setReceiptChatOpen] = useState(false);
  const [storefront, setStorefront] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Online ordering cart
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [serviceMode, setServiceMode] = useState<'pickup' | 'takeaway' | 'dine_in'>('pickup');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<any>(null);
  const [trackedOrder, setTrackedOrder] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (receiptToken) {
      fetch(`/api/public/pbos/receipts/${encodeURIComponent(receiptToken)}`)
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw new Error(data.error || 'Receipt not found.');
          if (!cancelled) setReceipt(data.receipt);
        })
        .catch((err) => {
          if (!cancelled) setError(err?.message || 'Unable to load receipt.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    fetch('/api/public/pbos/storefront')
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Unable to load storefront.');
        if (!cancelled) setStorefront(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Unable to load Paanagam Café menu.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [receiptToken]);

  const handlePlaceOnlineOrder = async () => {
    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([sku, qty]) => ({ sku, qty }));
    if (items.length === 0) {
      setError(lang === 'ta' ? 'குறைந்தபட்சம் ஒரு உணவைத் தேர்ந்தெடுக்கவும்.' : 'Please select at least one item.');
      return;
    }
    setPlacingOrder(true);
    setError(null);
    try {
      const res = await fetch('/api/public/pbos/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerPhone,
          serviceMode,
          items,
          idempotencyKey: `web-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order failed.');
      setPlacedOrder(data.order);
      setCart({});
    } catch (err: any) {
      setError(err?.message || 'Unable to place order.');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleRefreshOrderStatus = async () => {
    if (!placedOrder) return;
    const res = await fetch(
      `/api/public/pbos/orders/${encodeURIComponent(placedOrder.orderId)}?token=${encodeURIComponent(placedOrder.trackingToken)}`
    );
    if (res.ok) {
      const data = await res.json();
      setTrackedOrder(data.order);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFF8E7] text-[#3E2723] flex items-center justify-center p-6 text-sm">
        Loading Paanagam Café (பானகம் கஃபே)...
      </div>
    );
  }

  // Privacy-protected Customer QR Receipt View (/receipt/:token)
  if (receiptToken) {
    const defaultGuestName =
      receipt?.customerName && receipt.customerName !== 'Walk-in Guest'
        ? String(receipt.customerName)
        : '';

    return (
      <div className="min-h-screen bg-[#FFF8E7] text-[#3E2723] p-4 sm:p-8 pb-24 flex items-center justify-center">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E8DEC8] shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E8DEC8] pb-3 gap-2">
            <div>
              <h1 className="font-display text-lg font-bold">Paanagam Café · பானகம்</h1>
              <p className="text-xs text-[#6B5142]">
                {lang === 'ta' ? 'சரிபார்க்கப்பட்ட டிஜிட்டல் பில் ரசீது' : 'Verified Digital Bill QR Receipt'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLang((l) => (l === 'en' ? 'ta' : 'en'))}
                className="px-2.5 py-1 rounded-lg bg-[#D97706] text-white text-[11px] font-semibold cursor-pointer"
              >
                {lang === 'en' ? 'தமிழ்' : 'English'}
              </button>
              <QrCode className="w-6 h-6 text-[#26966C]" />
            </div>
          </div>
          {error || !receipt ? (
            <p className="text-xs text-red-700">{error || 'Receipt not found.'}</p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B5142]">{lang === 'ta' ? 'பில் எண்' : 'Bill Number'}</span>
                <span className="font-mono font-semibold">{receipt.billNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B5142]">{lang === 'ta' ? 'வாடிக்கையாளர்' : 'Guest'}</span>
                <span>{receipt.customerName} ({receipt.customerPhoneMasked})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B5142]">{lang === 'ta' ? 'கட்டணம்' : 'Payment'}</span>
                <span className="uppercase font-semibold text-[#26966C]">
                  {receipt.paymentMode} · {receipt.paymentStatus}
                </span>
              </div>
              <div className="border-t border-b border-[#E8DEC8] py-2 space-y-1.5">
                {receipt.items.map((item: any, idx: number) => (
                  <div key={idx} className="flex justify-between">
                    <span>
                      {item.qty}× {item.name}
                    </span>
                    <span className="font-mono">₹{item.lineTotalInr}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B5142]">{lang === 'ta' ? 'துணை மொத்தம்' : 'Subtotal'}</span>
                <span className="font-mono">₹{receipt.subtotalInr}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B5142]">GST</span>
                <span className="font-mono">₹{receipt.gstTotalInr}</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1">
                <span>{lang === 'ta' ? 'மொத்தத் தொகை' : 'Grand Total'}</span>
                <span className="font-mono">₹{receipt.grandTotalInr}</span>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => setReceiptChatOpen(true)}
              className="w-full py-2.5 px-3 rounded-lg bg-[#3B261C] hover:bg-[#2A1A13] text-[#FFF8E7] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 text-[#D6A437]" />
              <span>
                {lang === 'ta'
                  ? 'இந்த பில் பற்றி கேட்க / கருத்து தெரிவிக்க (WhatsApp)'
                  : 'Need help or have feedback on this bill? Chat on WhatsApp'}
              </span>
            </button>
            <a
              href="/web"
              className="block text-center w-full py-2.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold"
            >
              {lang === 'ta' ? 'பானகம் கஃபே மெனுவைப் பார்க்க' : 'Visit Paanagam Café Menu'}
            </a>
          </div>
        </div>
        <WhatsAppChatWidget
          lang={lang}
          source="pos-receipt"
          receiptNumber={receipt?.billNumber}
          defaultName={defaultGuestName}
          open={receiptChatOpen}
          onOpenChange={setReceiptChatOpen}
        />
      </div>
    );
  }

  const brand = storefront?.brand;
  const menu: any[] = storefront?.menu || [];
  const cartTotal = menu.reduce((sum, item) => sum + (cart[item.sku] || 0) * item.priceInr, 0);

  return (
    <div className="min-h-screen bg-[#FFF8E7] text-[#3E2723]">
      {/* Public Storefront Header */}
      <header className="sticky top-0 z-30 bg-[#3E2723] text-[#FFF8E7] border-b border-[#5B3D2E]">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Coffee className="w-6 h-6 text-[#D97706]" />
            <div>
              <h1 className="font-display text-base font-bold leading-tight">
                {lang === 'ta' ? brand?.nameTa || 'பானகம் கஃபே' : brand?.nameEn || 'Paanagam Café'}
              </h1>
              <p className="text-[11px] text-[#E8DEC8]">
                {lang === 'ta' ? 'வளையப்பட்டி · தமிழ் பாரம்பரிய சுவை' : 'Valayapatty · Traditional Tamil Café'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'en' ? 'ta' : 'en'))}
              className="px-3 py-1.5 rounded-lg bg-[#D97706] text-white text-xs font-semibold cursor-pointer"
            >
              {lang === 'en' ? 'தமிழ்' : 'English'}
            </button>
            <a
              href={brand?.whatsappUrl || 'https://wa.me/919361088577'}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-10">
        {/* Hero */}
        <section className="rounded-2xl bg-white border border-[#E8DEC8] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#26966C]">
              {lang === 'ta' ? 'நேரடி மெனு & ஆன்லைன் ஆர்டர்' : 'Live Menu & Direct Online Ordering'}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
              {lang === 'ta' ? brand?.taglineTa : brand?.taglineEn}
            </h2>
            <div className="flex flex-wrap gap-4 text-xs text-[#6B5142] pt-2">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#D97706]" />
                {lang === 'ta' ? brand?.openingHoursTa : brand?.openingHoursEn}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#26966C]" />
                {lang === 'ta' ? brand?.addressTa : brand?.addressEn}
              </span>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="#live-menu"
                className="px-4 py-2.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold"
              >
                {lang === 'ta' ? 'இப்போதே ஆர்டர் செய்க' : 'Order Fresh Now'}
              </a>
              <a
                href={brand?.googleMapsDirectionsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#E8DEC8] text-xs font-semibold"
              >
                <Navigation className="w-3.5 h-3.5" />
                {lang === 'ta' ? 'வழிகாட்டி' : 'Directions'}
              </a>
            </div>
          </div>
          <img
            src="/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg"
            alt="Paanagam Café Filter Coffee"
            className="w-full h-64 object-cover rounded-xl border border-[#E8DEC8]"
          />
        </section>

        {/* Rewards & Offers */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(storefront?.offers || []).map((offer: any) => (
            <div
              key={offer.id}
              className="rounded-xl bg-white border border-[#E8DEC8] p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <Gift className="w-5 h-5 text-[#D97706] shrink-0" />
                <p className="text-xs font-semibold">
                  {lang === 'ta' ? offer.titleTa : offer.titleEn}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded bg-[#FFF8E7] border border-[#E8DEC8] text-[11px] font-semibold text-[#D97706] whitespace-nowrap">
                {lang === 'ta' ? offer.badgeTa : offer.badgeEn}
              </span>
            </div>
          ))}
        </section>

        {/* Live Menu & Direct Online Ordering */}
        <section id="live-menu" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <h3 className="font-display text-xl font-bold">
              {lang === 'ta' ? 'நேரடி மெனு' : 'Live Menu'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {menu.map((item) => {
                const qty = cart[item.sku] || 0;
                const soldOut = !item.availableOnWebsite || item.availability === 'sold_out';
                return (
                  <div
                    key={item.sku}
                    className={`rounded-xl bg-white border border-[#E8DEC8] p-4 space-y-2 ${
                      soldOut ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold">
                          {lang === 'ta' ? item.tamilName : item.name}
                        </p>
                        <p className="text-[11px] text-[#6B5142]">
                          {lang === 'ta' ? item.name : item.tamilName}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#26966C]">₹{item.priceInr}</span>
                    </div>
                    <p className="text-xs text-[#6B5142]">
                      {lang === 'ta' ? item.descriptionTa : item.descriptionEn}
                    </p>
                    <div className="flex items-center justify-between pt-2">
                      <span
                        className={`text-[11px] font-semibold ${
                          soldOut
                            ? 'text-red-700'
                            : item.availability === 'low_stock'
                              ? 'text-amber-700'
                              : 'text-[#26966C]'
                        }`}
                      >
                        {soldOut
                          ? lang === 'ta'
                            ? 'இருப்பு இல்லை'
                            : 'Sold Out'
                          : item.availability === 'low_stock'
                            ? lang === 'ta'
                              ? 'குறைந்த இருப்பு'
                              : 'Limited Stock'
                            : lang === 'ta'
                              ? 'இருப்பில் உள்ளது'
                              : 'Available Now'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={qty <= 0}
                          onClick={() => setCart((c) => ({ ...c, [item.sku]: Math.max(0, (c[item.sku] || 0) - 1) }))}
                          className="w-7 h-7 rounded border border-[#E8DEC8] text-xs font-bold cursor-pointer disabled:opacity-40"
                        >
                          -
                        </button>
                        <span className="w-5 text-center text-xs font-mono font-bold">{qty}</span>
                        <button
                          type="button"
                          disabled={soldOut}
                          onClick={() => setCart((c) => ({ ...c, [item.sku]: (c[item.sku] || 0) + 1 }))}
                          className="w-7 h-7 rounded bg-[#26966C] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Order Checkout Card */}
          <div className="rounded-2xl bg-white border border-[#E8DEC8] p-5 space-y-4 h-fit sticky top-20">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-[#26966C]" />
              <h3 className="font-display text-base font-bold">
                {lang === 'ta' ? 'உங்கள் ஆர்டர்' : 'Your Order'}
              </h3>
            </div>

            {error && <p className="text-xs text-red-700 bg-red-50 p-2.5 rounded-lg">{error}</p>}

            <div className="space-y-2.5">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={lang === 'ta' ? 'உங்கள் பெயர்' : 'Your Name'}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] bg-[#FFF8E7]/50"
              />
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={lang === 'ta' ? 'மொபைல் எண்' : 'Mobile Number'}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] bg-[#FFF8E7]/50"
              />
              <select
                value={serviceMode}
                onChange={(e) => setServiceMode(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] bg-[#FFF8E7]/50"
              >
                <option value="pickup">{lang === 'ta' ? 'நேரில் பெற்றுக்கொள்ள' : 'Counter Pickup'}</option>
                <option value="takeaway">{lang === 'ta' ? 'பார்சல்' : 'Takeaway Parcel'}</option>
                <option value="dine_in">{lang === 'ta' ? 'கடையில் அமர்ந்து' : 'Dine-In'}</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-sm font-bold border-t border-[#E8DEC8] pt-3">
              <span>{lang === 'ta' ? 'மொத்தம்' : 'Total'}</span>
              <span className="font-mono">₹{cartTotal}</span>
            </div>

            <button
              type="button"
              disabled={placingOrder || cartTotal <= 0}
              onClick={handlePlaceOnlineOrder}
              className="w-full py-2.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              {placingOrder
                ? lang === 'ta'
                  ? 'ஆர்டர் அனுப்பப்படுகிறது...'
                  : 'Submitting Order...'
                : lang === 'ta'
                  ? 'ஆர்டர் உறுதி செய்க'
                  : 'Place Order Directly to Kitchen'}
            </button>

            {placedOrder && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Order {placedOrder.orderNumber} Queued in POS!</span>
                </div>
                <p className="text-emerald-800">
                  Current Status:{' '}
                  <strong className="uppercase">{trackedOrder?.status || placedOrder.status}</strong>
                </p>
                <button
                  type="button"
                  onClick={handleRefreshOrderStatus}
                  className="underline text-[#26966C] font-semibold cursor-pointer"
                >
                  Check Live Kitchen Status
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Gallery */}
        <section className="space-y-4">
          <h3 className="font-display text-xl font-bold">
            {lang === 'ta' ? 'பானகம் புகைப்படத் தொகுப்பு' : 'Café Gallery'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(storefront?.gallery || []).map((g: any, idx: number) => (
              <figure key={idx} className="rounded-xl overflow-hidden bg-white border border-[#E8DEC8]">
                <img src={g.url} alt={g.captionEn} className="w-full h-44 object-cover" />
                <figcaption className="p-3 text-xs font-medium">
                  {lang === 'ta' ? g.captionTa : g.captionEn}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        {/* Reviews & Contact Footer */}
        <footer className="rounded-2xl bg-[#3E2723] text-[#FFF8E7] p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h4 className="font-display text-base font-bold">
                {lang === 'ta' ? 'தொடர்பு மற்றும் நேரம்' : 'Contact & Opening Hours'}
              </h4>
              <p className="text-xs text-[#E8DEC8]">
                {lang === 'ta' ? brand?.addressTa : brand?.addressEn}
              </p>
              <p className="text-xs text-[#E8DEC8] flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#D97706]" />
                {brand?.phone}
              </p>
              <p className="text-xs text-[#E8DEC8] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#D97706]" />
                {lang === 'ta' ? brand?.openingHoursTa : brand?.openingHoursEn}
              </p>
            </div>
            <div className="space-y-2">
              <h4 className="font-display text-base font-bold flex items-center gap-1.5">
                <Star className="w-4 h-4 text-[#D97706]" />
                {lang === 'ta' ? 'வாடிக்கையாளர் கருத்துக்கள்' : 'Verified Guest Reviews'}
              </h4>
              {(storefront?.reviews || []).length === 0 ? (
                <p className="text-xs text-[#E8DEC8]">
                  Visit Paanagam Café in Valayapatty and share your experience via our table QR code.
                </p>
              ) : (
                (storefront?.reviews || []).slice(0, 2).map((rev: any) => (
                  <p key={rev.reviewId} className="text-xs text-[#E8DEC8]">
                    “{rev.reviewText}” — <strong>{rev.authorName}</strong> ({rev.rating}★)
                  </p>
                ))
              )}
            </div>
          </div>
          <div className="border-t border-[#5B3D2E] pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#D4C2AD]">
            <span>© 2026 Paanagam Café (பானகம்) · Powered by Paanagam Business OS</span>
            <div className="flex gap-4">
              <a href="/privacy-policy" className="underline">
                Privacy Policy
              </a>
              <a href="/data-deletion" className="underline">
                Data Deletion
              </a>
            </div>
          </div>
        </footer>
      </main>
      <WhatsAppChatWidget lang={lang} />
    </div>
  );
}
