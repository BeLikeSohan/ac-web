const TOKEN_KEY = 'astro.token';
const STORE_KEY = 'astro.storeId';

export const session = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  getStoreId: () => localStorage.getItem(STORE_KEY),
  setStoreId: (id: string) => localStorage.setItem(STORE_KEY, id),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(STORE_KEY);
  },
};
