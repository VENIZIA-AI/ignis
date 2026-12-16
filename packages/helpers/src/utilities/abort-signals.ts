/** One signal out of several, also where `AbortSignal.any` is missing (iOS before 17.4). */
export class AbortSignals {
  /**
   * A signal that aborts with the first input that does, passing on its `reason`; already aborted if an input is.
   * Without `AbortSignal.any`, it listens to every input until one of them aborts.
   */
  static any(opts: { signals: AbortSignal[] }): AbortSignal {
    const { signals } = opts;

    // Asked at each call, so a polyfill installed later is used.
    if (typeof AbortSignal.any === 'function') {
      return AbortSignal.any(signals);
    }

    return AbortSignals.follow({ signals });
  }

  private static follow(opts: { signals: AbortSignal[] }): AbortSignal {
    const { signals } = opts;
    const controller = new AbortController();
    const aborted = signals.find((signal) => {
      return signal.aborted;
    });

    if (aborted) {
      controller.abort(aborted.reason);

      return controller.signal;
    }

    for (const signal of signals) {
      signal.addEventListener(
        'abort',
        () => {
          // An `abort` event can be dispatched by hand on a signal that is not aborted.
          if (!signal.aborted) {
            return;
          }

          controller.abort(signal.reason);
        },
        // Capture: runs before the input's ordinary listeners. The signal removes every listener when the result aborts.
        { capture: true, signal: controller.signal },
      );
    }

    return controller.signal;
  }
}
