// Capability-guarded haptic pulse wrapper (zero audio)

export function createHaptics(initialEnabled = true) {
  let enabled = initialEnabled;

  function canVibrate() {
    return (
      enabled &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    );
  }

  function pulse(pattern) {
    if (!canVibrate()) return false;
    try {
      return navigator.vibrate(pattern);
    } catch {
      return false;
    }
  }

  return {
    isSupported: () =>
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
    isEnabled: () => enabled,
    setEnabled(next) {
      enabled = Boolean(next);
    },
    tap: () => pulse(8),
    build: () => pulse([12, 22, 16]),
    upgrade: () => pulse([14, 18, 24]),
    warn: () => pulse([20, 26, 20]),
    breach: () => pulse([45, 28, 60])
  };
}
