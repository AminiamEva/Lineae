// Keep keyboard traversal in the same order as the visible window controls.
export function placeWindowClose(button) {
  if (!document.documentElement.hasAttribute('data-mac-controls')) return;
  button.classList.add('mac-window-close');
  button.parentElement.prepend(button);
}
