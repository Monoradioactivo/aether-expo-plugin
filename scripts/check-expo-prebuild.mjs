import { spawnSync } from "node:child_process";
import { appendFileSync, globSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { EXPO_DIST_TAGS_URL, latestSdk, nativeFileProblems, newestTestedSdk, watchVerdict } from "./expo-prebuild-watch.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(REPO_ROOT, "src", "__tests__", "fixtures");
const PLUGIN = "@aetherpush/expo-code-push-plugin";
const SDK = "@aetherpush/react-native-code-push";
const APP_ID = "com.aetherpush.prebuildwatch";
const REQUEST_TIMEOUT_MS = 30_000;
const REQUEST_ATTEMPTS = 3;
const REQUEST_BACKOFF_MS = 5_000;

const { values: options } = parseArgs({ options: { sdk: { type: "string" } } });

function exitStatus(command, args, cwd) {
  const env = { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" };
  return spawnSync(command, args, { cwd, stdio: "inherit", env }).status;
}

function run(command, args, cwd) {
  const status = exitStatus(command, args, cwd);
  if (status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with ${status}`);
  }
}

async function readDistTags() {
  const response = await fetch(EXPO_DIST_TAGS_URL, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`GET ${EXPO_DIST_TAGS_URL} answered ${response.status}`);
  }
  return response.json();
}

async function readLatestSdk() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return latestSdk(await readDistTags());
    } catch (error) {
      if (attempt >= REQUEST_ATTEMPTS) {
        throw error;
      }
      console.log(`attempt ${attempt} of ${REQUEST_ATTEMPTS} failed: ${error.message}`);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, REQUEST_BACKOFF_MS * attempt));
    }
  }
}

function packPlugin(destination) {
  run("npm", ["pack", "--pack-destination", destination], REPO_ROOT);
  const tarball = readdirSync(destination).find((name) => name.endsWith(".tgz"));
  return join(destination, tarball);
}

function createApp(workDirectory, sdk, pluginTarball) {
  run("npx", ["--yes", "create-expo-app@latest", "app", "--template", `blank@sdk-${sdk}`, "--yes"], workDirectory);
  const app = join(workDirectory, "app");
  run("npm", ["install", `${SDK}@latest`, pluginTarball], app);

  const manifestPath = join(app, "app.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.expo.ios = { ...manifest.expo.ios, bundleIdentifier: APP_ID };
  manifest.expo.android = { ...manifest.expo.android, package: APP_ID };
  const props = { iosDeploymentKey: "prebuild-watch-ios", androidDeploymentKey: "prebuild-watch-android" };
  manifest.expo.plugins = [...(manifest.expo.plugins ?? []), [PLUGIN, props]];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return app;
}

function assertInstalledSdk(app, sdk) {
  const { version } = JSON.parse(readFileSync(join(app, "node_modules", "expo", "package.json"), "utf8"));
  if (!version.startsWith(`${sdk}.`)) {
    throw new Error(`the app runs expo ${version}, not SDK ${sdk}`);
  }
  console.log(`app: expo ${version}`);
}

function readMatches(app, pattern) {
  return globSync(pattern, { cwd: app })
    .map((path) => readFileSync(join(app, path), "utf8"))
    .join("\n");
}

function readNativeFiles(app) {
  return {
    swiftFiles: globSync("ios/app/*.swift", { cwd: app }).map((path) => ({
      name: basename(path),
      contents: readFileSync(join(app, path), "utf8"),
    })),
    infoPlist: readMatches(app, "ios/app/Info.plist"),
    mainApplication: readMatches(app, "android/app/src/main/java/**/MainApplication.kt"),
    appBuildGradle: readMatches(app, "android/app/build.gradle"),
    stringsXml: readMatches(app, "android/app/src/main/res/values/strings.xml"),
  };
}

function prebuildProblems(app) {
  const status = exitStatus("npx", ["expo", "prebuild", "--no-install", "--clean"], app);
  return status === 0 ? nativeFileProblems(readNativeFiles(app)) : [`expo prebuild exited with ${status}`];
}

function writeStepSummary(title, text) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${title}\n\n${text}\n`);
  }
}

async function main() {
  const sdk = options.sdk === undefined ? await readLatestSdk() : Number(options.sdk);
  const workDirectory = mkdtempSync(join(tmpdir(), "expo-prebuild-watch-"));
  const app = createApp(workDirectory, sdk, packPlugin(workDirectory));
  assertInstalledSdk(app, sdk);

  const newestTested = newestTestedSdk(readdirSync(FIXTURES));
  const { failed, summary } = watchVerdict({ sdk, newestTested, problems: prebuildProblems(app) });
  console.log(summary);
  writeStepSummary(failed ? "Expo SDK check failed" : "Expo SDK check passed", summary);
  if (failed) {
    console.log(`::error title=Expo SDK ${sdk} needs work::${summary}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  writeStepSummary("Expo SDK check could not finish", error.message);
  console.log(`::error title=Expo SDK check could not finish::${error.message}`);
  process.exitCode = 2;
});
