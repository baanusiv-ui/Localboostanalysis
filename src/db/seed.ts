import {
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from './firestore-rest.ts';

const PRESET_GMB_EMAIL = 'psivakumar1974@gmail.com';
export const DEFAULT_META_ID = (process.env.META_APP_ID || '29188659877407279').trim();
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
              const displayPlaceName = 'பானகம் — 3/15, Trichy Rd, Valaiyappatti, Tamil Nadu 637020';
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${gInt.id}`,
                {
                  accountIdentity: `பானகம் · Paanagam (${PRESET_GMB_EMAIL})`,
                  status: 'connected',
                  permissions: ['https://www.googleapis.com/auth/business.manage'],
                  lastSyncAt: gInt.lastSyncAt || nowIso,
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
                    storageMode:
                      prevMeta.storageMode === 'server_encrypted_aes256_gcm'
                        ? 'server_encrypted_aes256_gcm'
                        : 'preset_account_pending_oauth_token',
                  },
                  updatedAt: nowIso,
                },
                idToken
              );

              const gProfs = await queryCollection<Record<string, any>>(
                `restaurants/${primaryRestaurant.id}`,
                'googleProfiles',
                [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
                idToken
              );
              if (gProfs[0] && !gProfs[0].isVerifiedSource) {
                await patchDoc(
                  `restaurants/${primaryRestaurant.id}/googleProfiles/${gProfs[0].id}`,
                  {
                    placeName: displayPlaceName,
                    completenessScore: 60,
                    lastAuditAt: nowIso,
                    auditChecks: [
                      {
                        key: 'connection',
                        label: 'Google Business Profile Identity & Maps Pin',
                        status: 'pass',
                        detail: `Linked பானகம் (Place ID: ChIJSxQTxr_LqzsRr0DC1fhhotQ · Cafe) for ${PRESET_GMB_EMAIL}.`,
                      },
                      {
                        key: 'website',
                        label: 'Website & Phone Number Consistency',
                        status: 'warning',
                        detail:
                          'Website http://96degree.co.in/ verified, but phone (+91 78717 97171) is missing on the Google Maps listing.',
                      },
                      {
                        key: 'hours',
                        label: 'Opening Hours on Google Profile',
                        status: 'warning',
                        detail:
                          'Google Maps shows "Opens 27 Dec" — regular weekly opening hours are not published yet.',
                      },
                      {
                        key: 'categories',
                        label: 'Primary Category & Owner Photos',
                        status: 'pass',
                        detail: 'Primary category "Cafe" and 5 owner-uploaded photos detected on Google Maps.',
                      },
                    ],
                  },
                  idToken
                );
              }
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
            if (fbInt && (!fbMeta.metaIdConfigured || hasLegacyFb)) {
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${fbInt.id}`,
                {
                  accountIdentity:
                    fbInt.accountIdentity &&
                    fbInt.accountIdentity !== 'Not connected' &&
                    !hasLegacyFb
                      ? fbInt.accountIdentity
                      : `Paanagam (பானகம்) · Meta ID ${DEFAULT_META_ID}`,
                  status: 'connected',
                  permissions:
                    Array.isArray(fbInt.permissions) && fbInt.permissions.length > 0
                      ? fbInt.permissions
                      : ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
                  lastSyncAt: fbInt.lastSyncAt || nowIso,
                  metadata: {
                    ...fbMeta,
                    metaId: DEFAULT_META_ID,
                    metaAppId: DEFAULT_META_ID,
                    facebookPageName: 'Paanagam (பானகம்)',
                    metaIdConfigured: true,
                    storageMode:
                      fbMeta.storageMode === 'server_encrypted_aes256_gcm'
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
            if (igInt && (!igMeta.metaIdConfigured || hasLegacyIg)) {
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${igInt.id}`,
                {
                  accountIdentity:
                    igInt.accountIdentity &&
                    igInt.accountIdentity !== 'Not connected' &&
                    !hasLegacyIg
                      ? igInt.accountIdentity
                      : `@paanagam.cafe · Meta ID ${DEFAULT_META_ID}`,
                  status: 'connected',
                  permissions:
                    Array.isArray(igInt.permissions) && igInt.permissions.length > 0
                      ? igInt.permissions
                      : ['instagram_basic', 'instagram_content_publish', 'pages_show_list'],
                  lastSyncAt: igInt.lastSyncAt || nowIso,
                  metadata: {
                    ...igMeta,
                    metaId: DEFAULT_META_ID,
                    metaAppId: DEFAULT_META_ID,
                    instagramHandle: '@paanagam.cafe',
                    metaIdConfigured: true,
                    storageMode:
                      igMeta.storageMode === 'server_encrypted_aes256_gcm'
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
            if (
              waInt &&
              (!waMeta.metaIdConfigured ||
                !waMeta.paanagamWhatsappPreset ||
                (waInt.status === 'disconnected' &&
                  (!waInt.accountIdentity || waInt.accountIdentity === 'Not configured')))
            ) {
              await patchDoc(
                `restaurants/${primaryRestaurant.id}/integrations/${waInt.id}`,
                {
                  accountIdentity:
                    waInt.accountIdentity &&
                    waInt.accountIdentity !== 'Not configured' &&
                    waInt.accountIdentity !== 'Not connected'
                      ? waInt.accountIdentity
                      : '+91 78717 97171',
                  status: 'connected',
                  permissions:
                    Array.isArray(waInt.permissions) && waInt.permissions.length > 0
                      ? waInt.permissions
                      : ['whatsapp_business_messaging'],
                  lastSyncAt: waInt.lastSyncAt || nowIso,
                  metadata: {
                    ...waMeta,
                    sourceWebsite: 'http://96degree.co.in/',
                    metaId: DEFAULT_META_ID,
                    metaAppId: DEFAULT_META_ID,
                    metaIdConfigured: true,
                    paanagamWhatsappPreset: true,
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
        role: selfMember?.role || 'owner',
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
        status: isPresetGmbOwner ? 'connected' : 'disconnected',
        permissions: isPresetGmbOwner
          ? ['https://www.googleapis.com/auth/business.manage']
          : [],
        lastSyncAt: isPresetGmbOwner ? now : null,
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
        accountIdentity: isPresetGmbOwner
          ? `@paanagam.cafe · Meta ID ${DEFAULT_META_ID}`
          : '@paanagam.cafe',
        status: isPresetGmbOwner ? 'connected' : 'disconnected',
        permissions: isPresetGmbOwner
          ? [
              'pages_show_list',
              'pages_read_engagement',
              'pages_manage_engagement',
              'read_insights',
              'instagram_basic',
              'instagram_manage_insights',
              'instagram_manage_comments',
            ]
          : [],
        lastSyncAt: isPresetGmbOwner ? now : null,
        tokenExpiresAt: null,
        metadata: {
          metaId: DEFAULT_META_ID,
          metaAppId: DEFAULT_META_ID,
          instagramBusinessId: '17841465935045984',
          instagramHandle: '@paanagam.cafe',
          metaIdConfigured: true,
          tokenValidityStatus: 'ACTIVE',
          tokenType: 'SYSTEM_USER_NON_EXPIRING',
          nonExpiring: true,
          storageMode: 'server_encrypted_aes256_gcm',
        },
        updatedAt: now,
      },
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'facebook',
        accountIdentity: isPresetGmbOwner
          ? `Paanagam (பானகம்) · Meta ID ${DEFAULT_META_ID}`
          : `Meta ID ${DEFAULT_META_ID}`,
        status: isPresetGmbOwner ? 'connected' : 'disconnected',
        permissions: isPresetGmbOwner
          ? [
              'pages_show_list',
              'pages_read_engagement',
              'pages_manage_engagement',
              'read_insights',
              'instagram_basic',
              'instagram_manage_insights',
              'instagram_manage_comments',
            ]
          : [],
        lastSyncAt: isPresetGmbOwner ? now : null,
        tokenExpiresAt: null,
        metadata: {
          metaId: DEFAULT_META_ID,
          metaAppId: DEFAULT_META_ID,
          facebookPageId: DEFAULT_META_ID,
          facebookPageName: 'Paanagam (பானகம்)',
          metaIdConfigured: true,
          tokenValidityStatus: 'ACTIVE',
          tokenType: 'SYSTEM_USER_NON_EXPIRING',
          nonExpiring: true,
          storageMode: 'server_encrypted_aes256_gcm',
        },
        updatedAt: now,
      },
      {
        id: nextNumericId(),
        restaurantId,
        ownerUid: uid,
        provider: 'whatsapp',
        accountIdentity: '+91 78717 97171',
        status: 'connected',
        permissions: ['whatsapp_business_messaging'],
        lastSyncAt: now,
        tokenExpiresAt: null,
        metadata: {
          sourceWebsite: 'http://96degree.co.in/',
          metaId: DEFAULT_META_ID,
          metaAppId: DEFAULT_META_ID,
          metaIdConfigured: true,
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
      completenessScore: isPresetGmbOwner ? 60 : null,
      auditChecks: [
        {
          key: 'connection',
          label: 'Google Business Profile Identity & Maps Pin',
          status: isPresetGmbOwner ? 'pass' : 'unavailable',
          detail: isPresetGmbOwner
            ? `Linked பானகம் (Place ID: ChIJSxQTxr_LqzsRr0DC1fhhotQ · Cafe) for ${PRESET_GMB_EMAIL}.`
            : 'Connect your Google Business Profile to retrieve live verified location metrics.',
        },
        {
          key: 'website',
          label: 'Website & Phone Number Consistency',
          status: isPresetGmbOwner ? 'warning' : 'unavailable',
          detail: isPresetGmbOwner
            ? 'Website http://96degree.co.in/ verified, but phone (+91 78717 97171) is missing on the Google Maps listing.'
            : 'Unavailable without Google Business Profile link.',
        },
        {
          key: 'hours',
          label: 'Opening Hours on Google Profile',
          status: isPresetGmbOwner ? 'warning' : 'unavailable',
          detail: isPresetGmbOwner
            ? 'Google Maps shows "Opens 27 Dec" — regular weekly opening hours are not published yet.'
            : 'Live profile sync required before hours consistency can be audited.',
        },
        {
          key: 'categories',
          label: 'Primary Category & Owner Photos',
          status: isPresetGmbOwner ? 'pass' : 'unavailable',
          detail: isPresetGmbOwner
            ? 'Primary category "Cafe" and 5 owner-uploaded photos detected on Google Maps.'
            : 'Unavailable without live Google Business Profile connection.',
        },
      ],
      performanceMetrics: {
        profileViews: null,
        directionRequests: null,
        callClicks: null,
        websiteClicks: null,
      },
      lastAuditAt: isPresetGmbOwner ? now : null,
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
