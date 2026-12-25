export type User = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  created_at: Date;
};

export type PublicUser = Pick<User, 'id' | 'email' | 'display_name' | 'created_at'>;

export function toPublicUser(user: PublicUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    created_at: user.created_at,
  };
}
