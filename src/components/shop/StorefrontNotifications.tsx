import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { currentStoreId } from "@/lib/currentStore";
import { useQuery } from "@tanstack/react-query";
import { BellRing, CheckCircle2, ShoppingBag, Tag, X } from "lucide-react";
import { useRouterState } from "@tanstack/react-router";
import { getSupabase } from "@/lib/supabase";
import { StoreName } from "@/services/storeIdentity";

type Campaign = {
  id: string;
  kind: "promotion" | "announcement" | "product" | "demo_purchase";
  title: string;
  message: string;
  product_name: string | null;
  image_url: string | null;
  cta_label: string | null;
  cta_url: string | null;
  audience: "all" | "visitors" | "customers";
  interval_seconds: number;
  sort_order: number;
};
type RecentSale = {
  product_name: string;
  city: string | null;
  state: string | null;
  purchased_at: string;
};
type FeedItem = {
  id: string;
  source: "campaign" | "sale";
  kind: Campaign["kind"] | "real_purchase";
  title: string;
  message: string;
  image_url: string | null;
  cta_label: string | null;
  cta_url: string | null;
  interval_seconds: number;
  demo: boolean;
};

const VISITOR_KEY_STORAGE = "bewe-storefront-notification-visitor-v1";
function getVisitorKey() {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY_STORAGE);
    if (existing && existing.length >= 16) return existing;
    const created =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `visitor-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(VISITOR_KEY_STORAGE, created);
    return created;
  } catch {
    return null;
  }
}
function getSessionFlag(key: string) {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function setSessionFlag(key: string) {
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {
    /* storage unavailable */
  }
}

export function StorefrontNotifications() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [audience, setAudience] = useState<"visitors" | "customers">("visitors");
  const [audienceReady, setAudienceReady] = useState(false);
  const [visitorKey, setVisitorKey] = useState<string | null>(null);
  const [approvedIds, setApprovedIds] = useState<string[]>([]);
  const [approvalReady, setApprovalReady] = useState(false);
  const [evaluatedCampaignIds, setEvaluatedCampaignIds] = useState<string[]>([]);
  const [campaignDismissedIds, setCampaignDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    setVisitorKey(getVisitorKey());
  }, []);

  const sessionQuery = useQuery({
    queryKey: ["storefront-notification-audience"],
    queryFn: async () => {
      const sb = getSupabase();
      const { data } = await sb.auth.getUser();
      return data.user ? ("customers" as const) : ("visitors" as const);
    },
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (sessionQuery.data) {
      setAudience(sessionQuery.data);
      setAudienceReady(true);
    } else if (sessionQuery.isError) {
      setAudience("visitors");
      setAudienceReady(true);
    }
  }, [sessionQuery.data, sessionQuery.isError]);

  const campaignsQuery = useQuery({
    queryKey: ["storefront-notifications"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_notifications")
        .select(
          "id,kind,title,message,product_name,image_url,cta_label,cta_url,audience,interval_seconds,sort_order",
        )
        .eq("store_id", await currentStoreId())
        .eq("is_active", true)
        .order("sort_order")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Campaign[];
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const settingsQuery = useQuery({
    queryKey: ["storefront-notification-settings"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_notification_settings")
        .select("real_sales_enabled")
        .eq("store_id", await currentStoreId())
        .maybeSingle();
      if (error) throw error;
      return Boolean(data?.real_sales_enabled);
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const salesQuery = useQuery({
    queryKey: ["storefront-recent-paid-sales"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_storefront_recent_sales", {
        p_store: await currentStoreId(),
      });
      if (error) throw error;
      return (data ?? []) as RecentSale[];
    },
    enabled: settingsQuery.data === true,
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });

  const feed = useMemo<FeedItem[]>(() => {
    const campaigns = (campaignsQuery.data ?? [])
      .filter((item) => item.audience === "all" || item.audience === audience)
      .map((item) => ({
        id: item.id,
        source: "campaign" as const,
        kind: item.kind,
        title: item.title,
        message: item.message,
        image_url: item.image_url,
        cta_label: item.cta_label,
        cta_url: item.cta_url,
        interval_seconds: item.interval_seconds,
        demo: item.kind === "demo_purchase",
      }));
    const sales = (salesQuery.data ?? []).map((sale, i) => ({
      id: `paid-sale-${i}-${sale.purchased_at}-${sale.product_name}`,
      source: "sale" as const,
      kind: "real_purchase" as const,
      title: "Compra confirmada",
      message: `Um cliente${sale.city ? ` de ${sale.city}${sale.state ? "/" + sale.state : ""}` : ""} adquiriu ${sale.product_name}.`,
      image_url: null,
      cta_label: null,
      cta_url: null,
      interval_seconds: 35,
      demo: false,
    }));
    return [...sales, ...campaigns];
  }, [campaignsQuery.data, salesQuery.data, audience]);

  const visibleFeed = useMemo(
    () =>
      feed.filter(
        (item) =>
          !dismissed.includes(item.id) &&
          !campaignDismissedIds.includes(item.id) &&
          !getSessionFlag(`bewe-notification-clicked-${item.id}`) &&
          (item.source === "sale" || approvedIds.includes(item.id)),
      ),
    [feed, dismissed, approvedIds, campaignDismissedIds],
  );
  const current = visibleFeed.length ? visibleFeed[index % visibleFeed.length] : null;

  // Approve only one item at a time through the database policy function. This is the authoritative
  // frequency gate, shared across browser sessions for the same anonymous visitor.
  useEffect(() => {
    let cancelled = false;
    setApprovedIds([]);
    setEvaluatedCampaignIds([]);
    setApprovalReady(false);
    const campaigns = feed.filter((item) => item.source === "campaign");
    if (!visitorKey || campaigns.length === 0) {
      setApprovalReady(true);
      return;
    }
    void (async () => {
      const approved: string[] = [];
      const evaluated: string[] = [];
      for (const item of campaigns) {
        if (cancelled) return;
        const { data, error } = await getSupabase().rpc("evaluate_storefront_notification", {
          p_visitor_key: visitorKey,
          p_notification_id: item.id,
          p_event_type: "impression",
        });
        if (!error && data?.allowed === true) {
          approved.push(item.id);
          evaluated.push(item.id);
          break; // one authorized campaign at a time, so the feed cannot consume the daily cap.
        }
        if (!error && data?.allowed === false) evaluated.push(item.id);
      }
      if (!cancelled) {
        setApprovedIds(approved);
        setEvaluatedCampaignIds(evaluated);
        setApprovalReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visitorKey, campaignsQuery.data, audience]);

  useEffect(() => {
    if (!current) return;
    const impressionKey = `bewe-notification-impression-${current.id}`;
    if (!getSessionFlag(impressionKey)) setSessionFlag(impressionKey);
    const delay = Math.max(15, Math.min(180, current.interval_seconds)) * 1000;
    const timer = window.setTimeout(
      () => setIndex((value) => (value + 1) % Math.max(1, visibleFeed.length)),
      delay,
    );
    return () => window.clearTimeout(timer);
  }, [current?.id, current?.interval_seconds, visibleFeed.length]);

  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/entrar") ||
    pathname.startsWith("/cadastro") ||
    pathname.startsWith("/checkout")
  )
    return null;
  if (!audienceReady || !approvalReady || !current) return null;

  const Icon =
    current.kind === "promotion"
      ? Tag
      : current.kind === "real_purchase" || current.kind === "demo_purchase"
        ? ShoppingBag
        : current.kind === "product"
          ? CheckCircle2
          : BellRing;
  const close = () => {
    setDismissed((previous) => [...previous, current.id]);
    if (current.source === "campaign" && visitorKey && !evaluatedCampaignIds.includes(current.id)) {
      void getSupabase().rpc("evaluate_storefront_notification", {
        p_visitor_key: visitorKey,
        p_notification_id: current.id,
        p_event_type: "dismiss",
      });
    }
    if (current.source === "campaign")
      setCampaignDismissedIds((previous) => [...previous, current.id]);
    setIndex((value) => (visibleFeed.length > 1 ? (value + 1) % (visibleFeed.length - 1) : 0));
  };
  const click = () => {
    setSessionFlag(`bewe-notification-clicked-${current.id}`);
    setDismissed((previous) =>
      previous.includes(current.id) ? previous : [...previous, current.id],
    );
    if (current.source === "campaign" && visitorKey) {
      void getSupabase().rpc("evaluate_storefront_notification", {
        p_visitor_key: visitorKey,
        p_notification_id: current.id,
        p_event_type: "click",
      });
    }
  };

  return (
    <aside
      className="fixed bottom-4 left-4 z-[80] w-[min(360px,calc(100vw-2rem))] animate-in slide-in-from-left-3 duration-300"
      aria-live="polite"
      aria-label="Notificação da loja"
    >
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 pr-10 shadow-[0_12px_36px_rgba(15,23,42,0.18)]">
        <button
          type="button"
          onClick={close}
          aria-label="Fechar notificação"
          className="absolute right-2 top-2 grid size-7 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="size-4" />
        </button>
        <div className="flex items-center gap-3">
          {current.image_url ? (
            <img
              src={current.image_url}
              alt=""
              className="size-14 shrink-0 rounded-lg bg-slate-50 object-contain"
            />
          ) : (
            <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-orange-50 text-orange-600">
              <Icon className="size-6" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-semibold leading-5 text-slate-900">{current.title}</p>
              {current.demo && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800">
                  Demonstração
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-600">{current.message}</p>
            {current.cta_url && current.cta_label && (
              <a
                href={current.cta_url}
                onClick={click}
                target={current.cta_url.startsWith("https://") ? "_blank" : undefined}
                rel={current.cta_url.startsWith("https://") ? "noopener noreferrer" : undefined}
                className="mt-2 inline-flex items-center text-xs font-semibold text-orange-600 hover:text-orange-700"
              >
                {current.cta_label}
                <span className="ml-1" aria-hidden="true">
                  →
                </span>
              </a>
            )}
            {!current.cta_url && (
              <p className="mt-1.5 text-[10px] text-slate-400">
                {current.source === "sale" ? (
                  "Pedido com pagamento confirmado"
                ) : current.demo ? (
                  "Conteúdo ilustrativo"
                ) : (
                  <StoreName />
                )}
              </p>
            )}
          </div>
        </div>
        <div className="mt-3 h-0.5 overflow-hidden rounded-full bg-slate-100">
          <div
            key={current.id}
            className="h-full origin-left animate-[notification-progress_var(--notification-duration)_linear_forwards] bg-orange-500"
            style={{ "--notification-duration": `${current.interval_seconds}s` } as CSSProperties}
          />
        </div>
      </div>
    </aside>
  );
}
