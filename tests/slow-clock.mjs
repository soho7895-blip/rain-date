/** Runs in the page before its own code: its clock and its long timers go slower. */
export function slowClock(times) {
  if (times <= 1) return;
  const now = Date.now.bind(Date);
  const start = now();
  Date.now = () => start + Math.round((now() - start) / times);
  const later = window.setTimeout.bind(window);
  window.setTimeout = (task, wait = 0, ...rest) => later(task, wait > 20000 ? wait * times : wait, ...rest);
}
