import { Logger } from '@nestjs/common';

// Was the default value in the published Docker image, so it's known by everybody
const FORBIDDEN_SECRETS = ['authent_jwt_secret'];
const RECOMMENDED_SECRET_LENGTH = 32;

/**
 * Throw if the secret used to sign tokens is missing or publicly known
 */
export function checkJwtSecret(secret: string | undefined, logger: Logger): void {
  if (!secret || !secret.trim() || FORBIDDEN_SECRETS.includes(secret)) {
    throw new Error('AUTHENT_JWT_SECRET must be set to a private random value');
  }
  if (secret.length < RECOMMENDED_SECRET_LENGTH) {
    logger.warn(`AUTHENT_JWT_SECRET should have at least ${RECOMMENDED_SECRET_LENGTH} characters`);
  }
}

/**
 * Parse a list of users : Google emails or Google account ids, separated by commas, semicolons or spaces
 */
export function parseUserIds(name: string, value: string | undefined, logger: Logger): Set<string> {
  const entries = (value ?? '').split(/[\s,;"'[\]]+/).filter((entry) => entry);
  const ids = entries.filter((entry) => /^[^@]+@[^@]+$/.test(entry) || /^\d+$/.test(entry));

  if (ids.length !== entries.length) {
    logger.warn(`${name} : ${entries.length - ids.length} word(s) ignored, only Google emails or account ids are accepted`);
  }
  return new Set(ids.map((id) => id.toLowerCase()));
}
