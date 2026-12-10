import {
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from './firestore-rest.ts';

import {
  NAMAKKAL_MARKET_META_CONFIG,
  PAANAGAM_WHATSAPP_CONFIG,
  isObsoleteWhatsappAssetId,
} from '../config/metaWhatsappConfig.ts';

const PRESET_GMB_EMAIL = 'psivakumar1974@gmail.com';
export const DEFAULT_META_ID = (process.env.META_APP_ID || NAMAKKAL_MARKET_META_CONFIG.appId).trim();
const pendingBootstraps = new Map<string, Promise<{ organisationId: number; role: string }>>();
const completedBootstraps = new Map<
  string,
  { organisationId: number; role: string; expiresAtMs: number }
>();
const presetMigrationCheckedUids = new Set<string>();
const BOOTSTRAP_CACHE_TTL_MS = 30 * 60 * 1000;

export async function ensureUserWorkspace(
  uid: string,
  email: string,
  displayName: string,
  idToken: string
): Promise<{ organisationId: number; role: string }> {
  const cached = completedBootstraps.get(uid);
  if (cached && cached.expiresAtMs > Date.now()) {
    return { organisationId: cached.organisationId, role: cached.role };
  }

  const existingPromise = pendingBootstraps.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const isPresetGmbOwner = email.trim().toLowerCase() === PRESET_GMB_EMAIL;

  const run = (async () => {
    const existingOrgs = await queryCollection<{ id: number; ownerUid: string }>(
      null,
      'organisations',
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      idToken
    );

    if (existingOrgs[0]) {
      const org = existingOrgs[0] as { id: number; ownerUid: string; name?: string };
      if (isPresetGmbOwner && org.name && org.name.toLowerCase().includes('kerala house')) {
        await patchDoc(
          `organisations/${org.id}`,
          { name: 'Paanagam Hospitality' },
          idToken
        ).catch(() => {});
      }
      const existingMembers = await queryCollection<{
        id: number;
        userUid: string;
        role: string;
      }>(
        `organisations/${org.id}`,
        'members',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        idToken
      );

      const selfMember = existingMembers.find((m) => m.userUid === uid);
      if (!selfMember) {
        const memberId = nextNumericId();
        await setDoc(
          `organisations/${org.id}/members/${memberId}`,
          {
            id: memberId,
            organisationId: org.id,
            ownerUid: uid,
            userUid: uid,
            email,
            displayName,
            role: 'owner',
            status: 'active',
            createdAt: new Date().toISOString(),
          },
          idToken
        );
      }

      // One-time preset migration for psivakumar1974@gmail.com to Paanagam (பானகம்)
      if (isPresetGmbOwner && !presetMigrationCheckedUids.has(uid)) {
        presetMigrationCheckedUids.add(uid);
        try {
          const ownerRestaurants = await queryCollection<Record<string, any>>(
            null,
            'restaurants',
            [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
            idToken
          );
          const primaryRestaurant = ownerRestaurants.find((r) => r.organisationId === org.id);
          if (primaryRestaurant) {
            const nowIso = new Date().toISOString();
            const isLegacyRestaurant =
              (typeof primaryRestaurant.name === 'string' &&
                primaryRestaurant.name.toLowerCase().includes('kerala house')) ||
              (primaryRestaurant.name === 'Paanagam (பானகம்)' &&
                primaryRestaurant.website === 'http://96degree.co.in/' &&
                typeof primaryRestaurant.brandDescription === 'string' &&
                primaryRestaurant.brandDescription.toLowerCase().includes('kerala'));

            if (isLegacyRestaurant) {
              await patchDoc(
                `restaurants/${primaryRestaurant.id}`,
                {
                  name: 'Paanagam (பானகம்)',
                  cuisineCategories: ['Cafe', 'Tamil-Rooted Coffee & Food', 'Filter Coffee', 'Paanakam'],
                  services: ['Dine-In', 'Takeaway', 'Coffee & Conversations'],
                  brandDescription:
                    'Paanagam (பானகம்) — காபியும் >< கதையும். A Tamil-rooted coffee, food and togetherness experience at Valaiyappatti.',
                  brandVoice: 'Warm, Tamil-rooted, conversational, inviting in Tamil & English',
                  targetCustomers: 'Local families, travellers along Trichy Rd, coffee & cultural diners',
                  serviceArea: '3/15, Trichy Rd, Valaiyappatti, Tamil Nadu 637020',
                  website: 'http://96degree.co.in/',
                  updatedAt: nowIso,
                },
                idToken
              );

              const locs = await queryCollection<Record<string, any>>(
                `restaurants/${primaryRestaurant.id}`,
                'locations',
                [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
                idToken
              );
              const primaryLoc = locs.find((l) => l.isPrimary) || locs[0];
              if (
                primaryLoc &&
                (primaryLoc.name === 'Alwarpet Flagship' ||
                  String(primaryLoc.name || '').toLowerCase().includes('kerala'))
              ) {
                await patchDoc(
                  `restaurants/${primaryRestaurant.id}/locations/${primaryLoc.id}`,
                  {
                    name: 'Paanagam — Valaiyappatti',
                    address: '3/15, Trichy Rd, Valaiyappatti',
                    city: 'Valaiyappatti, Tamil Nadu 637020',
                    phone: '+91 78717 97171',
                    email: PRESET_GMB_EMAIL,
                  },
                  idToken
                );
              }
            }

            const gIntegrations = await queryCollection<Record<string, any>>(
              `restaurants/${primaryRestaurant.id}`,
              'integrations',
              [
                { field: 'ownerUid', op: 'EQUAL', value: uid },
                { field: 'provider', op: 'EQUAL', value: 'google_business' },
              ],
              idToken
            );
            const gInt = gIntegrations[0];
            const prevMeta = (gInt?.metadata || {}) as Record<string, any>;
            if (
              gInt &&
              (!prevMeta.paanagamMapsSynced ||
                (gInt.status === 'disconnected' &&
                  gInt.accountIdentity === 'Not connected' &&
                  !prevMeta.presetApplied))
            ) {
              const hasLiveVaultToken = prevMeta.storageMode === 'server_encrypted_aes256_gcm';
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${gInt.id}`,
                {
                  accountIdentity: `பானகம் · Paanagam (${PRESET_GMB_EMAIL})`,
                  status: hasLiveVaultToken ? 'connected' : 'disconnected',
                  permissions: hasLiveVaultToken
                    ? ['https://www.googleapis.com/auth/business.manage']
                    : [],
                  lastSyncAt: hasLiveVaultToken ? (gInt.lastSyncAt || nowIso) : null,
                  metadata: {
                    ...prevMeta,
                    googleEmail: PRESET_GMB_EMAIL,
                    presetConnectedAccount: PRESET_GMB_EMAIL,
                    presetApplied: true,
                    paanagamMapsSynced: true,
                    mapsShortUrl: 'https://maps.app.goo.gl/Hyva38tTWV8bici26',
                    placeId: 'ChIJSxQTxr_LqzsRr0DC1fhhotQ',
                    featureId: '0x3babcbbfc613144b:0xd4a261f8d5c240af',
                    plusCode: '7J3W46FJ+RV',
                    coordinates: { lat: 11.1246168, lng: 78.2321723 },
                    storageMode: hasLiveVaultToken
                      ? 'server_encrypted_aes256_gcm'
                      : 'preset_account_pending_oauth_token',
                  },
                  updatedAt: nowIso,
                },
                idToken
              );
            }

            // One-time preset Meta ID (29188659877407279) configuration for Facebook, Instagram & WhatsApp
            const allIntegrations = await queryCollection<Record<string, any>>(
              `restaurants/${primaryRestaurant.id}`,
              'integrations',
              [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
              idToken
            );

            const fbInt = allIntegrations.find((i) => i.provider === 'facebook');
            const fbMeta = (fbInt?.metadata || {}) as Record<string, any>;
            const hasLegacyFb =
              typeof fbInt?.accountIdentity === 'string' &&
              fbInt.accountIdentity.toLowerCase().includes('kerala house');
            if (fbInt && (!fbMeta.metaIdConfigured || hasLegacyFb || fbMeta.facebookPageId !== NAMAKKAL_MARKET_META_CONFIG.facebookPageId)) {
              const fbLiveVault = fbMeta.storageMode === 'server_encrypted_aes256_gcm';
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${fbInt.id}`,
                {
                  accountIdentity:
                    fbInt.accountIdentity &&
                    fbInt.accountIdentity !== 'Not connected' &&
                    !hasLegacyFb
                      ? fbInt.accountIdentity
                      : `${NAMAKKAL_MARKET_META_CONFIG.facebookPageName} (Page ${NAMAKKAL_MARKET_META_CONFIG.facebookPageId})`,
                  status: fbLiveVault ? 'connected' : 'disconnected',
                  permissions:
                    fbLiveVault && Array.isArray(fbInt.permissions) && fbInt.permissions.length > 0
                      ? fbInt.permissions
                      : [],
                  lastSyncAt: fbLiveVault ? (fbInt.lastSyncAt || nowIso) : null,
                  metadata: {
                    ...fbMeta,
                    metaId: DEFAULT_META_ID,
                    metaAppId: DEFAULT_META_ID,
                    metaConfigId: NAMAKKAL_MARKET_META_CONFIG.configId,
                    metaBusinessId: NAMAKKAL_MARKET_META_CONFIG.businessId,
                    facebookPageId: fbMeta.facebookPageId || NAMAKKAL_MARKET_META_CONFIG.facebookPageId,
                    facebookPageName: fbMeta.facebookPageName || NAMAKKAL_MARKET_META_CONFIG.facebookPageName,
                    metaIdConfigured: true,
                    storageMode: fbLiveVault
                      ? 'server_encrypted_aes256_gcm'
                      : 'preset_meta_id_pending_oauth',
                  },
                  updatedAt: nowIso,
                },
                idToken
              );
            }

            const igInt = allIntegrations.find((i) => i.provider === 'instagram');
            const igMeta = (igInt?.metadata || {}) as Record<string, any>;
            const hasLegacyIg =
              typeof igInt?.accountIdentity === 'string' &&
              igInt.accountIdentity.toLowerCase().includes('keralahouse');
            if (igInt && (!igMeta.metaIdConfigured || hasLegacyIg || igMeta.instagramBusinessId !== NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId)) {
              const igLiveVault = igMeta.storageMode === 'server_encrypted_aes256_gcm';
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${igInt.id}`,
                {
                  accountIdentity:
                    igInt.accountIdentity &&
                    igInt.accountIdentity !== 'Not connected' &&
                    !hasLegacyIg
                      ? igInt.accountIdentity
                      : `${NAMAKKAL_MARKET_META_CONFIG.instagramUsername} (IG ${NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId})`,
                  status: igLiveVault ? 'connected' : 'disconnected',
                  permissions:
                    igLiveVault && Array.isArray(igInt.permissions) && igInt.permissions.length > 0
                      ? igInt.permissions
                      : [],
                  lastSyncAt: igLiveVault ? (igInt.lastSyncAt || nowIso) : null,
                  metadata: {
                    ...igMeta,
                    metaId: DEFAULT_META_ID,
                    metaAppId: DEFAULT_META_ID,
                    metaConfigId: NAMAKKAL_MARKET_META_CONFIG.configId,
                    metaBusinessId: NAMAKKAL_MARKET_META_CONFIG.businessId,
                    instagramBusinessId:
                      igMeta.instagramBusinessId || NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId,
                    instagramHandle: igMeta.instagramHandle || NAMAKKAL_MARKET_META_CONFIG.instagramUsername,
                    metaIdConfigured: true,
                    storageMode: igLiveVault
                      ? 'server_encrypted_aes256_gcm'
                      : 'preset_meta_id_pending_oauth',
                  },
                  updatedAt: nowIso,
                },
                idToken
              );
            }

            const waInt = allIntegrations.find((i) => i.provider === 'whatsapp');
            const waMeta = (waInt?.metadata || {}) as Record<string, any>;
            const hasObsoleteWaIds =
              isObsoleteWhatsappAssetId(waMeta.phoneNumberId) ||
              isObsoleteWhatsappAssetId(waMeta.wabaId) ||
              waMeta.whatsappMetaAppId !== PAANAGAM_WHATSAPP_CONFIG.metaAppId;
            if (
              waInt &&
              (!waMeta.paanagamWhatsappV2Migrated ||
                hasObsoleteWaIds ||
                (waInt.status === 'disconnected' &&
                  (!waInt.accountIdentity || waInt.accountIdentity === 'Not configured')))
            ) {
              const waHasVaultToken = Boolean(waMeta.hasVaultToken);
              const safePhoneId = isObsoleteWhatsappAssetId(waMeta.phoneNumberId)
                ? PAANAGAM_WHATSAPP_CONFIG.phoneNumberId
                : waMeta.phoneNumberId || PAANAGAM_WHATSAPP_CONFIG.phoneNumberId;
              const safeWabaId = isObsoleteWhatsappAssetId(waMeta.wabaId)
                ? PAANAGAM_WHATSAPP_CONFIG.wabaId
                : waMeta.wabaId || PAANAGAM_WHATSAPP_CONFIG.wabaId;
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${waInt.id}`,
                {
                  accountIdentity: `${PAANAGAM_WHATSAPP_CONFIG.displayNumber} · ID ${safePhoneId}`,
                  status: waHasVaultToken ? 'connected' : 'disconnected',
                  permissions:
                    waHasVaultToken && Array.isArray(waInt.permissions) && waInt.permissions.length > 0
                      ? waInt.permissions
                      : [],
                  lastSyncAt: waHasVaultToken ? (waInt.lastSyncAt || nowIso) : null,
                  metadata: {
                    ...waMeta,
                    sourceWebsite: 'https://96degree.co.in/',
                    whatsappMetaAppId: PAANAGAM_WHATSAPP_CONFIG.metaAppId,
                    businessPortfolioId: PAANAGAM_WHATSAPP_CONFIG.businessPortfolioId,
                    wabaId: safeWabaId,
                    phoneNumberId: safePhoneId,
                    displayPhoneNumber: PAANAGAM_WHATSAPP_CONFIG.displayNumber,
                    graphApiVersion: PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion,
                    metaId: undefined,
                    metaAppId: undefined,
                    paanagamWhatsappPreset: true,
                    paanagamWhatsappV2Migrated: true,
                  },
                  updatedAt: nowIso,
                },
                idToken
              );
            }
          }
        } catch (presetErr) {
          console.warn('Preset GMB/Meta migration check skipped:', presetErr);
        }
      }

      return {
        organisationId: org.id,
        role:
          selfMember?.role ||
          (org.ownerUid === uid && isPresetGmbOwner ? 'owner' : 'customer'),
      };
    }

    const now = new Date().toISOString();
    const orgId = nextNumericId();

    await setDoc(
      `organisations/${orgId}`,
      {
        id: orgId,
        name: 'Paanagam Hospitality',
        ownerUid: uid,
        plan: 'growth_pro',
        createdAt: now,
      },
      idToken
    );

    await patchDoc(
      `users/${uid}`,
      {
        defaultOrganisationId: orgId,
        updatedAt: now,
      },
      idToken
    ).catch(() => {});

    const membersToCreate = [
      {
        id: nextNumericId(),
        organisationId: orgId,
        ownerUid: uid,
        userUid: uid,
        email,
        displayName,
        role: 'owner',
        status: 'active',
        createdAt: now,
      },
    ];

    await Promise.all(
      membersToCreate.map((m) =>
        setDoc(`organisations/${orgId}/members/${m.id}`, m, idToken)
      )
    );

    const restaurantId = nextNumericId();
    await setDoc(
      `restaurants/${restaurantId}`,
      {
        id: restaurantId,
        organisationId: orgId,
        ownerUid: uid,
        name: 'Paanagam (பானகம்)',
        cuisineCategories: ['Cafe', 'Tamil-Rooted Coffee & Food', 'Filter Coffee', 'Paanakam'],
        services: ['Dine-In', 'Takeaway', 'Coffee & Conversations'],
        brandDescription:
          'Paanagam (பானகம்) — காபியும் >< கதையும். A Tamil-rooted coffee, food and togetherness experience at Valaiyappatti.',
        brandVoice: 'Warm, Tamil-rooted, conversational, inviting in Tamil & English',
        targetCustomers: 'Local families, travellers along Trichy Rd, coffee & cultural diners',
        serviceArea: '3/15, Trichy Rd, Valaiyappatti, Tamil Nadu 637020',
        languages: ['English', 'Tamil'],
        brandColors: { primary: '#0F172A', secondary: '#F8FAFC', accent: '#1D4ED8' },
        website: 'http://96degree.co.in/',
        logoUrl: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
        coverImageUrl: '/src/assets/images/dining_room_interior_1794876832350.jpg',
        createdAt: now,
        updatedAt: now,
      },
      idToken
    );

    const locationsData = [
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        name: 'Paanagam — Valaiyappatti',
        address: '3/15, Trichy Rd, Valaiyappatti',
        city: 'Valaiyappatti, Tamil Nadu 637020',
        phone: '+91 78717 97171',
        email: PRESET_GMB_EMAIL,
        openingHours: {
          Note: 'Opens 27 Dec (Configure daily hours on Google Business Profile)',
        },
        isPrimary: true,
        createdAt: now,
      },
    ];

    const integrationsData = [
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'google_business',
        accountIdentity: isPresetGmbOwner
          ? `பானகம் · Paanagam (${PRESET_GMB_EMAIL})`
          : 'Not connected',
        status: 'disconnected',
        permissions: [],
        lastSyncAt: null,
        tokenExpiresAt: null,
        metadata: isPresetGmbOwner
          ? {
              googleEmail: PRESET_GMB_EMAIL,
              presetConnectedAccount: PRESET_GMB_EMAIL,
              presetApplied: true,
              paanagamMapsSynced: true,
              mapsShortUrl: 'https://maps.app.goo.gl/Hyva38tTWV8bici26',
              placeId: 'ChIJSxQTxr_LqzsRr0DC1fhhotQ',
              featureId: '0x3babcbbfc613144b:0xd4a261f8d5c240af',
              plusCode: '7J3W46FJ+RV',
              coordinates: { lat: 11.1246168, lng: 78.2321723 },
              storageMode: 'preset_account_pending_oauth_token',
            }
          : {},
        updatedAt: now,
      },
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'instagram',
        accountIdentity: `${NAMAKKAL_MARKET_META_CONFIG.instagramUsername} (IG ${NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId})`,
        status: 'disconnected',
        permissions: [],
        lastSyncAt: null,
        tokenExpiresAt: null,
        metadata: {
          metaAppId: DEFAULT_META_ID,
          metaConfigId: NAMAKKAL_MARKET_META_CONFIG.configId,
          metaBusinessId: NAMAKKAL_MARKET_META_CONFIG.businessId,
          instagramBusinessId: NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId,
          instagramUsername: NAMAKKAL_MARKET_META_CONFIG.instagramUsername,
          instagramHandle: NAMAKKAL_MARKET_META_CONFIG.instagramUsername,
          metaIdConfigured: true,
          tokenValidityStatus: 'UNCONFIGURED',
          storageMode: 'server_encrypted_aes256_gcm',
          note: 'Authorize via Meta Business Login to verify Namakkal Market Instagram Business insights and publishing.',
        },
        updatedAt: now,
      },
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'facebook',
        accountIdentity: `${NAMAKKAL_MARKET_META_CONFIG.facebookPageName} (Page ${NAMAKKAL_MARKET_META_CONFIG.facebookPageId})`,
        status: 'disconnected',
        permissions: [],
        lastSyncAt: null,
        tokenExpiresAt: null,
        metadata: {
          metaAppId: DEFAULT_META_ID,
          metaConfigId: NAMAKKAL_MARKET_META_CONFIG.configId,
          metaBusinessId: NAMAKKAL_MARKET_META_CONFIG.businessId,
          facebookPageId: NAMAKKAL_MARKET_META_CONFIG.facebookPageId,
          facebookPageName: NAMAKKAL_MARKET_META_CONFIG.facebookPageName,
          metaIdConfigured: true,
          tokenValidityStatus: 'UNCONFIGURED',
          storageMode: 'server_encrypted_aes256_gcm',
          note: 'Authorize via Meta Business Login (/me/accounts) to activate Namakkal Market Page insights, publishing, and Ad Account discovery.',
        },
        updatedAt: now,
      },
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'whatsapp',
        accountIdentity: `${PAANAGAM_WHATSAPP_CONFIG.displayNumber} · ID ${PAANAGAM_WHATSAPP_CONFIG.phoneNumberId}`,
        status: 'disconnected',
        permissions: [],
        lastSyncAt: null,
        tokenExpiresAt: null,
        metadata: {
          sourceWebsite: 'https://96degree.co.in/',
          whatsappMetaAppId: PAANAGAM_WHATSAPP_CONFIG.metaAppId,
          businessPortfolioId: PAANAGAM_WHATSAPP_CONFIG.businessPortfolioId,
          wabaId: PAANAGAM_WHATSAPP_CONFIG.wabaId,
          phoneNumberId: PAANAGAM_WHATSAPP_CONFIG.phoneNumberId,
          displayPhoneNumber: PAANAGAM_WHATSAPP_CONFIG.displayNumber,
          graphApiVersion: PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion,
          paanagamWhatsappV2Migrated: true,
        },
        updatedAt: now,
      },
    ];

    const googleProfileId = nextNumericId();
    const googleProfileData = {
      id: googleProfileId,
      restaurantId,
      ownerUid: uid,
      isVerifiedSource: false,
      placeName: isPresetGmbOwner
        ? 'பானகம் — 3/15, Trichy Rd, Valaiyappatti, Tamil Nadu 637020'
        : '',
      completenessScore: null,
      auditChecks: [
        {
          key: 'connection',
          label: 'Google Business Profile Identity & Maps Pin',
          status: 'unavailable',
          detail: 'Connect your Google Business Profile via OAuth to retrieve live verified location metrics.',
        },
        {
          key: 'website',
          label: 'Website & Phone Number Consistency',
          status: 'unavailable',
          detail: 'Unavailable without verified Google Business Profile OAuth sync.',
        },
        {
          key: 'hours',
          label: 'Opening Hours on Google Profile',
          status: 'unavailable',
          detail: 'Live profile sync required before opening hours consistency can be audited.',
        },
        {
          key: 'categories',
          label: 'Primary Category & Owner Photos',
          status: 'unavailable',
          detail: 'Unavailable without live Google Business Profile connection.',
        },
      ],
      performanceMetrics: {
        profileViews: null,
        directionRequests: null,
        callClicks: null,
        websiteClicks: null,
      },
      lastAuditAt: null,
    };

    await Promise.all([
      ...locationsData.map((d) =>
        setDoc(`restaurants/${restaurantId}/locations/${d.id}`, d, idToken)
      ),
      ...integrationsData.map((d) =>
        setDoc(`restaurants/${restaurantId}/integrations/${d.id}`, d, idToken)
      ),
      setDoc(`restaurants/${restaurantId}/googleProfiles/${googleProfileId}`, googleProfileData, idToken),
    ]);

    return { organisationId: orgId, role: 'owner' };
  })();

  pendingBootstraps.set(uid, run);
  try {
    const result = await run;
    completedBootstraps.set(uid, {
      organisationId: result.organisationId,
      role: result.role,
      expiresAtMs: Date.now() + BOOTSTRAP_CACHE_TTL_MS,
    });
    return result;
  } finally {
    pendingBootstraps.delete(uid);
  }
}
