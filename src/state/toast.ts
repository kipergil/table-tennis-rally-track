import { create } from 'zustand';

export interface Toast {
  id: number;
  kind: 'ok' | 'info' | 'error';
  title: string;
  text?: string;
  action?: { label: string; run: () => void };
  /** ms before it hides itself; 0 = stays until dismissed */
  ttl: number;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id' | 'ttl'> & { ttl?: number }) => number;
  dismiss: (id: number) => void;
}

let next = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = next++;
    const toast: Toast = { ttl: 8000, ...t, id };
    set({ toasts: [...get().toasts, toast].slice(-3) });
    if (toast.ttl > 0) setTimeout(() => get().dismiss(id), toast.ttl);
    return id;
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));
