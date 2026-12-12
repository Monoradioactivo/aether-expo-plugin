import { createPublicKey, type KeyObject } from 'crypto';

import { AetherPluginError } from './errors';

export interface PublicKey {
  algorithm: 'RSA' | 'ML-DSA-65';
  pem: string;
}

const PUBLIC_KEY_PEM = /^\s*-----BEGIN PUBLIC KEY-----([^-]+)-----END PUBLIC KEY-----\s*$/;
const ML_DSA_65_SPKI_PREFIX = Buffer.from('308207b2300b0609608648016503040312038207a100', 'hex');
const ML_DSA_65_SPKI_LENGTH = 1974;
const MINIMUM_RSA_BITS = 2048;

export function parsePublicKey(propName: string, text: string): PublicKey {
  if (text.split('-----BEGIN ').length > 2) {
    throw new AetherPluginError(
      `${propName} holds more than one PEM block. Keep one key there and list the others in additionalPublicKeys.`
    );
  }

  const der = decodePem(text);
  if (der === undefined) {
    throw new AetherPluginError(
      `${propName} is not a valid PEM public key. Pass the full text, from -----BEGIN PUBLIC KEY----- to -----END PUBLIC KEY-----, as printed by: openssl pkey -in private.pem -pubout. If it comes from an environment variable, replace each \\n with a real line break.`
    );
  }
  if (isMlDsa65(der)) {
    return { algorithm: 'ML-DSA-65', pem: encodePem(der) };
  }

  const key = readKey(der);
  if (key?.asymmetricKeyType === undefined) {
    throw new AetherPluginError(
      `${propName} is incomplete or is not a key the SDK can verify with. Copy it again from: openssl pkey -in private.pem -pubout. The SDK verifies RSA keys of at least ${MINIMUM_RSA_BITS} bits and ML-DSA-65 keys.`
    );
  }
  if (key.asymmetricKeyType !== 'rsa') {
    throw new AetherPluginError(
      `${propName} is not a key the SDK can verify with (key type: ${key.asymmetricKeyType}). Use an RSA key of at least ${MINIMUM_RSA_BITS} bits or an ML-DSA-65 key.`
    );
  }
  if (!key.export({ type: 'spki', format: 'der' }).equals(der)) {
    throw new AetherPluginError(
      `${propName} is an RSA key in an encoding the SDK does not read. Convert it: openssl pkey -pubin -in public.pem -pubout`
    );
  }
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  if (bits < MINIMUM_RSA_BITS) {
    throw new AetherPluginError(
      `${propName} is an RSA key of ${bits} bits and the minimum is ${MINIMUM_RSA_BITS}. Create a larger key pair: openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:${MINIMUM_RSA_BITS} -out private.pem. Apps already installed keep the old key and still need releases signed with it.`
    );
  }
  return { algorithm: 'RSA', pem: encodePem(der) };
}

function decodePem(text: string): Buffer | undefined {
  const body = PUBLIC_KEY_PEM.exec(text)?.[1]?.replace(/\s/g, '');
  if (!body) {
    return undefined;
  }
  const der = Buffer.from(body, 'base64');
  return der.toString('base64') === body ? der : undefined;
}

function encodePem(der: Buffer): string {
  const lines = der.toString('base64').replace(/.{64}(?=.)/g, '$&\n');
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----\n`;
}

function isMlDsa65(der: Buffer): boolean {
  return (
    der.length === ML_DSA_65_SPKI_LENGTH &&
    der.subarray(0, ML_DSA_65_SPKI_PREFIX.length).equals(ML_DSA_65_SPKI_PREFIX)
  );
}

function readKey(der: Buffer): KeyObject | undefined {
  try {
    return createPublicKey({ key: der, format: 'der', type: 'spki' });
  } catch {
    return undefined;
  }
}
