const roots = new Set(["/", "/calendrier", "/app", "/auth"]);

/** Delegate to the top Radix layer, including its pending and discard guards.
 * Never navigate underneath an overlay, even if it declines to close. */
export function handleAndroidBack(canGoBack: boolean, exit: () => void) {
  const layer = document.querySelector(
    '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],' +
    '[role="menu"][data-state="open"],[role="listbox"][data-state="open"],dialog[open]',
  );
  if (layer) {
    const target = document.activeElement ?? document;
    target.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true,
    }));
    return;
  }
  // Ignore a second press during the layer's exit animation.
  if (document.querySelector('[data-state="closed"]:is([role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"])')) return;
  if (canGoBack && !roots.has(window.location.pathname)) window.history.back();
  else exit();
}
