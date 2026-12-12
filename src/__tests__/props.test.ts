import { generateKeyPairSync } from 'crypto';

import { propWarnings, validateProps } from '../props';

const valid = { iosDeploymentKey: 'ios-key', androidDeploymentKey: 'android-key' };
const pem = '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----';
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

describe('validateProps', () => {
  it('accepts minimal valid props', () => {
    expect(validateProps(valid)).toEqual({ ...valid, serverUrl: undefined });
  });

  it('accepts an optional server URL', () => {
    const props = { ...valid, serverUrl: 'https://staging.example.com' };
    expect(validateProps(props)).toEqual(props);
  });

  it('rejects missing props', () => {
    expect(() => validateProps(undefined)).toThrow(/props are required/);
  });

  it('rejects a missing iOS deployment key', () => {
    expect(() => validateProps({ androidDeploymentKey: 'android-key' })).toThrow(/iosDeploymentKey/);
  });

  it('rejects a missing Android deployment key', () => {
    expect(() => validateProps({ iosDeploymentKey: 'ios-key' })).toThrow(/androidDeploymentKey/);
  });

  it('rejects equal iOS and Android deployment keys', () => {
    expect(() =>
      validateProps({ iosDeploymentKey: 'same-key', androidDeploymentKey: 'same-key' })
    ).toThrow(/must differ.*separate Aether app/);
  });

  it('rejects keys that match only after trim', () => {
    expect(() =>
      validateProps({ iosDeploymentKey: '  same-key  ', androidDeploymentKey: 'same-key' })
    ).toThrow(/must differ/);
  });

  it('accepts unequal iOS and Android deployment keys', () => {
    expect(validateProps(valid)).toEqual({ ...valid, serverUrl: undefined });
  });

  it('rejects an empty server URL', () => {
    expect(() => validateProps({ ...valid, serverUrl: ' ' })).toThrow(/serverUrl/);
  });

  it('returns the public keys it was given', () => {
    const keys = { publicKey: pem, additionalPublicKeys: [pem] };
    expect(validateProps({ ...valid, ...keys })).toMatchObject(keys);
  });

  it('leaves key props from missing environment variables for prebuild to judge', () => {
    const keys = { publicKey: undefined, additionalPublicKeys: [undefined] };
    expect(validateProps({ ...valid, ...keys })).toMatchObject(keys);
  });

  it.each([{ publicKey: 'abc' }, { publicKey: [pem] }, { publicKey: null }])('rejects %j', (keys) => {
    expect(() => validateProps({ ...valid, ...keys })).toThrow(/publicKey must be a PEM public key.*openssl pkey/);
  });

  it.each([
    { additionalPublicKeys: pem },
    { additionalPublicKeys: null },
    { additionalPublicKeys: ['abc'] },
    { additionalPublicKeys: [[pem]] },
    { additionalPublicKeys: [Buffer.from(pem)] },
  ])('rejects %j', (keys) => {
    expect(() => validateProps({ ...valid, publicKey: pem, ...keys })).toThrow(
      /additionalPublicKeys must be an array of PEM public key/
    );
  });

  it.each([
    ['publicKey', privateKey],
    ['additionalPublicKeys', [pem, privateKey]],
    ['additionalPublicKeys', [[privateKey]]],
    ['privateKey', privateKey],
  ])('rejects a private key in %s without printing it', (name, value) => {
    const readError = () => {
      try {
        validateProps({ ...valid, [name]: value });
      } catch (error) {
        return String(error);
      }
      return '';
    };
    expect(readError()).toContain(`${name} holds a private key`);
    expect(readError()).not.toContain(privateKey.split('\n')[1]);
  });

  it('rejects serverPathMode with a pointer to the JS option', () => {
    expect(() => validateProps({ ...valid, serverPathMode: 'aether' })).toThrow(/codePush\(\{ serverPathMode/);
  });
});

describe('propWarnings', () => {
  it('has no warning for known props with a value', () => {
    expect(propWarnings({ ...valid, publicKey: pem, additionalPublicKeys: [pem] })).toEqual([]);
  });

  it('names a prop the plugin does not know', () => {
    expect(propWarnings({ ...valid, additionalPublicKey: pem })).toEqual([
      expect.stringMatching(/"additionalPublicKey".*Expo still embeds its value/),
    ]);
  });

  it('names a key prop that is set but undefined', () => {
    expect(propWarnings({ ...valid, publicKey: undefined, additionalPublicKeys: undefined })).toEqual([
      expect.stringContaining('publicKey is undefined'),
      expect.stringContaining('additionalPublicKeys is undefined'),
    ]);
  });
});
