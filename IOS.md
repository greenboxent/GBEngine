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
```
