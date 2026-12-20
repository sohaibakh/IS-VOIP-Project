import { requireNativeModule } from "expo";

interface CallServiceModule {
  /** Starts the foreground service and voice-call audio mode. Call while the app is in the foreground. */
  start(title: string, text: string): void;
  stop(): void;
  setSpeakerOn(on: boolean): void;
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
