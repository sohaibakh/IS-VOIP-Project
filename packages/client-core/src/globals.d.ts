// The only globals client-core uses. Timers exist in browsers, React Native and Node.
declare function setTimeout(handler: () => void, timeoutMs?: number): number;
declare function clearTimeout(id: number | undefined): void;
