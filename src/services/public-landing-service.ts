import crypto from 'node:crypto';

export const CANONICAL_DOMAIN = 'https://96degree.co.in';
export const VALAYAPATTY_PATH = '/valayapatty-cafe';
export const VALAYAPATTY_CANONICAL_URL = `${CANONICAL_DOMAIN}${VALAYAPATTY_PATH}`;
export const HOMEPAGE_CANONICAL_URL = `${CANONICAL_DOMAIN}/`;

export const PUBLIC_LANDING_ASSETS = {
  logo: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
  heroCoffee: '/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg',
  heritageBeverages: '/src/assets/images/paanagam_heritage_beverages_1795826515194.jpg',
  eveningSnacks: '/src/assets/images/paanagam_evening_snacks_1795826516995.jpg',
};

export interface VerifiedGeoCoordinates {
  verified: boolean;
  latitude: number | null;
  longitude: number | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  statusLabel: string;
}

export interface PublicBusinessIdentity {
  businessName: string;
  tamilName: string;
  displayTitle: string;
  tagline: string;
  streetAddress: string;
  locality: string;
  district: string;
  region: string;
  postalCode: string;
  country: string;
  countryCode: string;
  fullAddress: string;
  tamilAddress: string;
  corridorEn: string;
  corridorTa: string;
  phone: string;
  phoneE164: string;
  whatsappUrl: string;
  plannedOpeningDateIso: string;
  plannedOpeningDisplay: string;
  openingHoursDisplay: string;
  openingHoursContextEn: string;
  openingHoursContextTa: string;
  opens: string;
  closes: string;
  languages: string[];
  websiteUrl: string;
  canonicalUrl: string;
  googleMapsDirectionsUrl: string;
  googleMapsShortUrl: string;
  geoCoordinates: VerifiedGeoCoordinates;
  logoUrl: string;
}

export type PublicMenuSectionKey = 'coffee_and_traditional_drinks' | 'evening_family_snacks';

export interface PublicMenuItem {
  id: string;
  name: string;
  tamilName: string;
  sectionKey: PublicMenuSectionKey;
  sectionTitleEn: string;
  sectionTitleTa: string;
  priceInr: number;
  priceDisplay: string;
  descriptionEn: string;
  descriptionTa: string;
  available: boolean;
  isSignature: boolean;
  imageUrl: string | null;
}

export interface BilingualFaqItem {
  id: string;
  category: string;
  questionEn: string;
  questionTa: string;
  answerEn: string;
  answerTa: string;
}

export interface PublicValayapattySnapshot {
  profile: PublicBusinessIdentity;
  items: PublicMenuItem[];
  faqs: BilingualFaqItem[];
  priceRangeDisplay: string;
  syncedAt: string;
  syncSource: 'firebase_pos_sync' | 'verified_canonical_baseline';
  firebaseHubProjectId: string;
  websiteProjectId: string;
  posProjectId: string;
  snapshotHash: string;
}

export const OFFICIAL_VALAYAPATTY_IDENTITY: PublicBusinessIdentity = {
  businessName: 'Paanagam Café',
  tamilName: 'பானகம்',
  displayTitle: 'Paanagam Café / பானகம்',
  tagline: 'காபியும் >< கதையும்',
  streetAddress: '3/15 Trichy Road, Valayapatty',
  locality: 'Valayapatty',
  district: 'Namakkal',
  region: 'Tamil Nadu',
  postalCode: '637020',
  country: 'India',
  countryCode: 'IN',
  fullAddress: '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India',
  tamilAddress: '3/15 திருச்சி சாலை, வளையப்பட்டி, நாமக்கல், தமிழ்நாடு 637020, இந்தியா',
  corridorEn:
    'Conveniently located on Trichy Road (Salem–Trichy Highway corridor) in Valayapatty, Namakkal, serving local families and highway travelers.',
  corridorTa:
    'நாமக்கல் மாவட்டம் வளையப்பட்டியில் உள்ள திருச்சி சாலையில் (சேலம்–திருச்சி நெடுஞ்சாலை வழித்தடம்) அமைந்துள்ள பானகம் கஃபே, உள்ளூர் குடும்பங்கள் மற்றும் நெடுஞ்சாலைப் பயணிகளுக்கான பாரம்பரிய காபி & சிற்றுண்டி நிலையம்.',
  phone: '+91 7871797171',
  phoneE164: '+917871797171',
  whatsappUrl: 'https://wa.me/917871797171?text=Vanakkam%20Paanagam%20Cafe%20Valayapatty!',
  plannedOpeningDateIso: '2026-12-27',
  plannedOpeningDisplay: '27.12.2026',
  openingHoursDisplay: '05:00–20:00',
  openingHoursContextEn: 'Daily — Early Morning Filter Coffee & Evening Family Snacks',
  openingHoursContextTa: 'தினமும் — அதிகாலை பில்டர் காபி மற்றும் மாலை நேர குடும்ப சிற்றுண்டிகள்',
  opens: '05:00',
  closes: '20:00',
  languages: ['Tamil', 'English'],
  websiteUrl: HOMEPAGE_CANONICAL_URL,
  canonicalUrl: VALAYAPATTY_CANONICAL_URL,
  googleMapsDirectionsUrl:
    'https://www.google.com/maps/dir/?api=1&destination=3%2F15+Trichy+Road,+Valayapatty,+Namakkal,+Tamil+Nadu+637020,+India',
  googleMapsShortUrl: 'https://maps.app.goo.gl/Hyva38tTWV8bici26',
  geoCoordinates: {
    verified: false,
    latitude: null,
    longitude: null,
    verifiedBy: null,
    verifiedAt: null,
    statusLabel: 'Pending Owner Verification — Exact GPS coordinates will be published only after owner confirmation.',
  },
  logoUrl: PUBLIC_LANDING_ASSETS.logo,
};

/**
 * Verified canonical public menu baseline for Paanagam Café Valayapatty.
 * Contains strictly public-facing consumer metadata (never internal SOPs, BOMs, or costing).
 */
export const VERIFIED_CANONICAL_PUBLIC_MENU: PublicMenuItem[] = [
  {
    id: 'pub_traditional_filter_coffee',
    name: 'Traditional Filter Coffee',
    tamilName: 'பாரம்பரிய பில்டர் காபி',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 20,
    priceDisplay: '₹20',
    descriptionEn:
      'Freshly brewed South Indian brass-filter decoction blended with farm-fresh boiled milk and served frothy in a traditional davara tumbler.',
    descriptionTa:
      'புதிதாக வடித்த தென்னிந்திய பில்டர் காபி டிகாஷனுடன் காய்ச்சிய பால் சேர்த்து பித்தளை தவராவில் நுரையுடன் பரிமாறப்படும் அசல் காபி.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.heroCoffee,
  },
  {
    id: 'pub_karupatti_coffee',
    name: 'Karupatti Coffee',
    tamilName: 'கருப்பட்டி காபி',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 30,
    priceDisplay: '₹30',
    descriptionEn:
      'Aromatic degree filter coffee naturally sweetened with authentic Tamil Nadu palm jaggery (karupatti) for a deep caramel finish.',
    descriptionTa:
      'அசல் தமிழ்நாட்டு பனை கருப்பட்டியின் இயற்கை இனிப்புடன் நறுமணமான பில்டர் காபி டிகாஷன் சேர்த்து தயாரிக்கப்படும் பாரம்பரிய காபி.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.heritageBeverages,
  },
  {
    id: 'pub_sukku_coffee',
    name: 'Sukku Coffee',
    tamilName: 'சுக்கு காபி',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 25,
    priceDisplay: '₹25',
    descriptionEn:
      'Warm traditional spiced brew crafted with roasted dry ginger (sukku), coriander seeds, black pepper, cardamom, and palm jaggery.',
    descriptionTa:
      'வறுத்த சுக்கு, மல்லி, மிளகு, ஏலக்காய் மற்றும் கருப்பட்டி சேர்த்து சூடாகக் காய்ச்சப்படும் பாரம்பரிய சுக்கு மல்லி காபி.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.heritageBeverages,
  },
  {
    id: 'pub_ginger_honey_tea',
    name: 'Ginger Honey Tea',
    tamilName: 'இஞ்சி தேன் தேநீர்',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 25,
    priceDisplay: '₹25',
    descriptionEn:
      'Freshly crushed ginger steeped in brisk Assam tea liquor and finished with natural honey for a bright, soothing cup.',
    descriptionTa:
      'புதிதாக நசுக்கிய இஞ்சியுடன் தேயிலை மற்றும் இயற்கை தேன் சேர்த்து தயாரிக்கப்படும் சுறுசுறுப்பான இஞ்சி தேன் தேநீர்.',
    available: true,
    isSignature: false,
    imageUrl: PUBLIC_LANDING_ASSETS.heritageBeverages,
  },
  {
    id: 'pub_lemon_grass_tea',
    name: 'Lemon Grass Tea',
    tamilName: 'எலுமிச்சை புல் தேநீர்',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 25,
    priceDisplay: '₹25',
    descriptionEn:
      'Light, fragrant herbal tea infused with freshly cut lemon grass stalks and a subtle citrus note, served hot.',
    descriptionTa:
      'பசுமையான எலுமிச்சை புல் இலைகளின் நறுமணத்துடன் சூடாகப் பரிமாறப்படும் மிருதுவான மூலிகை தேநீர்.',
    available: true,
    isSignature: false,
    imageUrl: PUBLIC_LANDING_ASSETS.heritageBeverages,
  },
  {
    id: 'pub_paanagam',
    name: 'Paanagam',
    tamilName: 'பாரம்பரிய பானகம்',
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
    priceInr: 30,
    priceDisplay: '₹30',
    descriptionEn:
      'Our namesake Tamil heritage cooler made with palm jaggery, fresh lime juice, crushed green cardamom, and dry ginger, served chilled.',
    descriptionTa:
      'பனை வெல்லம், புதிய எலுமிச்சை சாறு, ஏலக்காய் மற்றும் சுக்கு சேர்த்து குளிர்ச்சியாகப் பரிமாறப்படும் எங்கள் பாரம்பரிய பானகம்.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.heritageBeverages,
  },
  {
    id: 'pub_bun_muska',
    name: 'Bun Muska',
    tamilName: 'பன் மஸ்கா',
    sectionKey: 'evening_family_snacks',
    sectionTitleEn: 'Evening Family Snacks',
    sectionTitleTa: 'மாலை நேர சிற்றுண்டிகள்',
    priceInr: 40,
    priceDisplay: '₹40',
    descriptionEn:
      'Soft bakery sweet bun gently griddled until warm and generously layered with whipped butter—paired naturally with filter coffee.',
    descriptionTa:
      'மென்மையான பன்னை மிதமாகச் சூடாக்கி வெண்ணெய் தடவிப் பரிமாறப்படும் சுவையான பன் மஸ்கா — பில்டர் காபியுடன் சிறந்த இணை.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.eveningSnacks,
  },
  {
    id: 'pub_pani_puri',
    name: 'Pani Puri',
    tamilName: 'பானி பூரி',
    sectionKey: 'evening_family_snacks',
    sectionTitleEn: 'Evening Family Snacks',
    sectionTitleTa: 'மாலை நேர சிற்றுண்டிகள்',
    priceInr: 40,
    priceDisplay: '₹40',
    descriptionEn:
      'Crisp golden puris filled with spiced potato-chickpea mash and served with freshly ground mint-coriander and tamarind waters.',
    descriptionTa:
      'மொறுமொறுப்பான பூரிகளில் மசாலா உருளைக்கிழங்கு-கொண்டைக்கடலை மற்றும் புதிய புதினா-புளி நீர் சேர்த்துப் பரிமாறப்படும் மாலை சிற்றுண்டி.',
    available: true,
    isSignature: true,
    imageUrl: PUBLIC_LANDING_ASSETS.eveningSnacks,
  },
  {
    id: 'pub_chicken_pops',
    name: 'Chicken Pops',
    tamilName: 'சிக்கன் பாப்ஸ்',
    sectionKey: 'evening_family_snacks',
    sectionTitleEn: 'Evening Family Snacks',
    sectionTitleTa: 'மாலை நேர சிற்றுண்டிகள்',
    priceInr: 90,
    priceDisplay: '₹90',
    descriptionEn:
      'Bite-sized boneless chicken pieces marinated in house South Indian spices and fried golden crisp to order.',
    descriptionTa:
      'தென்னிந்திய மசாலாக்களில் ஊறவைத்து மொறுமொறுப்பாகப் பொரித்து சூடாகப் பரிமாறப்படும் சிக்கன் பாப்ஸ்.',
    available: true,
    isSignature: false,
    imageUrl: PUBLIC_LANDING_ASSETS.eveningSnacks,
  },
];

// Fields that MUST NEVER leak onto any public website payload or JSON-LD
const FORBIDDEN_INTERNAL_KEYS = new Set([
  'ingredients',
  'bomIngredients',
  'wastagePercent',
  'packagingCost',
  'targetFoodCostPercent',
  'historicalCost',
  'costPerUnit',
  'costingHistory',
  'prepStepsEn',
  'prepStepsTa',
  'cookingStepsEn',
  'cookingStepsTa',
  'ccpNotesEn',
  'ccpNotesTa',
  'sopSteps',
  'recipeFormula',
  'standardBatchYield',
  'inventory',
  'inventoryQty',
  'stockCount',
  'ownerUid',
  'encryptedPayload',
]);

function parsePriceInr(rawPrice: unknown): number | null {
  if (typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice > 0) {
    return Math.round(rawPrice);
  }
  if (typeof rawPrice === 'string') {
    const cleaned = rawPrice.replace(/[^0-9.]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return null;
}

function inferMenuSection(category: string, name: string): {
  sectionKey: PublicMenuSectionKey;
  sectionTitleEn: string;
  sectionTitleTa: string;
} {
  const hay = `${category} ${name}`.toLowerCase();
  if (
    hay.includes('snack') ||
    hay.includes('bun') ||
    hay.includes('puri') ||
    hay.includes('chicken') ||
    hay.includes('vada') ||
    hay.includes('samosa') ||
    hay.includes('bite') ||
    hay.includes('food')
  ) {
    return {
      sectionKey: 'evening_family_snacks',
      sectionTitleEn: 'Evening Family Snacks',
      sectionTitleTa: 'மாலை நேர சிற்றுண்டிகள்',
    };
  }
  return {
    sectionKey: 'coffee_and_traditional_drinks',
    sectionTitleEn: 'Coffee & Traditional Drinks',
    sectionTitleTa: 'காபி மற்றும் பாரம்பரிய பானங்கள்',
  };
}

/**
 * Strictly sanitizes POS / Intelligence menu records for public website publishing.
 * Drops unavailable/inactive items and guarantees internal SOP recipes, BOMs, and financials are never exposed.
 */
export function sanitizePublicMenuItems(rawRecords: Array<Record<string, unknown>>): PublicMenuItem[] {
  const canonicalByName = new Map(
    VERIFIED_CANONICAL_PUBLIC_MENU.map((item) => [item.name.toLowerCase(), item])
  );
  const result: PublicMenuItem[] = [];
  const seen = new Set<string>();

  for (const raw of rawRecords) {
    if (!raw || typeof raw !== 'object') continue;
    // Only include active / approved / available items
    const status = String(raw.status ?? raw.activationStatus ?? 'active').toLowerCase();
    if (status === 'inactive' || status === 'archived' || status === 'rejected' || status === 'draft') {
      continue;
    }
    if (raw.available === false || raw.inStock === false || raw.isPublic === false) {
      continue;
    }

    const name = String(raw.name || raw.dishName || raw.title || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;

    // Exclude synthetic placeholder items
    if (/^heritage south indian beverage recipe \d+$/i.test(name)) continue;

    const priceInr = parsePriceInr(raw.sellingPrice ?? raw.price ?? raw.priceInr);
    if (!priceInr) continue;

    const canonical = canonicalByName.get(key);
    const sec = inferMenuSection(String(raw.category || ''), name);
    const tamilName = String(raw.tamilName || canonical?.tamilName || name).trim();
    const descriptionEn = String(
      raw.descriptionEn || raw.description || canonical?.descriptionEn || `Freshly prepared ${name} served at Paanagam Café, Valayapatty.`
    )
      .trim()
      .slice(0, 260);
    const descriptionTa = String(
      raw.descriptionTa || canonical?.descriptionTa || `வளையப்பட்டி பானகம் கஃபேயில் புதிதாகத் தயாரிக்கப்படும் ${tamilName}.`
    )
      .trim()
      .slice(0, 260);

    const rawImg = typeof raw.imageUrl === 'string' && raw.imageUrl.trim() ? raw.imageUrl.trim() : null;
    const safeImageUrl =
      rawImg && (rawImg.startsWith('/src/assets/') || rawImg.startsWith('https://')) && !rawImg.includes('unsplash.com')
        ? rawImg
        : canonical?.imageUrl ||
          (sec.sectionKey === 'evening_family_snacks'
            ? PUBLIC_LANDING_ASSETS.eveningSnacks
            : PUBLIC_LANDING_ASSETS.heritageBeverages);

    const cleanItem: PublicMenuItem = {
      id: String(raw.id || raw.sourceRecordId || `pub_${key.replace(/[^a-z0-9]+/g, '_')}`).slice(0, 80),
      name,
      tamilName,
      sectionKey: canonical?.sectionKey || sec.sectionKey,
      sectionTitleEn: canonical?.sectionTitleEn || sec.sectionTitleEn,
      sectionTitleTa: canonical?.sectionTitleTa || sec.sectionTitleTa,
      priceInr,
      priceDisplay: `₹${priceInr}`,
      descriptionEn,
      descriptionTa,
      available: true,
      isSignature: Boolean(raw.isSignature ?? canonical?.isSignature ?? false),
      imageUrl: safeImageUrl,
    };

    // Double-check no forbidden internal property accidentally carried over
    for (const forbidden of FORBIDDEN_INTERNAL_KEYS) {
      if (forbidden in (cleanItem as unknown as Record<string, unknown>)) {
        delete (cleanItem as unknown as Record<string, unknown>)[forbidden];
      }
    }

    seen.add(key);
    result.push(cleanItem);
  }

  return result;
}

export function computePriceRangeDisplay(items: PublicMenuItem[]): string {
  const prices = items.map((i) => i.priceInr).filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length === 0) return '₹20–₹90';
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? `₹${min}` : `₹${min}–₹${max}`;
}

/**
 * Generates the 8 Answer-Engine Optimized bilingual FAQs strictly from verified business and menu data.
 */
export function buildBilingualFaqs(
  profile: PublicBusinessIdentity,
  items: PublicMenuItem[]
): BilingualFaqItem[] {
  const drinks = items.filter((i) => i.sectionKey === 'coffee_and_traditional_drinks');
  const snacks = items.filter((i) => i.sectionKey === 'evening_family_snacks');
  const priceRange = computePriceRangeDisplay(items);

  const drinkListEn = drinks.length
    ? drinks.map((d) => `${d.name} (${d.priceDisplay})`).join(', ')
    : 'Traditional Filter Coffee (₹20), Karupatti Coffee (₹30), Sukku Coffee (₹25), Ginger Honey Tea (₹25), Lemon Grass Tea (₹25), and Paanagam (₹30)';
  const drinkListTa = drinks.length
    ? drinks.map((d) => `${d.tamilName} (${d.priceDisplay})`).join(', ')
    : 'பாரம்பரிய பில்டர் காபி (₹20), கருப்பட்டி காபி (₹30), சுக்கு காபி (₹25), இஞ்சி தேன் தேநீர் (₹25), எலுமிச்சை புல் தேநீர் (₹25), பாரம்பரிய பானகம் (₹30)';

  const snackListEn = snacks.length
    ? snacks.map((s) => `${s.name} (${s.priceDisplay})`).join(', ')
    : 'Bun Muska (₹40), Pani Puri (₹40), and Chicken Pops (₹90)';
  const snackListTa = snacks.length
    ? snacks.map((s) => `${s.tamilName} (${s.priceDisplay})`).join(', ')
    : 'பன் மஸ்கா (₹40), பானி பூரி (₹40), சிக்கன் பாப்ஸ் (₹90)';

  const filterCoffee = items.find((i) => i.name.toLowerCase().includes('filter coffee'));
  const filterCoffeePrice = filterCoffee ? filterCoffee.priceDisplay : '₹20';

  return [
    {
      id: 'faq_location',
      category: 'Location',
      questionEn: 'Where is Paanagam Café located?',
      questionTa: 'பானகம் கஃபே எங்கே உள்ளது?',
      answerEn: `Paanagam Café (பானகம்) is located at ${profile.fullAddress}, right on Trichy Road along the Salem–Trichy Highway corridor, serving Valayapatty families, Namakkal commuters, and highway travelers.`,
      answerTa: `பானகம் கஃபே ${profile.tamilAddress} என்ற முகவரியில், சேலம்–திருச்சி நெடுஞ்சாலை வழித்தடமான திருச்சி சாலையில் வளையப்பட்டி குடும்பங்கள் மற்றும் பயணிகளுக்காக அமைந்துள்ளது.`,
    },
    {
      id: 'faq_hours',
      category: 'Hours',
      questionEn: 'What are the opening hours?',
      questionTa: 'கடை திறந்திருக்கும் நேரம் என்ன?',
      answerEn: `Paanagam Café is planned to operate daily from ${profile.openingHoursDisplay} (5:00 AM to 8:00 PM) for early morning filter coffee commuters and evening family snack visits.`,
      answerTa: `பானகம் கஃபே தினமும் காலை 5:00 மணி முதல் இரவு 8:00 மணி வரை (${profile.openingHoursDisplay}) அதிகாலை பில்டர் காபி மற்றும் மாலை நேர குடும்ப சிற்றுண்டிகளுக்காக செயல்படத் திட்டமிடப்பட்டுள்ளது.`,
    },
    {
      id: 'faq_opening',
      category: 'Grand Opening',
      questionEn: 'When is the grand opening?',
      questionTa: 'திறப்பு விழா எப்போது?',
      answerEn: `The planned grand opening of Paanagam Café in Valayapatty, Namakkal is on ${profile.plannedOpeningDisplay} (December 27, 2026).`,
      answerTa: `வளையப்பட்டி, நாமக்கல் பானகம் கஃபேயின் திட்டமிடப்பட்ட திறப்பு விழா ${profile.plannedOpeningDisplay} (டிசம்பர் 27, 2026) அன்று நடைபெறுகிறது.`,
    },
    {
      id: 'faq_coffee_drinks',
      category: 'Coffee & Drinks',
      questionEn: 'What coffee and traditional drinks are served?',
      questionTa: 'என்னென்ன காபி மற்றும் பாரம்பரிய பானங்கள் கிடைக்கும்?',
      answerEn: `Approved public beverages include ${drinkListEn}, prepared freshly with traditional brass-filter decoction, palm jaggery (karupatti), and natural spices.`,
      answerTa: `எங்கள் அங்கீகரிக்கப்பட்ட பானங்களில் ${drinkListTa} ஆகியவை பாரம்பரிய பில்டர் டிகாஷன், பனை கருப்பட்டி மற்றும் இயற்கை மசாலாக்களுடன் புதிதாகப் பரிமாறப்படுகின்றன.`,
    },
    {
      id: 'faq_snacks',
      category: 'Snacks',
      questionEn: 'What snacks are available?',
      questionTa: 'மாலை நேர சிற்றுண்டிகள் என்னென்ன உள்ளன?',
      answerEn: `Evening and all-day café snacks currently approved on the menu include ${snackListEn}.`,
      answerTa: `தற்போது அங்கீகரிக்கப்பட்டுள்ள மாலை நேர சிற்றுண்டிகளில் ${snackListTa} ஆகியவை சூடாகவும் மொறுமொறுப்பாகவும் கிடைக்கும்.`,
    },
    {
      id: 'faq_pricing',
      category: 'Pricing',
      questionEn: 'How much do items cost?',
      questionTa: 'உணவுப் பொருட்களின் விலை என்ன?',
      answerEn: `Current verified menu prices range from ${priceRange}, starting with Traditional Filter Coffee at ${filterCoffeePrice}. All published prices sync from Paanagam POS via Paanagam Intelligence.`,
      answerTa: `தற்போதைய அங்கீகரிக்கப்பட்ட விலைப்பட்டியல் ${priceRange} வரை உள்ளது; பாரம்பரிய பில்டர் காபி ${filterCoffeePrice} முதல் தொடங்குகிறது. அனைத்து விலைகளும் Paanagam POS மூலம் புதுப்பிக்கப்படுகின்றன.`,
    },
    {
      id: 'faq_whatsapp',
      category: 'WhatsApp',
      questionEn: 'Can customers order or enquire via WhatsApp?',
      questionTa: 'வாட்ஸ்அப் மூலம் ஆர்டர் செய்யலாமா?',
      answerEn: `Yes. Customers can message or enquire on WhatsApp at ${profile.phone}. All WhatsApp messages, menu enquiries, and takeaway order requests are coordinated through Paanagam Intelligence.`,
      answerTa: `ஆம். வாடிக்கையாளர்கள் ${profile.phone} என்ற வாட்ஸ்அப் எண்ணில் மெனு விவரங்கள் கேட்கவும் ஆர்டர் தொடர்பான தகவல்களைப் பெறவும் தொடர்பு கொள்ளலாம்.`,
    },
    {
      id: 'faq_rewards',
      category: 'Rewards',
      questionEn: 'How does Paanagam Rewards work?',
      questionTa: 'பானகம் ரிவார்ட்ஸ் எப்படி செயல்படுகிறது?',
      answerEn: `Paanagam Rewards lets guests enroll with their mobile number at the Valayapatty café or via WhatsApp (${profile.phone}) to earn points on repeat coffee and snack visits and redeem approved loyalty offers after opening.`,
      answerTa: `பானகம் ரிவார்ட்ஸ் திட்டத்தில் வளையப்பட்டி கஃபே அல்லது வாட்ஸ்அப் (${profile.phone}) மூலம் மொபைல் எண்ணை இணைத்து, தொடர் வருகைகளில் புள்ளிகள் சேகரித்து அங்கீகரிக்கப்பட்ட சலுகைகளைப் பெறலாம்.`,
    },
  ];
}

/**
 * Builds validated Schema.org JSON-LD combining CafeOrCoffeeShop, PostalAddress,
 * OpeningHoursSpecification, Menu/MenuSection/MenuItem, BreadcrumbList, and FAQPage.
 * Strictly omits aggregateRating, review, and unverified GeoCoordinates.
 */
export function buildValayapattyJsonLd(snapshot: PublicValayapattySnapshot): Record<string, unknown> {
  const { profile, items, faqs, priceRangeDisplay } = snapshot;

  const drinks = items.filter((i) => i.sectionKey === 'coffee_and_traditional_drinks');
  const snacks = items.filter((i) => i.sectionKey === 'evening_family_snacks');

  const menuSections: Array<Record<string, unknown>> = [];
  if (drinks.length > 0) {
    menuSections.push({
      '@type': 'MenuSection',
      name: 'Coffee & Traditional Drinks (காபி மற்றும் பாரம்பரிய பானங்கள்)',
      hasMenuItem: drinks.map((item) => ({
        '@type': 'MenuItem',
        name: `${item.name} (${item.tamilName})`,
        description: item.descriptionEn,
        offers: {
          '@type': 'Offer',
          price: String(item.priceInr),
          priceCurrency: 'INR',
          availability: 'https://schema.org/PreOrder',
        },
      })),
    });
  }
  if (snacks.length > 0) {
    menuSections.push({
      '@type': 'MenuSection',
      name: 'Evening Family Snacks (மாலை நேர சிற்றுண்டிகள்)',
      hasMenuItem: snacks.map((item) => ({
        '@type': 'MenuItem',
        name: `${item.name} (${item.tamilName})`,
        description: item.descriptionEn,
        offers: {
          '@type': 'Offer',
          price: String(item.priceInr),
          priceCurrency: 'INR',
          availability: 'https://schema.org/PreOrder',
        },
      })),
    });
  }

  const cafeEntity: Record<string, unknown> = {
    '@type': ['CafeOrCoffeeShop', 'LocalBusiness'],
    '@id': `${profile.canonicalUrl}#cafe`,
    name: profile.businessName,
    alternateName: profile.tamilName,
    slogan: profile.tagline,
    description: `${profile.businessName} (${profile.tamilName} — ${profile.tagline}). ${profile.corridorEn} Planned opening: ${profile.plannedOpeningDisplay}.`,
    url: profile.canonicalUrl,
    telephone: profile.phone,
    image: `${CANONICAL_DOMAIN}${PUBLIC_LANDING_ASSETS.heroCoffee}`,
    logo: `${CANONICAL_DOMAIN}${profile.logoUrl}`,
    hasMap: profile.googleMapsDirectionsUrl,
    address: {
      '@type': 'PostalAddress',
      streetAddress: profile.streetAddress,
      addressLocality: profile.district,
      addressRegion: profile.region,
      postalCode: profile.postalCode,
      addressCountry: profile.countryCode,
    },
    areaServed: [
      { '@type': 'City', name: 'Valayapatty' },
      { '@type': 'AdministrativeArea', name: 'Namakkal District, Tamil Nadu' },
    ],
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: [
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
          'Sunday',
        ],
        opens: profile.opens,
        closes: profile.closes,
      },
    ],
    priceRange: priceRangeDisplay,
    servesCuisine: ['South Indian Filter Coffee', 'Tamil Traditional Drinks', 'Evening Snacks'],
    availableLanguage: ['Tamil', 'English'],
    hasMenu: {
      '@type': 'Menu',
      '@id': `${profile.canonicalUrl}#menu`,
      name: 'Paanagam Café Verified Public Menu',
      hasMenuSection: menuSections,
    },
  };

  // ONLY include GeoCoordinates when explicitly verified by the owner — never guess!
  if (
    profile.geoCoordinates.verified &&
    typeof profile.geoCoordinates.latitude === 'number' &&
    typeof profile.geoCoordinates.longitude === 'number'
  ) {
    cafeEntity.geo = {
      '@type': 'GeoCoordinates',
      latitude: profile.geoCoordinates.latitude,
      longitude: profile.geoCoordinates.longitude,
    };
  }

  // Strictly NEVER include aggregateRating or review without verified publicly visible reviews

  const breadcrumbEntity = {
    '@type': 'BreadcrumbList',
    '@id': `${profile.canonicalUrl}#breadcrumb`,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Paanagam Café Home',
        item: HOMEPAGE_CANONICAL_URL,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Valayapatty Café & FAQ',
        item: profile.canonicalUrl,
      },
    ],
  };

  const faqEntity = {
    '@type': 'FAQPage',
    '@id': `${profile.canonicalUrl}#faq`,
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: `${faq.questionEn} / ${faq.questionTa}`,
      acceptedAnswer: {
        '@type': 'Answer',
        text: `${faq.answerEn} ${faq.answerTa}`,
      },
    })),
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [cafeEntity, breadcrumbEntity, faqEntity],
  };
}

// ============================================================================
// Server-side Live Synced Snapshot Store (Synced from Firebase / Intelligence)
// ============================================================================

let activePublicSnapshot: PublicValayapattySnapshot = buildPublicSnapshot({
  items: VERIFIED_CANONICAL_PUBLIC_MENU,
  syncSource: 'verified_canonical_baseline',
});

export function buildPublicSnapshot(
  params: {
    items?: PublicMenuItem[];
    syncSource?: 'firebase_pos_sync' | 'verified_canonical_baseline';
    geoCoordinates?: VerifiedGeoCoordinates;
    syncedAt?: string;
  } = {}
): PublicValayapattySnapshot {
  const safeItems =
    Array.isArray(params.items) && params.items.length > 0
      ? params.items
      : VERIFIED_CANONICAL_PUBLIC_MENU;
  const profile: PublicBusinessIdentity = {
    ...OFFICIAL_VALAYAPATTY_IDENTITY,
    geoCoordinates: params.geoCoordinates ?? OFFICIAL_VALAYAPATTY_IDENTITY.geoCoordinates,
  };
  const priceRangeDisplay = computePriceRangeDisplay(safeItems);
  const faqs = buildBilingualFaqs(profile, safeItems);
  const syncedAt = params.syncedAt || new Date().toISOString();
  const snapshotHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ profile, safeItems, faqs }))
    .digest('hex')
    .slice(0, 16);

  return {
    profile,
    items: safeItems,
    faqs,
    priceRangeDisplay,
    syncedAt,
    syncSource: params.syncSource ?? 'verified_canonical_baseline',
    firebaseHubProjectId: 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7',
    websiteProjectId: 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6',
    posProjectId: 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3',
    snapshotHash,
  };
}

export function getActivePublicValayapattySnapshot(): PublicValayapattySnapshot {
  return activePublicSnapshot;
}

export function setActivePublicValayapattySnapshot(snapshot: PublicValayapattySnapshot): void {
  activePublicSnapshot = snapshot;
}

// ============================================================================
// Crawler Hygiene: robots.txt & sitemap.xml
// ============================================================================

export function generateRobotsTxt(baseUrl = CANONICAL_DOMAIN): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const disallowLines = [
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /pos',
    'Disallow: /pos/',
    'Disallow: /api/',
    'Disallow: /billing',
    'Disallow: /billing/',
    'Disallow: /dashboard',
    'Disallow: /dashboard/',
    'Disallow: /settings',
    'Disallow: /settings/',
    'Disallow: /crm',
    'Disallow: /sop',
    'Disallow: /whatsapp',
    'Disallow: /private',
    'Disallow: /integration/',
  ];

  const blocks = [
    '# Paanagam Website (96degree.co.in) — Approved Search & AI Crawler Policy',
    '# Coordinated via Paanagam Intelligence Central Hub',
    '',
    'User-agent: Googlebot',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: ChatGPT-User',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: Bingbot',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    ...disallowLines,
    '',
    'User-agent: facebookexternalhit',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    'Allow: /privacy-policy',
    'Allow: /data-deletion',
    ...disallowLines,
    '',
    'User-agent: Meta-ExternalAgent',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    'Allow: /privacy-policy',
    'Allow: /data-deletion',
    ...disallowLines,
    '',
    'User-agent: *',
    'Allow: /',
    'Allow: /valayapatty-cafe',
    'Allow: /privacy-policy',
    'Allow: /data-deletion',
    ...disallowLines,
    '',
    `Sitemap: ${cleanBase}/sitemap.xml`,
    '',
  ];

  return blocks.join('\n');
}

export function generateSitemapXml(snapshot: PublicValayapattySnapshot, baseUrl = CANONICAL_DOMAIN): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const lastmod = snapshot.syncedAt.slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${escapeXml(`${cleanBase}/`)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="en-IN" href="${escapeXml(`${cleanBase}/`)}" />
    <xhtml:link rel="alternate" hreflang="ta-IN" href="${escapeXml(`${cleanBase}/`)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${cleanBase}/`)}" />
  </url>
  <url>
    <loc>${escapeXml(`${cleanBase}${VALAYAPATTY_PATH}`)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="en-IN" href="${escapeXml(`${cleanBase}${VALAYAPATTY_PATH}`)}" />
    <xhtml:link rel="alternate" hreflang="ta-IN" href="${escapeXml(`${cleanBase}${VALAYAPATTY_PATH}`)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${cleanBase}${VALAYAPATTY_PATH}`)}" />
  </url>
  <url>
    <loc>${escapeXml(`${cleanBase}/privacy-policy`)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>
  <url>
    <loc>${escapeXml(`${cleanBase}/data-deletion`)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>
</urlset>
`;
}

// ============================================================================
// Safe Escaping & Pre-Rendered Semantic HTML5 Generator (/valayapatty-cafe)
// ============================================================================

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(input: string): string {
  return escapeHtml(input);
}

export function safeJsonLdStringify(obj: unknown): string {
  return JSON.stringify(obj, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Renders a complete, zero-JS-blocker, semantic HTML5 document for `/valayapatty-cafe`.
 * Search engines and AI answer engines (Googlebot, OAI-SearchBot, PerplexityBot, Gemini, ChatGPT)
 * receive all bilingual facts, menu items, INR pricing, FAQs, and JSON-LD directly in the HTML response.
 */
export function renderValayapattyLandingHtml(snapshot: PublicValayapattySnapshot): string {
  const { profile, items, faqs, priceRangeDisplay } = snapshot;
  const jsonLd = buildValayapattyJsonLd(snapshot);

  const drinks = items.filter((i) => i.sectionKey === 'coffee_and_traditional_drinks');
  const snacks = items.filter((i) => i.sectionKey === 'evening_family_snacks');

  const pageTitle =
    'Paanagam Café (பானகம்) Valayapatty, Namakkal — Filter Coffee, Traditional Drinks & FAQ | 96degree.co.in';
  const metaDescription = `Paanagam Café (பானகம் — ${profile.tagline}) at ${profile.streetAddress}, ${profile.district} ${profile.postalCode} on Trichy Road. Planned opening ${profile.plannedOpeningDisplay}, hours ${profile.openingHoursDisplay}. Verified menu (${priceRangeDisplay}), WhatsApp ${profile.phone}, and bilingual Tamil & English FAQ.`;

  const renderMenuArticle = (item: PublicMenuItem) => `
    <article class="menu-item" data-section="${escapeHtml(item.sectionKey)}">
      <div class="menu-item-top">
        <div>
          <h3 class="menu-name">${escapeHtml(item.name)}</h3>
          <p class="menu-tamil" lang="ta">${escapeHtml(item.tamilName)}</p>
        </div>
        <p class="menu-price">${escapeHtml(item.priceDisplay)}</p>
      </div>
      <p class="menu-desc">${escapeHtml(item.descriptionEn)}</p>
      <p class="menu-desc-ta" lang="ta">${escapeHtml(item.descriptionTa)}</p>
    </article>`;

  const renderFaqBlock = (faq: BilingualFaqItem, index: number) => `
    <article class="faq-item" id="${escapeHtml(faq.id)}">
      <dt class="faq-q">
        <span class="faq-num">${String(index + 1).padStart(2, '0')}.</span>
        <span>
          <span class="faq-q-en">${escapeHtml(faq.questionEn)}</span>
          <span class="faq-q-ta" lang="ta">${escapeHtml(faq.questionTa)}</span>
        </span>
      </dt>
      <dd class="faq-a">
        <p>${escapeHtml(faq.answerEn)}</p>
        <p class="faq-a-ta" lang="ta">${escapeHtml(faq.answerTa)}</p>
      </dd>
    </article>`;

  const geoCoordBlock = profile.geoCoordinates.verified
    ? `<p class="geo-verified">Owner-Verified GeoCoordinates: <span class="mono">${escapeHtml(profile.geoCoordinates.latitude)}, ${escapeHtml(profile.geoCoordinates.longitude)}</span></p>`
    : `<div class="geo-placeholder" role="note" aria-label="GeoCoordinates Verification Notice">
         <p class="geo-title">Verified GeoCoordinates Status — Pending Owner Verification</p>
         <p class="geo-body">Exact latitude and longitude coordinates for 3/15 Trichy Road, Valayapatty, Namakkal 637020 are intentionally omitted from structured data until confirmed on-site by the business owner. Coordinates are never guessed or approximated.</p>
       </div>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDescription)}" />
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large" />
  <link rel="canonical" href="${escapeHtml(profile.canonicalUrl)}" />
  <link rel="alternate" hreflang="en-IN" href="${escapeHtml(profile.canonicalUrl)}" />
  <link rel="alternate" hreflang="ta-IN" href="${escapeHtml(profile.canonicalUrl)}" />
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(profile.canonicalUrl)}" />

  <!-- Open Graph & Social Cards -->
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Paanagam Café — 96degree.co.in" />
  <meta property="og:title" content="${escapeHtml(pageTitle)}" />
  <meta property="og:description" content="${escapeHtml(metaDescription)}" />
  <meta property="og:url" content="${escapeHtml(profile.canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(`${CANONICAL_DOMAIN}${PUBLIC_LANDING_ASSETS.heroCoffee}`)}" />
  <meta property="og:locale" content="en_IN" />
  <meta property="og:locale:alternate" content="ta_IN" />

  <!-- Twitter / X Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(metaDescription)}" />
  <meta name="twitter:image" content="${escapeHtml(`${CANONICAL_DOMAIN}${PUBLIC_LANDING_ASSETS.heroCoffee}`)}" />

  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@600;700&display=swap" rel="stylesheet" />

  <script type="application/ld+json">
${safeJsonLdStringify(jsonLd)}
  </script>

  <style>
    :root {
      --canvas: #FFFBF2;
      --surface: #FFFFFF;
      --subtle: #F7EFE0;
      --border: #E5D9C3;
      --ink: #2C1B12;
      --muted: #654C3D;
      --accent: #8B4513;
      --accent-hover: #6E340C;
      --brass: #B78322;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--canvas);
      color: var(--ink);
      font-family: "DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    h1, h2, h3 {
      font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;
      margin: 0;
      line-height: 1.2;
      text-wrap: balance;
    }
    a { color: var(--accent); text-underline-offset: 3px; }
    .container { max-width: 1120px; margin: 0 auto; padding: 0 20px; }

    /* Top Bar — Strict 3-Zone Contract */
    header.site-header {
      border-bottom: 1px solid var(--border);
      background: var(--canvas);
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 32px;
      height: 64px;
    }
    .brand-wordmark {
      font-family: "Plus Jakarta Sans", sans-serif;
      font-size: 1.125rem;
      font-weight: 700;
      color: var(--ink);
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
    }
    nav.primary-nav {
      display: flex;
      align-items: center;
      gap: 24px;
      font-size: 0.9rem;
      font-weight: 500;
    }
    nav.primary-nav a {
      color: var(--muted);
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
    }
    nav.primary-nav a:hover { color: var(--ink); text-decoration: underline; }
    .header-cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 18px;
      background: var(--ink);
      color: #FFF8E7;
      text-decoration: none;
      border-radius: 8px;
      font-size: 0.85rem;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .header-cta:hover { background: var(--accent); }

    /* Breadcrumb */
    nav.breadcrumb {
      padding: 16px 0 8px;
      font-size: 0.82rem;
      color: var(--muted);
    }
    nav.breadcrumb ol {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    nav.breadcrumb a { color: var(--muted); text-decoration: none; }
    nav.breadcrumb a:hover { text-decoration: underline; color: var(--ink); }

    /* Hero */
    .hero {
      padding: 28px 0 48px;
      display: grid;
      grid-template-columns: 1.1fr 0.9fr;
      gap: 40px;
      align-items: stretch;
    }
    .hero-copy { display: flex; flex-direction: column; justify-content: center; gap: 16px; }
    .kicker {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--accent);
      margin: 0;
    }
    h1 {
      font-size: clamp(2.1rem, 3.8vw, 3.25rem);
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .tagline-ta {
      font-size: 1.25rem;
      font-weight: 600;
      color: var(--brass);
      margin: 0;
    }
    .lead {
      font-size: 1.02rem;
      color: var(--muted);
      margin: 0;
      max-width: 60ch;
    }
    .lead-ta {
      font-size: 0.95rem;
      color: var(--muted);
      margin: 0;
      max-width: 62ch;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      padding-top: 8px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      padding: 12px 22px;
      background: var(--accent);
      color: #FFF8E7;
      text-decoration: none;
      border-radius: 8px;
      font-weight: 600;
      font-size: 0.92rem;
    }
    .btn-primary:hover { background: var(--accent-hover); }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      padding: 12px 20px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      text-decoration: none;
      border-radius: 8px;
      font-weight: 600;
      font-size: 0.92rem;
    }
    .btn-secondary:hover { border-color: var(--accent); }
    .hero-media {
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--subtle);
      min-height: 320px;
    }
    .hero-media img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    /* Fact Sheet (<dl>) & Corridor */
    section.block {
      padding: 44px 0;
      border-top: 1px solid var(--border);
    }
    .section-head {
      margin-bottom: 24px;
      max-width: 72ch;
    }
    .section-head h2 {
      font-size: clamp(1.5rem, 2.5vw, 2rem);
      font-weight: 700;
      letter-spacing: -0.015em;
    }
    .section-sub {
      color: var(--muted);
      font-size: 0.96rem;
      margin: 8px 0 0;
    }
    dl.entity-facts {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 32px;
      margin: 0;
      padding: 24px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
    }
    .fact-row { border-bottom: 1px solid #F0E6D4; padding-bottom: 14px; }
    .fact-row:nth-last-child(-n+2) { border-bottom: none; padding-bottom: 0; }
    dt {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 4px;
    }
    dd {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 500;
      color: var(--ink);
    }
    address { font-style: normal; }
    .mono { font-family: "JetBrains Mono", monospace; font-variant-numeric: tabular-nums; }
    .geo-placeholder {
      margin-top: 20px;
      padding: 18px 20px;
      border: 1px solid var(--border);
      background: var(--subtle);
      border-radius: 10px;
    }
    .geo-title { margin: 0 0 4px; font-weight: 700; font-size: 0.92rem; color: var(--ink); }
    .geo-body { margin: 0; font-size: 0.88rem; color: var(--muted); }
    .geo-verified { margin-top: 16px; font-size: 0.9rem; font-weight: 600; color: var(--ink); }

    /* Menu Showcase */
    .menu-band-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 24px;
      margin: 28px 0 16px;
      flex-wrap: wrap;
    }
    .menu-band-header h3 { font-size: 1.25rem; font-weight: 700; }
    .menu-band-ta { font-size: 0.92rem; color: var(--muted); margin: 4px 0 0; }
    .menu-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 18px;
    }
    article.menu-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .menu-item-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .menu-name { font-size: 1.02rem; font-weight: 700; }
    .menu-tamil { margin: 3px 0 0; font-size: 0.88rem; color: var(--accent); font-weight: 500; }
    .menu-price {
      margin: 0;
      font-family: "JetBrains Mono", monospace;
      font-variant-numeric: tabular-nums;
      font-size: 1.05rem;
      font-weight: 700;
      color: var(--ink);
      white-space: nowrap;
    }
    .menu-desc { margin: 0; font-size: 0.88rem; color: var(--muted); }
    .menu-desc-ta { margin: 0; font-size: 0.84rem; color: var(--muted); border-top: 1px solid #F3EBDC; padding-top: 8px; }

    .photo-strip {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
      margin-bottom: 28px;
    }
    .photo-card {
      margin: 0;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .photo-card img { width: 100%; height: 240px; object-fit: cover; display: block; }
    .photo-card figcaption { padding: 12px 16px; font-size: 0.85rem; color: var(--muted); }

    /* Bilingual FAQ */
    dl.faq-list {
      margin: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    article.faq-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    .faq-q {
      display: flex;
      gap: 10px;
      font-family: "Plus Jakarta Sans", sans-serif;
      font-size: 1rem;
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 10px;
    }
    .faq-num { color: var(--accent); font-family: "JetBrains Mono", monospace; font-size: 0.88rem; padding-top: 2px; }
    .faq-q-en { display: block; }
    .faq-q-ta { display: block; font-size: 0.9rem; font-weight: 600; color: var(--accent); margin-top: 3px; }
    .faq-a p { margin: 0 0 8px; font-size: 0.92rem; color: var(--muted); }
    .faq-a-ta { margin-bottom: 0 !important; font-size: 0.86rem !important; border-top: 1px solid #F3EBDC; padding-top: 8px; }

    /* Footer */
    footer.site-footer {
      border-top: 1px solid var(--border);
      padding: 32px 0 48px;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .footer-inner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px;
    }
    .footer-links { display: flex; gap: 20px; flex-wrap: wrap; }

    @media (max-width: 900px) {
      .hero, dl.entity-facts, .menu-grid, dl.faq-list, .photo-strip {
        grid-template-columns: 1fr;
      }
      nav.primary-nav { display: none; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a href="/" class="brand-wordmark">Paanagam Café</a>
      <nav class="primary-nav" aria-label="Primary">
        <a href="#corridor">Location</a>
        <a href="#menu">Menu</a>
        <a href="#faq">FAQ</a>
        <a href="#directions">Directions</a>
      </nav>
      <a href="${escapeHtml(profile.whatsappUrl)}" target="_blank" rel="noopener noreferrer" class="header-cta">WhatsApp Enquiry</a>
    </div>
  </header>

  <main class="container">
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <ol>
        <li><a href="/">Paanagam Café Home</a></li>
        <li aria-hidden="true">/</li>
        <li aria-current="page">Valayapatty Café &amp; FAQ</li>
      </ol>
    </nav>

    <section class="hero" aria-labelledby="hero-heading">
      <div class="hero-copy">
        <p class="kicker">Valayapatty, Namakkal · Trichy Road (Salem–Trichy Highway Corridor) · Opening ${escapeHtml(profile.plannedOpeningDisplay)}</p>
        <h1 id="hero-heading">${escapeHtml(profile.businessName)} / <span lang="ta">${escapeHtml(profile.tamilName)}</span></h1>
        <p class="tagline-ta" lang="ta">${escapeHtml(profile.tagline)}</p>
        <p class="lead">${escapeHtml(profile.corridorEn)}</p>
        <p class="lead-ta" lang="ta">${escapeHtml(profile.corridorTa)}</p>
        <div class="hero-actions">
          <a href="${escapeHtml(profile.googleMapsDirectionsUrl)}" target="_blank" rel="noopener noreferrer" class="btn-primary">Get Google Maps Directions</a>
          <a href="#menu" class="btn-secondary">Explore Verified Menu (${escapeHtml(priceRangeDisplay)})</a>
          <a href="/?public=valayapatty-cafe" class="btn-secondary">Interactive View</a>
        </div>
      </div>
      <div class="hero-media">
        <img src="${escapeHtml(PUBLIC_LANDING_ASSETS.heroCoffee)}" alt="Traditional South Indian filter coffee poured frothy into a brass davara tumbler at Paanagam Café Valayapatty" loading="eager" />
      </div>
    </section>

    <section id="corridor" class="block" aria-labelledby="entity-heading">
      <div class="section-head">
        <h2 id="entity-heading">Verified Business Profile &amp; Trichy Road Corridor Details</h2>
        <p class="section-sub">Official location, operating hours, and contact information for Paanagam Café in Valayapatty, Namakkal (96degree.co.in).</p>
      </div>

      <dl class="entity-facts">
        <div class="fact-row">
          <dt>Business Name / வணிகப் பெயர்</dt>
          <dd>${escapeHtml(profile.displayTitle)}</dd>
        </div>
        <div class="fact-row">
          <dt>Tagline / முழக்கம்</dt>
          <dd lang="ta">${escapeHtml(profile.tagline)}</dd>
        </div>
        <div class="fact-row">
          <dt>Address / முகவரி</dt>
          <dd>
            <address>
              ${escapeHtml(profile.fullAddress)}<br />
              <span lang="ta">${escapeHtml(profile.tamilAddress)}</span>
            </address>
          </dd>
        </div>
        <div class="fact-row">
          <dt>Phone &amp; WhatsApp / தொலைபேசி</dt>
          <dd><a href="tel:${escapeHtml(profile.phoneE164)}" class="mono">${escapeHtml(profile.phone)}</a> · <a href="${escapeHtml(profile.whatsappUrl)}" target="_blank" rel="noopener noreferrer">Message on WhatsApp</a></dd>
        </div>
        <div class="fact-row">
          <dt>Planned Opening Date / திறப்பு விழா</dt>
          <dd class="mono">${escapeHtml(profile.plannedOpeningDisplay)} (December 27, 2026)</dd>
        </div>
        <div class="fact-row">
          <dt>Opening Hours / வேலை நேரம்</dt>
          <dd><span class="mono">${escapeHtml(profile.openingHoursDisplay)}</span> · ${escapeHtml(profile.openingHoursContextEn)}</dd>
        </div>
      </dl>

      <div id="directions" style="margin-top: 20px;">
        <p style="margin: 0 0 8px; font-size: 0.94rem;">
          <strong>Google Maps Directions:</strong>
          <a href="${escapeHtml(profile.googleMapsDirectionsUrl)}" target="_blank" rel="noopener noreferrer">Open directions to 3/15 Trichy Road, Valayapatty, Namakkal 637020</a>
          · <a href="${escapeHtml(profile.googleMapsShortUrl)}" target="_blank" rel="noopener noreferrer">Paanagam Google Maps Place Link</a>
        </p>
        ${geoCoordBlock}
      </div>
    </section>

    <section id="menu" class="block" aria-labelledby="menu-heading">
      <div class="section-head">
        <h2 id="menu-heading">Verified Public Menu &amp; Pricing (${escapeHtml(priceRangeDisplay)})</h2>
        <p class="section-sub">Approved, active public items synced via Paanagam Intelligence &amp; POS — Tamil and English names, factual preparation notes, and current INR prices.</p>
      </div>

      <div class="photo-strip">
        <figure class="photo-card">
          <img src="${escapeHtml(PUBLIC_LANDING_ASSETS.heritageBeverages)}" alt="Traditional Paanagam in clay cup, Karupatti coffee in brass tumbler, and fresh Lemon Grass Ginger Tea" loading="lazy" />
          <figcaption>Traditional Tamil Beverages — Paanagam, Karupatti Coffee, Sukku Coffee, and Herbal Teas</figcaption>
        </figure>
        <figure class="photo-card">
          <img src="${escapeHtml(PUBLIC_LANDING_ASSETS.eveningSnacks)}" alt="Warm toasted Bun Muska with fresh butter and crisp Pani Puri evening snacks at Paanagam Café" loading="lazy" />
          <figcaption>Evening Family Snacks — Warm Bun Muska, Crisp Pani Puri, and Chicken Pops</figcaption>
        </figure>
      </div>

      <div class="menu-band-header">
        <div>
          <h3>01. Coffee &amp; Traditional Drinks</h3>
          <p class="menu-band-ta" lang="ta">காபி மற்றும் பாரம்பரிய பானங்கள்</p>
        </div>
      </div>
      <div class="menu-grid">
        ${drinks.map(renderMenuArticle).join('\n')}
      </div>

      <div class="menu-band-header" style="margin-top: 36px;">
        <div>
          <h3>02. Evening Family Snacks</h3>
          <p class="menu-band-ta" lang="ta">மாலை நேர சிற்றுண்டிகள்</p>
        </div>
      </div>
      <div class="menu-grid">
        ${snacks.map(renderMenuArticle).join('\n')}
      </div>
    </section>

    <section id="faq" class="block" aria-labelledby="faq-heading">
      <div class="section-head">
        <h2 id="faq-heading">Frequently Asked Questions / அடிக்கடி கேட்கப்படும் கேள்விகள்</h2>
        <p class="section-sub">Direct, verified bilingual answers about Paanagam Café Valayapatty location, opening hours, menu, pricing, WhatsApp enquiries, and Paanagam Rewards.</p>
      </div>

      <dl class="faq-list">
        ${faqs.map((faq, idx) => renderFaqBlock(faq, idx)).join('\n')}
      </dl>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <p style="margin: 0;">© 2026 Paanagam Café (பானகம் — ${escapeHtml(profile.tagline)}) · 96degree.co.in · Valayapatty, Namakkal 637020</p>
      <div class="footer-links">
        <a href="/privacy-policy">Privacy Policy</a>
        <a href="/data-deletion">Data Deletion</a>
        <a href="/sitemap.xml">XML Sitemap</a>
        <a href="/robots.txt">Robots Policy</a>
        <a href="/">Owner Portal</a>
      </div>
    </div>
  </footer>
</body>
</html>`;
}
