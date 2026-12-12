import { generateKeyPairSync } from 'crypto';

import { parsePublicKey } from '../publicKeys';
import { ML_DSA_44_PEM, ML_DSA_65_PEM } from './fixtures/mlDsaPublicKeys';

const encoding = {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
} as const;
const rsa2048 = generateKeyPairSync('rsa', { modulusLength: 2048, ...encoding });
const derOf = (pem: string) => Buffer.from(pem.replace(/-----[A-Z ]+-----|\s/g, ''), 'base64');
const pemOf = (der: Buffer) =>
  `-----BEGIN PUBLIC KEY-----\n${der.toString('base64')}\n-----END PUBLIC KEY-----\n`;

describe('parsePublicKey', () => {
  it('accepts an RSA key of 2048 bits and keeps its PEM', () => {
    expect(parsePublicKey('publicKey', rsa2048.publicKey)).toEqual({ algorithm: 'RSA', pem: rsa2048.publicKey });
  });

  it('recognizes an ML-DSA-65 key on every Node version', () => {
    expect(parsePublicKey('publicKey', ML_DSA_65_PEM)).toEqual({ algorithm: 'ML-DSA-65', pem: ML_DSA_65_PEM });
  });

  it.each([
    ['CRLF line endings', (pem: string) => pem.replace(/\n/g, '\r\n')],
    ['indented lines', (pem: string) => pem.replace(/^/gm, '    ')],
    ['line breaks collapsed to spaces', (pem: string) => pem.replace(/\n/g, ' ')],
    ['no trailing line break', (pem: string) => pem.trimEnd()],
  ])('reads a key with %s as the same PEM', (_name, rewrite) => {
    expect(parsePublicKey('publicKey', rewrite(rsa2048.publicKey)).pem).toBe(rsa2048.publicKey);
    expect(parsePublicKey('publicKey', rewrite(ML_DSA_65_PEM)).pem).toBe(ML_DSA_65_PEM);
  });

  it.each([1024, 2047])('rejects an RSA key of %i bits', (modulusLength) => {
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength, ...encoding });
    expect(() => parsePublicKey('publicKey', publicKey)).toThrow(
      `publicKey is an RSA key of ${modulusLength} bits and the minimum is 2048`
    );
  });

  it.each([
    ['EC', generateKeyPairSync('ec', { namedCurve: 'P-256', ...encoding }).publicKey],
    ['Ed25519', generateKeyPairSync('ed25519', encoding).publicKey],
    ['RSA-PSS', generateKeyPairSync('rsa-pss', { modulusLength: 2048, ...encoding }).publicKey],
    ['ML-DSA-44', ML_DSA_44_PEM],
  ])('rejects an %s key', (_name, pem) => {
    expect(() => parsePublicKey('additionalPublicKeys[0]', pem)).toThrow(
      /additionalPublicKeys\[0\] .*is not a key the SDK can verify with/
    );
  });

  it('rejects an ML-DSA-65 key with a missing or an extra byte', () => {
    const der = derOf(ML_DSA_65_PEM);
    const unusable = /is not a key the SDK can verify with/;
    expect(() => parsePublicKey('publicKey', pemOf(der.subarray(0, -1)))).toThrow(unusable);
    expect(() => parsePublicKey('publicKey', pemOf(Buffer.concat([der, Buffer.from([0])])))).toThrow(unusable);
  });

  it('asks to copy an RSA key with a missing line again', () => {
    const lines = rsa2048.publicKey.split('\n');
    const pem = [...lines.slice(0, 3), ...lines.slice(4)].join('\n');
    expect(() => parsePublicKey('publicKey', pem)).toThrow(/publicKey is incomplete .*Copy it again/);
  });

  it('asks to convert an RSA key followed by other bytes', () => {
    const pem = pemOf(Buffer.concat([derOf(rsa2048.publicKey), Buffer.from([1, 2, 3])]));
    expect(() => parsePublicKey('publicKey', pem)).toThrow(/Convert it: openssl pkey -pubin/);
  });

  it.each([
    ['a string that is not PEM', 'abc'],
    ['an empty string', ''],
    ['an empty PEM block', '-----BEGIN PUBLIC KEY-----\n-----END PUBLIC KEY-----'],
    ['a PEM with characters outside base64', '-----BEGIN PUBLIC KEY-----\na*c=\n-----END PUBLIC KEY-----'],
    ['escaped line breaks', rsa2048.publicKey.replace(/\n/g, '\\n')],
    ['text before the PEM block', `Bag Attributes\n${rsa2048.publicKey}`],
    ['a PKCS#1 key', generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'pkcs1', format: 'pem' }).toString()],
  ])('rejects %s', (_name, text) => {
    expect(() => parsePublicKey('publicKey', text)).toThrow(/publicKey is not a valid PEM public key/);
  });

  it('rejects two keys in one prop', () => {
    expect(() => parsePublicKey('publicKey', rsa2048.publicKey + ML_DSA_65_PEM)).toThrow(
      /more than one PEM block.*additionalPublicKeys/
    );
  });
});
