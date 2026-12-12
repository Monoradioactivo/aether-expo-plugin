import { generateKeyPairSync } from 'crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { resolveVerificationKeys } from '../verificationKeys';
import { ML_DSA_65_PEM } from './fixtures/mlDsaPublicKeys';

const deploymentKeys = { iosDeploymentKey: 'ios-key', androidDeploymentKey: 'android-key' };
const makeRsaPem = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }).publicKey;
const rsa = makeRsaPem();
const otherRsa = makeRsaPem();

function makeProject(sdkVersion?: string): string {
  const root = mkdtempSync(join(tmpdir(), 'aether-plugin-test-'));
  if (sdkVersion !== undefined) {
    const sdk = join(root, 'node_modules', '@aetherpush', 'react-native-code-push');
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, 'package.json'), JSON.stringify({ version: sdkVersion }));
  }
  return root;
}

const resolve = (keys: { publicKey?: string; additionalPublicKeys?: string[] }, sdkVersion?: string) =>
  resolveVerificationKeys({ ...deploymentKeys, ...keys }, makeProject(sdkVersion));

describe('resolveVerificationKeys', () => {
  it('returns undefined without a key', () => {
    expect(resolve({})).toBeUndefined();
  });

  it('accepts a single RSA key whatever SDK is installed', () => {
    expect(resolve({ publicKey: rsa }, '1.2.1')).toEqual({ primary: rsa, additional: [] });
    expect(resolve({ publicKey: rsa })).toEqual({ primary: rsa, additional: [] });
  });

  it('keeps the RSA key as the primary one, whichever prop holds it', () => {
    const expected = { primary: rsa, additional: [ML_DSA_65_PEM] };
    expect(resolve({ publicKey: rsa, additionalPublicKeys: [ML_DSA_65_PEM] }, '1.5.0')).toEqual(expected);
    expect(resolve({ publicKey: ML_DSA_65_PEM, additionalPublicKeys: [rsa] }, '1.5.0')).toEqual(expected);
  });

  it('keeps publicKey as the primary key among several RSA keys', () => {
    expect(resolve({ publicKey: rsa, additionalPublicKeys: [otherRsa] }, '1.4.0')).toEqual({
      primary: rsa,
      additional: [otherRsa],
    });
  });

  it('makes an ML-DSA-65 key the primary one when there is no RSA key', () => {
    expect(resolve({ publicKey: ML_DSA_65_PEM }, '1.5.0')).toEqual({ primary: ML_DSA_65_PEM, additional: [] });
  });

  it.each(['1.3.3', '1.4.0'])('rejects an ML-DSA-65 key on SDK %s', (sdkVersion) => {
    const message = new RegExp(`ML-DSA-65 public key needs .* 1\\.5\\.0 or newer, but ${sdkVersion} is installed`);
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys: [ML_DSA_65_PEM] }, sdkVersion)).toThrow(message);
    expect(() => resolve({ publicKey: ML_DSA_65_PEM }, sdkVersion)).toThrow(message);
  });

  it('rejects additionalPublicKeys on an SDK that does not read them', () => {
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys: [otherRsa] }, '1.3.3')).toThrow(
      /additionalPublicKeys needs .* 1\.4\.0 or newer, but 1\.3\.3 is installed/
    );
  });

  it('rejects keys that need a minimum SDK when the SDK is not installed', () => {
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys: [otherRsa] })).toThrow(/it is not installed/);
  });

  it.each([[[]], [[undefined]], [[1]]])('rejects additionalPublicKeys set to %j', (values) => {
    const additionalPublicKeys = values as string[];
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys }, '1.5.0')).toThrow(/must hold at least one/);
  });

  it('rejects additionalPublicKeys without publicKey', () => {
    expect(() => resolve({ additionalPublicKeys: [rsa] }, '1.5.0')).toThrow(/additionalPublicKeys needs publicKey/);
  });

  it('names the element that holds an invalid key', () => {
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys: [otherRsa, 'abc'] }, '1.5.0')).toThrow(
      /additionalPublicKeys\[1\] is not a valid PEM public key/
    );
  });

  it('rejects the same key twice', () => {
    expect(() => resolve({ publicKey: rsa, additionalPublicKeys: [rsa.replace(/\n/g, '\r\n')] }, '1.5.0')).toThrow(
      /the same key more than once/
    );
  });
});
