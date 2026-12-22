import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '@/modules/users/user.entity';
import { Role } from '@/modules/rbac/role.entity';

/**
 * Extra roles assigned to a user on top of the role implied by
 * `User.role`. Named *Assignment to avoid clashing with the UserRole enum.
 */
@Entity('user_roles')
export class UserRoleAssignment {
  @PrimaryColumn({ name: 'user_id' })
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @PrimaryColumn({ name: 'role_id', type: 'uuid' })
  roleId!: string;

  @ManyToOne(() => Role, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id' })
  role?: Role;
}
