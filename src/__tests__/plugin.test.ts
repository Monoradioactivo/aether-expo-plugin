import { generateKeyPairSync } from 'crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { WarningAggregator } from 'expo/config-plugins';

import withAetherCodePush from '..';
import { ML_DSA_65_PEM } from './fixtures/mlDsaPublicKeys';

jest.mock('expo/config-plugins', () => {
  const actual = jest.requireActual('expo/config-plugins');
  const warnings = { addWarningIOS: jest.fn(), addWarningAndroid: jest.fn() };
  return { ...actual, WarningAggregator: { ...actual.WarningAggregator, ...warnings } };
});

const SDK = '@aetherpush/react-native-code-push';
const deploymentKeys = { iosDeploymentKey: 'ios-key', androidDeploymentKey: 'android-key' };
const makeRsaKeys = (modulusLength: number) =>
  generateKeyPairSync('rsa', {
    modulusLength,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const rsa = makeRsaKeys(2048);

function makeHoistedApp(sdkVersion: string): string {
  const workspace = mkdtempSync(join(tmpdir(), 'aether-plugin-test-'));
  const app = join(workspace, 'apps', 'mobile');
  const sdk = join(workspace, 'node_modules', SDK);
  mkdirSync(app, { recursive: true });
  mkdirSync(sdk, { recursive: true });
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ version: sdkVersion }));
  return app;
}

function evaluatePlugin(props: object) {
  return withAetherCodePush({ name: 'app', slug: 'app' }, { ...deploymentKeys, ...props });
}

async function runMod(platform: 'ios' | 'android', name: string, props: object, modResults: unknown) {
  const config = evaluatePlugin(props);
  const mods = config.mods?.[platform] as Record<string, (config: unknown) => Promise<{ modResults: any }>>;
  const result = await mods[name]?.({
    ...config,
    modRequest: { projectRoot: makeHoistedApp('1.5.0'), platform, modName: name },
    modResults,
  });
  return result?.modResults;
}

describe('withAetherCodePush', () => {
  const keys = { publicKey: rsa.publicKey, additionalPublicKeys: [ML_DSA_65_PEM] };
  const iosWarnings = jest.mocked(WarningAggregator.addWarningIOS);
  const androidWarnings = jest.mocked(WarningAggregator.addWarningAndroid);

  beforeEach(() => jest.clearAllMocks());

  it('writes the keys to Info.plist', async () => {
    const infoPlist = await runMod('ios', 'infoPlist', keys, {});
    expect(infoPlist.CodePushPublicKey).toBe(rsa.publicKey);
    expect(infoPlist.AetherAdditionalPublicKeys).toEqual([ML_DSA_65_PEM]);
    expect(iosWarnings).not.toHaveBeenCalled();
  });

  it('writes the keys to strings.xml', async () => {
    const { resources } = await runMod('android', 'strings', keys, { resources: {} });
    expect(resources.string).toContainEqual({
      $: { name: 'CodePushPublicKey', moduleConfig: 'true' },
      _: rsa.publicKey,
    });
    expect(resources['string-array'][0].item).toEqual([ML_DSA_65_PEM.replace(/\n/g, '\\n')]);
    expect(androidWarnings).not.toHaveBeenCalled();
  });

  it('applies codepush.gradle from where the SDK is installed', async () => {
    const { contents } = await runMod('android', 'appBuildGradle', {}, { language: 'groovy', contents: '' });
    expect(contents).toContain(`apply from: "../../../../node_modules/${SDK}/android/codepush.gradle"`);
  });

  it('stops prebuild, not the config evaluation, on a key the SDK cannot verify with', async () => {
    const weakKey = { publicKey: makeRsaKeys(1024).publicKey };
    expect(() => evaluatePlugin(weakKey)).not.toThrow();
    await expect(runMod('ios', 'infoPlist', weakKey, {})).rejects.toThrow(/RSA key of 1024 bits/);
    await expect(runMod('android', 'strings', weakKey, { resources: {} })).rejects.toThrow(/RSA key of 1024 bits/);
  });

  it('stops the config evaluation on a private key', () => {
    expect(() => evaluatePlugin({ publicKey: rsa.privateKey })).toThrow(/publicKey holds a private key/);
  });

  it('warns at prebuild when publicKey is set but undefined', async () => {
    await runMod('ios', 'infoPlist', { publicKey: undefined }, {});
    await runMod('android', 'strings', { publicKey: undefined }, { resources: {} });
    const message = expect.stringContaining('publicKey is undefined');
    expect(iosWarnings).toHaveBeenCalledWith('@aetherpush/expo-code-push-plugin', message);
    expect(androidWarnings).toHaveBeenCalledWith('@aetherpush/expo-code-push-plugin', message);
  });
});
