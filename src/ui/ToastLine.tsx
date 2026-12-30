import { onLink } from '../state/route';
import { hush, useToast } from '../state/toast';

export function ToastLine() {
  const toast = useToast((s) => s.toast);
  const link = toast?.link;
  const to = link && onLink(link.page, link.query);
  return (
    // Always there, so that what appears in it is read out.
    <div className="toast-line" role="status">
      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          {link && to && (
            <a
              href={to.href}
              onClick={(e) => {
                to.onClick(e);
                hush();
              }}
            >
              {link.label}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
