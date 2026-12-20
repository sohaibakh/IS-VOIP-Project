import { requireNativeModule, type EventSubscription } from "expo";

/** What the user did on the incoming-call notification. "show" = tapped the notification body / full-screen launch. */
export type CallAction = "accept" | "decline" | "show";

export interface CallActionEvent {
  action: CallAction;
  callId: string;
}

interface CallServiceModule {
  /** Starts the foreground service and voice-call audio mode. Call while the app is in the foreground. */
  start(title: string, text: string): void;
  stop(): void;
  setSpeakerOn(on: boolean): void;
  /** The phone's ringtone and vibration for an incoming call, while the app is open. Repeats until stopSounds. */
  startRinging(): void;
  /** The tone the caller hears while the other side rings. Call after start(). Repeats until stopSounds. */
  startRingback(): void;
  stopSounds(): void;
  /** Ringing CallStyle notification with Accept/Decline; rings until cancelled or 45 s pass. */
  showIncomingCall(callId: string, callerName: string): void;
  /** Stops ringing; with a callId only if that call is the one ringing. */
  cancelIncomingCall(callId: string | null): void;
  /** The notification action that launched or resumed the app, if JS was not listening yet. Returned once. */
  consumeCallAction(): CallActionEvent | null;
  /** Show the app over the lock screen and turn the screen on (while a call rings or is active). */
  setShowWhenLocked(on: boolean): void;
  addListener(event: "onCallAction", listener: (event: CallActionEvent) => void): EventSubscription;
  /**
   * Loads this device's long-lived DTLS certificate into react-native-webrtc, or makes one.
   * `saved` is the "saved" value of an earlier result (keep it in secure storage), or null.
   */
  loadCertificate(saved: string | null): Promise<{
    certificateId: string;
    expires: number;
    fingerprints: { algorithm: string; value: string }[];
    /** Present when a new certificate was made: store it and pass it next time. */
    saved?: string;
  }>;
}

export default requireNativeModule<CallServiceModule>("CallService");
