import { existsSync, readFileSync, realpathSync } from 'fs';
import { dirname, join } from 'path';

export const SDK_PACKAGE = '@aetherpush/react-native-code-push';

export interface InstalledSdk {
  version: string;
  pathFromProjectRoot: string;
}

export function findInstalledSdk(projectRoot: string): InstalledSdk | undefined {
  let directory = realpathSync(projectRoot);
  let pathFromProjectRoot = `node_modules/${SDK_PACKAGE}`;
  while (true) {
    const manifestPath = join(directory, 'node_modules', SDK_PACKAGE, 'package.json');
    if (existsSync(manifestPath)) {
      const { version }: { version?: unknown } = JSON.parse(readFileSync(manifestPath, 'utf8'));
      return { version: String(version), pathFromProjectRoot };
    }
    const parent = dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
    pathFromProjectRoot = `../${pathFromProjectRoot}`;
  }
}

export function isAtLeast(version: string, minimum: string): boolean {
  const installed = parseVersion(version);
  const required = parseVersion(minimum);
  if (installed === undefined || required === undefined) {
    return false;
  }
  for (const part of ['major', 'minor', 'patch'] as const) {
    if (installed[part] !== required[part]) {
      return installed[part] > required[part];
    }
  }
  return !installed.isPrerelease;
}

function parseVersion(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)(-)?/.exec(version);
  if (match === null) {
    return undefined;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    isPrerelease: match[4] !== undefined,
  };
}
