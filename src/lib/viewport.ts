/**
 * Keeps the app shell sized to the *visual* viewport so the chat composer stays
 * reachable when the on-screen keyboard opens (iOS Safari, Android Chrome) and
 * when browser toolbars collapse.
 *
 * Exposes two CSS custom properties on <html>:
 *  --g-app-height      usable viewport height in px
 *  --g-keyboard-inset  height currently covered by the software keyboard in px
 */
export function installViewportSync(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const root = document.documentElement;
  let frame = 0;

  const apply = () => {
    frame = 0;
    const vv = window.visualViewport;
    const visualHeight = vv ? vv.height : window.innerHeight;
    const visualTop = vv ? vv.offsetTop : 0;

    root.style.setProperty('--g-app-height', `${Math.round(visualHeight)}px`);

    const inset = Math.max(
      0,
      Math.round(window.innerHeight - (visualHeight + visualTop))
    );
    root.style.setProperty('--g-keyboard-inset', `${inset}px`);
    root.dataset.keyboardOpen = inset > 120 ? 'true' : 'false';
  };

  const schedule = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(apply);
  };

  apply();
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  const vv = window.visualViewport;
  vv?.addEventListener('resize', schedule);
  vv?.addEventListener('scroll', schedule);

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    vv?.removeEventListener('resize', schedule);
    vv?.removeEventListener('scroll', schedule);
  };
}
