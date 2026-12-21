// Shared keyboard and focus management for the application's custom modal dialogs.
const accessibleDialogStack = [];
const DIALOG_FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

function getDialogFocusableElements(dialog) {
  return Array.from(dialog.querySelectorAll(DIALOG_FOCUSABLE_SELECTOR)).filter(element =>
    !element.disabled &&
    !element.closest('.hidden') &&
    element.getAttribute('aria-hidden') !== 'true'
  );
}

function focusDialogElement(element) {
  if (element && typeof element.focus === 'function') element.focus();
}

function openAccessibleDialog(dialogId, initialFocusId = null) {
  const dialog = document.getElementById(dialogId);
  if (!dialog) return;

  const existingIndex = accessibleDialogStack.findIndex(entry => entry.dialog === dialog);
  if (existingIndex !== -1) {
    const [existing] = accessibleDialogStack.splice(existingIndex, 1);
    accessibleDialogStack.push(existing);
  } else {
    accessibleDialogStack.push({ dialog, opener: document.activeElement });
  }

  dialog.classList.remove('hidden');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const requestedFocus = initialFocusId ? document.getElementById(initialFocusId) : null;
  const focusable = getDialogFocusableElements(dialog);
  const target = requestedFocus && dialog.contains(requestedFocus)
    ? requestedFocus
    : dialog.querySelector('[data-dialog-initial-focus]') || focusable[0];

  if (target) {
    focusDialogElement(target);
  } else {
    dialog.setAttribute('tabindex', '-1');
    focusDialogElement(dialog);
  }
}

function closeAccessibleDialog(dialogId) {
  const dialog = document.getElementById(dialogId);
  if (!dialog) return;
  dialog.classList.add('hidden');

  const index = accessibleDialogStack.findIndex(entry => entry.dialog === dialog);
  if (index === -1) return;
  const [entry] = accessibleDialogStack.splice(index, 1);
  const top = accessibleDialogStack[accessibleDialogStack.length - 1];

  if (top) {
    if (entry.opener && top.dialog.contains(entry.opener)) {
      focusDialogElement(entry.opener);
    } else {
      const focusable = getDialogFocusableElements(top.dialog);
      focusDialogElement(focusable[0] || top.dialog);
    }
    return;
  }

  const opener = entry.opener;
  if (opener && opener.isConnected !== false && typeof opener.focus === 'function' && !opener.closest?.('.hidden')) {
    focusDialogElement(opener);
    return;
  }

  const fallbackId = dialog.getAttribute('data-dialog-return-focus');
  if (fallbackId) focusDialogElement(document.getElementById(fallbackId));
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented) return;

  const entry = accessibleDialogStack[accessibleDialogStack.length - 1];
  if (!entry) return;

  const { dialog } = entry;
  if (event.key === 'Escape') {
    const dismiss = dialog.querySelector('[data-dialog-dismiss]');
    if (dismiss) {
      event.preventDefault();
      dismiss.click();
    }
    return;
  }

  if (event.key !== 'Tab') return;
  const focusable = getDialogFocusableElements(dialog);
  if (!focusable.length) {
    event.preventDefault();
    focusDialogElement(dialog);
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !dialog.contains(active))) {
    event.preventDefault();
    focusDialogElement(last);
  } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
    event.preventDefault();
    focusDialogElement(first);
  }
});
