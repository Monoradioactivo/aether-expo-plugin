import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { latestSdk, nativeFileProblems, newestTestedSdk, watchVerdict } from "./expo-prebuild-watch.mjs";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "__tests__", "fixtures");

const wired = {
  swiftFiles: [
    { name: "AppDelegate.swift", contents: "    return CodePush.bundleURL()\n" },
    { name: "SceneDelegate.swift", contents: "class SceneDelegate: ExpoAppSceneDelegate {}\n" },
  ],
  infoPlist: "<key>CodePushDeploymentKey</key>",
  mainApplication: "jsBundleFilePath = CodePush.getJSBundleFile()",
  appBuildGradle: 'apply from: "../../node_modules/@aetherpush/react-native-code-push/android/codepush.gradle"',
  stringsXml: '<string name="CodePushDeploymentKey" moduleConfig="true">key</string>',
};

test("the SDK is the major version of npm's latest expo", () => {
  assert.equal(latestSdk({ latest: "58.1.4", next: "59.0.5" }), 58);
});

test("dist-tags without a stable latest are an error, not a silent pass", () => {
  for (const tags of [null, undefined, {}, { latest: "" }, { latest: 58 }, { latest: "59.0.0-preview.1" }]) {
    assert.throws(() => latestSdk(tags), /no stable latest version/);
  }
});

test("the newest tested SDK comes from the AppDelegate fixtures and compares as a number", () => {
  assert.equal(newestTestedSdk(["AppDelegate-sdk99.swift", "AppDelegate-sdk100.swift", "MainApplication-sdk101.kt"]), 100);
});

test("a fixtures folder without templates is an error", () => {
  assert.throws(() => newestTestedSdk(["mlDsaPublicKeys.ts"]), /no AppDelegate/);
});

test("the newest SDK with an AppDelegate fixture has its Android fixtures too", () => {
  const names = readdirSync(FIXTURES);
  const newest = newestTestedSdk(names);
  assert.ok(newest >= 58);
  assert.ok(names.includes(`MainApplication-sdk${newest}.kt`));
  assert.ok(names.includes(`app-build.gradle-sdk${newest}`));
});

test("wired native files have no problems", () => {
  assert.deepEqual(nativeFileProblems(wired), []);
});

test("each missing piece of wiring is named", () => {
  const cases = [
    [{ swiftFiles: [{ name: "AppDelegate.swift", contents: "" }] }, /no Swift file returns CodePush\.bundleURL/],
    [{ infoPlist: "" }, /Info\.plist has no CodePushDeploymentKey/],
    [{ mainApplication: "" }, /MainApplication\.kt does not call/],
    [{ appBuildGradle: "" }, /does not apply codepush\.gradle/],
    [{ stringsXml: "" }, /strings\.xml has no CodePushDeploymentKey/],
  ];
  for (const [change, expected] of cases) {
    const problems = nativeFileProblems({ ...wired, ...change });
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  }
});

test("a second Swift file that loads the embedded bundle is a problem", () => {
  const sceneDelegate = {
    name: "SceneDelegate.swift",
    contents: 'return Bundle.main.url(forResource: "main", withExtension: "jsbundle")',
  };
  const problems = nativeFileProblems({ ...wired, swiftFiles: [wired.swiftFiles[0], sceneDelegate] });
  assert.deepEqual(problems, ["SceneDelegate.swift still loads the embedded jsbundle"]);
});

test("a tested SDK whose prebuild is wired passes", () => {
  assert.equal(watchVerdict({ sdk: 58, newestTested: 58, problems: [] }).failed, false);
});

test("an SDK newer than the fixtures fails even when its prebuild is wired", () => {
  const verdict = watchVerdict({ sdk: 59, newestTested: 58, problems: [] });
  assert.equal(verdict.failed, true);
  assert.match(verdict.summary, /^Expo SDK 59: the newest SDK this repository tests is 58$/);
});

test("a failed prebuild and an untested SDK are both reported", () => {
  const verdict = watchVerdict({ sdk: 59, newestTested: 58, problems: ["expo prebuild exited with 1"] });
  assert.equal(verdict.failed, true);
  assert.match(verdict.summary, /exited with 1; the newest SDK/);
});
