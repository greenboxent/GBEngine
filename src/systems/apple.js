// What differs on Apple devices (the iOS app; the web game in Safari is not "the Apple app").
/**
 * @module systems/apple
 */
import { Capacitor } from '@capacitor/core';

/** True inside the iPhone / iPad app. */
export const isAppleApp = () => Capacitor.getPlatform() === 'ios';

/** Whether to offer a QUIT button: Android only (Apple does not allow an app to close itself; a web page cannot). */
export const canQuitApp = () => Capacitor.getPlatform() === 'android';

/**
 * Whether to offer Google sign-in. Not in the Apple app for now: App Store guideline 4.8 then also requires an equivalent
 * privacy-friendly login (Sign in with Apple), which is not built yet. Name + PIN works there.
 */
export const googleSignInAvailable = () => !isAppleApp();
