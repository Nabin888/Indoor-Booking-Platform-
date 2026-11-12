import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session, Slot, User, CreateBooking } from '@kheldim/domain';
import { sessionStorage } from './session';
import type { StoreOrder } from './store-checkout';
export type Draft = {
  venueId: string;
  slot: Slot;
  slots?: Slot[];
  equipment: CreateBooking['equipment'];
  key: string;
};
type AppState = {
  user: User | null;
  ready: boolean;
  offline: boolean;
  setOffline: (value: boolean) => void;
  draft: Draft | null;
  favorites: string[];
  cart: Record<string, number>;
  cartSizes: Record<string, string>;
  orders: StoreOrder[];
  setSession: (s: Session | null) => Promise<void>;
  hydrate: () => Promise<void>;
  setDraft: (d: Draft | null) => void;
  toggleFavorite: (id: string) => void;
  addCart: (id: string) => void;
  removeCart: (id: string) => void;
  deleteCartLine: (id: string) => void;
  setCartSize: (id: string, size: string) => void;
  placeOrder: (order: StoreOrder) => void;
};
export const useApp = create<AppState>()(
  persist(
    (set) => ({
      user: null,
      ready: false,
      offline: false,
      setOffline: (offline) => set({ offline }),
      draft: null,
      favorites: [],
      cart: {},
      cartSizes: {},
      orders: [],
      async setSession(session) {
        await sessionStorage.set(session);
        set({ user: session?.user ?? null });
      },
      async hydrate() {
        try {
          const s = await sessionStorage.load();
          set({ user: s?.user ?? null });
        } catch {
          set({ user: null });
        } finally {
          set({ ready: true });
        }
      },
      setDraft: (draft) => set({ draft }),
      toggleFavorite: (id) =>
        set((s) => ({
          favorites: s.favorites.includes(id)
            ? s.favorites.filter((f) => f !== id)
            : [...s.favorites, id],
        })),
      addCart: (id) =>
        set((s) => ({ cart: { ...s.cart, [id]: Math.min((s.cart[id] ?? 0) + 1, 10) } })),
      removeCart: (id) =>
        set((s) => {
          const cart = { ...s.cart };
          if ((cart[id] ?? 0) > 1) cart[id]!--;
          else delete cart[id];
          return { cart };
        }),
      deleteCartLine: (id) =>
        set((s) => {
          const { [id]: _quantity, ...cart } = s.cart;
          const { [id]: _size, ...cartSizes } = s.cartSizes;
          return { cart, cartSizes };
        }),
      setCartSize: (id, size) => set((s) => ({ cartSizes: { ...s.cartSizes, [id]: size } })),
      placeOrder: (order) =>
        set((s) => ({ orders: [order, ...s.orders].slice(0, 50), cart: {}, cartSizes: {} })),
    }),
    {
      name: 'kheldim.preferences.v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        favorites: s.favorites,
        cart: s.cart,
        cartSizes: s.cartSizes,
        orders: s.orders,
      }),
    },
  ),
);
