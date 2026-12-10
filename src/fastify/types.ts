import type { IamPermission } from './security/permissions.ts';

export type WorkspaceRole = 'owner' | 'manager' | 'operator' | 'viewer';
export type MembershipStatus = 'active' | 'invited' | 'suspended';
export type PermissionEffect = 'allow' | 'deny';

export interface UserRecord {
  id: number;
  uid: string;
  email: string;
  passwordHash: string;
  name: string;
  emailVerified: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUserDto {
  id: number;
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthSessionRecord {
  id: string;
  userId: number;
  organisationId: number | null;
  familyId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  replacedBySessionId: string | null;
  createdAt: string;
}

export interface PublicSessionDto {
  id: string;
  organisationId: number | null;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isCurrent: boolean;
  isActive: boolean;
}

export interface OrganisationRecord {
  id: number;
  slug: string;
  name: string;
  ownerUserId: number;
  ownerUid: string;
  ownerEmail: string;
  plan: string;
  status: 'active' | 'suspended';
  createdAt: string;
  updatedAt: string;
}

export interface OrganisationMemberRecord {
  id: number;
  organisationId: number;
  userId: number;
  userUid: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  status: MembershipStatus;
  assignedOutletIds: string[];
  invitedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberPermissionOverrideRecord {
  id: number;
  organisationId: number;
  memberId: number;
  permission: IamPermission;
  effect: PermissionEffect;
  grantedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganisationInvitationRecord {
  id: string;
  organisationId: number;
  email: string;
  role: WorkspaceRole;
  assignedOutletIds: string[];
  tokenHash: string;
  invitedByUserId: number | null;
  acceptedByUserId: number | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface PublicInvitationDto {
  id: string;
  organisationId: number;
  email: string;
  role: WorkspaceRole;
  assignedOutletIds: string[];
  invitedByUserId: number | null;
  acceptedByUserId: number | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
}

export interface IamAuditLogRecord {
  id: number;
  organisationId: number;
  restaurantId: number | null;
  actorUserId: number | null;
  actorUid: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface RestaurantRecord {
  id: number;
  organisationId: number;
  ownerUid: string;
  slug: string;
  name: string;
  cuisineCategories: string[];
  services: string[];
  brandDescription: string;
  brandVoice: string;
  targetCustomers: string;
  serviceArea: string;
  languages: string[];
  website: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccessTokenPayload {
  sub: string;
  userId: number;
  email: string;
  sid: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  userId: number;
  sid: string;
  fam: string;
  type: 'refresh';
}

export interface AuthenticatedUserContext {
  id: number;
  uid: string;
  email: string;
  name: string;
  sessionId: string;
}

export interface TenantContext {
  organisationId: number;
  organisation: OrganisationRecord;
  membership: OrganisationMemberRecord;
  role: WorkspaceRole;
  permissions: ReadonlySet<IamPermission>;
  permissionOverrides: MemberPermissionOverrideRecord[];
}

export interface CreateUserInput {
  uid: string;
  email: string;
  passwordHash: string;
  name: string;
  emailVerified?: boolean;
}

export interface CreateSessionInput {
  id: string;
  userId: number;
  organisationId: number | null;
  familyId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
}

export interface CreateOrganisationInput {
  slug: string;
  name: string;
  ownerUserId: number;
  ownerUid: string;
  ownerEmail: string;
  plan?: string;
}

export interface CreateMemberInput {
  organisationId: number;
  userId: number;
  userUid: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  status?: MembershipStatus;
  assignedOutletIds?: string[];
  invitedByUserId?: number | null;
}

export interface CreateInvitationInput {
  id: string;
  organisationId: number;
  email: string;
  role: WorkspaceRole;
  assignedOutletIds?: string[];
  tokenHash: string;
  invitedByUserId: number;
  expiresAt: string;
}

export interface CreateAuditLogInput {
  organisationId: number;
  restaurantId?: number | null;
  actorUserId?: number | null;
  actorUid: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}

export interface CreateRestaurantInput {
  organisationId: number;
  ownerUid: string;
  slug: string;
  name: string;
  cuisineCategories?: string[];
  services?: string[];
  brandDescription?: string;
  brandVoice?: string;
  targetCustomers?: string;
  serviceArea?: string;
  languages?: string[];
  website?: string;
}

export interface UpdateRestaurantInput {
  name?: string;
  cuisineCategories?: string[];
  services?: string[];
  brandDescription?: string;
  brandVoice?: string;
  targetCustomers?: string;
  serviceArea?: string;
  languages?: string[];
  website?: string;
  isActive?: boolean;
}

export interface LocalBoostCoreStore {
  // Identity
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: number): Promise<UserRecord | null>;
  createUser(input: CreateUserInput): Promise<UserRecord>;
  updateUserLastLogin(userId: number, isoTimestamp: string): Promise<void>;
  updateUserPassword(userId: number, passwordHash: string): Promise<void>;

  // Sessions
  createSession(input: CreateSessionInput): Promise<AuthSessionRecord>;
  findSessionById(sessionId: string, userId?: number): Promise<AuthSessionRecord | null>;
  findSessionByRefreshHash(
    refreshTokenHash: string,
    userId?: number
  ): Promise<AuthSessionRecord | null>;
  listUserSessions(userId: number): Promise<AuthSessionRecord[]>;
  rotateSession(params: {
    oldSessionId: string;
    newSession: CreateSessionInput;
  }): Promise<AuthSessionRecord>;
  revokeSession(sessionId: string, revokedAt: string, userId?: number): Promise<void>;
  revokeSessionFamily(familyId: string, revokedAt: string, userId?: number): Promise<void>;
  revokeAllUserSessions(
    userId: number,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<void>;

  // Organisations & Memberships
  createOrganisationWithOwner(params: {
    organisation: CreateOrganisationInput;
    ownerDisplayName: string;
  }): Promise<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }>;
  findOrganisationById(organisationId: number): Promise<OrganisationRecord | null>;
  listOrganisationsForUser(
    userId: number
  ): Promise<Array<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }>>;
  updateOrganisation(
    organisationId: number,
    patch: { name?: string; plan?: string }
  ): Promise<OrganisationRecord | null>;

  findMembership(
    organisationId: number,
    userId: number
  ): Promise<OrganisationMemberRecord | null>;
  findMembershipById(
    organisationId: number,
    memberId: number
  ): Promise<OrganisationMemberRecord | null>;
  listMembers(organisationId: number): Promise<OrganisationMemberRecord[]>;
  addMember(input: CreateMemberInput): Promise<OrganisationMemberRecord>;
  updateMember(
    organisationId: number,
    memberId: number,
    patch: { role?: WorkspaceRole; status?: MembershipStatus; assignedOutletIds?: string[] }
  ): Promise<OrganisationMemberRecord | null>;

  // Granular Member Permission Overrides
  listMemberPermissionOverrides(
    organisationId: number,
    memberId: number
  ): Promise<MemberPermissionOverrideRecord[]>;
  replaceMemberPermissionOverrides(params: {
    organisationId: number;
    memberId: number;
    overrides: Array<{ permission: IamPermission; effect: PermissionEffect }>;
    grantedByUserId: number;
  }): Promise<MemberPermissionOverrideRecord[]>;

  // Organisation Invitations
  createInvitation(input: CreateInvitationInput): Promise<OrganisationInvitationRecord>;
  listInvitations(organisationId: number): Promise<OrganisationInvitationRecord[]>;
  findInvitationByTokenHash(tokenHash: string): Promise<OrganisationInvitationRecord | null>;
  acceptInvitation(params: {
    invitationId: string;
    organisationId: number;
    acceptedByUserId: number;
    acceptedAt: string;
  }): Promise<OrganisationInvitationRecord | null>;
  revokeInvitation(
    organisationId: number,
    invitationId: string,
    revokedAt: string
  ): Promise<OrganisationInvitationRecord | null>;

  // Tenant-Scoped Audit Logs
  recordAuditLog(input: CreateAuditLogInput): Promise<IamAuditLogRecord>;
  listAuditLogs(
    organisationId: number,
    options?: { limit?: number; action?: string }
  ): Promise<IamAuditLogRecord[]>;

  // Tenant-Isolated Restaurants
  listRestaurants(organisationId: number): Promise<RestaurantRecord[]>;
  findRestaurantById(
    organisationId: number,
    restaurantId: number
  ): Promise<RestaurantRecord | null>;
  createRestaurant(input: CreateRestaurantInput): Promise<RestaurantRecord>;
  updateRestaurant(
    organisationId: number,
    restaurantId: number,
    patch: UpdateRestaurantInput
  ): Promise<RestaurantRecord | null>;
}

export function toPublicUser(user: UserRecord): PublicUserDto {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export function toPublicSession(
  session: AuthSessionRecord,
  currentSessionId: string
): PublicSessionDto {
  const isActive =
    session.revokedAt === null && new Date(session.expiresAt).getTime() > Date.now();
  return {
    id: session.id,
    organisationId: session.organisationId,
    userAgent: session.userAgent,
    ipAddress: session.ipAddress,
    expiresAt: session.expiresAt,
    revokedAt: session.revokedAt,
    createdAt: session.createdAt,
    isCurrent: session.id === currentSessionId,
    isActive,
  };
}

export function toPublicInvitation(invitation: OrganisationInvitationRecord): PublicInvitationDto {
  let status: PublicInvitationDto['status'] = 'pending';
  if (invitation.acceptedAt) {
    status = 'accepted';
  } else if (invitation.revokedAt) {
    status = 'revoked';
  } else if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
    status = 'expired';
  }

  return {
    id: invitation.id,
    organisationId: invitation.organisationId,
    email: invitation.email,
    role: invitation.role,
    assignedOutletIds: [...invitation.assignedOutletIds],
    invitedByUserId: invitation.invitedByUserId,
    acceptedByUserId: invitation.acceptedByUserId,
    expiresAt: invitation.expiresAt,
    acceptedAt: invitation.acceptedAt,
    revokedAt: invitation.revokedAt,
    createdAt: invitation.createdAt,
    status,
  };
}

export function slugifyIdentifier(raw: string, fallbackPrefix = 'org'): string {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || `${fallbackPrefix}-${Date.now().toString(36)}`;
}
