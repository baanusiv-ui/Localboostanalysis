import type { FastifyInstance } from 'fastify';
import {
  generateOpaqueId,
  generateSecretToken,
  sha256Hex,
} from '../security/password.ts';
import {
  IAM_PERMISSION_CATALOG,
  ROLE_BASE_PERMISSIONS,
  resolveEffectivePermissions,
  validatePermissionOverrideMutation,
} from '../security/permissions.ts';
import { toPublicInvitation, type WorkspaceRole } from '../types.ts';

interface ReplaceMemberPermissionsBody {
  overrides: Array<{
    permission: string;
    effect: 'allow' | 'deny';
  }>;
}

interface CreateInvitationBody {
  email: string;
  role: WorkspaceRole;
  assignedOutletIds?: string[];
  expiresInHours?: number;
}

interface AuditLogsQuery {
  limit?: string;
  action?: string;
}

export function registerIamRoutes(fastify: FastifyInstance): void {
  fastify.register(
    async function iamRoutesPlugin(instance) {
      // Permission catalog and role default matrix
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId/iam/permissions',
        {
          preHandler: [instance.authenticate, instance.requirePermission('org:read')],
        },
        async (_request, reply) => {
          return reply.code(200).send({
            catalog: IAM_PERMISSION_CATALOG,
            roleDefaults: ROLE_BASE_PERMISSIONS,
          });
        }
      );

      // Caller's effective permissions, overrides, and outlet scope within this organisation
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId/iam/me',
        {
          preHandler: [instance.authenticate, instance.requirePermission('org:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          return reply.code(200).send({
            organisationId: tenant.organisationId,
            memberId: tenant.membership.id,
            role: tenant.role,
            assignedOutletIds: tenant.membership.assignedOutletIds,
            effectivePermissions: Array.from(tenant.permissions).sort(),
            overrides: tenant.permissionOverrides,
          });
        }
      );

      // Inspect a specific member's base role permissions, overrides, and effective permissions
      instance.get<{ Params: { organisationId: string; memberId: string } }>(
        '/:organisationId/members/:memberId/permissions',
        {
          preHandler: [instance.authenticate, instance.requirePermission('members:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const memberId = Number(request.params.memberId);
          if (!Number.isInteger(memberId) || memberId <= 0) {
            return reply.code(400).send({ error: 'Invalid memberId parameter.' });
          }

          const member = await instance.coreStore.findMembershipById(
            tenant.organisationId,
            memberId
          );
          if (!member) {
            return reply.code(404).send({ error: 'Organisation member not found.' });
          }

          const overrides = await instance.coreStore.listMemberPermissionOverrides(
            tenant.organisationId,
            member.id
          );
          const effective = resolveEffectivePermissions(member.role, overrides);

          return reply.code(200).send({
            memberId: member.id,
            role: member.role,
            basePermissions: [...ROLE_BASE_PERMISSIONS[member.role]],
            overrides,
            effectivePermissions: Array.from(effective).sort(),
          });
        }
      );

      // Replace granular allow/deny permission overrides for a member (anti-escalation protected)
      instance.put<{
        Params: { organisationId: string; memberId: string };
        Body: ReplaceMemberPermissionsBody;
      }>(
        '/:organisationId/members/:memberId/permissions',
        {
          preHandler: [
            instance.authenticate,
            instance.requirePermission('members:permissions.manage'),
          ],
          schema: {
            body: {
              type: 'object',
              required: ['overrides'],
              additionalProperties: false,
              properties: {
                overrides: {
                  type: 'array',
                  maxItems: 50,
                  items: {
                    type: 'object',
                    required: ['permission', 'effect'],
                    additionalProperties: false,
                    properties: {
                      permission: { type: 'string', minLength: 3, maxLength: 80 },
                      effect: { type: 'string', enum: ['allow', 'deny'] },
                    },
                  },
                },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const memberId = Number(request.params.memberId);
          if (!Number.isInteger(memberId) || memberId <= 0) {
            return reply.code(400).send({ error: 'Invalid memberId parameter.' });
          }

          const targetMember = await instance.coreStore.findMembershipById(
            tenant.organisationId,
            memberId
          );
          if (!targetMember) {
            return reply.code(404).send({ error: 'Organisation member not found.' });
          }

          const allMembers = await instance.coreStore.listMembers(tenant.organisationId);
          const activeOwnerCount = allMembers.filter(
            (m) => m.role === 'owner' && m.status === 'active'
          ).length;

          const validation = validatePermissionOverrideMutation({
            actorRole: tenant.role,
            actorUserId: request.authUser!.id,
            actorEffectivePermissions: tenant.permissions,
            targetMember,
            activeOwnerCount,
            overrides: request.body.overrides,
          });

          if (!validation.valid || !validation.normalized) {
            const status = validation.reason?.startsWith('Forbidden:') ? 403 : 400;
            return reply.code(status).send({ error: validation.reason });
          }

          const saved = await instance.coreStore.replaceMemberPermissionOverrides({
            organisationId: tenant.organisationId,
            memberId: targetMember.id,
            overrides: validation.normalized,
            grantedByUserId: request.authUser!.id,
          });
          const effective = resolveEffectivePermissions(targetMember.role, saved);

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'iam.member.permissions_updated',
            resourceType: 'organisation_member',
            resourceId: String(targetMember.id),
            metadata: {
              overrideCount: saved.length,
              overrides: saved.map((o) => ({ permission: o.permission, effect: o.effect })),
            },
          });

          return reply.code(200).send({
            memberId: targetMember.id,
            role: targetMember.role,
            overrides: saved,
            effectivePermissions: Array.from(effective).sort(),
          });
        }
      );

      // List tenant invitations (tokenHash redacted)
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId/invitations',
        {
          preHandler: [instance.authenticate, instance.requirePermission('members:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const invitations = await instance.coreStore.listInvitations(tenant.organisationId);
          return reply.code(200).send({
            invitations: invitations.map(toPublicInvitation),
          });
        }
      );

      // Issue a time-limited, SHA-256 hashed organisation invitation
      instance.post<{
        Params: { organisationId: string };
        Body: CreateInvitationBody;
      }>(
        '/:organisationId/invitations',
        {
          preHandler: [instance.authenticate, instance.requirePermission('members:invite')],
          schema: {
            body: {
              type: 'object',
              required: ['email', 'role'],
              additionalProperties: false,
              properties: {
                email: { type: 'string', format: 'email', maxLength: 254 },
                role: { type: 'string', enum: ['owner', 'manager', 'operator', 'viewer'] },
                assignedOutletIds: {
                  type: 'array',
                  items: { type: 'string', minLength: 1, maxLength: 64 },
                  maxItems: 50,
                },
                expiresInHours: { type: 'integer', minimum: 1, maximum: 168 },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          if (request.body.role === 'owner' && tenant.role !== 'owner') {
            return reply.code(403).send({
              error: 'Forbidden: Only an organisation owner can invite an owner.',
            });
          }

          const normalizedEmail = request.body.email.trim().toLowerCase();
          const existingMembers = await instance.coreStore.listMembers(tenant.organisationId);
          if (existingMembers.some((m) => m.email.toLowerCase() === normalizedEmail)) {
            return reply.code(409).send({
              error: 'User with this email is already a member of this organisation.',
            });
          }

          const rawToken = generateSecretToken(32);
          const tokenHash = sha256Hex(rawToken);
          const expiresInHours = request.body.expiresInHours ?? 72;
          const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString();

          const invitation = await instance.coreStore.createInvitation({
            id: generateOpaqueId('inv'),
            organisationId: tenant.organisationId,
            email: normalizedEmail,
            role: request.body.role,
            assignedOutletIds: request.body.assignedOutletIds || [],
            tokenHash,
            invitedByUserId: request.authUser!.id,
            expiresAt,
          });

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'iam.invitation.created',
            resourceType: 'organisation_invitation',
            resourceId: invitation.id,
            metadata: {
              email: invitation.email,
              role: invitation.role,
              expiresAt: invitation.expiresAt,
            },
          });

          return reply.code(201).send({
            invitation: toPublicInvitation(invitation),
            inviteToken: rawToken,
          });
        }
      );

      // Revoke an active organisation invitation
      instance.delete<{ Params: { organisationId: string; invitationId: string } }>(
        '/:organisationId/invitations/:invitationId',
        {
          preHandler: [instance.authenticate, instance.requirePermission('members:invite')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const invitationId = request.params.invitationId?.trim();
          if (!invitationId || invitationId.length > 64) {
            return reply.code(400).send({ error: 'Invalid invitationId parameter.' });
          }

          const revoked = await instance.coreStore.revokeInvitation(
            tenant.organisationId,
            invitationId,
            new Date().toISOString()
          );
          if (!revoked) {
            return reply.code(404).send({ error: 'Invitation not found.' });
          }

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'iam.invitation.revoked',
            resourceType: 'organisation_invitation',
            resourceId: revoked.id,
            metadata: { email: revoked.email },
          });

          return reply.code(200).send({
            invitation: toPublicInvitation(revoked),
          });
        }
      );

      // Tenant-scoped IAM audit trail (requires audit:read)
      instance.get<{
        Params: { organisationId: string };
        Querystring: AuditLogsQuery;
      }>(
        '/:organisationId/iam/audit-logs',
        {
          preHandler: [instance.authenticate, instance.requirePermission('audit:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const rawLimit = request.query?.limit ? Number(request.query.limit) : 50;
          const limit =
            Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 50;
          const action =
            typeof request.query?.action === 'string' && request.query.action.trim()
              ? request.query.action.trim().slice(0, 120)
              : undefined;

          const logs = await instance.coreStore.listAuditLogs(tenant.organisationId, {
            limit,
            action,
          });
          return reply.code(200).send({ auditLogs: logs });
        }
      );
    },
    { prefix: '/api/v1/organisations' }
  );
}
