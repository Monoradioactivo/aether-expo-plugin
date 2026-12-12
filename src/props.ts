import { AetherPluginError } from './errors';
import type { AetherCodePushPluginProps } from './types';

const HOW_TO_PRINT_A_PUBLIC_KEY = 'To print one: openssl pkey -in private.pem -pubout';

const KNOWN_PROPS = [
  'iosDeploymentKey',
  'androidDeploymentKey',
  'serverUrl',
  'publicKey',
  'additionalPublicKeys',
];

export function validateProps(props: unknown): AetherCodePushPluginProps {
  if (typeof props !== 'object' || props === null) {
    throw new AetherPluginError(
      'Plugin props are required. Pass { iosDeploymentKey, androidDeploymentKey } in your app config plugins entry.'
    );
  }
  const candidate = props as Record<string, unknown>;
  if ('serverPathMode' in candidate) {
    throw new AetherPluginError(
      'serverPathMode is not native configuration and cannot be set by this plugin. Set it in JavaScript instead: codePush({ serverPathMode: "aether" | "codepush-legacy" }). The default is "aether".'
    );
  }
  const { iosDeploymentKey, androidDeploymentKey, serverUrl, publicKey, additionalPublicKeys } = candidate;
  if (typeof iosDeploymentKey !== 'string' || iosDeploymentKey.trim() === '') {
    throw new AetherPluginError('iosDeploymentKey must be a non-empty string.');
  }
  if (typeof androidDeploymentKey !== 'string' || androidDeploymentKey.trim() === '') {
    throw new AetherPluginError('androidDeploymentKey must be a non-empty string.');
  }
  if (iosDeploymentKey.trim() === androidDeploymentKey.trim()) {
    throw new AetherPluginError(
      'iosDeploymentKey and androidDeploymentKey must differ. Create a separate Aether app (and deployment key) for each platform; one key shared across platforms can serve the wrong bundle and brick the binary.'
    );
  }
  if (serverUrl !== undefined && (typeof serverUrl !== 'string' || serverUrl.trim() === '')) {
    throw new AetherPluginError('serverUrl must be a non-empty string when provided.');
  }
  assertNoPrivateKey(candidate);
  if (!isPemPublicKeyOrUndefined(publicKey)) {
    throw new AetherPluginError(`publicKey must be a PEM public key string when provided. ${HOW_TO_PRINT_A_PUBLIC_KEY}`);
  }
  if (
    additionalPublicKeys !== undefined &&
    !(Array.isArray(additionalPublicKeys) && additionalPublicKeys.every(isPemPublicKeyOrUndefined))
  ) {
    throw new AetherPluginError(
      `additionalPublicKeys must be an array of PEM public key strings when provided. ${HOW_TO_PRINT_A_PUBLIC_KEY}`
    );
  }
  return { iosDeploymentKey, androidDeploymentKey, serverUrl, publicKey, additionalPublicKeys };
}

function assertNoPrivateKey(props: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(props)) {
    if (JSON.stringify(value)?.includes('PRIVATE KEY-----')) {
      throw new AetherPluginError(
        `${name} holds a private key, and Expo embeds plugin props in the app. Pass only public keys. ${HOW_TO_PRINT_A_PUBLIC_KEY}`
      );
    }
  }
}

function isPemPublicKeyOrUndefined(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value.includes('BEGIN PUBLIC KEY'));
}

export function propWarnings(props: object): string[] {
  const warnings = Object.keys(props)
    .filter((name) => !KNOWN_PROPS.includes(name))
    .map(
      (name) =>
        `The plugin does not know the prop "${name}" and does not use it. Expo still embeds its value in the app, so remove it.`
    );
  if ('publicKey' in props && props.publicKey === undefined) {
    warnings.push(
      'publicKey is undefined, so the plugin adds no key. An app without a key installs updates without checking their signature.'
    );
  }
  if ('additionalPublicKeys' in props && props.additionalPublicKeys === undefined) {
    warnings.push('additionalPublicKeys is undefined, so the plugin adds no additional keys.');
  }
  return warnings;
}
