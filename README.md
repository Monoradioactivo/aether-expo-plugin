# @aetherpush/expo-code-push-plugin

Expo config plugin for [@aetherpush/react-native-code-push](https://www.npmjs.com/package/@aetherpush/react-native-code-push). It configures the native side of an Expo app during `expo prebuild`, so you can ship over-the-air updates with Aether without editing native code by hand.

## Requirements

- `@aetherpush/react-native-code-push` 1.2.1 or newer. Older versions send a broken header through the strict fetch that Expo ships, so update checks fail.
- Expo SDK 53 or newer. Prebuild is tested on SDK 53 to 58. On SDK 58, use `@aetherpush/react-native-code-push` 1.6.0 or newer, the first release tested on its React Native version, 0.88, and leave `experiments.swiftPackageManager` off: the SDK installs through CocoaPods only. The native SDK itself supports React Native 0.76 and newer, but this plugin needs the Swift AppDelegate template that Expo introduced in SDK 53. On older projects, follow the manual setup in the [@aetherpush/react-native-code-push](https://www.npmjs.com/package/@aetherpush/react-native-code-push) README instead.
- A development build or a prebuild workflow. The plugin changes native files, so it does not work in Expo Go.
- expo-updates must not be active. Aether and expo-updates both want to control which JS bundle the app loads, and they cannot do that at the same time. Uninstall expo-updates, or set `updates.enabled` to `false` in your app config. Prebuild fails with a clear error if an active expo-updates install is found.

## Install

```sh
npx expo install @aetherpush/expo-code-push-plugin @aetherpush/react-native-code-push
```

## Use

Add the plugin to your app config and pass your deployment keys:

```json
{
  "expo": {
    "plugins": [
      [
        "@aetherpush/expo-code-push-plugin",
        {
          "iosDeploymentKey": "your-ios-deployment-key",
          "androidDeploymentKey": "your-android-deployment-key"
        }
      ]
    ]
  }
}
```

Then run prebuild and build a development client:

```sh
npx expo prebuild
npx expo run:ios
npx expo run:android
```

To ship an over-the-air update to a built app, follow [docs/RELEASING.md](./docs/RELEASING.md).

## Props

| Prop | Type | Required | Description |
| --- | --- | --- | --- |
| `iosDeploymentKey` | `string` | yes | Deployment key for the iOS app. Must differ from `androidDeploymentKey` (one Aether app per platform). |
| `androidDeploymentKey` | `string` | yes | Deployment key for the Android app. Must differ from `iosDeploymentKey` (one Aether app per platform). |
| `serverUrl` | `string` | no | Aether server URL. When omitted, the SDK uses `https://api.aetherpush.com/`. |
| `publicKey` | `string` | no | PEM public key for code signing: RSA of at least 2048 bits, or ML-DSA-65. When set, the SDK only installs updates whose bundle carries a valid signature, so release with the matching `--privateKeyPath`. A release signed with an ML-DSA-65 key alone also needs `--allowPostQuantumOnly`. If your app is already in the stores, do not replace its key: installed apps still need releases signed with the old one. |
| `additionalPublicKeys` | `string[]` | no | More PEM public keys, one per entry. Needs `publicKey`, and version 1.1.0 or newer of this plugin: older versions ignore the prop. See [Signing with more than one key](#signing-with-more-than-one-key). |

### Signing with more than one key

An update installs only when, for every algorithm the app holds a key for, the release carries a valid signature from one of those keys. An app with an RSA key and an ML-DSA-65 key rejects a release signed with RSA alone. That covers every release you signed before you had the second key, so the new app cannot install them, not even after a rollback or a promotion. If your app is already in the stores, sign releases with both keys before you ship the first build that holds the ML-DSA-65 key. [docs/RELEASING.md](./docs/RELEASING.md#signing-with-two-keys) has the order.

With two RSA keys, pass the private key that your installed apps verify as the first `--privateKeyPath`. SDK versions before 1.4.0 check only that signature.

```json
{
  "publicKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
  "additionalPublicKeys": ["-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"]
}
```

| Keys | Minimum `@aetherpush/react-native-code-push` |
| --- | --- |
| One RSA key | 1.2.1 |
| `additionalPublicKeys` with RSA keys only | 1.4.0 |
| Any ML-DSA-65 key, in either prop | 1.5.0 |

Prebuild fails when a key is not valid, and when the keys need SDK 1.4.0 or 1.5.0 and the installed one is older. It warns when `publicKey` is set but undefined, for example from a missing environment variable, because an app without a key installs updates without checking their signature.

To remove a key, delete it from the props and run `npx expo prebuild --clean`. This only changes the builds you make afterwards. Keep signing with the private key for as long as an installed app holds its public key.

Without `--clean`, Expo SDK 53 to 56 reuse the native folders they find, and so do SDK 57 and 58 with `--no-clean`. A prebuild that reuses them fails when `AetherAdditionalPublicKeys` is still there but the prop is gone, and on Android up to SDK 57 also when the old `CodePushPublicKey` is. On iOS, and on Android with SDK 58, an old `CodePushPublicKey` stays without an error, and the app keeps verifying with it.

### Where is serverPathMode?

`serverPathMode` is a JavaScript option, not native configuration, so this plugin cannot set it. Pass it to the SDK in your code:

```js
codePush({ serverPathMode: 'aether' })(App);
```

The default is `'aether'`. Use `'codepush-legacy'` only if your server needs the old CodePush paths.

## What the plugin changes

On iOS:

- Writes `CodePushDeploymentKey` (plus `CodePushServerURL` and `CodePushPublicKey` when you set them) to `Info.plist`. With `additionalPublicKeys`, the first RSA key goes to `CodePushPublicKey` and the others to the `AetherAdditionalPublicKeys` array.
- Adds `import CodePush` to `AppDelegate.swift` and makes `bundleURL()` return `CodePush.bundleURL()` in release builds. Debug builds keep loading from Metro.

On Android:

- Writes `CodePushDeploymentKey` (plus `CodePushServerUrl` and `CodePushPublicKey` when you set them) to `res/values/strings.xml`. `additionalPublicKeys` are split the same way, with `AetherAdditionalPublicKeys` as a `string-array`.
- Adds the CodePush import to `MainApplication.kt` and wires `CodePush.getJSBundleFile()` into bundle resolution. On SDK 55 and newer it passes `jsBundleFilePath` to `getDefaultReactHost`. On SDK 53 and 54 it adds a `getJSBundleFile()` override to the `DefaultReactNativeHost`.
- Applies the SDK's `codepush.gradle` at the end of `app/build.gradle`, which records the binary build time the SDK needs to detect new app builds.

The plugin edits the files that `expo prebuild` generates from the Expo template. If your project has a custom AppDelegate or MainApplication that no longer matches the template, the plugin stops with an error that tells you what to wire manually.

## License

MIT
