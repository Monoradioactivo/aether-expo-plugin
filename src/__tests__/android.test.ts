import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { XML } from 'expo/config-plugins';

import { modifyAppBuildGradle, modifyMainApplication, setCodePushStrings } from '../android';

type StringsXml = Parameters<typeof setCodePushStrings>[0];

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const props = { iosDeploymentKey: 'ios-key', androidDeploymentKey: 'android-key' };
const pem = '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n';
const makeStringsPath = () => join(mkdtempSync(join(tmpdir(), 'aether-plugin-test-')), 'strings.xml');

async function writeAndReread(path: string, xml: StringsXml): Promise<StringsXml> {
  await XML.writeXMLAsync({ path, xml });
  return (await XML.readXMLAsync({ path })) as StringsXml;
}

describe('setCodePushStrings', () => {
  it('writes the deployment key with moduleConfig', () => {
    const result = setCodePushStrings({ resources: {} }, props, undefined);
    expect(result.resources.string).toContainEqual({
      $: { name: 'CodePushDeploymentKey', moduleConfig: 'true' },
      _: 'android-key',
    });
  });

  it('writes the server URL when provided', () => {
    const staging = { ...props, serverUrl: 'https://staging.example.com' };
    const result = setCodePushStrings({ resources: {} }, staging, undefined);
    expect(result.resources.string).toContainEqual({
      $: { name: 'CodePushServerUrl', moduleConfig: 'true' },
      _: 'https://staging.example.com',
    });
  });

  it('writes a single key to CodePushPublicKey only', () => {
    const result = setCodePushStrings({ resources: {} }, props, { primary: pem, additional: [] });
    expect(result.resources.string).toContainEqual({
      $: { name: 'CodePushPublicKey', moduleConfig: 'true' },
      _: pem,
    });
    expect(result.resources).not.toHaveProperty('string-array');
  });

  it('writes additional keys as a string-array with escaped line breaks', () => {
    const otherArray = { $: { name: 'planets' }, item: ['Mercury'] };
    const oldArray = { $: { name: 'AetherAdditionalPublicKeys' }, item: ['old'] };
    const result = setCodePushStrings({ resources: { 'string-array': [oldArray, otherArray] } }, props, {
      primary: 'first',
      additional: [pem],
    });
    expect(result.resources['string-array']).toEqual([
      otherArray,
      {
        $: { name: 'AetherAdditionalPublicKeys', translatable: 'false' },
        item: ['-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----\\n'],
      },
    ]);
  });

  it('writes the same file when prebuild runs twice', async () => {
    const path = makeStringsPath();
    const keys = { primary: pem, additional: [pem] };
    const reread = await writeAndReread(path, setCodePushStrings({ resources: {} }, props, keys));
    const firstRun = readFileSync(path, 'utf8');
    await writeAndReread(path, setCodePushStrings(reread, props, keys));
    expect(readFileSync(path, 'utf8')).toBe(firstRun);
  });

  it.each([
    ['CodePushPublicKey', 'n', pem.replace(/\n/g, 'n')],
    ['CodePushPublicKey', 'rn', pem.replace(/\n/g, 'rn')],
    ['AetherPublicKey', 'n', pem.replace(/\n/g, 'n')],
  ])('rejects a leftover %s whose line breaks Expo before SDK 58 read back as %s', (name, _breaks, text) => {
    const leftover = { resources: { string: [{ $: { name }, _: text }] } };
    expect(() => setCodePushStrings(leftover, props, undefined)).toThrow(
      new RegExp(`strings\\.xml still has ${name}.*prebuild --clean`)
    );
  });

  it.each([
    ['CodePushPublicKey', 'LF', pem],
    ['CodePushPublicKey', 'CRLF', pem.replace(/\n/g, '\r\n')],
    ['AetherPublicKey', 'LF', pem],
  ])('never passes on a damaged %s with %s line breaks that the installed Expo read', async (name, _breaks, text) => {
    const leftover = { $: { name }, _: text };
    const reread = await writeAndReread(makeStringsPath(), { resources: { string: [{ ...leftover }] } });
    const prebuild = () => setCodePushStrings(reread, props, undefined).resources.string;
    if (reread.resources.string?.[0]?._ === text) {
      expect(prebuild()).toContainEqual(leftover);
    } else {
      expect(prebuild).toThrow(new RegExp(`strings\\.xml still has ${name}.*prebuild --clean`));
    }
  });

  it('leaves a public key that belongs to something else alone', async () => {
    const unrelated = { resources: { string: [{ $: { name: 'payments_public_key' }, _: pem }] } };
    const reread = await writeAndReread(makeStringsPath(), unrelated);
    expect(() => setCodePushStrings(reread, props, undefined)).not.toThrow();
  });

  it('keeps a public key that the app wrote with real line breaks', () => {
    const own = { $: { name: 'CodePushPublicKey' }, _: pem };
    const result = setCodePushStrings({ resources: { string: [own] } }, props, undefined);
    expect(result.resources.string).toContainEqual(own);
  });

  it.each([{ keys: undefined }, { keys: { primary: 'first', additional: [] } }])(
    'rejects additional keys left by an earlier prebuild with %j',
    ({ keys }) => {
      const oldArray = { $: { name: 'AetherAdditionalPublicKeys' }, item: ['old'] };
      expect(() => setCodePushStrings({ resources: { 'string-array': [oldArray] } }, props, keys)).toThrow(
        /strings\.xml still has AetherAdditionalPublicKeys.*prebuild --clean/
      );
    }
  );

  it('omits the server URL when absent', () => {
    const result = setCodePushStrings({ resources: {} }, props, undefined);
    const names = (result.resources.string ?? []).map((item) => item.$.name);
    expect(names).not.toContain('CodePushServerUrl');
  });
});

describe.each(['MainApplication-sdk53.kt', 'MainApplication-sdk54.kt'])(
  'modifyMainApplication on classic template %s',
  (name) => {
    const source = fixture(name);

    it('adds the CodePush import', () => {
      const result = modifyMainApplication(source);
      expect(result).toContain(
        'import com.facebook.react.PackageList\nimport com.microsoft.codepush.react.CodePush\n'
      );
    });

    it('adds the getJSBundleFile override after getJSMainModuleName', () => {
      const result = modifyMainApplication(source);
      expect(result).toContain(
        'override fun getJSMainModuleName(): String = ".expo/.virtual-metro-entry"\n\n          override fun getJSBundleFile(): String = CodePush.getJSBundleFile()'
      );
    });

    it('is idempotent', () => {
      const once = modifyMainApplication(source);
      expect(modifyMainApplication(once)).toBe(once);
    });
  }
);

describe.each(['MainApplication-sdk57.kt', 'MainApplication-sdk58.kt'])(
  'modifyMainApplication on factory template %s',
  (name) => {
    const source = fixture(name);

    it('adds the CodePush import', () => {
      const result = modifyMainApplication(source);
      expect(result).toContain(
        'import com.facebook.react.PackageList\nimport com.microsoft.codepush.react.CodePush\n'
      );
    });

    it('passes jsBundleFilePath after the package list argument', () => {
      const result = modifyMainApplication(source);
      expect(result).toContain('        },\n      jsBundleFilePath = CodePush.getJSBundleFile()\n    )');
      const packageListIndex = result.indexOf('PackageList(this).packages');
      const bundleArgIndex = result.indexOf('jsBundleFilePath = CodePush.getJSBundleFile()');
      expect(packageListIndex).toBeGreaterThan(-1);
      expect(bundleArgIndex).toBeGreaterThan(packageListIndex);
    });

    it('is idempotent', () => {
      const once = modifyMainApplication(source);
      expect(modifyMainApplication(once)).toBe(once);
    });

    it('throws when jsBundleFilePath is already set', () => {
      const conflicting = source.replace(
        'context = applicationContext,',
        'context = applicationContext,\n      jsBundleFilePath = "custom",'
      );
      expect(() => modifyMainApplication(conflicting)).toThrow(/already passes jsBundleFilePath/);
    });
  }
);

describe.each(['app-build.gradle-sdk57', 'app-build.gradle-sdk58'])('modifyAppBuildGradle on %s', (name) => {
  const source = fixture(name);

  it('appends the codepush.gradle apply line', () => {
    const result = modifyAppBuildGradle(source, undefined);
    expect(result.endsWith(
      '\napply from: "../../node_modules/@aetherpush/react-native-code-push/android/codepush.gradle"\n'
    )).toBe(true);
  });

  it('applies codepush.gradle from the workspace root when the SDK is hoisted', () => {
    const result = modifyAppBuildGradle(source, '../../node_modules/@aetherpush/react-native-code-push');
    expect(result.endsWith(
      '\napply from: "../../../../node_modules/@aetherpush/react-native-code-push/android/codepush.gradle"\n'
    )).toBe(true);
  });

  it('keeps the original contents intact', () => {
    const result = modifyAppBuildGradle(source, undefined);
    expect(result.startsWith(source)).toBe(true);
  });

  it('is idempotent', () => {
    const once = modifyAppBuildGradle(source, undefined);
    expect(modifyAppBuildGradle(once, undefined)).toBe(once);
  });

  it('corrects the path an earlier prebuild wrote before the SDK was hoisted', () => {
    const hoisted = '../../node_modules/@aetherpush/react-native-code-push';
    const earlier = modifyAppBuildGradle(source, 'node_modules/@aetherpush/react-native-code-push');
    expect(modifyAppBuildGradle(earlier, hoisted)).toBe(modifyAppBuildGradle(source, hoisted));
  });

  it('leaves a codepush.gradle line that the app wrote in its own way', () => {
    const own = 'apply from: "$rootDir/codepush.gradle"\n';
    expect(modifyAppBuildGradle(own, 'node_modules/@aetherpush/react-native-code-push')).toBe(own);
  });
});

describe('modifyMainApplication on divergent sources', () => {
  it('throws on an unrecognized shape', () => {
    const source = 'package com.example\nimport com.facebook.react.PackageList\nclass MainApplication\n';
    expect(() => modifyMainApplication(source)).toThrow(/Unrecognized MainApplication.kt shape/);
  });

  it('throws when the import anchor is missing', () => {
    expect(() => modifyMainApplication('class MainApplication')).toThrow(/PackageList/);
  });
});
