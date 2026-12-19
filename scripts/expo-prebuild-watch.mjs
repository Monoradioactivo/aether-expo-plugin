const STABLE_VERSION = /^(\d+)\.\d+\.\d+$/;
const TEMPLATE_FIXTURE = /^AppDelegate-sdk(\d+)\.swift$/;

const CODEPUSH_BUNDLE_URL = "return CodePush.bundleURL()";
const EMBEDDED_BUNDLE = 'withExtension: "jsbundle"';
const CODEPUSH_BUNDLE_FILE = "CodePush.getJSBundleFile()";
const CODEPUSH_GRADLE = "@aetherpush/react-native-code-push/android/codepush.gradle";
const DEPLOYMENT_KEY = "CodePushDeploymentKey";

export const EXPO_DIST_TAGS_URL = "https://registry.npmjs.org/-/package/expo/dist-tags";

export function latestSdk(distTags) {
  const latest = distTags?.latest;
  const match = STABLE_VERSION.exec(typeof latest === "string" ? latest : "");
  if (!match) {
    throw new Error(`npm dist-tags carry no stable latest version of expo: ${JSON.stringify(latest ?? null)}`);
  }
  return Number(match[1]);
}

export function newestTestedSdk(fixtureNames) {
  const sdks = fixtureNames.flatMap((name) => {
    const match = TEMPLATE_FIXTURE.exec(name);
    return match ? [Number(match[1])] : [];
  });
  if (sdks.length === 0) {
    throw new Error("no AppDelegate-sdk<version>.swift fixture found");
  }
  return Math.max(...sdks);
}

export function nativeFileProblems({ swiftFiles, infoPlist, mainApplication, appBuildGradle, stringsXml }) {
  const problems = [];
  if (!swiftFiles.some(({ contents }) => contents.includes(CODEPUSH_BUNDLE_URL))) {
    problems.push("no Swift file returns CodePush.bundleURL()");
  }
  for (const { name, contents } of swiftFiles) {
    if (contents.includes(EMBEDDED_BUNDLE)) {
      problems.push(`${name} still loads the embedded jsbundle`);
    }
  }
  if (!infoPlist.includes(DEPLOYMENT_KEY)) {
    problems.push(`Info.plist has no ${DEPLOYMENT_KEY}`);
  }
  if (!mainApplication.includes(CODEPUSH_BUNDLE_FILE)) {
    problems.push(`MainApplication.kt does not call ${CODEPUSH_BUNDLE_FILE}`);
  }
  if (!appBuildGradle.includes(CODEPUSH_GRADLE)) {
    problems.push("app/build.gradle does not apply codepush.gradle");
  }
  if (!stringsXml.includes(DEPLOYMENT_KEY)) {
    problems.push(`strings.xml has no ${DEPLOYMENT_KEY}`);
  }
  return problems;
}

export function watchVerdict({ sdk, newestTested, problems }) {
  const failures = [...problems];
  if (sdk > newestTested) {
    failures.push(`the newest SDK this repository tests is ${newestTested}`);
  }
  return {
    failed: failures.length > 0,
    summary: failures.length > 0 ? `Expo SDK ${sdk}: ${failures.join("; ")}` : `Expo SDK ${sdk}: prebuild wires CodePush on iOS and Android`,
  };
}
