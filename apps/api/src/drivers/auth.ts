import { deviceEnabled } from '../device.ts';
import { getDescriptor } from './registry.ts';
import { oidcEnabled } from '../oidc.ts';
import { webauthnSettings } from '../mfa.ts';

// The methods the instance offers today: password, the identity provider, a
// passkey, and the device flow. Each descriptor says how it is advertised and
// what it needs; the handlers stay in their routers until the challenge
// drivers below grow begin/complete of their own.
export const password = {
  id: 'password',
  kind: 'auth',
  label: 'Password',
  capabilities: { signIn: true, register: true, link: false, mfa: false },
  requirements: {},
  options: [],
  describe: ({ config }) => (config.auth.passwordEnabled ? { signIn: true } : null),
};

export const oidc = {
  id: 'oidc',
  kind: 'auth',
  label: 'OpenID Connect',
  capabilities: { signIn: true, register: true, link: true, mfa: false },
  requirements: {},
  options: [
    { key: 'issuer', label: 'Issuer URL', type: 'url', required: true },
    { key: 'clientId', label: 'Client ID', type: 'text', required: true },
    { key: 'clientSecret', label: 'Client secret', type: 'secret' },
  ],
  // `required` is the old spelling of "the provider is the only way in". It is
  // reported so a sign-in page can hide its password form.
  describe: ({ config }) =>
    oidcEnabled(config)
      ? { issuer: config.auth.oidc.issuer, required: Boolean(config.auth.oidc.required) }
      : null,
  triggers: [
    {
      id: 'check-provider',
      label: 'Check provider',
      description: 'Fetch the provider discovery document and check its endpoints.',
      input: [],
      async run(ctx) {
        const issuer = String(ctx.driver.options.issuer ?? '').replace(/\/+$/, '');
        if (!issuer) throw new Error('The OIDC driver has no issuer URL.');
        let response;
        try {
          response = await fetch(`${issuer}/.well-known/openid-configuration`, {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(10_000),
          });
        } catch (error) {
          throw new Error(`Could not reach the provider: ${error.message}`, { cause: error });
        }
        if (!response.ok) throw new Error(`The provider answered ${response.status}.`);
        const doc = await response.json().catch(() => null);
        if (!doc || typeof doc !== 'object') {
          throw new Error('The provider did not return a JSON discovery document.');
        }
        if (typeof doc.issuer !== 'string' || doc.issuer.replace(/\/+$/, '') !== issuer) {
          throw new Error(`The provider identifies itself as ${doc.issuer ?? 'nothing'}.`);
        }
        for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
          if (typeof doc[key] !== 'string' || doc[key] === '') {
            throw new Error(`The discovery document has no ${key}.`);
          }
        }
        return {
          summary: `Provider discovery is valid at ${issuer}.`,
          details: {
            authorization_endpoint: doc.authorization_endpoint,
            token_endpoint: doc.token_endpoint,
            jwks_uri: doc.jwks_uri,
          },
        };
      },
    },
  ],
};

export const passkey = {
  id: 'passkey',
  kind: 'auth',
  label: 'Passkey',
  capabilities: {
    signIn: true,
    register: true,
    link: true,
    // A passkey is also the second factor for an account that has one, which
    // is a different job from signing in with it.
    mfa: true,
  },
  requirements: {},
  options: [
    { key: 'rpId', label: 'Relying party ID', type: 'text' },
    { key: 'rpName', label: 'Relying party name', type: 'text' },
  ],
  describe: ({ config }) => {
    const settings = webauthnSettings(config);
    return { rpId: settings.rpId, rpName: settings.rpName };
  },
};

export const deviceCode = {
  id: 'device-code',
  kind: 'auth',
  label: 'Device code',
  capabilities: { signIn: true, register: false, link: false, mfa: false, browser: true },
  requirements: {},
  options: [{ key: 'verificationUrl', label: 'Approval page', type: 'url', required: true }],
  describe: ({ config }) =>
    deviceEnabled(config) ? { verificationUrl: config.auth.device.verificationUrl } : null,
  triggers: [
    {
      id: 'check-approval-page',
      label: 'Check approval page',
      description: 'Request the configured approval page URL.',
      input: [],
      async run(ctx) {
        const url = ctx.driver.options.verificationUrl;
        if (!url) throw new Error('The device code driver has no approval page URL.');
        let response;
        try {
          response = await fetch(url, {
            headers: { accept: 'text/html,application/xhtml+xml' },
            signal: AbortSignal.timeout(10_000),
          });
        } catch (error) {
          throw new Error(`Could not reach the approval page: ${error.message}`, {
            cause: error,
          });
        }
        const status = response.status;
        try {
          await response.body?.cancel();
        } catch {
          // The status already says what the page answered.
        }
        if (!response.ok) throw new Error(`The approval page answered ${status}.`);
        return {
          summary: `The approval page answered ${status}.`,
          details: { status, url: response.url || url },
        };
      },
    },
  ],
};

export const magicLink = {
  id: 'magic-link',
  kind: 'auth',
  label: 'Email link',
  capabilities: { signIn: true, register: true, link: false, mfa: false },
  requirements: { mail: true },
  options: [{ key: 'ttlMinutes', label: 'Link lifetime (minutes)', type: 'number', default: 15 }],
  describe: () => ({}),
};

// The same channel as a link, but a code the reader types. It suits a device
// that cannot open the link, and it leaves no token in a URL.
export const emailOtp = {
  id: 'email-otp',
  kind: 'auth',
  label: 'Email code',
  capabilities: { signIn: true, register: true, link: false, mfa: false },
  requirements: { mail: true },
  options: [],
  describe: () => ({}),
};

export const magicPassword = {
  id: 'magic-password',
  kind: 'auth',
  label: 'Generated password',
  capabilities: { signIn: true, register: true, link: false, mfa: false },
  // The generated password is shown in the response, but the address is the
  // way back in when it is lost, which is the mail this method depends on.
  requirements: { mail: true },
  options: [],
  describe: () => ({}),
};

// What GET /auth advertises: one entry per configured instance, in the order
// the instance offers them, so two OIDC providers are two entries rather than
// one driver named twice.
export function methodSummaries(ctx) {
  const summaries: any[] = [];
  for (const entry of ctx.config.driverInstances?.auth ?? []) {
    const descriptor = getDescriptor('auth', entry.driver);
    const described = descriptor?.describe?.({ ...ctx, driver: entry });
    if (described === null || described === undefined) continue;
    summaries.push({
      kind: entry.driver,
      driver: entry.driver,
      id: entry.id,
      label: descriptor.label,
      capabilities: descriptor.capabilities,
      requirements: descriptor.requirements,
      describe: described,
    });
  }
  return summaries;
}
