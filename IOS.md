# iOS (iPhone / iPad) support

Shared by every game. A game holds only its own values; `ios/` is generated on the build machine and gitignored.

## What GBEngine provides
- `scripts/ios-config.mjs <dev|prod>`: creates `ios/` and applies the settings, version numbers, privacy manifest, icon and splash.
- `ios/Sources` + `Package.swift`: native code (`DeviceStats`: device, memory, crash log). Capacitor loads it because GBEngine is
  a dependency of the game.
- `src/systems/apple.js`: `isAppleApp()`, `canQuitApp()`, `googleSignInAvailable()`. The settings and login screens already hide
  Google sign-in on Apple.
- `AdService`: Google's iOS test units by default, and the tracking permission question.
- `.github/workflows/ios.yml`: the build on a GitHub Mac.

## What a game adds
1. `npm install @capacitor/ios` (same major.minor as `@capacitor/android`).
2. `capacitor.config.json`: `"ios": { "includePlugins": [...] }` listing its plugins, **including `@gamebase/gbengine`** and leaving
   out `@capacitor-firebase/authentication` (Google sign-in).
3. `config/ios/app.json` (`adMobAppId`, `trackingMessage`), `config/ios/icon.png`, optionally `splash.png`.
4. iOS ad unit IDs, passed to `AdService.configure()` when `isAppleApp()`.
5. `.github/workflows/ios.yml`:

```yaml
name: iOS
on:
  workflow_dispatch:
  push:
    branches: [ios-support]
jobs:
  ios:
    uses: greenboxent/GBEngine/.github/workflows/ios.yml@main
    with:
      upload: true            # leave out to only compile
    secrets:
      ASC_KEY_ID: ${{ secrets.ASC_KEY_ID }}
      ASC_ISSUER_ID: ${{ secrets.ASC_ISSUER_ID }}
      ASC_KEY_P8: ${{ secrets.ASC_KEY_P8 }}
      APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
```

For the upload: register the bundle ID, create the app in App Store Connect, make a Team API key with the **Admin** role, and
put it in the game repository's Actions secrets under those four names.

## Image interstitials can come up black

On iOS the Google test image ad is drawn 0 wide (black, only the countdown bar and close button) when the picture has to be sized by its height: always on a sideways iPhone SE. It is inside the ad page, not the app. Video ads are not affected: if live ads do it, set the iOS interstitial ad unit to video only in AdMob. (Turning the screen upright for ads was tried and removed: it upset the screen underneath.)

## Capacitor 9

GBEngine needs Capacitor 9 (iOS 16, Android 8, Xcode 27: the workflow builds on `xcode-27`). A game still on Capacitor 8 stays on the tag `capacitor-8`.
