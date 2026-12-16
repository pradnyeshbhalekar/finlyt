// The launch the welcome was finished on. Someone new has just had the welcome and the tour, so
// the quick guides wait for the next time Finlyt opens instead of piling on (the user: "easier to
// use, not much confusing UI"). Only in memory: it's over when the app is closed.
let justOnboarded = false;

export const firstRun = {
  onboarded() {
    justOnboarded = true;
  },
  /** True on the launch the welcome was finished on. */
  isFirstLaunch(): boolean {
    return justOnboarded;
  },
};
