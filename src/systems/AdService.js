/**
 * @module systems/AdService
 */

import { AdMob, InterstitialAdPluginEvents, RewardAdPluginEvents } from '@capacitor-community/admob';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Settings } from './SettingsManager.js';
import { SoundManager } from './SoundManager.js';

// ---------------------------------------------------------------------------
// Ad Unit IDs
// Replace with production IDs from the AdMob console before release.
// ---------------------------------------------------------------------------
const APPLE = Capacitor.getPlatform() === 'ios';
const AD_UNITS = {
    // Google's official test interstitial — safe during development (iOS has its own test units)
    interstitial: APPLE ? 'ca-app-pub-3940256099942544/4411468910' : 'ca-app-pub-3940256099942544/1033173712',
    // Google's official test rewarded video — safe during development
    rewarded:     APPLE ? 'ca-app-pub-3940256099942544/1712485313' : 'ca-app-pub-3940256099942544/5224354917',
    // ── Production IDs (fill in before release) ──────────────────────────
    // interstitial: 'ca-app-pub-4949919190549446/5448525574',
    // rewarded:     'ca-app-pub-4949919190549446/2567211360',
};

// UMP consent state. Module-level so it needs no constructor fields.
let consentDebug = {};
let privacyOptionsRequired = false;
const CONSENT_INFO_TIMEOUT_MS = 10000;

// iOS: an ad loaded in the background while a game was running came up as a black screen with only its close button (every
// one after the first, on an iPhone SE), while ads loaded just before they were shown all drew. So on Apple devices the ad is
// loaded when it is asked for, waiting at most this long.
const FRESH_LOAD_TIMEOUT_MS = 6000;
const inTime = load => Promise.race([load, new Promise(resolve => setTimeout(resolve, FRESH_LOAD_TIMEOUT_MS))]);

// iOS: a full-screen ad shown with the phone sideways comes up black with only its close button (iPhone SE), and draws
// properly upright. So the screen is turned upright for the ad and let go again when it closes. Needs
// @capacitor/screen-orientation in the game (and in capacitor.config.json ios.includePlugins); without it nothing turns.
// (An iPad that allows multitasking ignores this.)
const Orientation = APPLE ? registerPlugin('ScreenOrientation') : null;
const TURN_MS = 600;
let turned = false;
async function turnUpright() {
    if (!Orientation || window.innerWidth <= window.innerHeight) return;
    try {
        await Orientation.lock({ orientation: 'portrait' });
        turned = true;
        console.log('[AdService] turned upright for the ad');
        await new Promise(resolve => setTimeout(resolve, TURN_MS));
    } catch (e) {
        console.warn('[AdService] could not turn the screen:', e?.message ?? e);
    }
}
function letTurn() {
    if (!turned) return;
    turned = false;
    Orientation.unlock().catch(e => console.warn('[AdService] could not release the screen:', e?.message ?? e));
}

// ---------------------------------------------------------------------------
// AdService singleton
// ---------------------------------------------------------------------------

/**
 * Singleton service wrapping `@capacitor-community/admob` v8.
 *
 * Provides interstitial and rewarded video ads with automatic pre-loading.
 * Uses Google test IDs by default — call `configure()` before `initialize()`
 * to set production unit IDs.
 *
 * Ad Unit IDs: test IDs (Google's official test unit IDs) are used by default.
 * Replace `AD_UNITS` at the top of this file with your production IDs from the
 * AdMob console before releasing, and set `isTesting: false` in
 * `capacitor.config.json`.
 *
 * Silently no-ops on web (non-native) platforms so you can run in the browser
 * during development without any configuration.
 *
 * @example
 * // Once at app startup (e.g. BootScene.create):
 * await AdService.initialize();
 *
 * // Show interstitial (fire-and-forget, safe on non-Android):
 * await AdService.showInterstitial();
 *
 * // Show rewarded ad and wait for the result:
 * const rewarded = await AdService.showRewarded();
 * if (rewarded) { // grant reward }
 *
 * // Check if a rewarded ad is loaded before showing the "Watch Ad" button:
 * if (AdService.rewardedReady) { // show button }
 */
class AdServiceClass {

    /**
     * Do not instantiate directly — use the exported `AdService` singleton.
     */
    constructor() {
        this._initialized       = false;
        this._interstitialReady = false;
        this._interstitialLoading = null;
        this._rewardedReady     = false;
        /** Only show interstitials at or above this level */
        this._minLevel          = 9;
        /** Tag ads as child-directed (COPPA). Set via configure(). */
        this._childDirected     = false;
    }

    // -------------------------------------------------------------------------
    // Configure (call before initialize)
    // -------------------------------------------------------------------------

    /**
     * Override the default (test) ad unit IDs with production IDs.
     * Call this before AdService.initialize() in your BootScene.
     *
     * @param {object} ids  Ad unit IDs and configuration flags.
     * @param {string} [ids.interstitial] - Interstitial ad unit ID.
     * @param {string} [ids.rewarded] - Rewarded ad unit ID.
     * @param {boolean} [ids.childDirected] - Tag ads as child-directed (COPPA).
     * @param {object} [ids.consentDebug] - Test-only UMP overrides, passed to
     *   `AdMob.requestConsentInfo` (`debugGeography`, `testDeviceIdentifiers`).
     *   Use `debugGeography: 1` (EEA) with a test device ID to force the form.
     */
    configure(ids = {}) {
        if (ids.interstitial)              AD_UNITS.interstitial = ids.interstitial;
        if (ids.rewarded)                  AD_UNITS.rewarded     = ids.rewarded;
        if (ids.childDirected !== undefined) this._childDirected = ids.childDirected;
        if (ids.consentDebug)              consentDebug          = ids.consentDebug;
    }

    // -------------------------------------------------------------------------
    // Initialize
    // -------------------------------------------------------------------------

    /**
     * Gather EEA/UK/Swiss consent through Google's User Messaging Platform
     * (UMP), showing the GDPR message configured in AdMob when one is needed.
     * Runs before the ad SDK starts, as Google requires.
     *
     * Never throws: if the consent request fails (e.g. offline) the SDK falls
     * back to the consent state UMP cached from a previous launch.
     *
     * @private
     * @returns {Promise<boolean>} false only when UMP says ads must not be requested
     */
    async _gatherConsent() {
        try {
            const timeout = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('requestConsentInfo timeout')), CONSENT_INFO_TIMEOUT_MS));
            let info = await Promise.race([
                AdMob.requestConsentInfo({ ...consentDebug, tagForUnderAgeOfConsent: this._childDirected }),
                timeout,
            ]);
            // No timeout on the form: it waits for the player to answer.
            if (info.status === 'REQUIRED' && info.isConsentFormAvailable) {
                info = await AdMob.showConsentForm();
            }
            privacyOptionsRequired = info.privacyOptionsRequirementStatus === 'REQUIRED';
            return info.canRequestAds !== false;
        } catch (e) {
            console.warn('[AdService] consent request failed:', e?.message ?? e);
            return true;
        }
    }

    /**
     * Whether the player must be offered a way to change their consent
     * (EEA/UK/Switzerland). Show a "Privacy options" button only when true.
     * Valid after `initialize()` has run.
     *
     * @returns {boolean}
     */
    get privacyOptionsRequired() {
        return privacyOptionsRequired;
    }

    /**
     * Re-open the UMP privacy options form so the player can change or
     * withdraw consent. Silent no-op on web or when the form is unavailable.
     *
     * @returns {Promise<void>}
     */
    async showPrivacyOptions() {
        if (!this.isNative) return;
        try {
            await AdMob.showPrivacyOptionsForm();
        } catch (e) {
            console.warn('[AdService] showPrivacyOptionsForm failed:', e?.message ?? e);
        }
    }

    /**
     * Gather consent, initialize the AdMob SDK and preload both ad types.
     * Call once during BootScene (or before any ad is needed).
     * Safe to call on non-Android — will silently no-op.
     *
     * @returns {Promise<void>}
     */
    async initialize() {
        if (this._initialized || !this.isNative) return;
        if (!await this._gatherConsent()) {
            console.warn('[AdService] consent not granted; ads not initialized');
            return;
        }
        await this._askToTrack();
        try {
            const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('AdMob init timeout')), 5000));
            await Promise.race([AdMob.initialize(), timeout]);
            this._initialized = true;
            console.log('[AdService] initialized');
            // The next interstitial is loaded once the one on screen is gone, never while it is up: the iOS plugin keeps one ad
            // per unit ID, so a load during a show replaced the ad being watched (a blank ad with only a close button), and
            // closing that one then threw the new one away or was never reported (no more ads).
            const next = () => { letTurn(); if (!APPLE) this._preloadInterstitial(); };
            AdMob.addListener(InterstitialAdPluginEvents.Dismissed, next);
            AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, next);
            AdMob.addListener(RewardAdPluginEvents.Dismissed, letTurn);
            AdMob.addListener(RewardAdPluginEvents.FailedToShow, letTurn);
            // Kick off pre-loading in parallel — don't await so boot isn't delayed
            if (!APPLE) this._preloadInterstitial();
            this._preloadRewarded();
        } catch (e) {
            // Silently swallowed on browser / non-Android
            console.warn('[AdService] initialize failed (not Android?):', e?.message ?? e);
        }
    }

    /**
     * iOS: ask once for permission to track (App Tracking Transparency) before the ad SDK starts. Ads still show when it
     * is refused, only less personal ones. Not asked for child-directed games.
     * @private
     * @returns {Promise<void>}
     */
    async _askToTrack() {
        if (Capacitor.getPlatform() !== 'ios' || this._childDirected) return;
        try {
            const { status } = await AdMob.trackingAuthorizationStatus();
            if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
        } catch (e) {
            console.warn('[AdService] tracking permission request failed:', e?.message ?? e);
        }
    }

    // -------------------------------------------------------------------------
    // Interstitial
    // -------------------------------------------------------------------------

    /**
     * Pre-loads an interstitial ad into the AdMob cache.
     * Called automatically after initialization and after each show.
     * @private
     * @returns {Promise<void>}
     */
    async _preloadInterstitial() {
        if (!this._initialized) return;
        this._interstitialLoading ??= this._loadInterstitial().finally(() => { this._interstitialLoading = null; });
        return this._interstitialLoading;
    }

    /** @private */
    async _loadInterstitial() {
        try {
            await AdMob.prepareInterstitial({ adId: AD_UNITS.interstitial, tagForChildDirectedTreatment: this._childDirected });
            this._interstitialReady = true;
            console.log('[AdService] interstitial ready');
        } catch (e) {
            console.warn('[AdService] prepareInterstitial failed:', e?.message ?? e);
            this._interstitialReady = false;
        }
    }

    /**
     * Show an interstitial ad. The next one is preloaded when this one closes.
     * With none loaded (the last load failed) nothing is shown and a load is tried again.
     * Only shows when level >= MIN_LEVEL (default 9). Pass level=0 to bypass
     * the level check entirely.
     * Silent no-op when not on Android or no ad is loaded.
     *
     * @param {number} [level=0] - Current game level; use 0 to skip level check
     * @returns {Promise<void>}
     */
    async showInterstitial(level = 0) {
        if (Settings.adsRemoved) return;
        if (level > 0 && level < this._minLevel) return;
        if (!this._initialized) return;
        await turnUpright(); // (before the load, so the ad asked for is an upright one)
        if (APPLE) await inTime(this._preloadInterstitial());
        if (!this._interstitialReady) {
            letTurn();
            if (!APPLE) this._preloadInterstitial();
            return;
        }
        this._interstitialReady = false;
        const sm = SoundManager.getInstance();
        if (sm) sm.pauseMusic();
        try {
            // 10s timeout guards against AdMob hanging after lifecycle events
            // (e.g. billing sheet returning) which would freeze level transitions.
            const timeout = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('showInterstitial timeout')), 10000));
            await Promise.race([AdMob.showInterstitial(), timeout]);
        } catch (e) {
            console.warn('[AdService] showInterstitial failed:', e?.message ?? e);
            letTurn();
            if (!APPLE) this._preloadInterstitial(); // nothing came up, so no close event will ask for the next one
        } finally {
            if (sm) sm.resumeMusic();
        }
    }

    // -------------------------------------------------------------------------
    // Rewarded
    // -------------------------------------------------------------------------

    /**
     * Pre-loads a rewarded video ad into the AdMob cache.
     * Called automatically after initialization and after each show.
     * @private
     * @returns {Promise<void>}
     */
    async _preloadRewarded() {
        if (!this._initialized) return;
        try {
            await AdMob.prepareRewardVideoAd({ adId: AD_UNITS.rewarded, tagForChildDirectedTreatment: this._childDirected });
            this._rewardedReady = true;
            console.log('[AdService] rewarded ad ready');
        } catch (e) {
            console.warn('[AdService] prepareRewardVideoAd failed:', e?.message ?? e);
            this._rewardedReady = false;
        }
    }

    /**
     * Waits for the native rewarded-ad overlay to actually close.
     *
     * `AdMob.showRewardVideoAd()`'s promise resolves from the SDK's
     * `OnUserEarnedRewardListener` — fired the moment the reward *threshold*
     * is reached, not when the ad's own UI is dismissed (that's the separate
     * `onRewardedVideoAdDismissed` event/`onAdDismissedFullScreenContent`
     * callback, which can fire several seconds later: end-cards, the user
     * needing to tap to close, etc.). A caller that reacts to the reward
     * immediately — e.g. reviving a dead player — does so while the ad is
     * still fully covering the screen: gameplay resumes and runs unattended,
     * invisibly, for however long the ad has left. Confirmed in the field
     * (Balloonatics): the revived player died again behind the still-open ad
     * before it ever closed, so Game Over was already back by the time the
     * player could see or touch anything. `showRewarded()` now waits for this
     * event before resolving so callers only ever act once the app is
     * actually visible and interactive again.
     * @private
     * @returns {Promise<void>}
     */
    _awaitRewardedDismissed() {
        return new Promise(resolve => {
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                resolve();
            };
            AdMob.addListener(RewardAdPluginEvents.Dismissed, finish).then(handle => {
                if (settled) handle.remove();
            });
            // Fallback in case the event never fires for some unforeseen
            // reason (e.g. a web/no-op AdMob stub) — don't hang forever.
            setTimeout(finish, 5000);
        });
    }

    /**
     * Show a rewarded ad and resolve with whether the user earned the reward.
     * Returns false immediately if no ad is loaded or not on Android.
     * Does not resolve until the ad's UI has actually closed — see
     * `_awaitRewardedDismissed()` — so it's safe for the caller to act on the
     * reward (resume gameplay, revive a player, etc.) as soon as this returns.
     *
     * @returns {Promise<boolean>} true if the user watched to completion and earned reward
     */
    async showRewarded() {
        if (!this._initialized || !this._rewardedReady) return false;
        this._rewardedReady = false;
        await turnUpright();
        // (a fresh one for the same reason; if this load fails, the one already loaded is shown)
        if (APPLE) await inTime(AdMob.prepareRewardVideoAd({ adId: AD_UNITS.rewarded, tagForChildDirectedTreatment: this._childDirected }).catch(() => undefined));
        const sm = SoundManager.getInstance();
        if (sm) sm.pauseMusic();
        try {
            const timeout = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('showRewarded timeout')), 35000));
            const reward = await Promise.race([AdMob.showRewardVideoAd(), timeout]);
            // resolves with AdMobRewardItem { type, amount } when reward is earned
            const earned = reward != null;
            if (earned) await this._awaitRewardedDismissed();
            return earned;
        } catch (e) {
            // Throws when the user dismisses early or ad fails to show
            console.warn('[AdService] showRewardVideoAd failed or dismissed:', e?.message ?? e);
            letTurn();
            return false;
        } finally {
            if (sm) sm.resumeMusic();
            this._preloadRewarded();
        }
    }

    /**
     * Re-trigger preloading of both ad types.
     * Call after any lifecycle event that may invalidate preloaded ads
     * (e.g. after an IAP billing sheet closes).
     */
    preloadAds() {
        this._preloadInterstitial();
        this._preloadRewarded();
    }

    /**
     * Whether a rewarded ad is loaded and ready to show.
     * Use this to conditionally display a "Watch Ad" button.
     *
     * @returns {boolean}
     */
    get rewardedReady() {
        return this._initialized && this._rewardedReady;
    }

    /**
     * Whether AdMob initialised successfully (i.e. running on a native platform).
     * Returns false on web/browser where the plugin is a no-op.
     *
     * @returns {boolean}
     */
    get isNative() {
        return Capacitor.isNativePlatform();
    }
}

export const AdService = new AdServiceClass();
