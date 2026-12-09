import { decryptCredential } from '../lib/crypto.ts';
import { refreshGoogleAccessToken } from '../lib/google-oauth.ts';
import { getDoc, queryCollection } from '../db/firestore-rest.ts';

/** Thrown when the stored Google connection cannot be used; `status` maps to an HTTP status. */
export class GbpConnectionError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GbpConnectionError';
    this.status = status;
  }
}

export interface GbpConnection {
  /** e.g. "accounts/123", or null when not recorded yet */
  accountName: string | null;
  /** e.g. "locations/456", or null when no location is selected */
  locationName: string | null;
  /** Exchanges the stored refresh token for a fresh access token. Throws GbpConnectionError. */
  getAccessToken: () => Promise<string>;
}

/**
 * Looks up the connected Google Business Profile account/location and a token provider from the
 * restaurant's stored, encrypted Google credential. Reads only; nothing is written.
 */
export async function resolveGbpConnection(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<GbpConnection> {
  const [credRow, integrations] = await Promise.all([
    getDoc<Record<string, any>>(
      `restaurants/${params.restaurantId}/credentials/google_business`,
      params.idToken
    ).catch(() => null),
    queryCollection<Record<string, any>>(
      `restaurants/${params.restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      params.idToken
    ).catch(() => []),
  ]);

  const metadata = integrations[0]?.metadata ?? {};
  const locations: Array<Record<string, any>> = Array.isArray(metadata.locations) ? metadata.locations : [];
  const selectedIndex = Number(metadata.selectedLocationIndex ?? 0);
  const selected = locations[selectedIndex] || locations[0] || null;
  const locationName: string | null = typeof selected?.name === 'string' ? selected.name : null;
  const accountName: string | null =
    typeof metadata.googleAccountName === 'string' ? metadata.googleAccountName : null;

  const getAccessToken = async (): Promise<string> => {
    if (!credRow?.encryptedPayload || !credRow?.iv || !credRow?.authTag) {
      throw new GbpConnectionError('Google Business Profile is not connected. Connect it first.', 409);
    }
    let session: { accessToken?: string; refreshToken?: string } | null = null;
    try {
      session = decryptCredential<{ accessToken?: string; refreshToken?: string }>(
        credRow.encryptedPayload,
        credRow.iv,
        credRow.authTag
      );
    } catch {
      throw new GbpConnectionError('Stored Google login could not be read. Reconnect Google Business Profile.', 409);
    }
    if (!session?.refreshToken) {
      throw new GbpConnectionError('Google login has no refresh token. Reconnect Google Business Profile.', 409);
    }
    try {
      const refreshed = await refreshGoogleAccessToken(session.refreshToken);
      return refreshed.accessToken;
    } catch (error: any) {
      throw new GbpConnectionError(
        `Google token refresh failed: ${String(error?.message || 'unknown error').slice(0, 160)}`,
        502
      );
    }
  };

  return { accountName, locationName, getAccessToken };
}
