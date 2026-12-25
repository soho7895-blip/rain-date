// Loaded before a test with node --import: moves today by SHIFT_DAYS.
const shift = Number(process.env.SHIFT_DAYS || 0) * 86400000;
const Real = Date;
globalThis.Date = class extends Real {
  constructor(...args) {
    super(...(args.length ? args : [Real.now() + shift]));
  }

  static now() {
    return Real.now() + shift;
  }
};
