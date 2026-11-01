import { User } from '@/modules/users/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

export interface UserResponse {
  id: number;
  email: string;
  role: UserRole;
  status: UserStatus;
  photoUrl: string | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

/**
 * Explicit allow-list of fields that may leave the API.
 * Never spread the entity: it carries the password hash.
 */
export const toUserResponse = (user: User): UserResponse => ({
  id: user.id,
  email: user.email,
  role: user.role,
  status: user.status,
  photoUrl: user.photoUrl,
  emailVerifiedAt: user.emailVerifiedAt,
  createdAt: user.created_at,
});
