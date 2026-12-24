// Shows the store's current message (showToast, the server's error:msg). Mounted once at the root, so every screen has it: the
// lobby, the campaign and a popped-out sheet.
// Screen readers hear it from two live regions that are always here, since one that arrives with its text is often not read:
// an error interrupts, anything else waits its turn. The key makes the same message count as new when it is raised again.
import { useStore } from '../lib/store';
import { Toast } from '../ui';

export default function ToastHost() {
  const toast = useStore(s => s.toast);
  const spoken = toast && <span key={toast.id}>{toast.text}</span>;
  return (
    <>
      <div role="status" className="sr-only top-0">{toast?.tone === 'info' && spoken}</div>
      <div role="alert" className="sr-only top-0">{toast?.tone === 'error' && spoken}</div>
      {toast && <div aria-hidden><Toast tone={toast.tone}>{toast.text}</Toast></div>}
    </>
  );
}
