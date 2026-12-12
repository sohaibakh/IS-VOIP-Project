Person 3: Mobile project and WebRTC setup
This does not depend on client-core, so it starts on day 1.
1.	Day 1: create the mobile/ Expo project on branch feat/mobile-setup and merge the empty skeleton quickly so Person 4 can build on it. Use a development build, not Expo Go, because WebRTC needs native code.
2.	Configure the pnpm monorepo for Metro so mobile/ can import @securecall/shared (and later client-core). Write the fix in CLAUDE.md so nobody repeats the debugging.
3.	Install react-native-webrtc, request microphone permission, and prove audio capture works on a real Android phone.
4.	Allow plain http:// and ws:// in development builds only (Android blocks them by default).
5.	After client-core merges: plug the call manager into mobile with React Native's WebRTC implementation. Get a call working phone to web, then phone to phone.
6.	Handle Android background and foreground-service requirements for active calls.
Done when: a call works between a real phone and the web client on the same network, in both directions.

Instructions:
1) please don't copy code from web/. Use createApiClient, createSignalingClient and createCallManager, and pass in the React Native versions of WebSocket, WebRTC, storage and a UUIDv4 generator. Ignore a repeated incoming-call with the same callId, because the server can send it again after a reconnect. Please check that the interface works for you before we merge it.
2) Use exisitng code structure and folder and test everything to asure everyhting works correctly
3) remove test, temp files used in testing when uer confirm cde is corrct
4) Write minimal code not extr code and before do coding first do plan