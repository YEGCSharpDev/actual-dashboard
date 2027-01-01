// Mock browser global 'navigator' required by some versions of the Actual API.
// This must be imported at the very top of the entrypoint file to run before other imports.
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'node', userAgent: 'node' },
    writable: true,
    configurable: true
  });
} catch {
  Object.assign(globalThis, { navigator: { platform: 'node', userAgent: 'node' } });
}
