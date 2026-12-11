/**
 * The app runs in one of two modes, decided when it is built. With no backend
 * address it is static: everything happens in the browser and nothing that
 * needs a backend is shown or loaded. With `VITE_API_URL` set it is connected.
 */
export const connected = Boolean(import.meta.env.VITE_API_URL);
