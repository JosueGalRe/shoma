// Kobalte's Tabs indicator and ScrollArea observe element sizes; jsdom does not ship ResizeObserver.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    disconnect(): void {
      // No-op in jsdom
    }

    observe(): void {
      // No-op in jsdom
    }

    unobserve(): void {
      // No-op in jsdom
    }
  }
}

// Silence jsdom's unimplemented window.scrollTo stderr noise.
globalThis.scrollTo = () => {
  // No-op in jsdom
}

HTMLMediaElement.prototype.pause = () => {
  // Notification cleanup stops playback, which jsdom doesn't implement.
}
