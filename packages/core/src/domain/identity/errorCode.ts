export const IdentityErrorCode = {
  InvalidUserId: "IDENTITY_INVALID_USER_ID",
  InvalidCredentialId: "IDENTITY_INVALID_CREDENTIAL_ID",
  InvalidEmail: "IDENTITY_INVALID_EMAIL",
  PasswordTooWeak: "IDENTITY_PASSWORD_TOO_WEAK",
  InvalidPasswordHash: "IDENTITY_INVALID_PASSWORD_HASH",
  UnsupportedSsoProvider: "IDENTITY_UNSUPPORTED_SSO_PROVIDER",
  /** No issuer today; the SSO subject validation that raised it returns with `linkSsoCredential`. */
  InvalidSsoProviderSubject: "IDENTITY_INVALID_SSO_PROVIDER_SUBJECT",
  InvalidAiClientConnectionId: "IDENTITY_INVALID_AI_CLIENT_CONNECTION_ID",
  InvalidClientName: "IDENTITY_INVALID_CLIENT_NAME",
  InvalidTrashRetentionDays: "IDENTITY_INVALID_TRASH_RETENTION_DAYS",
  /** A factory was handed a credential set holding no login method. */
  LoginMethodRequired: "IDENTITY_LOGIN_METHOD_REQUIRED",
  /**
   * Removing a credential would leave no login method behind. No issuer
   * today; it returns with `removeCredential` (#12).
   */
  LastCredentialRemoval: "IDENTITY_LAST_CREDENTIAL_REMOVAL",
} as const;

export type IdentityErrorCode =
  (typeof IdentityErrorCode)[keyof typeof IdentityErrorCode];
