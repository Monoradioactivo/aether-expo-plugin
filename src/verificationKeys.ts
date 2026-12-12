import { AetherPluginError } from './errors';
import { findInstalledSdk, isAtLeast, SDK_PACKAGE } from './installedSdk';
import { parsePublicKey, type PublicKey } from './publicKeys';
import type { AetherCodePushPluginProps } from './types';

export interface VerificationKeys {
  primary: string;
  additional: string[];
}

interface SdkRequirement {
  feature: string;
  minimumVersion: string;
}

export const PUBLIC_KEY_ENTRY = 'CodePushPublicKey';
export const ADDITIONAL_PUBLIC_KEYS_ENTRY = 'AetherAdditionalPublicKeys';

const ADDITIONAL_KEYS: SdkRequirement = { feature: 'additionalPublicKeys', minimumVersion: '1.4.0' };
const ML_DSA_65: SdkRequirement = { feature: 'An ML-DSA-65 public key', minimumVersion: '1.5.0' };

export function resolveVerificationKeys(
  { publicKey: publicKeyText, additionalPublicKeys }: AetherCodePushPluginProps,
  projectRoot: string
): VerificationKeys | undefined {
  if (additionalPublicKeys !== undefined) {
    assertNonEmptyStrings(additionalPublicKeys);
  }
  if (publicKeyText === undefined) {
    if (additionalPublicKeys !== undefined) {
      throw new AetherPluginError(
        'additionalPublicKeys needs publicKey. Pass your RSA key there, or the first key of the list if you have no RSA key.'
      );
    }
    return undefined;
  }

  const publicKey = parsePublicKey('publicKey', publicKeyText);
  const additionalKeys = (additionalPublicKeys ?? []).map((text, index) =>
    parsePublicKey(`additionalPublicKeys[${index}]`, text)
  );
  const keys = [publicKey, ...additionalKeys];
  if (new Set(keys.map((key) => key.pem)).size < keys.length) {
    throw new AetherPluginError(
      'publicKey and additionalPublicKeys hold the same key more than once. List each key once.'
    );
  }

  const requirement = sdkRequirement(keys);
  if (requirement !== undefined) {
    assertSdkMeets(requirement, projectRoot);
  }

  const primary = keys.find((key) => key.algorithm === 'RSA') ?? publicKey;
  return {
    primary: primary.pem,
    additional: keys.filter((key) => key !== primary).map((key) => key.pem),
  };
}

export function leftoverEntryError(entry: string, file: string, propName: string): AetherPluginError {
  return new AetherPluginError(
    `${file} still has ${entry}, but ${propName} is not set. If you added that entry yourself, pass the key through ${propName} instead. If an earlier prebuild wrote it, run "npx expo prebuild --clean" to remove it.`
  );
}

function assertNonEmptyStrings(values: (string | undefined)[]): asserts values is string[] {
  if (values.length === 0 || !values.every((value) => typeof value === 'string')) {
    throw new AetherPluginError(
      'additionalPublicKeys must hold at least one PEM public key string and nothing else. Leave the prop out when there is no additional key.'
    );
  }
}

function sdkRequirement(keys: PublicKey[]): SdkRequirement | undefined {
  if (keys.some((key) => key.algorithm === 'ML-DSA-65')) {
    return ML_DSA_65;
  }
  return keys.length > 1 ? ADDITIONAL_KEYS : undefined;
}

function assertSdkMeets({ feature, minimumVersion }: SdkRequirement, projectRoot: string): void {
  const sdk = findInstalledSdk(projectRoot);
  if (sdk !== undefined && isAtLeast(sdk.version, minimumVersion)) {
    return;
  }
  const found = sdk === undefined ? 'it is not installed in this project' : `${sdk.version} is installed`;
  throw new AetherPluginError(
    `${feature} needs ${SDK_PACKAGE} ${minimumVersion} or newer, but ${found}. Run: npx expo install ${SDK_PACKAGE}@latest`
  );
}
