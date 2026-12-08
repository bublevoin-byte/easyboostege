// Only preloaded by the isolated Grammar Missions browser tests.
const RealDate = Date;
let offsetMs = 0;

class JourneyDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + offsetMs]));
  }

  static now() { return RealDate.now() + offsetMs; }
}

globalThis.Date = JourneyDate;
process.on('message', (message) => {
  if (message?.type !== 'grammar-journey-clock' || !Number.isSafeInteger(message.offsetMs)
    || message.offsetMs < 0 || message.offsetMs > 90 * 86_400_000) return;
  offsetMs = message.offsetMs;
  process.send?.({ type: 'grammar-journey-clock-set', offsetMs });
});
