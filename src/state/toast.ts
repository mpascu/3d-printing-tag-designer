import { create } from 'zustand';
import type { SitePage } from './route';

/** A short word that something worked, which goes away by itself. What went wrong is a notice instead, and stays. */
interface Toast {
  text: string;
  link?: { label: string; page: SitePage; query?: Record<string, string> };
}
export const useToast = create<{ toast: Toast | null }>()(() => ({ toast: null }));

const SHOWN_MS = 7000;
let timer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, link?: Toast['link']): void {
  clearTimeout(timer);
  useToast.setState({ toast: { text, link } });
  timer = setTimeout(() => useToast.setState({ toast: null }), SHOWN_MS);
}
export function hush(): void {
  clearTimeout(timer);
  useToast.setState({ toast: null });
}
