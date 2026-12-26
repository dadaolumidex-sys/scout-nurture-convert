import "@testing-library/jest-dom";
import { setTimeout as nodeSetTimeout } from "node:timers";

// jsdom 20 has AbortController but lacks the timeout API available in the
// deployed runtime. Keep timeout behaviour in edge-function unit tests.
if (typeof AbortSignal.timeout !== "function") {
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    value: (milliseconds: number) => {
      const controller = new AbortController();
      nodeSetTimeout(() => controller.abort(), milliseconds).unref();
      return controller.signal;
    },
  });
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
