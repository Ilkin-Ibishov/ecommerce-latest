import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import { cartItemKey, isValidCartItem, partitionCartItems, type CartItem } from "./validation";
import { captureEvent } from "@/lib/posthog";

export type { CartItem };
export { cartItemKey };

interface CartState {
  items: CartItem[];
  sessionId: string;
}

type CartAction =
  | { type: "SET"; items: CartItem[] }
  | { type: "SET_SESSION"; sessionId: string }
  | { type: "ADD"; item: CartItem }
  | { type: "REMOVE"; key: string }
  | { type: "UPDATE_QTY"; key: string; quantity: number }
  | { type: "SET_PRICE"; key: string; price: number }
  | { type: "CLEAR" };

const matchesKey = (item: CartItem, key: string) =>
  cartItemKey(item) === key || (!key.includes(":") && !item.variant_id && item.product_id === key);

function generateSessionId(): string {
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case "SET":
      return { ...state, items: action.items };
    case "SET_SESSION":
      return { ...state, sessionId: action.sessionId };
    case "ADD": {
      const targetKey = cartItemKey(action.item);
      const existing = state.items.find((i) => cartItemKey(i) === targetKey);
      if (existing) {
        const nextOriginal = action.item.original_price != null && action.item.original_price > action.item.price
          ? action.item.original_price
          : null;
        return {
          ...state,
          items: state.items.map((i) =>
            cartItemKey(i) === targetKey
              ? {
                  ...i,
                  quantity: Math.min(99, i.quantity + action.item.quantity),
                  price: action.item.price,
                  ...(nextOriginal != null ? { original_price: nextOriginal } : { original_price: undefined }),
                  ...(action.item.variant_label ? { variant_label: action.item.variant_label } : {}),
                }
              : i
          ),
        };
      }
      return { ...state, items: [...state.items, action.item] };
    }
    case "REMOVE":
      return { ...state, items: state.items.filter((i) => !matchesKey(i, action.key)) };
    case "UPDATE_QTY":
      if (action.quantity <= 0) {
        return { ...state, items: state.items.filter((i) => !matchesKey(i, action.key)) };
      }
      return {
        ...state,
        items: state.items.map((i) =>
          matchesKey(i, action.key) ? { ...i, quantity: Math.min(99, Math.floor(action.quantity)) } : i
        ),
      };
    case "SET_PRICE":
      if (!Number.isFinite(action.price) || action.price <= 0) {
        return { ...state, items: state.items.filter((i) => !matchesKey(i, action.key)) };
      }
      return {
        ...state,
        items: state.items.map((i) => {
          if (!matchesKey(i, action.key)) return i;
          // A changed price means the sale state is unknown, so drop the compare-at price.
          // ponytail: a sale ending at an unchanged price still shows stale savings until
          // /products/prices returns original_price.
          if (i.price === action.price) return i;
          return { ...i, price: action.price, original_price: undefined };
        }),
      };
    case "CLEAR":
      return { ...state, items: [] };
    default:
      return state;
  }
}

interface CartContextValue {
  items: CartItem[];
  sessionId: string;
  itemCount: number;
  subtotal: number;
  removedOnLoadCount: number;
  clearRemovedOnLoad: () => void;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => boolean;
  removeItem: (keyOrProductId: string) => void;
  updateQty: (keyOrProductId: string, quantity: number) => void;
  setPrice: (keyOrProductId: string, price: number) => void;
  getItemQty: (keyOrProductId: string) => number;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "cart_items";
const SESSION_KEY = "cart_session_id";

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, { items: [], sessionId: "" });
  const [removedOnLoadCount, setRemovedOnLoadCount] = useState(0);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const raw: unknown = JSON.parse(stored);
        if (Array.isArray(raw)) {
          const { valid, removedCount } = partitionCartItems(raw);
          dispatch({ type: "SET", items: valid });
          if (removedCount > 0) {
            setRemovedOnLoadCount(removedCount);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
          }
        } else {
          dispatch({ type: "SET", items: [] });
          localStorage.removeItem(STORAGE_KEY);
          setRemovedOnLoadCount(1);
        }
      } else {
        dispatch({ type: "SET", items: [] });
      }
    } catch {
      dispatch({ type: "SET", items: [] });
      localStorage.removeItem(STORAGE_KEY);
      setRemovedOnLoadCount(1);
    }

    let sessionId = localStorage.getItem(SESSION_KEY);
    if (!sessionId) {
      sessionId = generateSessionId();
      localStorage.setItem(SESSION_KEY, sessionId);
    }
    dispatch({ type: "SET_SESSION", sessionId });
  }, []);

  useEffect(() => {
    if (state.items.length > 0 || localStorage.getItem(STORAGE_KEY)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
    }
  }, [state.items]);

  const addItem = useCallback((item: Omit<CartItem, "quantity">, quantity = 1): boolean => {
    const candidate = { ...item, quantity };
    if (!isValidCartItem(candidate)) return false;
    dispatch({ type: "ADD", item: candidate });
    captureEvent("cart_item_added", { product_id: item.product_id, variant_id: item.variant_id ?? undefined, quantity, price: item.price });
    return true;
  }, []);

  const clearRemovedOnLoad = useCallback(() => setRemovedOnLoadCount(0), []);
  const removeItem = useCallback((key: string) => dispatch({ type: "REMOVE", key }), []);
  const updateQty = useCallback((key: string, quantity: number) => {
    if (typeof quantity !== "number" || !Number.isFinite(quantity)) return;
    dispatch({ type: "UPDATE_QTY", key, quantity });
  }, []);
  const setPrice = useCallback((key: string, price: number) => dispatch({ type: "SET_PRICE", key, price }), []);
  const clearCart = useCallback(() => dispatch({ type: "CLEAR" }), []);
  const getItemQty = useCallback((key: string) => state.items.find((i) => matchesKey(i, key))?.quantity ?? 0, [state.items]);

  const itemCount = state.items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = state.items.reduce((sum, i) => sum + i.price * i.quantity, 0);

  return (
    <CartContext.Provider value={{
      items: state.items, sessionId: state.sessionId, itemCount, subtotal,
      removedOnLoadCount, clearRemovedOnLoad, addItem, removeItem, updateQty, setPrice, getItemQty, clearCart,
    }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
