import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { findInstalledSdk, isAtLeast } from '../installedSdk';

const SDK = '@aetherpush/react-native-code-push';
const makeDirectory = () => realpathSync(mkdtempSync(join(tmpdir(), 'aether-plugin-test-')));

function installSdk(directory: string, version: string): void {
  const sdk = join(directory, 'node_modules', SDK);
  mkdirSync(sdk, { recursive: true });
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: SDK, version }));
}

describe('findInstalledSdk', () => {
  it('finds the SDK in the app', () => {
    const app = makeDirectory();
    installSdk(app, '1.5.0');
    expect(findInstalledSdk(app)).toEqual({ version: '1.5.0', pathFromProjectRoot: `node_modules/${SDK}` });
  });

  it('finds the SDK hoisted to the workspace root', () => {
    const workspace = makeDirectory();
    const app = join(workspace, 'apps', 'mobile');
    mkdirSync(app, { recursive: true });
    installSdk(workspace, '1.5.0');
    expect(findInstalledSdk(app)).toEqual({ version: '1.5.0', pathFromProjectRoot: `../../node_modules/${SDK}` });
  });

  it('prefers the copy in the app over the hoisted one', () => {
    const workspace = makeDirectory();
    const app = join(workspace, 'apps', 'mobile');
    installSdk(workspace, '1.5.0');
    installSdk(app, '1.3.3');
    expect(findInstalledSdk(app)?.version).toBe('1.3.3');
  });

  it('keeps the node_modules path of a symlinked package', () => {
    const app = makeDirectory();
    const store = makeDirectory();
    installSdk(store, '1.4.0');
    mkdirSync(join(app, 'node_modules', '@aetherpush'), { recursive: true });
    symlinkSync(join(store, 'node_modules', SDK), join(app, 'node_modules', SDK), 'dir');
    expect(findInstalledSdk(app)).toEqual({ version: '1.4.0', pathFromProjectRoot: `node_modules/${SDK}` });
  });

  it('searches from the real path of a symlinked app', () => {
    const workspace = makeDirectory();
    const app = join(workspace, 'apps', 'mobile');
    mkdirSync(app, { recursive: true });
    installSdk(workspace, '1.5.0');
    const link = join(makeDirectory(), 'linked-app');
    symlinkSync(app, link, 'dir');
    expect(findInstalledSdk(link)?.version).toBe('1.5.0');
  });

  it('returns undefined when the SDK is not installed', () => {
    expect(findInstalledSdk(makeDirectory())).toBeUndefined();
  });
});

describe('isAtLeast', () => {
  it.each([
    ['1.4.0', '1.4.0', true],
    ['1.10.0', '1.4.0', true],
    ['2.0.0', '1.5.0', true],
    ['1.5.0+build.1', '1.5.0', true],
    ['1.5.1-beta.1', '1.5.0', true],
    ['1.3.3', '1.4.0', false],
    ['1.4.9', '1.5.0', false],
    ['1.5.0-beta.1', '1.5.0', false],
    ['undefined', '1.4.0', false],
  ])('%s against %s is %s', (version, minimum, expected) => {
    expect(isAtLeast(version, minimum)).toBe(expected);
  });
});
