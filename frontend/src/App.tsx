import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  CreditCard,
  LoaderCircle,
  LogOut,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Store,
  X,
} from "lucide-react";

const API = {
  auth: import.meta.env.VITE_AUTH_API_URL ?? "http://localhost:3001",
  inventory: import.meta.env.VITE_INVENTORY_API_URL ?? "http://localhost:3002",
  orders: import.meta.env.VITE_ORDER_API_URL ?? "http://localhost:3003",
  payments: import.meta.env.VITE_PAYMENT_API_URL ?? "http://localhost:3004",
};

type User = { id: string; email: string; display_name?: string | null };
type InventoryItem = {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  price: number | string;
  status: string;
  image_key?: string | null;
  imageUrl?: string;
};
type OrderItem = { id: string; sku: string; quantity: number; price: number };
type Order = {
  orderId: string;
  customerId: string;
  status: string;
  totalAmount: number;
  items: OrderItem[];
  createdAt?: string;
  updatedAt?: string;
};
type OrderPreview = {
  orderId: string;
  status: string;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
};
type CartLine = { sku: string; quantity: number };
type ApiError = { error?: string; message?: string };

const money = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 2,
});

async function callApi<T>(
  base: string,
  path: string,
  options: {
    token?: string;
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
  } = {},
): Promise<T> {
  const headers = new Headers();
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }
  const result = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = (await result.json().catch(() => ({}))) as T & ApiError;
  if (!result.ok) {
    throw new Error(payload.error || payload.message || `Request failed (${result.status})`);
  }
  return payload;
}

const statusInfo: Record<string, { title: string; detail: string; tone: string }> = {
  pending_inventory: {
    title: "Checking stock",
    detail: "The inventory service is reserving your items.",
    tone: "blue",
  },
  pending_payment: {
    title: "Ready for payment",
    detail: "Your items are reserved. Complete payment to confirm the order.",
    tone: "amber",
  },
  confirmed: {
    title: "Order confirmed",
    detail: "Payment succeeded and your order is confirmed.",
    tone: "green",
  },
  inventory_rejected: {
    title: "Stock unavailable",
    detail: "The inventory service could not reserve all requested items.",
    tone: "red",
  },
  payment_failed: {
    title: "Payment failed",
    detail: "The payment service reported that payment did not complete.",
    tone: "red",
  },
  cancelled: {
    title: "Order expired",
    detail: "The payment window expired and reserved stock was released.",
    tone: "red",
  },
};

const flowSteps = [
  { id: "pending_inventory", label: "Order placed", icon: ShoppingBag },
  { id: "pending_payment", label: "Stock reserved", icon: PackageCheck },
  { id: "confirmed", label: "Payment confirmed", icon: CreditCard },
];

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("orderflow_token"));
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [orders, setOrders] = useState<OrderPreview[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const cartCount = cart.reduce((total, line) => total + line.quantity, 0);
  const cartTotal = useMemo(
    () =>
      cart.reduce((total, line) => {
        const item = items.find((candidate) => candidate.sku === line.sku);
        return total + (item ? Number(item.price) * line.quantity : 0);
      }, 0),
    [cart, items],
  );

  const loadInventory = useCallback(async (authToken: string) => {
    setLoadingItems(true);
    try {
      const result = await callApi<{ inventory_items: InventoryItem[] }>(
        API.inventory,
        "/api/inventory/list",
        { token: authToken },
      );
      const withImages = await Promise.all(
        result.inventory_items.map(async (item) => {
          if (!item.image_key) return item;
          try {
            const image = await callApi<{ imageUrl: string }>(
              API.inventory,
              `/api/inventory/image-url/${encodeURIComponent(item.sku)}`,
              { token: authToken },
            );
            return { ...item, imageUrl: image.imageUrl };
          } catch {
            return item;
          }
        }),
      );
      setItems(withImages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load inventory.");
    } finally {
      setLoadingItems(false);
    }
  }, []);

  const loadOrders = useCallback(async (authToken: string) => {
    try {
      const result = await callApi<{ orders: OrderPreview[] }>(
        API.orders,
        "/api/orders",
        { token: authToken },
      );
      setOrders(result.orders);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your orders.");
    }
  }, []);

  const refreshOrder = useCallback(
    async (id: string, authToken: string) => {
      const result = await callApi<{ order: Order }>(
        API.orders,
        `/api/orders/${encodeURIComponent(id)}`,
        { token: authToken },
      );
      setOrder(result.order);
      void loadOrders(authToken);
      return result.order;
    },
    [loadOrders],
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    void callApi<{ user: User }>(API.auth, "/api/auth/me", { token })
      .then(({ user: currentUser }) => {
        if (!active) return;
        setUser(currentUser);
        void loadInventory(token);
        void loadOrders(token);
      })
      .catch(() => {
        localStorage.removeItem("orderflow_token");
        if (active) setToken(null);
      });
    return () => {
      active = false;
    };
  }, [token, loadInventory, loadOrders]);

  useEffect(() => {
    if (!token || !orderId) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const nextOrder = await refreshOrder(orderId, token);
        if (!active) return;
        if (["pending_inventory", "pending_payment"].includes(nextOrder.status)) {
          timer = window.setTimeout(poll, 1800);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not refresh order.");
          timer = window.setTimeout(poll, 3500);
        }
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [token, orderId, refreshOrder]);

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setError("");
    try {
      const path = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const result = await callApi<{ token: string; user: User }>(API.auth, path, {
        method: "POST",
        body:
          authMode === "login"
            ? { email, password }
            : { email, password, displayName },
      });
      localStorage.setItem("orderflow_token", result.token);
      setToken(result.token);
      setUser(result.user);
      setNotice(authMode === "login" ? "Welcome back." : "Your account is ready.");
      void loadInventory(result.token);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  function signOut() {
    localStorage.removeItem("orderflow_token");
    setToken(null);
    setUser(null);
    setItems([]);
    setCart([]);
    setOrder(null);
    setOrderId(null);
    setError("");
  }

  function changeCart(sku: string, delta: number) {
    setCart((current) => {
      const existing = current.find((line) => line.sku === sku);
      const quantity = (existing?.quantity ?? 0) + delta;
      if (quantity <= 0) return current.filter((line) => line.sku !== sku);
      if (existing) return current.map((line) => (line.sku === sku ? { ...line, quantity } : line));
      return [...current, { sku, quantity }];
    });
  }

  async function placeOrder() {
    if (!token || cart.length === 0) return;
    setPlacingOrder(true);
    setError("");
    setNotice("");
    try {
      const result = await callApi<{ order: { orderId: string } }>(
        API.orders,
        "/api/orders/create",
        {
          token,
          method: "POST",
          idempotencyKey: crypto.randomUUID(),
          body: { items: cart },
        },
      );
      setCart([]);
      setOrderId(result.order.orderId);
      void loadOrders(token);
      setNotice("Order submitted. Inventory is checking your items.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not place order.");
    } finally {
      setPlacingOrder(false);
    }
  }

  async function payForOrder(retry = false) {
    if (!token || !order) return;
    if (retry ? order.status !== "payment_failed" : order.status !== "pending_payment") return;
    setPaying(true);
    setError("");
    setNotice("");
    try {
      if (retry) {
        await callApi<{ orderId: string; status: string }>(
          API.orders,
          `/api/orders/${encodeURIComponent(order.orderId)}/retry-payment`,
          { token, method: "POST" },
        );
      }
      const result = await callApi<{ message: string }>(
        API.payments,
        `/api/payments/pay/${encodeURIComponent(order.orderId)}`,
        {
          token,
          method: "POST",
          idempotencyKey: crypto.randomUUID(),
          body: { amount: Number(order.totalAmount) },
        },
      );
      setNotice(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Payment request failed.");
    } finally {
      setPaying(false);
      if (orderId) void refreshOrder(orderId, token);
    }
  }

  function openOrder(id: string) {
    setOrder(null);
    setOrderId(id);
    setError("");
    setNotice("");
    document.getElementById("order-panel")?.scrollIntoView({ behavior: "smooth" });
  }

  const currentStatus = order ? statusInfo[order.status] : undefined;

  if (!token || !user) {
    return (
      <main className="auth-page">
        <section className="auth-showcase">
          <div className="brand"><span className="brand-mark"><Sparkles size={18} /></span>orderflow</div>
          <div className="showcase-copy">
            <span className="eyebrow">THE COMMERCE SANDBOX</span>
            <h1>Every step.<br /><em>In sync.</em></h1>
            <p>Place an order, watch inventory reserve it, and complete payment through a live saga flow.</p>
          </div>
          <div className="showcase-footer"><span className="pulse-dot" /> Services connected locally <span className="showcase-line" /> <span>01 / 04</span></div>
          <div className="orb orb-one" /><div className="orb orb-two" />
        </section>
        <section className="auth-panel">
          <div className="auth-mobile-brand"><span className="brand-mark"><Sparkles size={17} /></span>orderflow</div>
          <div className="auth-box">
            <div className="auth-heading">
              <span className="eyebrow">{authMode === "login" ? "YOUR WORKSPACE" : "GET STARTED"}</span>
              <h2>{authMode === "login" ? "Welcome back" : "Create your account"}</h2>
              <p>{authMode === "login" ? "Sign in to explore the live order journey." : "A few details and you’re ready to place an order."}</p>
            </div>
            <form onSubmit={submitAuth} className="auth-form">
              {authMode === "register" && <label>Display name<input autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="How should we address you?" /></label>}
              <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
              <label>Password<input required type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={authMode === "register" ? "At least 8 characters" : "Enter your password"} /></label>
              {error && <div className="inline-error"><CircleAlert size={16} />{error}</div>}
              <button className="primary-button auth-submit" type="submit" disabled={authBusy}>{authBusy ? <LoaderCircle className="spin" size={17} /> : null}{authMode === "login" ? "Sign in" : "Create account"}<ArrowRight size={17} /></button>
            </form>
            <p className="auth-switch">{authMode === "login" ? "New to Orderflow?" : "Already have an account?"} <button onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setError(""); }}>{authMode === "login" ? "Create an account" : "Sign in"}</button></p>
          </div>
          <div className="auth-legal">Local development preview <span>·</span> Orderflow system demo</div>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><Sparkles size={18} /></span>orderflow<span className="brand-beta">LAB</span></div>
        <div className="workspace-switch"><span className="workspace-icon">{(user.display_name || user.email).charAt(0).toUpperCase()}</span><span className="workspace-label"><strong>Personal store</strong><small>Sandbox workspace</small></span><ChevronDown size={15} /></div>
        <span className="nav-label">WORKSPACE</span>
        <nav className="side-nav"><button className="nav-item active"><Store size={17} /> Storefront <span className="nav-live">LIVE</span></button><button className="nav-item" onClick={() => document.getElementById("order-panel")?.scrollIntoView({ behavior: "smooth" })}><PackageCheck size={17} /> Order journey</button></nav>
        <div className="sidebar-bottom"><div className="connection-card"><span className="connection-indicator"><span /></span><div><strong>Local services</strong><small>Connected for testing</small></div><span className="connection-menu">···</span></div><button className="profile-button" onClick={signOut}><span className="avatar">{(user.display_name || user.email).charAt(0).toUpperCase()}</span><span className="profile-copy"><strong>{user.display_name || user.email.split("@")[0]}</strong><small>{user.email}</small></span><LogOut size={16} /></button></div>
      </aside>

      <main className="main-content">
        <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>Storefront</strong></div><div className="topbar-right"><span className="environment-pill"><i /> DEVELOPMENT</span><button className="icon-button" title="Refresh inventory" onClick={() => token && loadInventory(token)}><RefreshCw size={16} /></button><div className="top-avatar">{(user.display_name || user.email).charAt(0).toUpperCase()}</div></div></header>
        <div className="content-wrap">
          <div className="page-intro"><div><div className="eyebrow intro-eyebrow">CHECKOUT SANDBOX <span>·</span> E2E FLOW</div><h1>Shop the flow.</h1><p>One checkout, four services, a real distributed order journey.</p></div><div className="intro-meta"><span className="meta-badge"><span className="pulse-dot" /> Events are live</span><span className="intro-date">LOCAL ENVIRONMENT <b>↗</b></span></div></div>

          {(error || notice) && <div className={`toast ${error ? "toast-error" : "toast-notice"}`}><span>{error ? <CircleAlert size={17} /> : <Check size={17} />}</span><p>{error || notice}</p><button onClick={() => { setError(""); setNotice(""); }} aria-label="Dismiss"><X size={16} /></button></div>}

          <section className="journey-card" id="order-panel">
            <div className="journey-top"><div><div className="eyebrow">SAGA MONITOR <span className="live-label"><i /> LIVE</span></div><h2>{order ? "Your order journey" : "Your next order, in motion"}</h2></div>{order ? <button className="text-button" onClick={() => { setOrder(null); setOrderId(null); setNotice(""); setError(""); }}>Start a new order <ArrowRight size={15} /></button> : <div className="journey-idle"><Clock3 size={15} /> Waiting for checkout</div>}</div>
            {order ? <>
              <div className="journey-steps">
                {flowSteps.map((step, index) => {
                  const stepIndex = order.status === "pending_inventory" ? 0 : order.status === "pending_payment" ? 1 : order.status === "confirmed" ? 2 : order.status === "payment_failed" ? 2 : order.status === "cancelled" ? 1 : -1;
                  const complete = stepIndex > index || order.status === "confirmed";
                  const active = stepIndex === index && ["pending_inventory", "pending_payment"].includes(order.status);
                  const Icon = step.icon;
                  return <div className={`journey-step ${complete ? "complete" : ""} ${active ? "current" : ""} ${stepIndex < 0 ? "failed" : ""}`} key={step.id}><div className="step-marker">{complete ? <Check size={16} /> : active ? <LoaderCircle className="spin" size={16} /> : <Icon size={16} />}</div><span>{step.label}</span>{index < flowSteps.length - 1 && <div className={`step-connector ${stepIndex > index ? "filled" : ""}`} />}</div>;
                })}
              </div>
              <div className={`order-status-box tone-${currentStatus?.tone ?? "blue"}`}><div className="status-icon">{order.status === "pending_inventory" ? <LoaderCircle className="spin" size={18} /> : order.status === "pending_payment" ? <CreditCard size={18} /> : order.status === "confirmed" ? <Check size={18} /> : <CircleAlert size={18} />}</div><div className="status-copy"><strong>{currentStatus?.title ?? order.status}</strong><span>{currentStatus?.detail ?? "The order service returned an unknown state."}</span></div><div className="order-ref"><span>ORDER REFERENCE</span><strong>{order.orderId.slice(0, 8).toUpperCase()}</strong></div>{order.status === "pending_payment" && <button className="primary-button pay-button" onClick={() => payForOrder()} disabled={paying}>{paying ? <LoaderCircle className="spin" size={16} /> : <CreditCard size={16} />}{paying ? "Processing" : `Pay ${money.format(Number(order.totalAmount))}`}</button>}{order.status === "payment_failed" && <button className="primary-button pay-button" onClick={() => payForOrder(true)} disabled={paying}>{paying ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}{paying ? "Retrying" : `Retry · ${money.format(Number(order.totalAmount))}`}</button>}</div>
              <div className="order-summary"><div className="summary-title">ORDER SUMMARY <span>{order.items.length} {order.items.length === 1 ? "item" : "items"}</span></div>{order.items.map((line) => <div className="summary-line" key={line.id}><span>{line.quantity} × {line.sku}</span><span>{money.format(Number(line.price) * line.quantity)}</span></div>)}<div className="summary-total"><span>Order total</span><strong>{money.format(Number(order.totalAmount))}</strong></div></div>
            </> : <div className="empty-journey"><div className="empty-illustration"><span className="empty-ring ring-back" /><span className="empty-ring ring-front" /><div><ShoppingBag size={23} /></div><i className="spark spark-a">✳</i><i className="spark spark-b">✦</i></div><div><strong>Nothing in motion yet</strong><span>Add a few items and place an order to see each service take its turn.</span></div><button className="outline-button" onClick={() => document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" })}>Browse the catalog <ArrowDownRight size={15} /></button></div>}
          </section>

          <section className="orders-section" id="orders"><div className="section-heading"><div><div className="eyebrow">YOUR ACTIVITY</div><h2>Recent orders</h2><p>Orders associated with your signed-in account.</p></div><button className="outline-button small" onClick={() => token && loadOrders(token)}><RefreshCw size={14} /> Refresh</button></div>{orders.length === 0 ? <div className="orders-empty">No orders yet. Your order history will appear here after checkout.</div> : <div className="orders-list">{orders.map((entry) => { const status = statusInfo[entry.status]; return <button className={`order-history-row ${orderId === entry.orderId ? "selected" : ""}`} key={entry.orderId} onClick={() => openOrder(entry.orderId)}><span className={`history-mark tone-${status?.tone ?? "blue"}`}>{entry.status === "confirmed" ? <Check size={15} /> : entry.status === "pending_inventory" || entry.status === "pending_payment" ? <Clock3 size={15} /> : <CircleAlert size={15} />}</span><span className="history-main"><strong>Order {entry.orderId.slice(0, 8).toUpperCase()}</strong><small>{new Date(entry.createdAt).toLocaleString()}</small></span><span className={`history-status status-${status?.tone ?? "blue"}`}>{status?.title ?? entry.status}</span><strong className="history-total">{money.format(Number(entry.totalAmount))}</strong><ArrowRight size={15} className="history-arrow" /></button>; })}</div>}</section>

          <section className="catalog-section" id="catalog"><div className="section-heading"><div><div className="eyebrow">THE CATALOG</div><h2>Made for the everyday</h2><p>Inventory and pricing come from the Inventory service.</p></div><div className="catalog-controls"><span className="stock-indicator"><i /> {items.length} products in inventory</span><button className="outline-button small" onClick={() => token && loadInventory(token)}><RefreshCw size={14} /> Refresh</button></div></div>
            {loadingItems && items.length === 0 ? <div className="catalog-loading"><LoaderCircle className="spin" size={20} /> Loading products from inventory...</div> : items.length === 0 ? <div className="catalog-empty"><PackageCheck size={22} /><strong>No products yet</strong><span>Add inventory through the Inventory service, then refresh this page.</span></div> : <div className="product-grid">{items.map((item, index) => { const inCart = cart.find((line) => line.sku === item.sku)?.quantity ?? 0; const available = Math.max(0, item.quantity - inCart); const swatch = ["swatch-lilac", "swatch-amber", "swatch-mint", "swatch-coral", "swatch-blue"][index % 5]; return <article className="product-card" key={item.id}><div className={`product-art ${swatch} ${item.imageUrl ? "has-photo" : ""}`}><span className="product-category">OBJECTS / {String(index + 1).padStart(2, "0")}</span><div className="product-shape"><div className="shape-inner" /><span className="shape-glint" /></div>{item.imageUrl && <img className="product-photo" src={item.imageUrl} alt={item.name} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; event.currentTarget.parentElement?.classList.remove("has-photo"); }} />}<span className="art-corner">OF.</span></div><div className="product-info"><div className="product-name-row"><h3>{item.name}</h3><span className={`stock-tag ${available > 0 ? "available" : "unavailable"}`}>{available > 0 ? "IN STOCK" : "SOLD OUT"}</span></div><div className="product-sku">SKU {item.sku}</div><div className="product-buy-row"><strong>{money.format(Number(item.price))}</strong>{inCart > 0 ? <div className="quantity-control"><button onClick={() => changeCart(item.sku, -1)} aria-label={`Remove one ${item.name}`}><Minus size={14} /></button><span>{inCart}</span><button onClick={() => changeCart(item.sku, 1)} disabled={available <= 0} aria-label={`Add one ${item.name}`}><Plus size={14} /></button></div> : <button className="add-button" onClick={() => changeCart(item.sku, 1)} disabled={available <= 0}><Plus size={15} /> Add</button>}</div><div className="stock-note">{item.quantity} units available</div></div></article>; })}</div>}
          </section>

          <footer className="page-footer"><span><span className="brand-mark mini"><Sparkles size={12} /></span> Orderflow sandbox</span><span>Auth <b>3001</b> · Inventory <b>3002</b> · Orders <b>3003</b> · Payments <b>3004</b></span></footer>
        </div>
      </main>

      {cartCount > 0 && <div className="cart-dock"><div className="cart-dock-inner"><div className="cart-count"><ShoppingBag size={18} /><span>{cartCount}</span></div><div className="cart-dock-copy"><strong>Your bag</strong><span>{cartCount} items · {money.format(cartTotal)}</span></div><button className="primary-button checkout-button" onClick={placeOrder} disabled={placingOrder}>{placingOrder ? <LoaderCircle className="spin" size={16} /> : null}Place order <ArrowRight size={16} /></button><button className="cart-close" onClick={() => setCart([])} title="Clear cart"><X size={16} /></button></div></div>}
    </div>
  );
}
