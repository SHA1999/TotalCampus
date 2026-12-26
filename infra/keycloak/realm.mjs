// The CampusWeave realm, as code. tools/keycloak.mjs applies it through the Keycloak admin API and can
// run again at any time: it creates what is missing and resets what drifted. It never touches users.

// Fixed ids let the API look up role mappings without permission to read clients and their secrets.
export const apiClientUuid = '6f0c1d5e-2f1b-4f57-9d53-7c0a3a6f0a10'
// The browser-facing clients. Each address of the product signs in as its own client.
export const appClients = ['web', 'crm', 'erp', 'lms', 'hrms', 'portal', 'platform', 'mobile']
export const clientId = (app) => 'campus-' + app
export const serviceClient = 'campus-provisioner'
export const cliClient = 'campus-cli'
// Checks a family's password for the family sign-in page. Nobody signs in as this client.
export const familyCheckClient = 'campus-family-check'

// Students and parents sign in on a page of CampusWeave, with a mobile number, email or Student ID and a
// password or one-time code. The API then tells Keycloak who came in. Accounts are linked beforehand, so
// this never creates or matches one.
export const familyAlias = 'family'
export const familyClient = 'campus-family'
export function familyProvider({ web, api, secret }) {
  return {
    alias: familyAlias,
    displayName: 'Parents and students',
    providerId: 'oidc',
    enabled: true,
    trustEmail: false,
    storeToken: false,
    linkOnly: false,
    hideOnLogin: false,
    firstBrokerLoginFlowAlias: 'first broker login',
    config: {
      issuer: web + '/api/auth/family',
      // The browser opens this one. Keycloak calls the others itself.
      authorizationUrl: web + '/api/auth/family/authorize',
      tokenUrl: api + '/auth/family/token',
      jwksUrl: api + '/auth/family/keys',
      useJwksUrl: 'true',
      validateSignature: 'true',
      clientId: familyClient,
      clientSecret: secret,
      clientAuthMethod: 'client_secret_post',
      defaultScope: 'openid',
      pkceEnabled: 'true',
      pkceMethod: 'S256',
      loginHint: 'true',
      disableUserInfo: 'true',
      syncMode: 'IMPORT',
    },
  }
}

// What the API's own service account may do. It cannot read clients or change realm settings.
export const serviceRoles = ['manage-users', 'view-users', 'query-users', 'view-events']

export function realmSettings({ production, idleMinutes, sessionHours, accessSeconds }) {
  return {
    displayName: 'CampusWeave',
    enabled: true,
    sslRequired: production ? 'all' : 'external',
    loginTheme: 'campus',
    // Accounts come only from Team access.
    registrationAllowed: false,
    resetPasswordAllowed: false,
    editUsernameAllowed: false,
    loginWithEmailAllowed: false,
    duplicateEmailsAllowed: true,
    rememberMe: false,
    verifyEmail: false,
    internationalizationEnabled: true,
    supportedLocales: ['en'],
    defaultLocale: 'en',
    // Five wrong attempts lock the account for 15 minutes.
    bruteForceProtected: true,
    permanentLockout: false,
    failureFactor: 5,
    waitIncrementSeconds: 900,
    maxFailureWaitSeconds: 900,
    minimumQuickLoginWaitSeconds: 60,
    quickLoginCheckMilliSeconds: 200,
    maxDeltaTimeSeconds: 43200,
    passwordPolicy:
      'length(12) and maxLength(128) and notUsername(undefined) and passwordHistory(3)',
    otpPolicyType: 'totp',
    otpPolicyAlgorithm: 'HmacSHA1',
    otpPolicyDigits: 6,
    otpPolicyPeriod: 30,
    otpPolicyLookAheadWindow: 1,
    otpPolicyCodeReusable: false,
    // Short access tokens, rotating refresh tokens and the same limits as campus.sessions.
    accessTokenLifespan: accessSeconds,
    accessTokenLifespanForImplicitFlow: 300,
    accessCodeLifespan: 60,
    accessCodeLifespanLogin: 1800,
    accessCodeLifespanUserAction: 300,
    ssoSessionIdleTimeout: idleMinutes * 60,
    ssoSessionMaxLifespan: sessionHours * 3600,
    // Only the phone app may ask for these. The same limits as appSession in packages/domain.
    offlineSessionIdleTimeout: 30 * 86400,
    offlineSessionMaxLifespanEnabled: true,
    offlineSessionMaxLifespan: 180 * 86400,
    revokeRefreshToken: true,
    refreshTokenMaxReuse: 0,
    defaultSignatureAlgorithm: 'RS256',
    eventsEnabled: true,
    eventsExpiration: 90 * 86400,
    eventsListeners: ['jboss-logging'],
    enabledEventTypes: [
      'LOGIN',
      'LOGIN_ERROR',
      'LOGOUT',
      'LOGOUT_ERROR',
      'CODE_TO_TOKEN',
      'CODE_TO_TOKEN_ERROR',
      'REFRESH_TOKEN_ERROR',
      'UPDATE_PASSWORD',
      'UPDATE_PASSWORD_ERROR',
      'UPDATE_TOTP',
      'REMOVE_TOTP',
      'UPDATE_CREDENTIAL',
      'UPDATE_CREDENTIAL_ERROR',
      'REMOVE_CREDENTIAL',
      'USER_DISABLED_BY_TEMPORARY_LOCKOUT',
    ],
    adminEventsEnabled: true,
    adminEventsDetailsEnabled: false,
    browserSecurityHeaders: {
      contentSecurityPolicyReportOnly: '',
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'no-referrer',
      xRobotsTag: 'none',
      xFrameOptions: 'DENY',
      contentSecurityPolicy: "frame-src 'self'; frame-ancestors 'none'; object-src 'none';",
      strictTransportSecurity: production ? 'max-age=31536000; includeSubDomains' : '',
    },
  }
}

// Names come from Team access, so people cannot edit their own profile and sign-in never asks for one.
export const userProfile = {
  attributes: [
    {
      name: 'username',
      displayName: '${username}',
      validations: { length: { min: 3, max: 80 }, 'username-prohibited-characters': {} },
      permissions: { view: ['admin', 'user'], edit: ['admin'] },
      multivalued: false,
    },
    ...['firstName', 'lastName', 'email'].map((name) => ({
      name,
      displayName: '${' + name + '}',
      validations:
        name === 'email' ? { email: {}, length: { max: 255 } } : { length: { max: 255 } },
      permissions: { view: ['admin', 'user'], edit: ['admin'] },
      multivalued: false,
    })),
  ],
  groups: [],
}

const common = {
  protocol: 'openid-connect',
  enabled: true,
  implicitFlowEnabled: false,
  directAccessGrantsEnabled: false,
  frontchannelLogout: false,
  fullScopeAllowed: false,
}

// Access tokens name the API as their audience and carry the school roles in one flat claim.
// Keycloak leaves a scope with mapped roles out of the token of someone who has none of them, so the
// audience has its own scope. The API can then say that roles are missing.
const scope = (name, description, mapper) => ({
  name,
  description,
  protocol: 'openid-connect',
  attributes: { 'include.in.token.scope': 'true', 'display.on.consent.screen': 'false' },
  protocolMappers: [{ name, protocol: 'openid-connect', ...mapper }],
})
export const rolesScope = 'campus-roles'
export const apiScopes = [
  scope('campus-api', 'Access to the CampusWeave API', {
    protocolMapper: 'oidc-audience-mapper',
    config: {
      'included.client.audience': 'campus-api',
      'access.token.claim': 'true',
      'id.token.claim': 'false',
    },
  }),
  scope(rolesScope, 'School roles for the CampusWeave API', {
    protocolMapper: 'oidc-usermodel-client-role-mapper',
    config: {
      'usermodel.clientRoleMapping.clientId': 'campus-api',
      'claim.name': 'campus_roles',
      'jsonType.label': 'String',
      multivalued: 'true',
      'access.token.claim': 'true',
      'id.token.claim': 'false',
      'userinfo.token.claim': 'false',
    },
  }),
]

export function clients({ origins, backchannel, production }) {
  const scopes = {
    defaultClientScopes: ['basic', 'profile', 'campus-api', rolesScope],
    optionalClientScopes: [],
  }
  return [
    // The resource server. It holds the roles and can never start a sign-in.
    {
      ...common,
      id: apiClientUuid,
      clientId: 'campus-api',
      name: 'CampusWeave API',
      publicClient: false,
      standardFlowEnabled: false,
      serviceAccountsEnabled: false,
      redirectUris: [],
      webOrigins: [],
      defaultClientScopes: [],
      optionalClientScopes: [],
    },
    ...Object.entries(origins).map(([app, origin]) => ({
      ...common,
      ...scopes,
      clientId: clientId(app),
      name:
        'CampusWeave ' +
        (app === 'web' ? 'shell' : app === 'mobile' ? 'phone app' : app.toUpperCase()),
      baseUrl: origin,
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      standardFlowEnabled: true,
      serviceAccountsEnabled: false,
      redirectUris: [
        origin + (app === 'mobile' ? '/api/auth/app/callback' : '/api/auth/oidc/callback'),
      ],
      optionalClientScopes: app === 'mobile' ? ['offline_access'] : [],
      // Tokens never reach the browser, so no origin may call Keycloak from a page.
      webOrigins: [],
      attributes: {
        'pkce.code.challenge.method': 'S256',
        'backchannel.logout.url': backchannel,
        'backchannel.logout.session.required': 'true',
        'backchannel.logout.revoke.offline.tokens': 'true',
        'use.refresh.tokens': 'true',
        'post.logout.redirect.uris': '+',
      },
    })),
    {
      ...common,
      clientId: serviceClient,
      name: 'CampusWeave account provisioning',
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      standardFlowEnabled: false,
      serviceAccountsEnabled: true,
      redirectUris: [],
      webOrigins: [],
      // kc-admin-api adds the audience that the admin API asks for.
      defaultClientScopes: ['basic', 'roles', 'kc-admin-api'],
      optionalClientScopes: [],
    },
    {
      ...common,
      clientId: familyCheckClient,
      name: 'CampusWeave family password check',
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      standardFlowEnabled: false,
      directAccessGrantsEnabled: true,
      serviceAccountsEnabled: false,
      redirectUris: [],
      webOrigins: [],
      // Its tokens open nothing: they name neither the API nor a role.
      defaultClientScopes: ['basic'],
      optionalClientScopes: [],
    },
    // Scripts and API tests on a developer's computer. Production has no such client.
    ...(production
      ? []
      : [
          {
            ...common,
            ...scopes,
            clientId: cliClient,
            name: 'CampusWeave developer tools',
            publicClient: true,
            standardFlowEnabled: true,
            serviceAccountsEnabled: false,
            redirectUris: ['http://127.0.0.1/callback'],
            webOrigins: [],
            attributes: { 'pkce.code.challenge.method': 'S256', 'use.refresh.tokens': 'true' },
          },
        ]),
  ]
}
