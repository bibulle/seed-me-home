export class User {
  name: string;
  email?: string;
  email_verified?: boolean;
  family_name: string;
  given_name: string;

  locale: string;

  picture: string;

  provider: string;
  providerId: string;

  isAdmin: boolean;
}
