import { User } from '@/modules/users/user.entity';

export interface UserProfileResponse {
  id: number;
  email: string;
  photo: string | null;
  fields: Record<string, unknown>;
}

export type ProfileAudience = 'self' | 'reader';

type VisibleField =
  | 'role'
  | 'status'
  | 'emailVerifiedAt'
  | 'lastLoginAt'
  | 'createdAt';

/**
 * Default-deny: only fields listed here ever leave the API, per audience.
 * `reader` is anyone viewing another user's profile with `users.read`.
 */
const VISIBLE_FIELDS: Record<ProfileAudience, readonly VisibleField[]> = {
  self: ['role', 'emailVerifiedAt', 'lastLoginAt', 'createdAt'],
  reader: ['role', 'status', 'emailVerifiedAt', 'lastLoginAt', 'createdAt'],
};

const FIELD_SOURCES: Record<VisibleField, (user: User) => unknown> = {
  role: (user) => user.role,
  status: (user) => user.status,
  emailVerifiedAt: (user) => user.emailVerifiedAt,
  lastLoginAt: (user) => user.lastLoginAt,
  createdAt: (user) => user.created_at,
};

export const toUserProfileResponse = (
  user: User,
  audience: ProfileAudience,
): UserProfileResponse => ({
  id: user.id,
  email: user.email,
  photo: user.photoUrl,
  fields: Object.fromEntries(
    VISIBLE_FIELDS[audience].map((field) => [
      field,
      FIELD_SOURCES[field](user),
    ]),
  ),
});
