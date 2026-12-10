import type { FastifyInstance } from 'fastify';
import {
  generateOpaqueId,
  hashPassword,
  sha256Hex,
  validatePasswordStrength,
  verifyPassword,
  verifyPasswordConstantTime,
} from '../security/password.ts';
import {
  signSessionTokenPair,
  verifyRefreshToken,
  type JwtRuntimeConfig,
} from '../security/jwt.ts';
import {
  slugifyIdentifier,
  toPublicInvitation,
  toPublicSession,
  toPublicUser,
} from '../types.ts';

interface RegisterBody {
  email: string;
  password: string;
  name: string;
  organisationName?: string;
}

interface LoginBody {
  email: string;
  password: string;
}

interface RefreshBody {
  refreshToken: string;
}

interface LogoutBody {
  allSessions?: boolean;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

interface AcceptInvitationBody {
  token: string;
}

export function registerAuthRoutes(
  fastify: FastifyInstance,
  jwtConfig: JwtRuntimeConfig
): void {
  fastify.register(
    async function authRoutesPlugin(instance) {
      instance.post<{ Body: RegisterBody }>(
        '/register',
        {
          config: {
            rateLimit: { max: 20, timeWindow: '1 minute' },
          },
          schema: {
            body: {
              type: 'object',
              required: ['email', 'password', 'name'],
              additionalProperties: false,
              properties: {
                email: { type: 'string', format: 'email', maxLength: 254 },
                password: { type: 'string', minLength: 10, maxLength: 128 },
                name: { type: 'string', minLength: 2, maxLength: 160 },
                organisationName: { type: 'string', minLength: 2, maxLength: 160 },
              },
            },
          },
        },
        async (request, reply) => {
          const passwordCheck = validatePasswordStrength(request.body.password);
          if (!passwordCheck.valid) {
            return reply.code(400).send({ error: passwordCheck.reason });
          }

          const existing = await instance.coreStore.findUserByEmail(request.body.email);
          if (existing) {
            return reply.code(409).send({
              error: 'An account with this email already exists.',
            });
          }

          const passwordHash = await hashPassword(request.body.password);
          const uid = generateOpaqueId('usr');
          const user = await instance.coreStore.createUser({
            uid,
            email: request.body.email,
            passwordHash,
            name: request.body.name,
            emailVerified: false,
          });

          const orgName =
            request.body.organisationName?.trim() || `${user.name}'s Organisation`;
          const { organisation, membership } =
            await instance.coreStore.createOrganisationWithOwner({
              organisation: {
                slug: slugifyIdentifier(orgName, 'org'),
                name: orgName,
                ownerUserId: user.id,
                ownerUid: user.uid,
                ownerEmail: user.email,
                plan: 'growth_pro',
              },
              ownerDisplayName: user.name,
            });

          const sessionId = generateOpaqueId('ses');
          const familyId = generateOpaqueId('fam');
          const tokens = signSessionTokenPair(instance, jwtConfig, {
            uid: user.uid,
            userId: user.id,
            email: user.email,
            sessionId,
            familyId,
          });

          await instance.coreStore.createSession({
            id: sessionId,
            userId: user.id,
            organisationId: organisation.id,
            familyId,
            refreshTokenHash: sha256Hex(tokens.refreshToken),
            userAgent:
              typeof request.headers['user-agent'] === 'string'
                ? request.headers['user-agent'].slice(0, 400)
                : null,
            ipAddress: request.ip || null,
            expiresAt: tokens.refreshExpiresAt,
          });

          await instance.coreStore.recordAuditLog({
            organisationId: organisation.id,
            actorUserId: user.id,
            actorUid: user.uid,
            action: 'iam.user.registered',
            resourceType: 'organisation',
            resourceId: String(organisation.id),
            metadata: { organisationSlug: organisation.slug },
          });

          return reply.code(201).send({
            user: toPublicUser(user),
            organisation,
            membership,
            session: {
              id: sessionId,
              tokenType: tokens.tokenType,
              expiresIn: tokens.expiresIn,
              accessToken: tokens.accessToken,
              refreshToken: tokens.refreshToken,
            },
          });
        }
      );

      instance.post<{ Body: LoginBody }>(
        '/login',
        {
          config: {
            rateLimit: { max: 20, timeWindow: '1 minute' },
          },
          schema: {
            body: {
              type: 'object',
              required: ['email', 'password'],
              additionalProperties: false,
              properties: {
                email: { type: 'string', format: 'email', maxLength: 254 },
                password: { type: 'string', minLength: 1, maxLength: 128 },
              },
            },
          },
        },
        async (request, reply) => {
          const user = await instance.coreStore.findUserByEmail(request.body.email);
          const candidateHash = user && user.isActive ? user.passwordHash : null;
          const passwordValid = await verifyPasswordConstantTime(
            request.body.password,
            candidateHash
          );
          if (!user || !user.isActive || !passwordValid) {
            return reply.code(401).send({ error: 'Invalid email or password.' });
          }

          const nowIso = new Date().toISOString();
          await instance.coreStore.updateUserLastLogin(user.id, nowIso);
          const memberships = await instance.coreStore.listOrganisationsForUser(user.id);
          const primaryOrgId = memberships[0]?.organisation.id ?? null;

          const sessionId = generateOpaqueId('ses');
          const familyId = generateOpaqueId('fam');
          const tokens = signSessionTokenPair(instance, jwtConfig, {
            uid: user.uid,
            userId: user.id,
            email: user.email,
            sessionId,
            familyId,
          });

          await instance.coreStore.createSession({
            id: sessionId,
            userId: user.id,
            organisationId: primaryOrgId,
            familyId,
            refreshTokenHash: sha256Hex(tokens.refreshToken),
            userAgent:
              typeof request.headers['user-agent'] === 'string'
                ? request.headers['user-agent'].slice(0, 400)
                : null,
            ipAddress: request.ip || null,
            expiresAt: tokens.refreshExpiresAt,
          });

          return reply.code(200).send({
            user: toPublicUser({ ...user, lastLoginAt: nowIso }),
            organisations: memberships.map((item) => ({
              ...item.organisation,
              role: item.membership.role,
              membershipStatus: item.membership.status,
            })),
            session: {
              id: sessionId,
              tokenType: tokens.tokenType,
              expiresIn: tokens.expiresIn,
              accessToken: tokens.accessToken,
              refreshToken: tokens.refreshToken,
            },
          });
        }
      );

      instance.post<{ Body: RefreshBody }>(
        '/refresh',
        {
          config: {
            rateLimit: { max: 30, timeWindow: '1 minute' },
          },
          schema: {
            body: {
              type: 'object',
              required: ['refreshToken'],
              additionalProperties: false,
              properties: {
                refreshToken: { type: 'string', minLength: 20, maxLength: 4096 },
              },
            },
          },
        },
        async (request, reply) => {
          let decoded;
          try {
            decoded = verifyRefreshToken(instance, request.body.refreshToken);
          } catch {
            return reply.code(401).send({ error: 'Unauthorized: Invalid refresh token.' });
          }

          const tokenHash = sha256Hex(request.body.refreshToken);
          const existingSession = await instance.coreStore.findSessionByRefreshHash(
            tokenHash,
            decoded.userId
          );
          if (
            !existingSession ||
            existingSession.id !== decoded.sid ||
            existingSession.userId !== decoded.userId
          ) {
            return reply.code(401).send({ error: 'Unauthorized: Session not recognized.' });
          }

          // Detect refresh token reuse: revoke the entire session family immediately
          if (existingSession.revokedAt !== null) {
            await instance.coreStore.revokeSessionFamily(
              existingSession.familyId,
              new Date().toISOString(),
              existingSession.userId
            );
            return reply.code(401).send({
              error: 'Unauthorized: Refresh token reuse detected; session family revoked.',
            });
          }

          if (new Date(existingSession.expiresAt).getTime() <= Date.now()) {
            await instance.coreStore.revokeSession(
              existingSession.id,
              new Date().toISOString(),
              existingSession.userId
            );
            return reply.code(401).send({ error: 'Unauthorized: Refresh session expired.' });
          }

          const user = await instance.coreStore.findUserById(existingSession.userId);
          if (!user || !user.isActive || user.uid !== decoded.sub) {
            return reply.code(401).send({ error: 'Unauthorized: Account is inactive.' });
          }

          const nextSessionId = generateOpaqueId('ses');
          const tokens = signSessionTokenPair(instance, jwtConfig, {
            uid: user.uid,
            userId: user.id,
            email: user.email,
            sessionId: nextSessionId,
            familyId: existingSession.familyId,
          });

          await instance.coreStore.rotateSession({
            oldSessionId: existingSession.id,
            newSession: {
              id: nextSessionId,
              userId: user.id,
              organisationId: existingSession.organisationId,
              familyId: existingSession.familyId,
              refreshTokenHash: sha256Hex(tokens.refreshToken),
              userAgent:
                typeof request.headers['user-agent'] === 'string'
                  ? request.headers['user-agent'].slice(0, 400)
                  : existingSession.userAgent,
              ipAddress: request.ip || existingSession.ipAddress,
              expiresAt: tokens.refreshExpiresAt,
            },
          });

          return reply.code(200).send({
            session: {
              id: nextSessionId,
              tokenType: tokens.tokenType,
              expiresIn: tokens.expiresIn,
              accessToken: tokens.accessToken,
              refreshToken: tokens.refreshToken,
            },
          });
        }
      );

      instance.post<{ Body?: LogoutBody }>(
        '/logout',
        {
          preHandler: [instance.authenticate],
          schema: {
            body: {
              type: 'object',
              additionalProperties: false,
              properties: {
                allSessions: { type: 'boolean' },
              },
            },
          },
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const revokedAt = new Date().toISOString();

          if (request.body?.allSessions) {
            await instance.coreStore.revokeAllUserSessions(authUser.id, revokedAt);
          } else {
            await instance.coreStore.revokeSession(authUser.sessionId, revokedAt, authUser.id);
          }

          return reply.code(200).send({
            ok: true,
            revokedScope: request.body?.allSessions ? 'all_sessions' : 'current_session',
          });
        }
      );

      instance.get(
        '/me',
        {
          preHandler: [instance.authenticate],
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const [user, orgEntries] = await Promise.all([
            instance.coreStore.findUserById(authUser.id),
            instance.coreStore.listOrganisationsForUser(authUser.id),
          ]);

          if (!user) {
            return reply.code(404).send({ error: 'User not found.' });
          }

          return reply.code(200).send({
            user: toPublicUser(user),
            sessionId: authUser.sessionId,
            organisations: orgEntries.map((entry) => ({
              ...entry.organisation,
              role: entry.membership.role,
              membershipStatus: entry.membership.status,
              assignedOutletIds: entry.membership.assignedOutletIds,
            })),
          });
        }
      );

      // List caller's own sessions (redacted — never returns refreshTokenHash)
      instance.get(
        '/sessions',
        {
          preHandler: [instance.authenticate],
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const sessions = await instance.coreStore.listUserSessions(authUser.id);
          return reply.code(200).send({
            sessions: sessions.map((session) => toPublicSession(session, authUser.sessionId)),
          });
        }
      );

      // Revoke a specific session owned by the authenticated user
      instance.delete<{ Params: { sessionId: string } }>(
        '/sessions/:sessionId',
        {
          preHandler: [instance.authenticate],
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const targetSessionId = request.params.sessionId?.trim();
          if (!targetSessionId || targetSessionId.length > 64) {
            return reply.code(400).send({ error: 'Invalid sessionId parameter.' });
          }

          const session = await instance.coreStore.findSessionById(targetSessionId, authUser.id);
          if (!session || session.userId !== authUser.id) {
            return reply.code(404).send({ error: 'Session not found.' });
          }

          await instance.coreStore.revokeSession(
            session.id,
            new Date().toISOString(),
            authUser.id
          );

          return reply.code(200).send({
            ok: true,
            revokedSessionId: session.id,
          });
        }
      );

      // Rotate caller's password and revoke all other active sessions
      instance.post<{ Body: ChangePasswordBody }>(
        '/change-password',
        {
          config: {
            rateLimit: { max: 10, timeWindow: '1 minute' },
          },
          preHandler: [instance.authenticate],
          schema: {
            body: {
              type: 'object',
              required: ['currentPassword', 'newPassword'],
              additionalProperties: false,
              properties: {
                currentPassword: { type: 'string', minLength: 1, maxLength: 128 },
                newPassword: { type: 'string', minLength: 10, maxLength: 128 },
              },
            },
          },
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const user = await instance.coreStore.findUserById(authUser.id);
          if (!user || !user.isActive) {
            return reply.code(401).send({ error: 'Unauthorized: Account is inactive.' });
          }

          const currentValid = await verifyPassword(
            request.body.currentPassword,
            user.passwordHash
          );
          if (!currentValid) {
            return reply.code(401).send({ error: 'Current password is incorrect.' });
          }

          if (request.body.currentPassword === request.body.newPassword) {
            return reply.code(400).send({
              error: 'New password must be different from your current password.',
            });
          }

          const strengthCheck = validatePasswordStrength(request.body.newPassword);
          if (!strengthCheck.valid) {
            return reply.code(400).send({ error: strengthCheck.reason });
          }

          const nextHash = await hashPassword(request.body.newPassword);
          await instance.coreStore.updateUserPassword(user.id, nextHash);
          await instance.coreStore.revokeAllUserSessions(
            user.id,
            new Date().toISOString(),
            authUser.sessionId
          );

          return reply.code(200).send({
            ok: true,
            revokedOtherSessions: true,
          });
        }
      );

      // Accept an organisation invitation bound strictly to the caller's verified email
      instance.post<{ Body: AcceptInvitationBody }>(
        '/invitations/accept',
        {
          config: {
            rateLimit: { max: 20, timeWindow: '1 minute' },
          },
          preHandler: [instance.authenticate],
          schema: {
            body: {
              type: 'object',
              required: ['token'],
              additionalProperties: false,
              properties: {
                token: { type: 'string', minLength: 16, maxLength: 256 },
              },
            },
          },
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const tokenHash = sha256Hex(request.body.token.trim());
          const invitation = await instance.coreStore.findInvitationByTokenHash(tokenHash);

          if (!invitation) {
            return reply.code(404).send({ error: 'Invitation not found or invalid token.' });
          }
          if (invitation.revokedAt) {
            return reply.code(410).send({ error: 'Invitation has been revoked.' });
          }
          if (invitation.acceptedAt) {
            return reply.code(409).send({ error: 'Invitation has already been accepted.' });
          }
          if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
            return reply.code(410).send({ error: 'Invitation has expired.' });
          }
          if (invitation.email.toLowerCase() !== authUser.email.toLowerCase()) {
            return reply.code(403).send({
              error: 'Forbidden: This invitation is issued for a different email address.',
            });
          }

          const organisation = await instance.coreStore.findOrganisationById(
            invitation.organisationId
          );
          if (!organisation || organisation.status !== 'active') {
            return reply.code(404).send({ error: 'Target organisation is unavailable.' });
          }

          const existingMembership = await instance.coreStore.findMembership(
            invitation.organisationId,
            authUser.id
          );
          if (existingMembership) {
            return reply.code(409).send({
              error: 'You are already a member of this organisation.',
            });
          }

          const membership = await instance.coreStore.addMember({
            organisationId: invitation.organisationId,
            userId: authUser.id,
            userUid: authUser.uid,
            email: authUser.email,
            displayName: authUser.name,
            role: invitation.role,
            status: 'active',
            assignedOutletIds: invitation.assignedOutletIds,
            invitedByUserId: invitation.invitedByUserId,
          });

          const accepted = await instance.coreStore.acceptInvitation({
            invitationId: invitation.id,
            organisationId: invitation.organisationId,
            acceptedByUserId: authUser.id,
            acceptedAt: new Date().toISOString(),
          });

          await instance.coreStore.recordAuditLog({
            organisationId: invitation.organisationId,
            actorUserId: authUser.id,
            actorUid: authUser.uid,
            action: 'iam.invitation.accepted',
            resourceType: 'organisation_invitation',
            resourceId: invitation.id,
            metadata: {
              memberId: membership.id,
              role: membership.role,
              assignedOutletIds: membership.assignedOutletIds,
            },
          });

          return reply.code(200).send({
            organisation,
            membership,
            invitation: toPublicInvitation(accepted ?? invitation),
          });
        }
      );
    },
    { prefix: '/api/v1/auth' }
  );
}
