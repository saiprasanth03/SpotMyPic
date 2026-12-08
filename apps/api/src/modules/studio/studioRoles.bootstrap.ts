import type { Types } from 'mongoose';
import {
  PREDEFINED_STUDIO_ROLE_SLUGS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@spotmypic/permissions';
import { RoleModel, type RoleDocument } from '../../models/role.model.js';

/**
 * Ensures all 8 predefined studio roles exist for the given studio.
 * Idempotent: safe to invoke during studio onboarding or on existing Phase 1 studios.
 */
export async function ensurePredefinedStudioRoles(
  studioId: Types.ObjectId | string
): Promise<RoleDocument[]> {
  const ops = PREDEFINED_STUDIO_ROLE_SLUGS.map((slug) => {
    const def = SYSTEM_ROLE_DEFINITIONS[slug];
    return RoleModel.findOneAndUpdate(
      { studioId, slug: def.slug },
      {
        $setOnInsert: {
          studioId,
          name: def.name,
          normalizedName: def.name.toLowerCase(),
          slug: def.slug,
          description: def.description,
          isSystem: true,
          isProtected: true,
          requiresEventAssignment: def.requiresEventAssignment,
          permissions: [...def.permissions],
        },
      },
      { upsert: true, new: true }
    );
  });

  return Promise.all(ops);
}
