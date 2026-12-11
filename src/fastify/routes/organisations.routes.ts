import type { FastifyInstance } from 'fastify';
import {
  canAccessRestaurantOutlet,
  isSafeHttpUrl,
} from '../security/permissions.ts';
import {
  slugifyIdentifier,
  type MembershipStatus,
  type WorkspaceRole,
} from '../types.ts';

interface CreateOrganisationBody {
  name: string;
  plan?: string;
}

interface UpdateOrganisationBody {
  name?: string;
  plan?: string;
}

interface AddMemberBody {
  email: string;
  role: WorkspaceRole;
  assignedOutletIds?: string[];
}

interface UpdateMemberBody {
  role?: WorkspaceRole;
  status?: MembershipStatus;
  assignedOutletIds?: string[];
}

interface CreateRestaurantBody {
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

interface UpdateRestaurantBody extends Partial<CreateRestaurantBody> {
  isActive?: boolean;
}

export function registerOrganisationRoutes(fastify: FastifyInstance): void {
  fastify.register(
    async function organisationRoutesPlugin(instance) {
      // List organisations strictly scoped to authenticated caller
      instance.get(
        '/',
        {
          preHandler: [instance.authenticate],
        },
        async (request, reply) => {
          const entries = await instance.coreStore.listOrganisationsForUser(
            request.authUser!.id
          );
          return reply.code(200).send({
            organisations: entries.map((entry) => ({
              ...entry.organisation,
              role: entry.membership.role,
              membershipStatus: entry.membership.status,
              assignedOutletIds: entry.membership.assignedOutletIds,
            })),
          });
        }
      );

      // Create a new organisation with authenticated user as verified owner
      instance.post<{ Body: CreateOrganisationBody }>(
        '/',
        {
          preHandler: [instance.authenticate],
          schema: {
            body: {
              type: 'object',
              required: ['name'],
              additionalProperties: false,
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 160 },
                plan: {
                  type: 'string',
                  enum: ['starter', 'growth_pro', 'enterprise'],
                },
              },
            },
          },
        },
        async (request, reply) => {
          const authUser = request.authUser!;
          const result = await instance.coreStore.createOrganisationWithOwner({
            organisation: {
              slug: slugifyIdentifier(request.body.name, 'org'),
              name: request.body.name,
              ownerUserId: authUser.id,
              ownerUid: authUser.uid,
              ownerEmail: authUser.email,
              plan: request.body.plan || 'growth_pro',
            },
            ownerDisplayName: authUser.name,
          });

          await instance.coreStore.recordAuditLog({
            organisationId: result.organisation.id,
            actorUserId: authUser.id,
            actorUid: authUser.uid,
            action: 'iam.organisation.created',
            resourceType: 'organisation',
            resourceId: String(result.organisation.id),
            metadata: { plan: result.organisation.plan },
          });

          return reply.code(201).send(result);
        }
      );

      // Get single organisation (strict tenant isolation + org:read)
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId',
        {
          preHandler: [instance.authenticate, instance.requirePermission('org:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const allRestaurants = await instance.coreStore.listRestaurants(tenant.organisationId);
          const accessibleRestaurants = allRestaurants.filter((r) =>
            canAccessRestaurantOutlet(tenant.membership, r.id)
          );
          return reply.code(200).send({
            organisation: tenant.organisation,
            role: tenant.role,
            membership: tenant.membership,
            permissions: Array.from(tenant.permissions).sort(),
            restaurantCount: accessibleRestaurants.length,
          });
        }
      );

      // Update organisation profile (requires org:update; plan change requires org:billing.manage)
      instance.patch<{ Params: { organisationId: string }; Body: UpdateOrganisationBody }>(
        '/:organisationId',
        {
          preHandler: [instance.authenticate, instance.requirePermission('org:update')],
          schema: {
            body: {
              type: 'object',
              minProperties: 1,
              additionalProperties: false,
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 160 },
                plan: {
                  type: 'string',
                  enum: ['starter', 'growth_pro', 'enterprise'],
                },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          if (
            request.body.plan !== undefined &&
            !tenant.permissions.has('org:billing.manage')
          ) {
            return reply.code(403).send({
              error: 'Forbidden: Missing org:billing.manage permission to change the billing plan.',
            });
          }

          const updated = await instance.coreStore.updateOrganisation(
            tenant.organisationId,
            request.body
          );
          if (!updated) {
            return reply.code(404).send({ error: 'Organisation not found.' });
          }

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'iam.organisation.updated',
            resourceType: 'organisation',
            resourceId: String(tenant.organisationId),
            metadata: { changedFields: Object.keys(request.body) },
          });

          return reply.code(200).send({ organisation: updated });
        }
      );

      // List organisation members (strictly isolated to organisationId + members:read)
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId/members',
        {
          preHandler: [instance.authenticate, instance.requirePermission('members:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const members = await instance.coreStore.listMembers(tenant.organisationId);
          return reply.code(200).send({ members });
        }
      );

      // Add an existing registered user to this organisation (members:invite; only owner can grant owner)
      instance.post<{ Params: { organisationId: string }; Body: AddMemberBody }>(
        '/:organisationId/members',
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
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          if (request.body.role === 'owner' && tenant.role !== 'owner') {
            return reply.code(403).send({
              error: 'Forbidden: Only an organisation owner can grant the owner role.',
            });
          }

          const targetUser = await instance.coreStore.findUserByEmail(request.body.email);
          if (!targetUser || !targetUser.isActive) {
            return reply.code(404).send({
              error: 'Target user account not found.',
            });
          }

          try {
            const member = await instance.coreStore.addMember({
              organisationId: tenant.organisationId,
              userId: targetUser.id,
              userUid: targetUser.uid,
              email: targetUser.email,
              displayName: targetUser.name,
              role: request.body.role,
              status: 'active',
              assignedOutletIds: request.body.assignedOutletIds || [],
              invitedByUserId: request.authUser!.id,
            });

            await instance.coreStore.recordAuditLog({
              organisationId: tenant.organisationId,
              actorUserId: request.authUser!.id,
              actorUid: request.authUser!.uid,
              action: 'iam.member.added',
              resourceType: 'organisation_member',
              resourceId: String(member.id),
              metadata: {
                targetUserId: targetUser.id,
                role: member.role,
                assignedOutletIds: member.assignedOutletIds,
              },
            });

            return reply.code(201).send({ member });
          } catch (error: any) {
            if (error?.code === 'MEMBER_EXISTS') {
              return reply.code(409).send({
                error: 'User is already a member of this organisation.',
              });
            }
            throw error;
          }
        }
      );

      // Update a member's role, outlet scope, or status with granular RBAC + last-owner protection
      instance.patch<{
        Params: { organisationId: string; memberId: string };
        Body: UpdateMemberBody;
      }>(
        '/:organisationId/members/:memberId',
        {
          preHandler: [
            instance.authenticate,
            instance.requirePermission(['members:update_role', 'members:suspend'], {
              mode: 'any',
            }),
          ],
          schema: {
            body: {
              type: 'object',
              minProperties: 1,
              additionalProperties: false,
              properties: {
                role: { type: 'string', enum: ['owner', 'manager', 'operator', 'viewer'] },
                status: { type: 'string', enum: ['active', 'invited', 'suspended'] },
                assignedOutletIds: {
                  type: 'array',
                  items: { type: 'string', minLength: 1, maxLength: 64 },
                  maxItems: 50,
                },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;

          if (
            (request.body.role !== undefined || request.body.assignedOutletIds !== undefined) &&
            !tenant.permissions.has('members:update_role')
          ) {
            return reply.code(403).send({
              error: 'Forbidden: Missing members:update_role permission.',
            });
          }

          if (request.body.status !== undefined && !tenant.permissions.has('members:suspend')) {
            return reply.code(403).send({
              error: 'Forbidden: Missing members:suspend permission.',
            });
          }

          const memberId = Number(request.params.memberId);
          if (!Number.isInteger(memberId) || memberId <= 0) {
            return reply.code(400).send({ error: 'Invalid memberId parameter.' });
          }

          const existing = await instance.coreStore.findMembershipById(
            tenant.organisationId,
            memberId
          );
          if (!existing) {
            return reply.code(404).send({ error: 'Organisation member not found.' });
          }

          if (
            (existing.role === 'owner' || request.body.role === 'owner') &&
            tenant.role !== 'owner'
          ) {
            return reply.code(403).send({
              error: 'Forbidden: Only an organisation owner can assign or modify owner memberships.',
            });
          }

          const nextRole = request.body.role ?? existing.role;
          const nextStatus = request.body.status ?? existing.status;

          if (existing.role === 'owner' && (nextRole !== 'owner' || nextStatus !== 'active')) {
            const members = await instance.coreStore.listMembers(tenant.organisationId);
            const activeOwners = members.filter(
              (m) => m.role === 'owner' && m.status === 'active'
            );
            if (activeOwners.length <= 1) {
              return reply.code(400).send({
                error: 'Cannot demote or suspend the last active organisation owner.',
              });
            }
          }

          const updated = await instance.coreStore.updateMember(
            tenant.organisationId,
            memberId,
            request.body
          );

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'iam.member.updated',
            resourceType: 'organisation_member',
            resourceId: String(memberId),
            metadata: {
              previousRole: existing.role,
              nextRole,
              previousStatus: existing.status,
              nextStatus,
            },
          });

          return reply.code(200).send({ member: updated });
        }
      );

      // List restaurants inside the verified organisation tenant (filtered by outlet scope)
      instance.get<{ Params: { organisationId: string } }>(
        '/:organisationId/restaurants',
        {
          preHandler: [instance.authenticate, instance.requirePermission('restaurants:read')],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const allRestaurants = await instance.coreStore.listRestaurants(tenant.organisationId);
          const restaurants = allRestaurants.filter((r) =>
            canAccessRestaurantOutlet(tenant.membership, r.id)
          );
          return reply.code(200).send({ restaurants });
        }
      );

      // Create restaurant strictly scoped to verified organisation tenant
      instance.post<{ Params: { organisationId: string }; Body: CreateRestaurantBody }>(
        '/:organisationId/restaurants',
        {
          preHandler: [instance.authenticate, instance.requirePermission('restaurants:create')],
          schema: {
            body: {
              type: 'object',
              required: ['name'],
              additionalProperties: false,
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 160 },
                cuisineCategories: {
                  type: 'array',
                  items: { type: 'string', maxLength: 80 },
                  maxItems: 20,
                },
                services: {
                  type: 'array',
                  items: { type: 'string', maxLength: 80 },
                  maxItems: 20,
                },
                brandDescription: { type: 'string', maxLength: 2000 },
                brandVoice: { type: 'string', maxLength: 240 },
                targetCustomers: { type: 'string', maxLength: 240 },
                serviceArea: { type: 'string', maxLength: 200 },
                languages: {
                  type: 'array',
                  items: { type: 'string', maxLength: 40 },
                  maxItems: 10,
                },
                website: { type: 'string', maxLength: 300 },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          if (request.body.website !== undefined && !isSafeHttpUrl(request.body.website)) {
            return reply.code(400).send({
              error: 'Invalid website URL: only http:// and https:// links are allowed.',
            });
          }

          const restaurant = await instance.coreStore.createRestaurant({
            organisationId: tenant.organisationId,
            ownerUid: tenant.organisation.ownerUid,
            slug: slugifyIdentifier(request.body.name, 'rest'),
            name: request.body.name,
            cuisineCategories: request.body.cuisineCategories,
            services: request.body.services,
            brandDescription: request.body.brandDescription,
            brandVoice: request.body.brandVoice,
            targetCustomers: request.body.targetCustomers,
            serviceArea: request.body.serviceArea,
            languages: request.body.languages,
            website: request.body.website,
          });

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            restaurantId: restaurant.id,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'restaurant.created',
            resourceType: 'restaurant',
            resourceId: String(restaurant.id),
            metadata: { slug: restaurant.slug },
          });

          return reply.code(201).send({ restaurant });
        }
      );

      // Get single restaurant strictly within verified organisation tenant + outlet scope
      instance.get<{ Params: { organisationId: string; restaurantId: string } }>(
        '/:organisationId/restaurants/:restaurantId',
        {
          preHandler: [
            instance.authenticate,
            instance.requirePermission('restaurants:read'),
            instance.requireOutletScope('restaurantId'),
          ],
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          const restaurantId = Number(request.params.restaurantId);
          const restaurant = await instance.coreStore.findRestaurantById(
            tenant.organisationId,
            restaurantId
          );
          if (!restaurant) {
            return reply.code(404).send({ error: 'Restaurant not found in this organisation.' });
          }

          return reply.code(200).send({ restaurant });
        }
      );

      // Update restaurant strictly within verified organisation tenant + outlet scope
      instance.patch<{
        Params: { organisationId: string; restaurantId: string };
        Body: UpdateRestaurantBody;
      }>(
        '/:organisationId/restaurants/:restaurantId',
        {
          preHandler: [
            instance.authenticate,
            instance.requirePermission('restaurants:update'),
            instance.requireOutletScope('restaurantId'),
          ],
          schema: {
            body: {
              type: 'object',
              minProperties: 1,
              additionalProperties: false,
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 160 },
                cuisineCategories: {
                  type: 'array',
                  items: { type: 'string', maxLength: 80 },
                  maxItems: 20,
                },
                services: {
                  type: 'array',
                  items: { type: 'string', maxLength: 80 },
                  maxItems: 20,
                },
                brandDescription: { type: 'string', maxLength: 2000 },
                brandVoice: { type: 'string', maxLength: 240 },
                targetCustomers: { type: 'string', maxLength: 240 },
                serviceArea: { type: 'string', maxLength: 200 },
                languages: {
                  type: 'array',
                  items: { type: 'string', maxLength: 40 },
                  maxItems: 10,
                },
                website: { type: 'string', maxLength: 300 },
                isActive: { type: 'boolean' },
              },
            },
          },
        },
        async (request, reply) => {
          const tenant = request.tenantContext!;
          if (request.body.website !== undefined && !isSafeHttpUrl(request.body.website)) {
            return reply.code(400).send({
              error: 'Invalid website URL: only http:// and https:// links are allowed.',
            });
          }

          const restaurantId = Number(request.params.restaurantId);
          const updated = await instance.coreStore.updateRestaurant(
            tenant.organisationId,
            restaurantId,
            request.body
          );
          if (!updated) {
            return reply.code(404).send({ error: 'Restaurant not found in this organisation.' });
          }

          await instance.coreStore.recordAuditLog({
            organisationId: tenant.organisationId,
            restaurantId: updated.id,
            actorUserId: request.authUser!.id,
            actorUid: request.authUser!.uid,
            action: 'restaurant.updated',
            resourceType: 'restaurant',
            resourceId: String(updated.id),
            metadata: { changedFields: Object.keys(request.body) },
          });

          return reply.code(200).send({ restaurant: updated });
        }
      );
    },
    { prefix: '/api/v1/organisations' }
  );
}
