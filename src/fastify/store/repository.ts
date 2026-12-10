import type { Pool, PoolClient } from 'pg';
import { isValidIamPermission, type IamPermission } from '../security/permissions.ts';
import type {
  AuthSessionRecord,
  CreateAuditLogInput,
  CreateInvitationInput,
  CreateMemberInput,
  CreateOrganisationInput,
  CreateRestaurantInput,
  CreateSessionInput,
  CreateUserInput,
  IamAuditLogRecord,
  LocalBoostCoreStore,
  MemberPermissionOverrideRecord,
  MembershipStatus,
  OrganisationInvitationRecord,
  OrganisationMemberRecord,
  OrganisationRecord,
  PermissionEffect,
  RestaurantRecord,
  UpdateRestaurantInput,
  UserRecord,
  WorkspaceRole,
} from '../types.ts';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toDbRole(role: WorkspaceRole): string {
  return role.toUpperCase();
}

function fromDbRole(role: string): WorkspaceRole {
  const lower = String(role || 'viewer').toLowerCase();
  if (lower === 'owner' || lower === 'manager' || lower === 'operator' || lower === 'viewer') {
    return lower;
  }
  return 'viewer';
}

function toDbStatus(status: MembershipStatus): string {
  return status.toUpperCase();
}

function fromDbStatus(status: string): MembershipStatus {
  const lower = String(status || 'active').toLowerCase();
  if (lower === 'active' || lower === 'invited' || lower === 'suspended') {
    return lower;
  }
  return 'suspended';
}

function toDbEffect(effect: PermissionEffect): string {
  return effect === 'deny' ? 'DENY' : 'ALLOW';
}

function fromDbEffect(effect: string): PermissionEffect {
  return String(effect || '').toUpperCase() === 'DENY' ? 'deny' : 'allow';
}

// =============================================================================
// IN-MEMORY STORE (DETERMINISTIC TESTS & ZERO-DB PREVIEW)
// =============================================================================

export class InMemoryLocalBoostStore implements LocalBoostCoreStore {
  private nextUserId = 1;
  private nextOrgId = 1;
  private nextMemberId = 1;
  private nextRestaurantId = 1;
  private nextOverrideId = 1;
  private nextAuditLogId = 1;

  private users = new Map<number, UserRecord>();
  private usersByEmail = new Map<string, number>();
  private sessions = new Map<string, AuthSessionRecord>();
  private sessionsByHash = new Map<string, string>();
  private organisations = new Map<number, OrganisationRecord>();
  private organisationsBySlug = new Map<string, number>();
  private members = new Map<number, OrganisationMemberRecord>();
  private memberOverrides = new Map<string, MemberPermissionOverrideRecord[]>();
  private invitations = new Map<string, OrganisationInvitationRecord>();
  private invitationsByTokenHash = new Map<string, string>();
  private auditLogs: IamAuditLogRecord[] = [];
  private restaurants = new Map<number, RestaurantRecord>();

  private overrideKey(organisationId: number, memberId: number): string {
    return `${organisationId}:${memberId}`;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const id = this.usersByEmail.get(normalizeEmail(email));
    return id ? this.users.get(id) || null : null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    return this.users.get(id) || null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const email = normalizeEmail(input.email);
    if (this.usersByEmail.has(email)) {
      const err = new Error('An account with this email already exists.') as Error & {
        code?: string;
      };
      err.code = 'EMAIL_EXISTS';
      throw err;
    }
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: this.nextUserId++,
      uid: input.uid,
      email,
      passwordHash: input.passwordHash,
      name: input.name.trim(),
      emailVerified: Boolean(input.emailVerified),
      isActive: true,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    this.usersByEmail.set(email, record.id);
    return { ...record };
  }

  async updateUserLastLogin(userId: number, isoTimestamp: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.lastLoginAt = isoTimestamp;
      user.updatedAt = isoTimestamp;
    }
  }

  async updateUserPassword(userId: number, passwordHash: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.passwordHash = passwordHash;
      user.updatedAt = new Date().toISOString();
    }
  }

  async createSession(input: CreateSessionInput): Promise<AuthSessionRecord> {
    const record: AuthSessionRecord = {
      ...input,
      revokedAt: null,
      replacedBySessionId: null,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(record.id, record);
    this.sessionsByHash.set(record.refreshTokenHash, record.id);
    return { ...record };
  }

  async findSessionById(sessionId: string, userId?: number): Promise<AuthSessionRecord | null> {
    const found = this.sessions.get(sessionId);
    if (!found) return null;
    if (userId !== undefined && found.userId !== userId) return null;
    return { ...found };
  }

  async findSessionByRefreshHash(
    refreshTokenHash: string,
    userId?: number
  ): Promise<AuthSessionRecord | null> {
    const id = this.sessionsByHash.get(refreshTokenHash);
    if (!id) return null;
    const found = this.sessions.get(id);
    if (!found) return null;
    if (userId !== undefined && found.userId !== userId) return null;
    return { ...found };
  }

  async listUserSessions(userId: number): Promise<AuthSessionRecord[]> {
    return Array.from(this.sessions.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
  }

  async rotateSession(params: {
    oldSessionId: string;
    newSession: CreateSessionInput;
  }): Promise<AuthSessionRecord> {
    const existing = this.sessions.get(params.oldSessionId);
    if (existing) {
      existing.revokedAt = new Date().toISOString();
      existing.replacedBySessionId = params.newSession.id;
    }
    return this.createSession(params.newSession);
  }

  async revokeSession(sessionId: string, revokedAt: string, userId?: number): Promise<void> {
    const existing = this.sessions.get(sessionId);
    if (existing && !existing.revokedAt && (userId === undefined || existing.userId === userId)) {
      existing.revokedAt = revokedAt;
    }
  }

  async revokeSessionFamily(familyId: string, revokedAt: string, userId?: number): Promise<void> {
    for (const session of this.sessions.values()) {
      if (
        session.familyId === familyId &&
        !session.revokedAt &&
        (userId === undefined || session.userId === userId)
      ) {
        session.revokedAt = revokedAt;
      }
    }
  }

  async revokeAllUserSessions(
    userId: number,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<void> {
    for (const session of this.sessions.values()) {
      if (
        session.userId === userId &&
        !session.revokedAt &&
        (!exceptSessionId || session.id !== exceptSessionId)
      ) {
        session.revokedAt = revokedAt;
      }
    }
  }

  async createOrganisationWithOwner(params: {
    organisation: CreateOrganisationInput;
    ownerDisplayName: string;
  }): Promise<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }> {
    let candidateSlug = params.organisation.slug;
    if (this.organisationsBySlug.has(candidateSlug)) {
      candidateSlug = `${candidateSlug}-${this.nextOrgId}`;
    }
    const now = new Date().toISOString();
    const organisation: OrganisationRecord = {
      id: this.nextOrgId++,
      slug: candidateSlug,
      name: params.organisation.name.trim(),
      ownerUserId: params.organisation.ownerUserId,
      ownerUid: params.organisation.ownerUid,
      ownerEmail: normalizeEmail(params.organisation.ownerEmail),
      plan: params.organisation.plan || 'growth_pro',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.organisations.set(organisation.id, organisation);
    this.organisationsBySlug.set(organisation.slug, organisation.id);

    const membership = await this.addMember({
      organisationId: organisation.id,
      userId: params.organisation.ownerUserId,
      userUid: params.organisation.ownerUid,
      email: organisation.ownerEmail,
      displayName: params.ownerDisplayName,
      role: 'owner',
      status: 'active',
    });

    return { organisation: { ...organisation }, membership };
  }

  async findOrganisationById(organisationId: number): Promise<OrganisationRecord | null> {
    const org = this.organisations.get(organisationId);
    return org ? { ...org } : null;
  }

  async listOrganisationsForUser(
    userId: number
  ): Promise<Array<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }>> {
    const results: Array<{
      organisation: OrganisationRecord;
      membership: OrganisationMemberRecord;
    }> = [];
    for (const member of this.members.values()) {
      if (member.userId === userId && member.status === 'active') {
        const org = this.organisations.get(member.organisationId);
        if (org) {
          results.push({ organisation: { ...org }, membership: { ...member } });
        }
      }
    }
    return results.sort((a, b) => a.organisation.id - b.organisation.id);
  }

  async updateOrganisation(
    organisationId: number,
    patch: { name?: string; plan?: string }
  ): Promise<OrganisationRecord | null> {
    const org = this.organisations.get(organisationId);
    if (!org) return null;
    if (patch.name !== undefined) org.name = patch.name.trim();
    if (patch.plan !== undefined) org.plan = patch.plan.trim();
    org.updatedAt = new Date().toISOString();
    return { ...org };
  }

  async findMembership(
    organisationId: number,
    userId: number
  ): Promise<OrganisationMemberRecord | null> {
    for (const member of this.members.values()) {
      if (member.organisationId === organisationId && member.userId === userId) {
        return { ...member, assignedOutletIds: [...member.assignedOutletIds] };
      }
    }
    return null;
  }

  async findMembershipById(
    organisationId: number,
    memberId: number
  ): Promise<OrganisationMemberRecord | null> {
    const member = this.members.get(memberId);
    if (!member || member.organisationId !== organisationId) return null;
    return { ...member, assignedOutletIds: [...member.assignedOutletIds] };
  }

  async listMembers(organisationId: number): Promise<OrganisationMemberRecord[]> {
    return Array.from(this.members.values())
      .filter((m) => m.organisationId === organisationId)
      .sort((a, b) => a.id - b.id)
      .map((m) => ({ ...m, assignedOutletIds: [...m.assignedOutletIds] }));
  }

  async addMember(input: CreateMemberInput): Promise<OrganisationMemberRecord> {
    const email = normalizeEmail(input.email);
    for (const existing of this.members.values()) {
      if (
        existing.organisationId === input.organisationId &&
        (existing.userId === input.userId || existing.email === email)
      ) {
        const err = new Error('User is already a member of this organisation.') as Error & {
          code?: string;
        };
        err.code = 'MEMBER_EXISTS';
        throw err;
      }
    }
    const now = new Date().toISOString();
    const record: OrganisationMemberRecord = {
      id: this.nextMemberId++,
      organisationId: input.organisationId,
      userId: input.userId,
      userUid: input.userUid,
      email,
      displayName: input.displayName.trim(),
      role: input.role,
      status: input.status || 'active',
      assignedOutletIds: input.assignedOutletIds ? [...input.assignedOutletIds] : [],
      invitedByUserId: input.invitedByUserId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.members.set(record.id, record);
    return { ...record, assignedOutletIds: [...record.assignedOutletIds] };
  }

  async updateMember(
    organisationId: number,
    memberId: number,
    patch: { role?: WorkspaceRole; status?: MembershipStatus; assignedOutletIds?: string[] }
  ): Promise<OrganisationMemberRecord | null> {
    const member = this.members.get(memberId);
    if (!member || member.organisationId !== organisationId) return null;
    if (patch.role !== undefined) member.role = patch.role;
    if (patch.status !== undefined) member.status = patch.status;
    if (patch.assignedOutletIds !== undefined) {
      member.assignedOutletIds = [...patch.assignedOutletIds];
    }
    member.updatedAt = new Date().toISOString();
    return { ...member, assignedOutletIds: [...member.assignedOutletIds] };
  }

  async listMemberPermissionOverrides(
    organisationId: number,
    memberId: number
  ): Promise<MemberPermissionOverrideRecord[]> {
    const list = this.memberOverrides.get(this.overrideKey(organisationId, memberId)) || [];
    return list.map((item) => ({ ...item }));
  }

  async replaceMemberPermissionOverrides(params: {
    organisationId: number;
    memberId: number;
    overrides: Array<{ permission: IamPermission; effect: PermissionEffect }>;
    grantedByUserId: number;
  }): Promise<MemberPermissionOverrideRecord[]> {
    const now = new Date().toISOString();
    const records: MemberPermissionOverrideRecord[] = params.overrides.map((entry) => ({
      id: this.nextOverrideId++,
      organisationId: params.organisationId,
      memberId: params.memberId,
      permission: entry.permission,
      effect: entry.effect,
      grantedByUserId: params.grantedByUserId,
      createdAt: now,
      updatedAt: now,
    }));
    this.memberOverrides.set(this.overrideKey(params.organisationId, params.memberId), records);
    return records.map((item) => ({ ...item }));
  }

  async createInvitation(input: CreateInvitationInput): Promise<OrganisationInvitationRecord> {
    const now = new Date().toISOString();
    const record: OrganisationInvitationRecord = {
      id: input.id,
      organisationId: input.organisationId,
      email: normalizeEmail(input.email),
      role: input.role,
      assignedOutletIds: input.assignedOutletIds ? [...input.assignedOutletIds] : [],
      tokenHash: input.tokenHash,
      invitedByUserId: input.invitedByUserId,
      acceptedByUserId: null,
      expiresAt: input.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      createdAt: now,
    };
    this.invitations.set(record.id, record);
    this.invitationsByTokenHash.set(record.tokenHash, record.id);
    return { ...record, assignedOutletIds: [...record.assignedOutletIds] };
  }

  async listInvitations(organisationId: number): Promise<OrganisationInvitationRecord[]> {
    return Array.from(this.invitations.values())
      .filter((inv) => inv.organisationId === organisationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((inv) => ({ ...inv, assignedOutletIds: [...inv.assignedOutletIds] }));
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<OrganisationInvitationRecord | null> {
    const id = this.invitationsByTokenHash.get(tokenHash);
    if (!id) return null;
    const found = this.invitations.get(id);
    return found ? { ...found, assignedOutletIds: [...found.assignedOutletIds] } : null;
  }

  async acceptInvitation(params: {
    invitationId: string;
    organisationId: number;
    acceptedByUserId: number;
    acceptedAt: string;
  }): Promise<OrganisationInvitationRecord | null> {
    const found = this.invitations.get(params.invitationId);
    if (!found || found.organisationId !== params.organisationId) return null;
    found.acceptedByUserId = params.acceptedByUserId;
    found.acceptedAt = params.acceptedAt;
    return { ...found, assignedOutletIds: [...found.assignedOutletIds] };
  }

  async revokeInvitation(
    organisationId: number,
    invitationId: string,
    revokedAt: string
  ): Promise<OrganisationInvitationRecord | null> {
    const found = this.invitations.get(invitationId);
    if (!found || found.organisationId !== organisationId) return null;
    if (!found.revokedAt && !found.acceptedAt) {
      found.revokedAt = revokedAt;
    }
    return { ...found, assignedOutletIds: [...found.assignedOutletIds] };
  }

  async recordAuditLog(input: CreateAuditLogInput): Promise<IamAuditLogRecord> {
    const record: IamAuditLogRecord = {
      id: this.nextAuditLogId++,
      organisationId: input.organisationId,
      restaurantId: input.restaurantId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorUid: input.actorUid,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      metadata: input.metadata ? { ...input.metadata } : {},
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.push(record);
    return { ...record, metadata: { ...record.metadata } };
  }

  async listAuditLogs(
    organisationId: number,
    options?: { limit?: number; action?: string }
  ): Promise<IamAuditLogRecord[]> {
    const limit = options?.limit ?? 50;
    const filtered = this.auditLogs
      .filter(
        (entry) =>
          entry.organisationId === organisationId &&
          (!options?.action || entry.action === options.action)
      )
      .slice()
      .reverse()
      .slice(0, limit);
    return filtered.map((entry) => ({ ...entry, metadata: { ...entry.metadata } }));
  }

  async listRestaurants(organisationId: number): Promise<RestaurantRecord[]> {
    return Array.from(this.restaurants.values())
      .filter((r) => r.organisationId === organisationId)
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ ...r }));
  }

  async findRestaurantById(
    organisationId: number,
    restaurantId: number
  ): Promise<RestaurantRecord | null> {
    const found = this.restaurants.get(restaurantId);
    if (!found || found.organisationId !== organisationId) return null;
    return { ...found };
  }

  async createRestaurant(input: CreateRestaurantInput): Promise<RestaurantRecord> {
    const now = new Date().toISOString();
    let slug = input.slug;
    const duplicate = Array.from(this.restaurants.values()).some(
      (r) => r.organisationId === input.organisationId && r.slug === slug
    );
    if (duplicate) {
      slug = `${slug}-${this.nextRestaurantId}`;
    }
    const record: RestaurantRecord = {
      id: this.nextRestaurantId++,
      organisationId: input.organisationId,
      ownerUid: input.ownerUid,
      slug,
      name: input.name.trim(),
      cuisineCategories: input.cuisineCategories ? [...input.cuisineCategories] : [],
      services: input.services ? [...input.services] : [],
      brandDescription: input.brandDescription || '',
      brandVoice: input.brandVoice || 'Warm, authentic hospitality',
      targetCustomers: input.targetCustomers || '',
      serviceArea: input.serviceArea || '',
      languages:
        input.languages && input.languages.length > 0 ? [...input.languages] : ['English', 'Tamil'],
      website: input.website || '',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.restaurants.set(record.id, record);
    return { ...record };
  }

  async updateRestaurant(
    organisationId: number,
    restaurantId: number,
    patch: UpdateRestaurantInput
  ): Promise<RestaurantRecord | null> {
    const record = this.restaurants.get(restaurantId);
    if (!record || record.organisationId !== organisationId) return null;
    if (patch.name !== undefined) record.name = patch.name.trim();
    if (patch.cuisineCategories !== undefined) record.cuisineCategories = [...patch.cuisineCategories];
    if (patch.services !== undefined) record.services = [...patch.services];
    if (patch.brandDescription !== undefined) record.brandDescription = patch.brandDescription;
    if (patch.brandVoice !== undefined) record.brandVoice = patch.brandVoice;
    if (patch.targetCustomers !== undefined) record.targetCustomers = patch.targetCustomers;
    if (patch.serviceArea !== undefined) record.serviceArea = patch.serviceArea;
    if (patch.languages !== undefined) record.languages = [...patch.languages];
    if (patch.website !== undefined) record.website = patch.website;
    if (patch.isActive !== undefined) record.isActive = patch.isActive;
    record.updatedAt = new Date().toISOString();
    return { ...record };
  }
}

// =============================================================================
// POSTGRESQL STORE (PARAMETERIZED QUERIES + RLS TENANT & ACTOR CONTEXT)
// =============================================================================

export class PostgresLocalBoostStore implements LocalBoostCoreStore {
  constructor(private readonly pool: Pool) {}

  private async withTenantTx<T>(
    organisationId: number,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_organisation_id', $1, true)`, [
        String(organisationId),
      ]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  private async withUserTx<T>(
    userId: number,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [String(userId)]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  private async withInvitationTokenTx<T>(
    tokenHash: string,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_invitation_token_hash', $1, true)`, [
        tokenHash,
      ]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  private mapUser(row: Record<string, any>): UserRecord {
    return {
      id: Number(row.id),
      uid: String(row.uid),
      email: String(row.email),
      passwordHash: String(row.password_hash || ''),
      name: String(row.name),
      emailVerified: Boolean(row.email_verified),
      isActive: Boolean(row.is_active),
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapSession(row: Record<string, any>): AuthSessionRecord {
    return {
      id: String(row.id),
      userId: Number(row.user_id),
      organisationId: row.organisation_id != null ? Number(row.organisation_id) : null,
      familyId: String(row.family_id),
      refreshTokenHash: String(row.refresh_token_hash),
      userAgent: row.user_agent ? String(row.user_agent) : null,
      ipAddress: row.ip_address ? String(row.ip_address) : null,
      expiresAt: new Date(row.expires_at).toISOString(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
      replacedBySessionId: row.replaced_by_session_id ? String(row.replaced_by_session_id) : null,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapOrganisation(row: Record<string, any>): OrganisationRecord {
    return {
      id: Number(row.id),
      slug: String(row.slug),
      name: String(row.name),
      ownerUserId: Number(row.owner_user_id),
      ownerUid: String(row.owner_uid),
      ownerEmail: String(row.owner_email),
      plan: String(row.plan),
      status: row.status === 'suspended' ? 'suspended' : 'active',
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapMember(row: Record<string, any>): OrganisationMemberRecord {
    return {
      id: Number(row.id),
      organisationId: Number(row.organisation_id),
      userId: Number(row.user_id),
      userUid: String(row.user_uid),
      email: String(row.email),
      displayName: String(row.display_name),
      role: fromDbRole(row.role),
      status: fromDbStatus(row.status),
      assignedOutletIds: Array.isArray(row.assigned_outlet_ids) ? row.assigned_outlet_ids : [],
      invitedByUserId: row.invited_by_user_id != null ? Number(row.invited_by_user_id) : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapPermissionOverride(row: Record<string, any>): MemberPermissionOverrideRecord | null {
    const rawPerm = String(row.permission || '');
    if (!isValidIamPermission(rawPerm)) return null;
    return {
      id: Number(row.id),
      organisationId: Number(row.organisation_id),
      memberId: Number(row.member_id),
      permission: rawPerm,
      effect: fromDbEffect(row.effect),
      grantedByUserId: row.granted_by_user_id != null ? Number(row.granted_by_user_id) : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapInvitation(row: Record<string, any>): OrganisationInvitationRecord {
    return {
      id: String(row.id),
      organisationId: Number(row.organisation_id),
      email: String(row.email),
      role: fromDbRole(row.role),
      assignedOutletIds: Array.isArray(row.assigned_outlet_ids) ? row.assigned_outlet_ids : [],
      tokenHash: String(row.token_hash),
      invitedByUserId: row.invited_by_user_id != null ? Number(row.invited_by_user_id) : null,
      acceptedByUserId: row.accepted_by_user_id != null ? Number(row.accepted_by_user_id) : null,
      expiresAt: new Date(row.expires_at).toISOString(),
      acceptedAt: row.accepted_at ? new Date(row.accepted_at).toISOString() : null,
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapAuditLog(row: Record<string, any>): IamAuditLogRecord {
    return {
      id: Number(row.id),
      organisationId: Number(row.organisation_id),
      restaurantId: row.restaurant_id != null ? Number(row.restaurant_id) : null,
      actorUserId: row.actor_user_id != null ? Number(row.actor_user_id) : null,
      actorUid: String(row.actor_uid),
      action: String(row.action),
      resourceType: String(row.resource_type),
      resourceId: String(row.resource_id),
      metadata:
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {},
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapRestaurant(row: Record<string, any>): RestaurantRecord {
    return {
      id: Number(row.id),
      organisationId: Number(row.organisation_id),
      ownerUid: String(row.owner_uid),
      slug: String(row.slug),
      name: String(row.name),
      cuisineCategories: Array.isArray(row.cuisine_categories) ? row.cuisine_categories : [],
      services: Array.isArray(row.services) ? row.services : [],
      brandDescription: String(row.brand_description || ''),
      brandVoice: String(row.brand_voice || ''),
      targetCustomers: String(row.target_customers || ''),
      serviceArea: String(row.service_area || ''),
      languages: Array.isArray(row.languages) ? row.languages : ['English', 'Tamil'],
      website: String(row.website || ''),
      isActive: Boolean(row.is_active),
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [
      normalizeEmail(email),
    ]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    try {
      const res = await this.pool.query(
        `INSERT INTO users (uid, email, password_hash, name, email_verified)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          input.uid,
          normalizeEmail(input.email),
          input.passwordHash,
          input.name.trim(),
          Boolean(input.emailVerified),
        ]
      );
      return this.mapUser(res.rows[0]);
    } catch (error: any) {
      if (error?.code === '23505') {
        const dup = new Error('An account with this email already exists.') as Error & {
          code?: string;
        };
        dup.code = 'EMAIL_EXISTS';
        throw dup;
      }
      throw new Error('Failed to create user record.', { cause: error });
    }
  }

  async updateUserLastLogin(userId: number, isoTimestamp: string): Promise<void> {
    await this.pool.query(
      'UPDATE users SET last_login_at = $2, updated_at = $2 WHERE id = $1',
      [userId, isoTimestamp]
    );
  }

  async updateUserPassword(userId: number, passwordHash: string): Promise<void> {
    await this.pool.query(
      'UPDATE users SET password_hash = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [userId, passwordHash]
    );
  }

  async createSession(input: CreateSessionInput): Promise<AuthSessionRecord> {
    return this.withUserTx(input.userId, async (client) => {
      const res = await client.query(
        `INSERT INTO auth_sessions
           (id, user_id, organisation_id, family_id, refresh_token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          input.id,
          input.userId,
          input.organisationId,
          input.familyId,
          input.refreshTokenHash,
          input.userAgent,
          input.ipAddress,
          input.expiresAt,
        ]
      );
      return this.mapSession(res.rows[0]);
    });
  }

  async findSessionById(sessionId: string, userId?: number): Promise<AuthSessionRecord | null> {
    if (userId !== undefined) {
      return this.withUserTx(userId, async (client) => {
        const res = await client.query(
          'SELECT * FROM auth_sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
          [sessionId, userId]
        );
        return res.rows[0] ? this.mapSession(res.rows[0]) : null;
      });
    }
    const res = await this.pool.query('SELECT * FROM auth_sessions WHERE id = $1 LIMIT 1', [
      sessionId,
    ]);
    return res.rows[0] ? this.mapSession(res.rows[0]) : null;
  }

  async findSessionByRefreshHash(
    refreshTokenHash: string,
    userId?: number
  ): Promise<AuthSessionRecord | null> {
    if (userId !== undefined) {
      return this.withUserTx(userId, async (client) => {
        const res = await client.query(
          'SELECT * FROM auth_sessions WHERE refresh_token_hash = $1 AND user_id = $2 LIMIT 1',
          [refreshTokenHash, userId]
        );
        return res.rows[0] ? this.mapSession(res.rows[0]) : null;
      });
    }
    const res = await this.pool.query(
      'SELECT * FROM auth_sessions WHERE refresh_token_hash = $1 LIMIT 1',
      [refreshTokenHash]
    );
    return res.rows[0] ? this.mapSession(res.rows[0]) : null;
  }

  async listUserSessions(userId: number): Promise<AuthSessionRecord[]> {
    return this.withUserTx(userId, async (client) => {
      const res = await client.query(
        'SELECT * FROM auth_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
        [userId]
      );
      return res.rows.map((row) => this.mapSession(row));
    });
  }

  async rotateSession(params: {
    oldSessionId: string;
    newSession: CreateSessionInput;
  }): Promise<AuthSessionRecord> {
    return this.withUserTx(params.newSession.userId, async (client) => {
      // Insert new session first so self-referential replaced_by_session_id FK resolves cleanly
      const res = await client.query(
        `INSERT INTO auth_sessions
           (id, user_id, organisation_id, family_id, refresh_token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          params.newSession.id,
          params.newSession.userId,
          params.newSession.organisationId,
          params.newSession.familyId,
          params.newSession.refreshTokenHash,
          params.newSession.userAgent,
          params.newSession.ipAddress,
          params.newSession.expiresAt,
        ]
      );
      await client.query(
        `UPDATE auth_sessions
         SET revoked_at = CURRENT_TIMESTAMP, replaced_by_session_id = $2
         WHERE id = $1 AND user_id = $3`,
        [params.oldSessionId, params.newSession.id, params.newSession.userId]
      );
      return this.mapSession(res.rows[0]);
    });
  }

  async revokeSession(sessionId: string, revokedAt: string, userId?: number): Promise<void> {
    if (userId !== undefined) {
      await this.withUserTx(userId, async (client) => {
        await client.query(
          'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE id = $1 AND user_id = $3',
          [sessionId, revokedAt, userId]
        );
      });
      return;
    }
    await this.pool.query(
      'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE id = $1',
      [sessionId, revokedAt]
    );
  }

  async revokeSessionFamily(familyId: string, revokedAt: string, userId?: number): Promise<void> {
    if (userId !== undefined) {
      await this.withUserTx(userId, async (client) => {
        await client.query(
          'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE family_id = $1 AND user_id = $3',
          [familyId, revokedAt, userId]
        );
      });
      return;
    }
    await this.pool.query(
      'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE family_id = $1',
      [familyId, revokedAt]
    );
  }

  async revokeAllUserSessions(
    userId: number,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<void> {
    await this.withUserTx(userId, async (client) => {
      if (exceptSessionId) {
        await client.query(
          'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE user_id = $1 AND id <> $3',
          [userId, revokedAt, exceptSessionId]
        );
      } else {
        await client.query(
          'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE user_id = $1',
          [userId, revokedAt]
        );
      }
    });
  }

  async createOrganisationWithOwner(params: {
    organisation: CreateOrganisationInput;
    ownerDisplayName: string;
  }): Promise<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const orgRes = await client.query(
        `INSERT INTO organisations (slug, name, owner_user_id, owner_uid, owner_email, plan)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          params.organisation.slug,
          params.organisation.name.trim(),
          params.organisation.ownerUserId,
          params.organisation.ownerUid,
          normalizeEmail(params.organisation.ownerEmail),
          params.organisation.plan || 'growth_pro',
        ]
      );
      const organisation = this.mapOrganisation(orgRes.rows[0]);
      await client.query(`SELECT set_config('app.current_organisation_id', $1, true)`, [
        String(organisation.id),
      ]);
      const memRes = await client.query(
        `INSERT INTO organisation_members
           (organisation_id, user_id, user_uid, email, display_name, role, status)
         VALUES ($1, $2, $3, $4, $5, 'OWNER', 'ACTIVE')
         RETURNING *`,
        [
          organisation.id,
          params.organisation.ownerUserId,
          params.organisation.ownerUid,
          organisation.ownerEmail,
          params.ownerDisplayName.trim(),
        ]
      );
      await client.query('COMMIT');
      return { organisation, membership: this.mapMember(memRes.rows[0]) };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async findOrganisationById(organisationId: number): Promise<OrganisationRecord | null> {
    const res = await this.pool.query('SELECT * FROM organisations WHERE id = $1 LIMIT 1', [
      organisationId,
    ]);
    return res.rows[0] ? this.mapOrganisation(res.rows[0]) : null;
  }

  async listOrganisationsForUser(
    userId: number
  ): Promise<Array<{ organisation: OrganisationRecord; membership: OrganisationMemberRecord }>> {
    // Runs inside withUserTx so PostgreSQL RLS organisation_members_self_read_policy authorizes self-discovery.
    return this.withUserTx(userId, async (client) => {
      const res = await client.query(
        `SELECT o.*, m.id AS m_id, m.user_id AS m_user_id, m.user_uid AS m_user_uid,
                m.email AS m_email, m.display_name AS m_display_name, m.role AS m_role,
                m.status AS m_status, m.assigned_outlet_ids AS m_assigned_outlet_ids,
                m.invited_by_user_id AS m_invited_by_user_id,
                m.created_at AS m_created_at, m.updated_at AS m_updated_at
         FROM organisation_members m
         INNER JOIN organisations o ON o.id = m.organisation_id
         WHERE m.user_id = $1 AND m.status = 'ACTIVE'
         ORDER BY o.id ASC`,
        [userId]
      );
      return res.rows.map((r) => ({
        organisation: this.mapOrganisation(r),
        membership: this.mapMember({
          id: r.m_id,
          organisation_id: r.id,
          user_id: r.m_user_id,
          user_uid: r.m_user_uid,
          email: r.m_email,
          display_name: r.m_display_name,
          role: r.m_role,
          status: r.m_status,
          assigned_outlet_ids: r.m_assigned_outlet_ids,
          invited_by_user_id: r.m_invited_by_user_id,
          created_at: r.m_created_at,
          updated_at: r.m_updated_at,
        }),
      }));
    });
  }

  async updateOrganisation(
    organisationId: number,
    patch: { name?: string; plan?: string }
  ): Promise<OrganisationRecord | null> {
    const res = await this.pool.query(
      `UPDATE organisations
       SET name = COALESCE($2, name),
           plan = COALESCE($3, plan),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [organisationId, patch.name?.trim() ?? null, patch.plan?.trim() ?? null]
    );
    return res.rows[0] ? this.mapOrganisation(res.rows[0]) : null;
  }

  async findMembership(
    organisationId: number,
    userId: number
  ): Promise<OrganisationMemberRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        'SELECT * FROM organisation_members WHERE organisation_id = $1 AND user_id = $2 LIMIT 1',
        [organisationId, userId]
      );
      return res.rows[0] ? this.mapMember(res.rows[0]) : null;
    });
  }

  async findMembershipById(
    organisationId: number,
    memberId: number
  ): Promise<OrganisationMemberRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        'SELECT * FROM organisation_members WHERE organisation_id = $1 AND id = $2 LIMIT 1',
        [organisationId, memberId]
      );
      return res.rows[0] ? this.mapMember(res.rows[0]) : null;
    });
  }

  async listMembers(organisationId: number): Promise<OrganisationMemberRecord[]> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        'SELECT * FROM organisation_members WHERE organisation_id = $1 ORDER BY id ASC',
        [organisationId]
      );
      return res.rows.map((r) => this.mapMember(r));
    });
  }

  async addMember(input: CreateMemberInput): Promise<OrganisationMemberRecord> {
    return this.withTenantTx(input.organisationId, async (client) => {
      try {
        const res = await client.query(
          `INSERT INTO organisation_members
             (organisation_id, user_id, user_uid, email, display_name, role, status, assigned_outlet_ids, invited_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [
            input.organisationId,
            input.userId,
            input.userUid,
            normalizeEmail(input.email),
            input.displayName.trim(),
            toDbRole(input.role),
            toDbStatus(input.status || 'active'),
            input.assignedOutletIds || [],
            input.invitedByUserId ?? null,
          ]
        );
        return this.mapMember(res.rows[0]);
      } catch (error: any) {
        if (error?.code === '23505') {
          const dup = new Error('User is already a member of this organisation.') as Error & {
            code?: string;
          };
          dup.code = 'MEMBER_EXISTS';
          throw dup;
        }
        throw error;
      }
    });
  }

  async updateMember(
    organisationId: number,
    memberId: number,
    patch: { role?: WorkspaceRole; status?: MembershipStatus; assignedOutletIds?: string[] }
  ): Promise<OrganisationMemberRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        `UPDATE organisation_members
         SET role = COALESCE($3, role),
             status = COALESCE($4, status),
             assigned_outlet_ids = COALESCE($5, assigned_outlet_ids),
             updated_at = CURRENT_TIMESTAMP
         WHERE organisation_id = $1 AND id = $2
         RETURNING *`,
        [
          organisationId,
          memberId,
          patch.role ? toDbRole(patch.role) : null,
          patch.status ? toDbStatus(patch.status) : null,
          patch.assignedOutletIds ?? null,
        ]
      );
      return res.rows[0] ? this.mapMember(res.rows[0]) : null;
    });
  }

  async listMemberPermissionOverrides(
    organisationId: number,
    memberId: number
  ): Promise<MemberPermissionOverrideRecord[]> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        `SELECT * FROM organisation_member_permissions
         WHERE organisation_id = $1 AND member_id = $2
         ORDER BY permission ASC`,
        [organisationId, memberId]
      );
      return res.rows
        .map((row) => this.mapPermissionOverride(row))
        .filter((item): item is MemberPermissionOverrideRecord => item !== null);
    });
  }

  async replaceMemberPermissionOverrides(params: {
    organisationId: number;
    memberId: number;
    overrides: Array<{ permission: IamPermission; effect: PermissionEffect }>;
    grantedByUserId: number;
  }): Promise<MemberPermissionOverrideRecord[]> {
    return this.withTenantTx(params.organisationId, async (client) => {
      await client.query(
        `DELETE FROM organisation_member_permissions
         WHERE organisation_id = $1 AND member_id = $2`,
        [params.organisationId, params.memberId]
      );

      const saved: MemberPermissionOverrideRecord[] = [];
      for (const entry of params.overrides) {
        const res = await client.query(
          `INSERT INTO organisation_member_permissions
             (organisation_id, member_id, permission, effect, granted_by_user_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [
            params.organisationId,
            params.memberId,
            entry.permission,
            toDbEffect(entry.effect),
            params.grantedByUserId,
          ]
        );
        const mapped = this.mapPermissionOverride(res.rows[0]);
        if (mapped) saved.push(mapped);
      }

      return saved;
    });
  }

  async createInvitation(input: CreateInvitationInput): Promise<OrganisationInvitationRecord> {
    return this.withTenantTx(input.organisationId, async (client) => {
      const res = await client.query(
        `INSERT INTO organisation_invitations
           (id, organisation_id, email, role, assigned_outlet_ids, token_hash, invited_by_user_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          input.id,
          input.organisationId,
          normalizeEmail(input.email),
          toDbRole(input.role),
          input.assignedOutletIds || [],
          input.tokenHash,
          input.invitedByUserId,
          input.expiresAt,
        ]
      );
      return this.mapInvitation(res.rows[0]);
    });
  }

  async listInvitations(organisationId: number): Promise<OrganisationInvitationRecord[]> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        `SELECT * FROM organisation_invitations
         WHERE organisation_id = $1
         ORDER BY created_at DESC`,
        [organisationId]
      );
      return res.rows.map((row) => this.mapInvitation(row));
    });
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<OrganisationInvitationRecord | null> {
    return this.withInvitationTokenTx(tokenHash, async (client) => {
      const res = await client.query(
        `SELECT * FROM organisation_invitations WHERE token_hash = $1 LIMIT 1`,
        [tokenHash]
      );
      return res.rows[0] ? this.mapInvitation(res.rows[0]) : null;
    });
  }

  async acceptInvitation(params: {
    invitationId: string;
    organisationId: number;
    acceptedByUserId: number;
    acceptedAt: string;
  }): Promise<OrganisationInvitationRecord | null> {
    return this.withTenantTx(params.organisationId, async (client) => {
      const res = await client.query(
        `UPDATE organisation_invitations
         SET accepted_by_user_id = $3,
             accepted_at = $4
         WHERE organisation_id = $1 AND id = $2
         RETURNING *`,
        [params.organisationId, params.invitationId, params.acceptedByUserId, params.acceptedAt]
      );
      return res.rows[0] ? this.mapInvitation(res.rows[0]) : null;
    });
  }

  async revokeInvitation(
    organisationId: number,
    invitationId: string,
    revokedAt: string
  ): Promise<OrganisationInvitationRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        `UPDATE organisation_invitations
         SET revoked_at = COALESCE(revoked_at, $3)
         WHERE organisation_id = $1 AND id = $2 AND accepted_at IS NULL
         RETURNING *`,
        [organisationId, invitationId, revokedAt]
      );
      return res.rows[0] ? this.mapInvitation(res.rows[0]) : null;
    });
  }

  async recordAuditLog(input: CreateAuditLogInput): Promise<IamAuditLogRecord> {
    return this.withTenantTx(input.organisationId, async (client) => {
      const res = await client.query(
        `INSERT INTO audit_logs
           (organisation_id, restaurant_id, actor_user_id, actor_uid, action, resource_type, resource_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         RETURNING *`,
        [
          input.organisationId,
          input.restaurantId ?? null,
          input.actorUserId ?? null,
          input.actorUid,
          input.action,
          input.resourceType,
          input.resourceId,
          JSON.stringify(input.metadata || {}),
        ]
      );
      return this.mapAuditLog(res.rows[0]);
    });
  }

  async listAuditLogs(
    organisationId: number,
    options?: { limit?: number; action?: string }
  ): Promise<IamAuditLogRecord[]> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    return this.withTenantTx(organisationId, async (client) => {
      if (options?.action) {
        const res = await client.query(
          `SELECT * FROM audit_logs
           WHERE organisation_id = $1 AND action = $2
           ORDER BY created_at DESC, id DESC
           LIMIT $3`,
          [organisationId, options.action, limit]
        );
        return res.rows.map((row) => this.mapAuditLog(row));
      }
      const res = await client.query(
        `SELECT * FROM audit_logs
         WHERE organisation_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [organisationId, limit]
      );
      return res.rows.map((row) => this.mapAuditLog(row));
    });
  }

  async listRestaurants(organisationId: number): Promise<RestaurantRecord[]> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        'SELECT * FROM restaurants WHERE organisation_id = $1 ORDER BY id ASC',
        [organisationId]
      );
      return res.rows.map((r) => this.mapRestaurant(r));
    });
  }

  async findRestaurantById(
    organisationId: number,
    restaurantId: number
  ): Promise<RestaurantRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        'SELECT * FROM restaurants WHERE organisation_id = $1 AND id = $2 LIMIT 1',
        [organisationId, restaurantId]
      );
      return res.rows[0] ? this.mapRestaurant(res.rows[0]) : null;
    });
  }

  async createRestaurant(input: CreateRestaurantInput): Promise<RestaurantRecord> {
    return this.withTenantTx(input.organisationId, async (client) => {
      const res = await client.query(
        `INSERT INTO restaurants
           (organisation_id, owner_uid, slug, name, cuisine_categories, services, brand_description, brand_voice, target_customers, service_area, languages, website)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          input.organisationId,
          input.ownerUid,
          input.slug,
          input.name.trim(),
          input.cuisineCategories || [],
          input.services || [],
          input.brandDescription || '',
          input.brandVoice || 'Warm, authentic hospitality',
          input.targetCustomers || '',
          input.serviceArea || '',
          input.languages && input.languages.length > 0 ? input.languages : ['English', 'Tamil'],
          input.website || '',
        ]
      );
      return this.mapRestaurant(res.rows[0]);
    });
  }

  async updateRestaurant(
    organisationId: number,
    restaurantId: number,
    patch: UpdateRestaurantInput
  ): Promise<RestaurantRecord | null> {
    return this.withTenantTx(organisationId, async (client) => {
      const res = await client.query(
        `UPDATE restaurants
         SET name = COALESCE($3, name),
             cuisine_categories = COALESCE($4, cuisine_categories),
             services = COALESCE($5, services),
             brand_description = COALESCE($6, brand_description),
             brand_voice = COALESCE($7, brand_voice),
             target_customers = COALESCE($8, target_customers),
             service_area = COALESCE($9, service_area),
             languages = COALESCE($10, languages),
             website = COALESCE($11, website),
             is_active = COALESCE($12, is_active),
             updated_at = CURRENT_TIMESTAMP
         WHERE organisation_id = $1 AND id = $2
         RETURNING *`,
        [
          organisationId,
          restaurantId,
          patch.name?.trim() ?? null,
          patch.cuisineCategories ?? null,
          patch.services ?? null,
          patch.brandDescription ?? null,
          patch.brandVoice ?? null,
          patch.targetCustomers ?? null,
          patch.serviceArea ?? null,
          patch.languages ?? null,
          patch.website ?? null,
          patch.isActive ?? null,
        ]
      );
      return res.rows[0] ? this.mapRestaurant(res.rows[0]) : null;
    });
  }
}
