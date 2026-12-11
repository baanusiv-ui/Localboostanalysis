import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  canAccessRestaurantOutlet,
  hasAllPermissions,
  hasAnyPermission,
  resolveEffectivePermissions,
  type IamPermission,
} from '../security/permissions.ts';
import type {
  AccessTokenPayload,
  AuthenticatedUserContext,
  LocalBoostCoreStore,
  TenantContext,
  WorkspaceRole,
} from '../types.ts';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthenticatedUserContext;
    tenantContext?: TenantContext;
  }

  interface FastifyInstance {
    coreStore: LocalBoostCoreStore;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireOrganisationTenant: (
      allowedRoles?: WorkspaceRole[]
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requirePermission: (
      required: IamPermission | readonly IamPermission[],
      options?: { mode?: 'all' | 'any' }
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireOutletScope: (
      paramName?: string
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export function registerAuthAndTenantDecorators(
  fastify: FastifyInstance,
  store: LocalBoostCoreStore
): void {
  fastify.decorate('coreStore', store);
  fastify.decorateRequest('authUser', undefined);
  fastify.decorateRequest('tenantContext', undefined);

  async function resolveTenantContext(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<TenantContext | null> {
    if (request.tenantContext) {
      return request.tenantContext;
    }

    if (!request.authUser) {
      await reply.code(401).send({ error: 'Unauthorized: Authentication required.' });
      return null;
    }

    const params = (request.params || {}) as Record<string, string | undefined>;
    const rawOrgId = params.organisationId;
    const organisationId = Number(rawOrgId);

    if (!Number.isInteger(organisationId) || organisationId <= 0) {
      await reply.code(400).send({
        error: 'Invalid organisationId parameter.',
      });
      return null;
    }

    // If client explicitly sends X-Organisation-Id header, enforce strict agreement with route parameter
    const headerOrg = request.headers['x-organisation-id'];
    if (headerOrg !== undefined) {
      const parsedHeaderOrg = Number(Array.isArray(headerOrg) ? headerOrg[0] : headerOrg);
      if (!Number.isInteger(parsedHeaderOrg) || parsedHeaderOrg !== organisationId) {
        await reply.code(403).send({
          error: 'Forbidden: Tenant header does not match target organisation.',
        });
        return null;
      }
    }

    const membership = await store.findMembership(organisationId, request.authUser.id);
    if (!membership || membership.status !== 'active') {
      await reply.code(403).send({
        error: 'Forbidden: Active membership in this organisation is required.',
      });
      return null;
    }

    const organisation = await store.findOrganisationById(organisationId);
    if (!organisation || organisation.status !== 'active') {
      await reply.code(403).send({
        error: 'Forbidden: Organisation is unavailable.',
      });
      return null;
    }

    const permissionOverrides = await store.listMemberPermissionOverrides(
      organisationId,
      membership.id
    );
    const permissions = resolveEffectivePermissions(membership.role, permissionOverrides);

    const tenantContext: TenantContext = {
      organisationId,
      organisation,
      membership,
      role: membership.role,
      permissions,
      permissionOverrides,
    };

    request.tenantContext = tenantContext;
    return tenantContext;
  }

  fastify.decorate(
    'authenticate',
    async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const authHeader = request.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return reply.code(401).send({
          error: 'Unauthorized: Missing Bearer access token.',
        });
      }

      try {
        const decoded = await request.jwtVerify<AccessTokenPayload>();
        if (
          !decoded ||
          decoded.type !== 'access' ||
          typeof decoded.userId !== 'number' ||
          typeof decoded.sid !== 'string'
        ) {
          return reply.code(401).send({
            error: 'Unauthorized: Invalid access token.',
          });
        }

        const [user, session] = await Promise.all([
          store.findUserById(decoded.userId),
          store.findSessionById(decoded.sid, decoded.userId),
        ]);

        if (!user || !user.isActive || user.uid !== decoded.sub) {
          return reply.code(401).send({
            error: 'Unauthorized: Account is inactive or not found.',
          });
        }

        if (
          !session ||
          session.userId !== user.id ||
          session.revokedAt !== null ||
          new Date(session.expiresAt).getTime() <= Date.now()
        ) {
          return reply.code(401).send({
            error: 'Unauthorized: Session has expired or been revoked.',
          });
        }

        request.authUser = {
          id: user.id,
          uid: user.uid,
          email: user.email,
          name: user.name,
          sessionId: session.id,
        };
      } catch {
        return reply.code(401).send({
          error: 'Unauthorized: Invalid or expired access token.',
        });
      }
    }
  );

  fastify.decorate(
    'requireOrganisationTenant',
    function requireOrganisationTenant(allowedRoles?: WorkspaceRole[]) {
      return async function verifyTenantGuard(
        request: FastifyRequest,
        reply: FastifyReply
      ): Promise<void> {
        const tenant = await resolveTenantContext(request, reply);
        if (!tenant) return;

        if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(tenant.role)) {
          return reply.code(403).send({
            error: `Forbidden: Requires one of roles [${allowedRoles.join(', ')}].`,
          });
        }
      };
    }
  );

  fastify.decorate(
    'requirePermission',
    function requirePermission(
      required: IamPermission | readonly IamPermission[],
      options?: { mode?: 'all' | 'any' }
    ) {
      const requiredList = Array.isArray(required) ? required : [required];
      const mode = options?.mode ?? 'all';

      return async function verifyPermissionGuard(
        request: FastifyRequest,
        reply: FastifyReply
      ): Promise<void> {
        const tenant = await resolveTenantContext(request, reply);
        if (!tenant) return;

        const allowed =
          mode === 'any'
            ? hasAnyPermission(tenant.permissions, requiredList)
            : hasAllPermissions(tenant.permissions, requiredList);

        if (!allowed) {
          return reply.code(403).send({
            error: `Forbidden: Missing required permission (${requiredList.join(mode === 'any' ? ' or ' : ', ')}).`,
          });
        }
      };
    }
  );

  fastify.decorate('requireOutletScope', function requireOutletScope(paramName = 'restaurantId') {
    return async function verifyOutletScopeGuard(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<void> {
      const tenant = await resolveTenantContext(request, reply);
      if (!tenant) return;

      const params = (request.params || {}) as Record<string, string | undefined>;
      const restaurantId = Number(params[paramName]);
      if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
        return reply.code(400).send({ error: `Invalid ${paramName} parameter.` });
      }

      if (!canAccessRestaurantOutlet(tenant.membership, restaurantId)) {
        return reply.code(403).send({
          error: 'Forbidden: Your membership is not scoped to this restaurant outlet.',
        });
      }
    };
  });
}
