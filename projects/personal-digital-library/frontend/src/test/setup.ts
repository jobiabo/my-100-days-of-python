import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';

// jsdom doesn't implement <dialog>.showModal(); provide a minimal version for component tests.
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

afterEach(async () => {
  // Component tests clean up the DOM; dynamic import keeps node-environment tests free of DOM deps.
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
  }
});
