// Reproducible iOS project setup (shared by every game; run from the game's root). ios/ is gitignored: it is generated here,
// on the build machine, so everything custom about it lives in tracked files:
//   the game's   config/ios/app.json    { "adMobAppId": "ca-app-pub-…~…", "trackingMessage": "…" }
//                config/ios/icon.png    1024 x 1024, no transparency (optional here, required for the store)
//                config/ios/splash.png  2732 x 2732 (optional)
//   GBEngine's   ios-app/PrivacyInfo.xcprivacy, ios/Sources (native code), and this script
//
//   node node_modules/@gamebase/gbengine/scripts/ios-config.mjs <dev|prod>
//
// Run the web build and `npx cap sync ios` afterwards. Safe to run again.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.argv[2];
if (env !== 'dev' && env !== 'prod') {
    console.error('Usage: node node_modules/@gamebase/gbengine/scripts/ios-config.mjs <dev|prod>');
    process.exit(1);
}
const engine = join(dirname(fileURLToPath(import.meta.url)), '..');
const plist = createRequire(join(process.cwd(), 'package.json'))('plist'); // a dependency of @capacitor/cli
const app = JSON.parse(readFileSync('config/ios/app.json', 'utf8'));
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const [maj, min, pat] = version.split('.').map(Number);
const buildNumber = maj * 10000 + min * 100 + pat; // the same number as Android's versionCode

// 1. Generate the native project the first time.
if (!existsSync('ios/App')) {
    if (!existsSync('dist/index.html')) {
        mkdirSync('dist', { recursive: true });
        writeFileSync('dist/index.html', '<!doctype html><title>placeholder</title>');
    }
    const r = spawnSync('npx', ['cap', 'add', 'ios', '--packagemanager', 'SPM'], { stdio: 'inherit', shell: true });
    if (r.status !== 0) {
        rmSync('ios', { recursive: true, force: true });
        console.error('`npx cap add ios` failed');
        process.exit(r.status ?? 1);
    }
}

// 2. Info.plist.
const infoPath = 'ios/App/App/Info.plist';
const info = plist.parse(readFileSync(infoPath, 'utf8'));
info.ITSAppUsesNonExemptEncryption = false;            // only standard HTTPS: skips the export question on every upload
info.UIStatusBarHidden = true;                         // full screen, like the Android app's immersive mode
info.UIViewControllerBasedStatusBarAppearance = false;
if (app.adMobAppId) {
    info.GADApplicationIdentifier = app.adMobAppId;
} else {
    // the ad SDK stops the app at launch without an ID: Google's public sample ID, for test builds only
    if (env === 'prod') { console.error('config/ios/app.json has no adMobAppId: a release build needs it.'); process.exit(1); }
    info.GADApplicationIdentifier = 'ca-app-pub-3940256099942544~1458002511';
}
info.NSUserTrackingUsageDescription = app.trackingMessage || 'This lets the ads you see be more relevant to you.';
info.SKAdNetworkItems = [{ SKAdNetworkIdentifier: 'cstr6suwn9.skadnetwork' }]; // Google's
if (env === 'dev') {                                   // test builds: the crash log can be opened in the Files app
    info.UIFileSharingEnabled = true;
    info.LSSupportsOpeningDocumentsInPlace = true;
} else {
    delete info.UIFileSharingEnabled;
    delete info.LSSupportsOpeningDocumentsInPlace;
}
writeFileSync(infoPath, plist.build(info));

// 3. The Xcode project: version numbers, and the privacy manifest as a resource of the app.
const projectPath = 'ios/App/App.xcodeproj/project.pbxproj';
let project = readFileSync(projectPath, 'utf8')
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${buildNumber};`);
copyFileSync(join(engine, 'ios-app/PrivacyInfo.xcprivacy'), 'ios/App/App/PrivacyInfo.xcprivacy');
if (!project.includes('PrivacyInfo.xcprivacy')) {
    const ref = '6B0000000000000000000001', file = '6B0000000000000000000002';
    const add = (anchor, text) => {
        const found = project.match(anchor);
        if (!found) { console.error(`project.pbxproj has changed shape: nothing matches ${anchor}`); process.exit(1); }
        project = project.replace(anchor, `${found[0]}${text}`);
    };
    add(/\/\* Begin PBXBuildFile section \*\/\n/, `\t\t${ref} /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = ${file} /* PrivacyInfo.xcprivacy */; };\n`);
    add(/\/\* Begin PBXFileReference section \*\/\n/, `\t\t${file} /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = "<group>"; };\n`);
    add(/\/\* App \*\/ = \{\s*isa = PBXGroup;\s*children = \(\n/, `\t\t\t\t${file} /* PrivacyInfo.xcprivacy */,\n`);
    add(/isa = PBXResourcesBuildPhase;[\s\S]*?files = \(\n/, `\t\t\t\t${ref} /* PrivacyInfo.xcprivacy in Resources */,\n`);
}
writeFileSync(projectPath, project);

// (trial) AdMob interstitials are presented from nil, so the SDK picks the view controller itself, not from Capacitor's: an answer to image ads coming up black.
const interstitial = 'node_modules/@capacitor-community/admob/ios/Sources/AdMobPlugin/Interstitial/AdInterstitialExecutor.swift';
if (existsSync(interstitial)) {
    const swift = readFileSync(interstitial, 'utf8');
    const patched = swift.replace('ad.present(from: rootViewController)', 'ad.present(from: nil)');
    if (!patched.includes('ad.present(from: nil)')) { console.error('the AdMob plugin has changed shape: no interstitial present() to patch'); process.exit(1); }
    writeFileSync(interstitial, patched);
    console.log('AdMob interstitial: presented from nil');
}

// 4. Icon and splash screen.
const assets = 'ios/App/App/Assets.xcassets';
if (existsSync('config/ios/icon.png')) copyFileSync('config/ios/icon.png', `${assets}/AppIcon.appiconset/AppIcon-512@2x.png`);
else console.warn('WARNING: config/ios/icon.png is missing: the app keeps Capacitor\'s placeholder icon (the App Store rejects it).');
if (existsSync('config/ios/splash.png')) {
    for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
        copyFileSync('config/ios/splash.png', `${assets}/Splash.imageset/${name}`);
    }
}
console.log(`ios/ configured for ${env}: ${version} (build ${buildNumber})`);
