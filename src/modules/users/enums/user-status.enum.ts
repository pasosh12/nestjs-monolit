export enum UserStatus {
  /** Registered, email not confirmed yet: can't log in. */
  PENDING = 'pending',
  ACTIVE = 'active',
  BLOCKED = 'blocked',
  DELETING = 'deleting',
  DELETED = 'deleted',
}
