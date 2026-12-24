import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Tables owned by better-auth (apps/server/src/auth/auth.ts). Property names are the field names
// better-auth expects; column names follow our snake_case convention. Times are Unix milliseconds,
// as better-auth reads and writes Date objects.

const millis = (name: string) => integer(name, { mode: "timestamp_ms" });
const createdAt = () =>
  millis("created_at")
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`);
const updatedAt = () =>
  millis("updated_at")
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date());

/** Light, dark, or as the device says. */
export const THEME = ["system", "light", "dark"] as const;
/** How Stops look: in ink like everything else, or in four colours in turn. */
export const STOPS_LOOK = ["monochrome", "coloured"] as const;

/** A person who can sign in. `id` is the `userId` used in trip_member and the change history. */
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  /** How the app looks to this person, on every Trip; nobody else sees it. */
  theme: text("theme", { enum: THEME }).notNull().default("system"),
  stopsLook: text("stops_look", { enum: STOPS_LOOK }).notNull().default("monochrome"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: millis("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user").on(t.userId)],
);

/** How a user signs in (better-auth keeps one row per provider, e.g. "credential" or a social login). */
export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: millis("access_token_expires_at"),
    refreshTokenExpiresAt: millis("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user").on(t.userId)],
);

/** Short-lived tokens: magic links, passkey challenges. */
export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: millis("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier").on(t.identifier)],
);

export const passkey = sqliteTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter", { mode: "number" }).notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
    transports: text("transports"),
    createdAt: millis("created_at"),
    aaguid: text("aaguid"),
    /** Ours, not better-auth's: the last sign-in with it (auth.ts). */
    lastUsedAt: millis("last_used_at"),
  },
  (t) => [index("passkey_user").on(t.userId), index("passkey_credential").on(t.credentialID)],
);

// OAuth 2.1 provider for MCP clients (@better-auth/oauth-provider through @better-auth/mcp) and the
// JWT plugin's signing keys. Arrays and JSON are stored as JSON text, as better-auth does on SQLite.

const jsonText = (name: string) => text(name);
const flag = (name: string) => integer(name, { mode: "boolean" });

/** An MCP client such as Claude, registered dynamically (RFC 7591). `name` is the agent's name in the history. */
export const oauthClient = sqliteTable(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: flag("disabled").default(false),
    skipConsent: flag("skip_consent"),
    enableEndSession: flag("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: jsonText("scopes"),
    clientCredentialsScopes: jsonText("client_credentials_scopes"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: millis("created_at"),
    updatedAt: millis("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: jsonText("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: jsonText("redirect_uris").notNull(),
    postLogoutRedirectUris: jsonText("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: flag("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: jsonText("grant_types"),
    responseTypes: jsonText("response_types"),
    requirePKCE: flag("require_pkce"),
    dpopBoundAccessTokens: flag("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonText("metadata"),
  },
  (t) => [index("oauth_client_user").on(t.userId)],
);

/** A protected resource tokens are issued for: the MCP endpoint. */
export const oauthResource = sqliteTable("oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: jsonText("allowed_scopes"),
  customClaims: jsonText("custom_claims"),
  dpopBoundAccessTokensRequired: flag("dpop_bound_access_tokens_required").default(false),
  disabled: flag("disabled").default(false),
  createdAt: millis("created_at"),
  updatedAt: millis("updated_at"),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonText("metadata"),
});

export const oauthClientResource = sqliteTable(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonText("metadata"),
    createdAt: millis("created_at"),
  },
  (t) => [
    index("oauth_client_resource_client").on(t.clientId),
    index("oauth_client_resource_resource").on(t.resourceId),
  ],
);

export const oauthRefreshToken = sqliteTable(
  "oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: jsonText("resources"),
    requestedUserInfoClaims: jsonText("requested_user_info_claims"),
    expiresAt: millis("expires_at"),
    createdAt: millis("created_at"),
    revoked: millis("revoked"),
    rotatedAt: millis("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: millis("rotation_replay_expires_at"),
    authTime: millis("auth_time"),
    confirmation: jsonText("confirmation"),
    scopes: jsonText("scopes").notNull(),
  },
  (t) => [
    index("oauth_refresh_token_client").on(t.clientId),
    index("oauth_refresh_token_session").on(t.sessionId),
    index("oauth_refresh_token_user").on(t.userId),
    index("oauth_refresh_token_code").on(t.authorizationCodeId),
  ],
);

export const oauthAccessToken = sqliteTable(
  "oauth_access_token",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: jsonText("resources"),
    requestedUserInfoClaims: jsonText("requested_user_info_claims"),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
    expiresAt: millis("expires_at"),
    createdAt: millis("created_at"),
    revoked: millis("revoked"),
    confirmation: jsonText("confirmation"),
    scopes: jsonText("scopes").notNull(),
  },
  (t) => [
    index("oauth_access_token_client").on(t.clientId),
    index("oauth_access_token_session").on(t.sessionId),
    index("oauth_access_token_user").on(t.userId),
    index("oauth_access_token_code").on(t.authorizationCodeId),
    index("oauth_access_token_refresh").on(t.refreshId),
  ],
);

/**
 * What a user granted a client. `scopes` holds the grant's permissions: trips:read, plus trips:write
 * and trips:delete when the user allowed them on the consent page.
 */
export const oauthConsent = sqliteTable(
  "oauth_consent",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: jsonText("resources"),
    requestedUserInfoClaims: jsonText("requested_user_info_claims"),
    scopes: jsonText("scopes").notNull(),
    createdAt: millis("created_at"),
    updatedAt: millis("updated_at"),
  },
  (t) => [index("oauth_consent_client").on(t.clientId), index("oauth_consent_user").on(t.userId)],
);

/** Single-use `private_key_jwt` client assertions (jti). */
export const oauthClientAssertion = sqliteTable("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: millis("expires_at").notNull(),
});

/** Keys that sign the JWT access tokens (better-auth JWT plugin). */
export const jwks = sqliteTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: millis("created_at").notNull(),
  expiresAt: millis("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

/**
 * An Agent token: a key a person makes in Settings for an agent that can't sign in through a
 * browser (a headless machine), sent to /mcp as `Authorization: Bearer tlg_…`. Ours, not better-auth's.
 * Only a hash is kept; `start` is the first characters, so the list can tell tokens apart.
 */
export const agentToken = sqliteTable(
  "agent_token",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The agent's name in the history, e.g. "Claude Code". */
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    start: text("start").notNull(),
    canWrite: integer("can_write", { mode: "boolean" }).notNull(),
    canDelete: integer("can_delete", { mode: "boolean" }).notNull(),
    createdAt: createdAt(),
    lastUsedAt: millis("last_used_at"),
    /** Null: until revoked. */
    expiresAt: millis("expires_at"),
  },
  (t) => [index("agent_token_user").on(t.userId)],
);
