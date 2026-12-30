"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { publicCatalogSupabase } from "@/lib/public-catalog-supabase";
import { parseFazerSource, type FazerField } from "@/lib/fazercards-source";
import { getCatalogImageUrl } from "@/lib/fazercards-image";
import { getEffectiveCatalogImageUrl } from "@/lib/catalog-image";
import { getProductStock } from "@/lib/product-stock";
import Link from "next/link";
import Image from "next/image";

export default function ProductDetailPage() {
  const params = useParams();
  const router = useRouter();
  const productId = params?.id;
  const [product, setProduct] = useState<any>(null);
  const [sellerEmail, setSellerEmail] = useState<string>("contact@inskeys.com");
  const [currentUserEmail, setCurrentUserEmail] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [buyerEmail, setBuyerEmail] = useState("");
  const [processingPayment, setProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cryptomus" | "bkash" | "binance_pay">("bkash");
  const [transactionId, setTransactionId] = useState("");
  const [binanceSubmitted, setBinanceSubmitted] = useState(false);
  const [submittedOrderId, setSubmittedOrderId] = useState("");
  const [buyerFields, setBuyerFields] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Array<{
    id: number;
    name: string;
    image_url?: string | null;
    image_override?: boolean | null;
    parent_category?: string | null;
    subcategory?: string | null;
  }>>([]);

  useEffect(() => {
    async function loadProductAndSeller() {
      if (!productId) return;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: bannedData } = await supabase.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
          if (bannedData) {
            router.push("/dashboard");
            return;
          }
          if (user.email) {
            setCurrentUserEmail(user.email);
            setBuyerEmail(user.email);
          }
        }
        const { data, error } = await publicCatalogSupabase.from("catalog_products").select("*").eq("id", productId).maybeSingle();
        if (error || !data) {
          setLoading(false);
          return;
        }
        setProduct(data);
        const { data: categoryData } = await supabase
          .from("categories")
          .select("id, name, image_url, image_override, parent_category, subcategory");
        setCategories(categoryData || []);
        const providerMeta = parseFazerSource(data.source_url);
        setBuyerFields(Object.fromEntries((providerMeta?.fields || []).map((field) => [field.key, ""])));
        await fetch("/api/product/view", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: data.id }),
        });
        if (data.seller_id) {
          await publicCatalogSupabase.from("public_sellers").select("id, shop_name").eq("id", data.seller_id).maybeSingle();
        }
      } catch (err) {
      } finally {
        setLoading(false);
      }
    }
    loadProductAndSeller();
  }, [productId, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white p-4 sm:p-6 md:p-10 transition-colors duration-200">
        <div className="max-w-4xl mx-auto space-y-6 animate-pulse">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="w-28 h-8 bg-slate-200 dark:bg-slate-800 rounded-lg"></div>
            <div className="w-24 h-8 bg-slate-200 dark:bg-slate-800 rounded-xl"></div>
          </div>
          <div className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="w-full aspect-square bg-slate-200 dark:bg-slate-800/80 rounded-2xl"></div>
            <div className="space-y-4">
              <div className="w-24 h-4 bg-slate-200 dark:bg-slate-800 rounded"></div>
              <div className="w-3/4 h-8 bg-slate-200 dark:bg-slate-800 rounded"></div>
              <div className="w-1/2 h-5 bg-slate-200 dark:bg-slate-800 rounded"></div>
              <div className="w-full h-24 bg-slate-200 dark:bg-slate-800/60 rounded-xl"></div>
              <div className="w-full h-12 bg-slate-200 dark:bg-slate-800 rounded-2xl"></div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col items-center justify-center p-4 space-y-4 transition-colors duration-200">
        <h2 className="text-xl font-bold">Product Not Found</h2>
        <Link href="/" className="text-xs text-sky-500 dark:text-sky-400 underline">← Return to Storefront</Link>
      </div>
    );
  }

  const fazerMeta = parseFazerSource(product.source_url);
  const isFazerProduct = Boolean(fazerMeta);
  const providerOrderingEnabled = process.env.NEXT_PUBLIC_FAZERCARDS_ORDERING_ENABLED === "true";
  const manualPaymentEnabled = process.env.NEXT_PUBLIC_MANUAL_PAYMENT_ENABLED !== "false";
  const stockCount = getProductStock(product);
  const isManual = product.delivery_type === "manual";
  const providerStockAvailable = stockCount === null || stockCount > 0;
  const isAvailable = isFazerProduct
    ? providerStockAvailable && (providerOrderingEnabled || manualPaymentEnabled)
    : (isManual ? true : (stockCount ?? 0) > 0);
  const showCryptomus = !isFazerProduct || providerOrderingEnabled;
  const usdToBdtRate = Number(process.env.NEXT_PUBLIC_USD_TO_BDT_RATE || "125");
  const bkashNumber = process.env.NEXT_PUBLIC_BKASH_NUMBER || "01797362397";
  const isOfficial = !product.seller_id || product.seller_name === "Official Store";
  const hasDiscount = Boolean(product.discount_price && product.discount_price < product.price && (!product.discount_until || new Date(product.discount_until) > new Date()));
  const finalPrice = hasDiscount ? product.discount_price : product.price;
  const expectedBdt = Math.ceil(Number(finalPrice) * (Number.isFinite(usdToBdtRate) && usdToBdtRate > 0 ? usdToBdtRate : 125));
  const discountPercent = hasDiscount && product.price > 0 ? (((product.price - product.discount_price) / product.price) * 100).toFixed(2) : null;
  const whatsappMessage = encodeURIComponent(`Hello Inskeys, I would like to purchase: "${product.title}" (Price: $${finalPrice} USD). Is it available?`);
  const whatsappUrl = `https://wa.me/8801797362397?text=${whatsappMessage}`;
  const imageSrc = getCatalogImageUrl(getEffectiveCatalogImageUrl(product, categories));

  const validateFazerFields = () => {
    if (!fazerMeta) return true;
    const missing = fazerMeta.fields
      .filter((field) => (field as FazerField & { required?: boolean }).required !== false)
      .filter((field) => !String(buyerFields[field.key] || "").trim())
      .map((field) => field.label || field.key);
    if (missing.length) {
      setPaymentError(`Please complete: ${missing.join(", ")}.`);
      return false;
    }
    return true;
  };

  const handleProceedPayment = async () => {
    const emailToUse = buyerEmail.trim() || currentUserEmail;
    if (!emailToUse || !emailToUse.includes("@")) {
      setPaymentError("A valid email is required to deliver your product.");
      return;
    }
    if (!validateFazerFields()) return;
    setProcessingPayment(true);
    setPaymentError("");
    try {
      const res = await fetch("/api/checkout/cryptomus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, buyerEmail: emailToUse, buyerFields }),
      });
      const data = await res.json();
      if (data.checkoutUrl) {
        if (data.orderId) {
          sessionStorage.setItem(`inskeys_order_email:${data.orderId}`, emailToUse);
        }
        window.location.href = data.checkoutUrl;
      } else {
        setPaymentError(data.error || "Failed to initialize payment gateway.");
      }
    } catch {
      setPaymentError("Gateway connection failed. Please try again.");
    } finally {
      setProcessingPayment(false);
    }
  };

  const handleManualPaymentSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailToUse = buyerEmail.trim() || currentUserEmail;
    if (!emailToUse || !emailToUse.includes("@")) {
      setPaymentError("Please enter a valid delivery email.");
      return;
    }
    if (!transactionId.trim()) {
      setPaymentError(`Please enter your ${paymentMethod === "bkash" ? "bKash" : "Binance Pay"} transaction ID.`);
      return;
    }
    setProcessingPayment(true);
    setPaymentError("");
    try {
      const res = await fetch("/api/checkout/binance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, buyerEmail: emailToUse, transactionId: transactionId.trim(), paymentMethod, buyerFields }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data.error || "Could not submit your payment details.");
        return;
      }
      if (data.orderId) {
        sessionStorage.setItem(`inskeys_order_email:${data.orderId}`, emailToUse);
      }
      setSubmittedOrderId(data.orderId);
      setBinanceSubmitted(true);
    } catch {
      setPaymentError("Could not submit your transaction ID. Please try again.");
    } finally {
      setProcessingPayment(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white selection:bg-sky-500 selection:text-white p-4 sm:p-6 md:p-10 transition-colors duration-200">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              <Image src="/icon.png" alt="Inskeys" width={32} height={32} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
            </div>
            <span className="font-black text-base tracking-tight text-slate-900 dark:text-white">Inskeys</span>
          </Link>
          <Link href="/" onClick={(event) => { if (window.history.length > 1) { event.preventDefault(); router.back(); } }} className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-1.5 rounded-xl transition">← Back to Products</Link>
        </div>
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-8 shadow-sm dark:shadow-2xl relative overflow-hidden transition-colors duration-200">
          <div className="absolute top-0 right-0 w-80 h-80 bg-sky-500/5 rounded-full blur-3xl pointer-events-none"></div>
          <div className="space-y-3 relative z-10">
            <div className="w-full aspect-square bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700/70 relative flex items-center justify-center">
              {imageSrc ? (
                <img src={imageSrc} alt={product.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <span className="text-slate-400 dark:text-slate-500 text-sm font-mono">🎮 No Image Available</span>
              )}
              {hasDiscount && <div className="absolute top-0 left-0 bg-emerald-500 text-white text-[11px] font-black px-2 py-1 rounded-br-xl rounded-tl-xl shadow-lg">{discountPercent}% OFF</div>}
              <div className="absolute bottom-0 right-0 bg-black/70 backdrop-blur-md text-[11px] text-slate-200 px-2 py-1 rounded-tl-xl rounded-br-xl font-mono flex items-center gap-1 border-t border-l border-white/10"><span>👁️</span><span>{product.views || 0} views</span></div>
            </div>
          </div>
          <div className="flex flex-col justify-between space-y-6 relative z-10">
            <div className="space-y-4">
              <div>
                <span className="text-xs font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider block mb-1">{product.category}</span>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-snug">{product.title}</h1>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {isOfficial ? (
                  <span className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1.5"><span className="w-4 h-4 rounded-full bg-[#1877F2] flex items-center justify-center shrink-0 shadow-xs"><svg className="w-2.5 h-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg></span><span>Official Store</span></span>
                ) : (
                  <Link href={`/seller/${product.seller_id}`} className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-sky-600 dark:hover:text-sky-400 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"><span>🏪</span><span>{product.seller_name || "Merchant"}</span><span className="text-[10px] text-sky-600 dark:text-sky-400">View Shop →</span></Link>
                )}
                {!isOfficial && <Link href={`/dashboard?tab=messages&contact=${encodeURIComponent(sellerEmail)}`} className="bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/20 px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 transition"><span>💬</span><span>Chat with Seller</span></Link>}
                {isManual ? <span className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1"><span>🕒</span> Manual Delivery</span> : <span className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1"><span>⚡</span> Auto Delivery</span>}
                {!isManual && <span className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg font-medium text-slate-600 dark:text-slate-400">Stock: <strong className={stockCount === null || stockCount > 0 ? "text-emerald-500 dark:text-emerald-400 font-bold" : "text-rose-500 dark:text-rose-400 font-bold"}>{stockCount === null ? "Available" : `${stockCount} available`}</strong></span>}
                <span className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg font-medium text-slate-600 dark:text-slate-400">Sold: <strong className="text-slate-900 dark:text-white font-bold">{product.sold_count || 0}</strong></span>
              </div>
              <div className="bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl flex items-center justify-between">
                <div><span className="text-xs text-slate-500 dark:text-slate-400 uppercase font-semibold block">Total Price</span>{hasDiscount && <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">Special Limited Offer</span>}</div>
                <div className="text-right">
                  {hasDiscount ? (
                    <div className="flex items-baseline gap-2 justify-end"><span className="text-sm line-through text-slate-400 dark:text-slate-500 font-mono">${product.price}</span><span className="text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono">${product.discount_price} <span className="text-xs text-slate-500 font-sans">USD</span></span></div>
                  ) : (
                    <span className="text-3xl font-black text-sky-600 dark:text-sky-400 font-mono">${product.price} <span className="text-xs text-slate-500 font-sans">USD</span></span>
                  )}
                </div>
              </div>
              <div className="space-y-1.5"><h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">Product Description & Redemption</h3><p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line bg-slate-100 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80">{product.description || "Digital voucher code with instant delivery upon blockchain confirmation."}</p></div>
              <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-xl"><span>🛡️</span><span><strong>36-Hour Buyer Protection:</strong> Funds are held in escrow until product activation validity is confirmed.</span></div>
            </div>
            <div className="space-y-3 pt-2">
              <button type="button" onClick={() => setIsPaymentModalOpen(true)} disabled={!isAvailable} className={`w-full py-3.5 rounded-2xl font-bold text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer ${isAvailable ? "bg-[#0052FF] hover:bg-[#0043D1] text-white shadow-blue-500/20 active:scale-98" : "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed border border-slate-300 dark:border-slate-700"}`}><span>{isAvailable ? "Choose Payment Method" : "Out of Stock"}</span></button>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="w-full py-3.5 rounded-2xl font-bold text-sm transition-all duration-200 border border-[#25D366]/30 bg-[#25D366]/10 hover:bg-[#25D366]/20 text-[#25D366] flex items-center justify-center gap-2.5 cursor-pointer"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-5 h-5 fill-current"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" /></svg><span>Buy via WhatsApp</span></a>
            </div>
          </div>
        </div>
      </div>
      {isPaymentModalOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5 relative text-left">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div><h3 className="text-base font-black text-slate-900 dark:text-white">Choose Payment Method</h3><p className="text-[11px] text-slate-500 mt-1">Secure checkout for {product.title}</p></div>
              <button type="button" onClick={() => { setIsPaymentModalOpen(false); setPaymentError(""); }} className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">✕</button>
            </div>
            {binanceSubmitted ? (
              <div className="space-y-4 text-center py-4">
                <div className="mx-auto w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center text-2xl">✓</div>
                <h4 className="text-lg font-black text-slate-900 dark:text-white">Payment details submitted</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">Your payment transaction ID has been received. We will verify the payment and then release your digital order.</p>
                <div className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-left"><p className="text-[10px] text-slate-500">Order ID</p><p className="font-mono text-xs break-all">{submittedOrderId}</p></div>
                <button type="button" onClick={() => { setIsPaymentModalOpen(false); setBinanceSubmitted(false); setTransactionId(""); }} className="w-full rounded-xl bg-sky-600 text-white py-3 text-sm font-bold">Close</button>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
                  <div><p className="text-[11px] text-slate-500">{product.title}</p><p className="text-xs font-bold mt-1">Total payable</p></div>
                  <p className="text-xl font-black text-sky-600 dark:text-sky-400">${Number(finalPrice).toFixed(2)} USD</p>
                </div>
                <div className={`grid grid-cols-1 ${showCryptomus ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-2`}>
                  {manualPaymentEnabled && <button type="button" onClick={() => { setPaymentMethod("bkash"); setPaymentError(""); }} className={`rounded-xl border p-3 text-xs font-bold ${paymentMethod === "bkash" ? "border-pink-500 bg-pink-500/10 text-pink-600" : "border-slate-200 dark:border-slate-700"}`}>bKash</button>}
                  {manualPaymentEnabled && <button type="button" onClick={() => { setPaymentMethod("binance_pay"); setPaymentError(""); }} className={`rounded-xl border p-3 text-xs font-bold ${paymentMethod === "binance_pay" ? "border-yellow-500 bg-yellow-500/10 text-yellow-700" : "border-slate-200 dark:border-slate-700"}`}>Binance Pay</button>}
                  {showCryptomus && <button type="button" onClick={() => { setPaymentMethod("cryptomus"); setPaymentError(""); }} className={`rounded-xl border p-3 text-xs font-bold ${paymentMethod === "cryptomus" ? "border-sky-500 bg-sky-500/10 text-sky-600" : "border-slate-200 dark:border-slate-700"}`}>Cryptomus</button>}
                </div>
                <div><label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Delivery Email Address *</label><input type="email" required value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} placeholder="your-email@example.com" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500" /></div>
                {isFazerProduct && fazerMeta?.fields.length ? (
                  <div className="space-y-3 rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">Information required for automatic delivery</p>
                    {fazerMeta.fields.map((field) => {
                      const options = Array.isArray(field.options) ? field.options : [];
                      const label = field.label || field.key;
                      const commonProps = {
                        value: buyerFields[field.key] || "",
                        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setBuyerFields((current) => ({ ...current, [field.key]: event.target.value })),
                        className: "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500",
                      };
                      return (
                        <div key={field.key}>
                          <label className="block text-[11px] font-semibold mb-1.5 text-slate-700 dark:text-slate-300">{label}{(field as FazerField & { required?: boolean }).required !== false ? " *" : ""}</label>
                          {options.length ? (
                            <select {...commonProps}>
                              <option value="">Select {label}</option>
                              {options.map((option, index) => {
                                const value = String((option as any).value ?? (option as any).id ?? (option as any).name ?? option);
                                const optionLabel = String((option as any).label ?? (option as any).name ?? value);
                                return <option key={`${field.key}-${index}`} value={value}>{optionLabel}</option>;
                              })}
                            </select>
                          ) : (
                            <input {...commonProps} type={field.type === "number" ? "number" : "text"} placeholder={`Enter ${label}`} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                {paymentMethod === "cryptomus" && showCryptomus ? (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500">Pay securely using the supported crypto options on the Cryptomus invoice.</p>
                    <button type="button" disabled={processingPayment} onClick={handleProceedPayment} className="w-full py-3.5 rounded-xl bg-[#0052FF] hover:bg-[#0043D1] disabled:opacity-50 text-white text-sm font-extrabold">{processingPayment ? "Connecting..." : "Proceed to Cryptomus Invoice →"}</button>
                  </div>
                ) : (
                  <form onSubmit={handleManualPaymentSubmission} className="space-y-3">
                    {paymentMethod === "bkash" ? (
                      <div className="rounded-xl border border-pink-500/30 bg-pink-500/5 p-4 space-y-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">Pay with bKash Send Money</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">Send exactly <strong>৳{expectedBdt.toLocaleString("en-BD")}</strong> to the bKash number below, then enter the TrxID from your receipt.</p>
                        <div className="rounded-lg bg-white dark:bg-slate-900 p-3 text-xs"><p className="text-slate-500">bKash Send Money Number</p><p className="font-mono text-lg font-black tracking-wide">{bkashNumber}</p><p className="text-[10px] text-slate-500 mt-2">Rate used: ৳{(Number.isFinite(usdToBdtRate) && usdToBdtRate > 0 ? usdToBdtRate : 125).toLocaleString("en-BD")} = $1 USD</p></div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/5 p-4 space-y-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">Pay with Binance Pay</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">Send exactly <strong>{Number(finalPrice).toFixed(2)} USD</strong> to the Binance Pay account below, then enter the transaction ID from your payment receipt.</p>
                        {process.env.NEXT_PUBLIC_BINANCE_PAY_QR_URL && <img src={process.env.NEXT_PUBLIC_BINANCE_PAY_QR_URL} alt="Binance Pay QR code" className="mx-auto max-h-40 object-contain rounded-lg" />}
                        <div className="rounded-lg bg-white dark:bg-slate-900 p-3 text-xs"><p className="text-slate-500">Payee</p><p className="font-bold">{process.env.NEXT_PUBLIC_BINANCE_PAY_NAME || "Shadow--X"}</p><p className="text-slate-500 mt-2">Binance Pay ID</p><p className="font-mono font-bold break-all">{process.env.NEXT_PUBLIC_BINANCE_PAY_ID || "822846695"}</p></div>
                      </div>
                    )}
                    <div><label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">{paymentMethod === "bkash" ? "bKash TrxID" : "Binance Pay Transaction ID"} *</label><input required pattern="[A-Za-z0-9._-]{5,180}" title="Use the actual payment reference only; links are not accepted." value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder={paymentMethod === "bkash" ? "Enter bKash TrxID" : "Enter transaction ID"} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-3 text-xs font-mono focus:outline-none focus:border-sky-500" /><p className="mt-1 text-[10px] text-slate-500">Only the payment reference is accepted. Links and messages are blocked.</p></div>
                    <button type="submit" disabled={processingPayment || false} className={`w-full py-3.5 rounded-xl disabled:opacity-50 text-white text-sm font-extrabold ${paymentMethod === "bkash" ? "bg-pink-600 hover:bg-pink-700" : "bg-[#F0B90B] hover:bg-[#D9A500] text-slate-950"}`}>{processingPayment ? "Submitting..." : "I have paid — Submit Transaction ID"}</button>
                    <p className="text-[10px] text-slate-500 text-center">After submission, we will verify the payment and release the digital delivery.</p>
                  </form>
                )}
                {paymentError && <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3 text-xs text-rose-600">{paymentError}</div>}
                <p className="text-[10px] text-center text-slate-500">36-Hour Buyer Protection applies after payment verification.</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
