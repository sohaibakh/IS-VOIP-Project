import { requireNativeModule } from "expo";

interface CallServiceModule {
  /** Starts the foreground service and voice-call audio mode. Call while the app is in the foreground. */
  start(title: string, text: string): void;
  stop(): void;
  setSpeakerOn(on: boolean): void;
}

export default requireNativeModule<CallServiceModule>("CallService");
