"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { getEffectiveCatalogImageUrl } from "@/lib/catalog-image";
import { getProductStock } from "@/lib/product-stock";
import Link from "next/link";
import Image from "next/image";

interface Product {
  id: number;
  title: string;
  category: string;
  parent_category?: string | null;
  subcategory?: string | null;
  price: number;
  discount_price?: number | null;
  discount_until?: string | null;
  delivery_type?: "auto" | "manual";
  description: string;
  image_url: string | null;
  voucher_codes?: string | null;
  source_url?: string | null;
  provider_stock?: number | null;
  provider_stock_updated_at?: string | null;
  sold_count?: number;
}

interface Category {
  id: number;
  name: string;
  image_url?: string | null;
  image_override?: boolean | null;
  parent_category?: string | null;
  subcategory?: string | null;
  product_count?: number | null;
}

interface Seller {
  id: string;
  shop_name: string;
  country: string;
  description?: string | null;
  seller_level?: string | null;
  document_type?: string | null;
  document_number?: string | null;
  document_front_url?: string | null;
  document_back_url?: string | null;
  verification_status: "pending" | "verified" | "rejected";
  created_at?: string;
}

interface SupportTicket {
  id: number;
  user_id?: string | null;
  user_name?: string | null;
  user_email: string;
  role?: string | null;
  subject: string;
  message: string;
  status: "open" | "in_progress" | "resolved";
  admin_reply?: string | null;
  created_at: string;
  messages?: TicketMessage[];
}

interface TicketMessage {
  id: number;
  sender_type: "user" | "admin";
  sender_name?: string | null;
  message: string;
  created_at: string;
}

interface SellerEarning {
  id: number;
  seller_id: string;
  order_id: number;
  gross_amount: number;
  platform_fee: number;
  net_amount: number;
  currency: string;
  status: "hold" | "available" | "paid" | "reversed";
  hold_until: string;
  created_at: string;
  available_at?: string | null;
}

interface BannedUser {
  user_id: string;
  user_email: string;
  locked_by: string;
}

export default function SecretAdminPortal() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [passwordInput, setPasswordInput] = useState<string>("");
  const [passwordError, setPasswordError] = useState<string>("");
  
  const [activeTab, setActiveTab] = useState<
    "all_products" | "add_product" | "categories" | "earnings" | "merchants" | "tickets" | "users"
  >("all_products");
  
  const [productStep, setProductStep] = useState<1 | 2>(1);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [bannedUsers, setBannedUsers] = useState<BannedUser[]>([]);
  const [earnings, setEarnings] = useState<SellerEarning[]>([]);
  const [expandedTicketId, setExpandedTicketId] = useState<number | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [replySubmittingId, setReplySubmittingId] = useState<number | null>(null);
  
  // Product Form States
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [discountPrice, setDiscountPrice] = useState("");
  const [discountDurationType, setDiscountDurationType] = useState<"none" | "lifetime" | "custom">("none");
  const [discountDays, setDiscountDays] = useState("7");
  const [deliveryType, setDeliveryType] = useState<"auto" | "manual">("auto");
  const [description, setDescription] = useState("");
  const [voucherCodes, setVoucherCodes] = useState("");
  
  // Category Form States
  const [categoryName, setCategoryName] = useState("");
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [categoryImageFile, setCategoryImageFile] = useState<File | null>(null);
  const [categoryImagePreview, setCategoryImagePreview] = useState<string | null>(null);
  const [existingCategoryImageUrl, setExistingCategoryImageUrl] = useState<string | null>(null);
  const [existingCategoryImageOverride, setExistingCategoryImageOverride] = useState(false);
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryScope, setCategoryScope] = useState<"parent" | "all">("parent");
  
  // Status message
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const savedAuth = sessionStorage.getItem("admin_authenticated");
    if (savedAuth === "true") {
      setIsAuthenticated(true);
      fetchAllData();
    }
  }, []);

  const fetchAllData = () => {
    fetchCategories();
    fetchProducts();
    fetchSellers();
    fetchTickets();
    fetchBannedUsers();
    fetchEarnings();
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      if (!response.ok) {
        setPasswordError("Access Denied: Invalid Administrative Passkey.");
        return;
      }
      setIsAuthenticated(true);
      sessionStorage.setItem("admin_authenticated", "true");
      setPasswordInput("");

      const returnPath = sessionStorage.getItem("admin_return_path");
      if (returnPath && returnPath.startsWith("/4517")) {
        sessionStorage.removeItem("admin_return_path");
        window.location.assign(returnPath);
        return;
      }

      fetchAllData();
    } catch {
      setPasswordError("Could not connect to the admin login service.");
    }
  };

  const handleLogout = () => {
    fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
    sessionStorage.removeItem("admin_authenticated");
    setIsAuthenticated(false);
    setPasswordInput("");
  };

  const adminRequest = async (init: RequestInit = {}) => {
    const response = await fetch("/api/admin/portal", {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers || {}) },
      credentials: "same-origin",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Admin request failed.");
    return result;
  };

  const fetchResource = async (resource: string) => {
    const response = await fetch(`/api/admin/portal?resource=${encodeURIComponent(resource)}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not load admin data.");
    return result;
  };

  const fetchCategories = async () => {
    try {
      const result = await fetchResource("categories");
      setCategories(result.categories || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load categories.");
    }
  };

  const fetchProducts = async () => {
    try {
      const result = await fetchResource("products");
      setProducts(result.products || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load products.");
    }
  };

  const fetchSellers = async () => {
    try {
      const result = await fetchResource("sellers");
      setSellers(result.sellers || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load sellers.");
    }
  };

  const fetchTickets = async () => {
    try {
      const result = await fetchResource("tickets");
      setTickets(result.tickets || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load tickets.");
    }
  };

  const fetchBannedUsers = async () => {
    try {
      const result = await fetchResource("banned_users");
      setBannedUsers(result.bannedUsers || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load banned users.");
    }
  };

  const fetchEarnings = async () => {
    try {
      const result = await fetchResource("earnings");
      const earningSellers = result.sellers || [];
      setSellers((current) => {
        if (!current.length) return earningSellers;
        const balances = new Map(earningSellers.map((seller: Seller & { balance?: number; hold_balance?: number; total_sales?: number }) => [seller.id, seller]));
        return current.map((seller) => ({ ...seller, ...(balances.get(seller.id) || {}) }));
      });
      setEarnings(result.earnings || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load seller earnings.");
    }
  };

  const handleToggleLock = async (userId: string | null | undefined, userEmail: string) => {
    if (!userId) return;
    const isBanned = bannedUsers.some((b) => b.user_id === userId);
    try {
      await adminRequest({
        method: "POST",
        body: JSON.stringify({
          action: isBanned ? "unban_user" : "ban_user",
          userId,
          userEmail,
        }),
      });
      setMessage(`Account ${isBanned ? "unlocked" : "locked"} successfully: ${userEmail}`);
      await fetchBannedUsers();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Lock toggle failed.");
    }
  };

  const handleQuickStatusUpdate = async (ticketId: number, status: string) => {
    try {
      await adminRequest({
        method: "POST",
        body: JSON.stringify({ action: "update_ticket", ticketId, status }),
      });
      setMessage(`Ticket #${ticketId} status updated to ${status}`);
      await fetchTickets();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Update failed.");
    }
  };

  const handleReplyTicket = async (ticketId: number) => {
    const reply = (replyDrafts[ticketId] || "").trim();
    if (!reply) return;
    setReplySubmittingId(ticketId);
    try {
      await adminRequest({
        method: "POST",
        body: JSON.stringify({ action: "reply_ticket", ticketId, message: reply }),
      });
      setReplyDrafts((current) => ({ ...current, [ticketId]: "" }));
      setMessage(`Reply sent for ticket #${ticketId}.`);
      await fetchTickets();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Reply failed.");
    } finally {
      setReplySubmittingId(null);
    }
  };

  const activeSelectedCategory = categories.find(
    (c) => c.name.toLowerCase() === category.toLowerCase()
  );

  const handleUpdateSellerStatus = async (sellerId: string, status: "verified" | "rejected") => {
    try {
      await adminRequest({
        method: "POST",
        body: JSON.stringify({ action: "update_seller", sellerId, status }),
      });
      setMessage(`Merchant verification status updated to: ${status.toUpperCase()}`);
      await fetchSellers();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Error updating merchant.");
    }
  };

  const handleProductStepOneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!category) { setMessage("Please select a valid product category."); return; }
    setSubmitting(true); setMessage("");
    try {
      const autoCategoryImageUrl = activeSelectedCategory?.image_url || null;
      let computedDiscountUntil: string | null = null;
      if (discountDurationType === "custom" && discountDays) {
        const d = new Date(); d.setDate(d.getDate() + parseInt(discountDays)); computedDiscountUntil = d.toISOString();
      } else if (discountDurationType === "lifetime") {
        computedDiscountUntil = "2099-12-31T23:59:59Z";
      }
      const result = await adminRequest({
        method: "POST",
        body: JSON.stringify({
          action: "save_product",
          productId: editingProductId,
          title: title.trim(),
          category,
          price: parseFloat(price),
          discount_price: discountPrice ? parseFloat(discountPrice) : null,
          discount_until: computedDiscountUntil,
          image_url: autoCategoryImageUrl,
          description: description.trim(),
        }),
      });
      if (!editingProductId && result.product?.id) setEditingProductId(result.product.id);
      setProductStep(2);
    } catch (error) {
      setMessage(`Error: ${error instanceof Error ? error.message : "Could not save product."}`);
    } finally { setSubmitting(false); }
  };

  const handleProductStepTwoSubmit = async () => {
    if (!editingProductId) return;
    setSubmitting(true); setMessage("");
    try {
      await adminRequest({
        method: "POST",
        body: JSON.stringify({
          action: "save_product_delivery",
          productId: editingProductId,
          deliveryType,
          voucherCodes: deliveryType === "auto" ? voucherCodes.trim() : null,
        }),
      });
      setMessage("Product published & delivery setup completed successfully!");
      resetProductForm(); await fetchProducts(); setActiveTab("all_products");
    } catch (error) {
      setMessage(`Error: ${error instanceof Error ? error.message : "Could not save delivery settings."}`);
    } finally { setSubmitting(false); }
  };

  const resetProductForm = () => {
    setEditingProductId(null); setTitle(""); setCategory(""); setPrice(""); setDiscountPrice("");
    setDiscountDurationType("none"); setDiscountDays("7"); setDeliveryType("auto"); setDescription(""); setVoucherCodes(""); setProductStep(1);
  };

  const startEditProduct = (p: Product) => {
    setEditingProductId(p.id); setTitle(p.title); setCategory(p.category); setPrice(p.price.toString());
    setDiscountPrice(p.discount_price ? p.discount_price.toString() : "");
    if (p.discount_until) {
      if (p.discount_until.startsWith("2099")) setDiscountDurationType("lifetime");
      else setDiscountDurationType("custom");
    } else {
      setDiscountDurationType("none");
    }
    setDeliveryType(p.delivery_type || "auto"); setDescription(p.description); setVoucherCodes(p.voucher_codes || "");
    setProductStep(1); setActiveTab("add_product"); window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteProduct = async (id: number) => {
    if (!confirm("Are you sure you want to permanently remove this product?")) return;
    try {
      await adminRequest({ method: "POST", body: JSON.stringify({ action: "delete_product", productId: id }) });
      await fetchProducts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete product.");
    }
  };

  const handleCategoryImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) { setCategoryImageFile(file); setCategoryImagePreview(URL.createObjectURL(file)); }
  };

  const uploadImageToStorage = async (file: File, folder: string, stableKey?: string) => {
    const fileName = `${folder}/${stableKey ? `${stableKey}-` : ""}${Date.now()}`;
    const { error } = await supabase.storage.from("product-images").upload(fileName, file, {
      cacheControl: "0",
      contentType: file.type || "image/webp",
      upsert: false,
    });
    if (error) throw error;
    const { data } = supabase.storage.from("product-images").getPublicUrl(fileName);
    return `${data.publicUrl}?v=${Date.now()}`;
  };

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) return;
    setSubmitting(true); setMessage("");
    try {
      const result = await adminRequest({
        method: "POST",
        body: JSON.stringify({
          action: "save_category",
          categoryId: editingCategoryId,
          name: categoryName.trim(),
          imageUrl: existingCategoryImageUrl,
          imageOverride: existingCategoryImageOverride,
        }),
      });

      if (categoryImageFile && result.category?.id) {
        const finalCatImageUrl = await uploadImageToStorage(categoryImageFile, "categories", String(result.category.id));
        await adminRequest({
          method: "POST",
          body: JSON.stringify({
            action: "save_category",
            categoryId: result.category.id,
            name: categoryName.trim(),
            imageUrl: finalCatImageUrl,
            imageOverride: true,
          }),
        });
      }

      setMessage(editingCategoryId ? "Category image updated successfully." : "Category created successfully.");
      resetCategoryForm(); await fetchCategories();
    } catch (error) {
      setMessage(`Error: ${error instanceof Error ? error.message : "Could not save category."}`);
    } finally { setSubmitting(false); }
  };

  const resetCategoryForm = () => {
    setEditingCategoryId(null); setCategoryName(""); setCategoryImageFile(null); setCategoryImagePreview(null); setExistingCategoryImageUrl(null); setExistingCategoryImageOverride(false);
  };

  const startEditCategory = (cat: Category) => {
    setEditingCategoryId(cat.id); setCategoryName(cat.name); setExistingCategoryImageUrl(cat.image_url || null);
    setExistingCategoryImageOverride(cat.image_override === true);
    setCategoryImagePreview(cat.image_url || null); setCategoryImageFile(null); setActiveTab("categories"); window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteCategory = async (id: number) => {
    if (!confirm("Are you sure you want to permanently delete this category?")) return;
    try {
      await adminRequest({ method: "POST", body: JSON.stringify({ action: "delete_category", categoryId: id }) });
      await fetchCategories();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete category.");
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex items-center justify-center p-4 transition-colors duration-200">
        <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 space-y-6 shadow-xl dark:shadow-2xl">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-sky-500 dark:text-sky-400 mx-auto flex items-center justify-center text-xl font-bold">🔒</div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">Administrative Key</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">Enter master key to access the control panel</p>
          </div>
          {passwordError && (<div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 text-xs rounded-xl text-center">{passwordError}</div>)}
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Passkey</label>
              <input type="password" required autoFocus value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} placeholder="Enter access code..." className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-sky-500 rounded-xl px-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-sky-500" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-sky-500 hover:bg-sky-600 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-md shadow-sky-500/20">Unlock Console →</button>
          </form>
          <div className="text-center">
            <Link href="/" className="text-[11px] text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-400">← Return to Home</Link>
          </div>
        </div>
      </div>
    );
  }

  const pendingSellersCount = sellers.filter((s) => s.verification_status === "pending").length;
  // Extract unique buyers from tickets
  const uniqueBuyers = Array.from(new Map(tickets.filter(t => t.role === 'buyer' && t.user_id).map(t => [t.user_id, t])).values());
  const visibleCategoryRows = categories
    .filter((category) => categoryScope === "all" || !category.subcategory)
    .filter((category) => {
      const query = categorySearch.trim().toLowerCase();
      return !query || `${category.name} ${category.parent_category || ""} ${category.subcategory || ""}`.toLowerCase().includes(query);
    })
    .sort((a, b) => Number(Boolean(a.subcategory)) - Number(Boolean(b.subcategory)) || a.name.localeCompare(b.name));
  const totalAvailableEarnings = sellers.reduce((sum, seller) => sum + Number((seller as Seller & { balance?: number }).balance || 0), 0);
  const totalHoldEarnings = sellers.reduce((sum, seller) => sum + Number((seller as Seller & { hold_balance?: number }).hold_balance || 0), 0);
  const sellerNameById = new Map(sellers.map((seller) => [seller.id, seller.shop_name]));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white p-4 sm:p-6 md:p-10 max-w-5xl mx-auto space-y-6 transition-colors duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <Link href="/" className="flex items-center gap-3 group transition hover:opacity-95">
          <div className="shrink-0"><Image src="/icon.png" alt="Inskeys" width={38} height={38} className="w-9 h-9 object-contain bg-transparent" /></div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white leading-tight group-hover:text-sky-500 dark:group-hover:text-sky-400 transition">Inskeys Admin Console</h1>
            <span className="text-xs text-sky-600 dark:text-sky-400 font-mono">Control Center</span>
          </div>
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/4517/orders" className="text-xs bg-sky-500/10 border border-sky-500/20 px-3.5 py-2 rounded-xl text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition">Orders Management</Link>
          <Link href="/" className="text-xs bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl hover:text-slate-900 dark:hover:text-white text-slate-600 dark:text-slate-400 transition">Home</Link>
          <button onClick={handleLogout} className="text-xs bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-rose-500 dark:text-rose-400 px-3 py-2 rounded-xl transition cursor-pointer" title="Lock Portal">🔒 Lock</button>
        </div>
      </div>
      {message && (<div className="p-3.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-emerald-600 dark:text-emerald-400 font-bold">{message}</div>)}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
        <button onClick={() => setActiveTab("all_products")} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "all_products" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>📦 All Products ({products.length})</button>
        <button onClick={() => { resetProductForm(); setActiveTab("add_product"); }} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "add_product" ? "bg-sky-500 text-white font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>➕ Add New Product</button>
        <button onClick={() => setActiveTab("categories")} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "categories" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>🏷️ Categories ({categories.length})</button>
        <button onClick={() => { setActiveTab("earnings"); fetchEarnings(); fetchSellers(); }} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "earnings" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>💰 Earnings</button>
        <button onClick={() => setActiveTab("merchants")} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5 ${activeTab === "merchants" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}><span>👥 KYC</span>{pendingSellersCount > 0 && (<span className="bg-amber-500 text-slate-950 font-black text-[10px] px-1.5 py-0.2 rounded-full">{pendingSellersCount}</span>)}</button>
        <button onClick={() => setActiveTab("users")} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "users" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>👤 Users Directory</button>
        <button onClick={() => setActiveTab("tickets")} className={`px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${activeTab === "tickets" ? "bg-slate-200 dark:bg-slate-800 text-sky-600 dark:text-sky-400 border border-slate-300 dark:border-slate-700" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"}`}>🎫 Support Tickets ({tickets.length})</button>
      </div>

      {/* VIEW 1: USERS DIRECTORY (NEW) */}
      {activeTab === "users" && (
        <div className="space-y-6">
          {/* Registered Sellers */}
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white mb-4 border-b border-slate-200 dark:border-slate-800 pb-2">
              Registered Sellers ({sellers.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {sellers.map((s) => {
                const isBanned = bannedUsers.some((b) => b.user_id === s.id);
                return (
                  <div key={s.id} className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">{s.shop_name}</h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">ID: {s.id}</p>
                    </div>
                    <button
                      onClick={() => handleToggleLock(s.id, s.shop_name)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-sm ${
                        isBanned ? "bg-amber-500/20 text-amber-600 border border-amber-500/30 hover:bg-amber-500/30" : "bg-rose-500/10 text-rose-600 border border-rose-500/20 hover:bg-rose-500/20"
                      }`}
                    >
                      {isBanned ? "🔓 Unlock" : "🔒 Lock"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Buyers */}
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
            <div className="mb-4 border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Active Buyers ({uniqueBuyers.length})
              </h2>
              <p className="text-[10px] text-slate-500">List of buyers extracted from support ticket records.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {uniqueBuyers.map((b) => {
                if (!b.user_id) return null;
                const isBanned = bannedUsers.some((ban) => ban.user_id === b.user_id);
                return (
                  <div key={b.user_id} className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">{b.user_name || "Unknown Buyer"}</h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{b.user_email}</p>
                    </div>
                    <button
                      onClick={() => handleToggleLock(b.user_id, b.user_email)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-sm ${
                        isBanned ? "bg-amber-500/20 text-amber-600 border border-amber-500/30 hover:bg-amber-500/30" : "bg-rose-500/10 text-rose-600 border border-rose-500/20 hover:bg-rose-500/20"
                      }`}
                    >
                      {isBanned ? "🔓 Unlock" : "🔒 Lock"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ALL PRODUCTS TAB */}
      {activeTab === "all_products" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">Inventory & Catalog ({products.length})</h2>
            <button onClick={() => { resetProductForm(); setActiveTab("add_product"); }} className="text-xs bg-sky-500 hover:bg-sky-600 text-white font-bold px-3 py-1.5 rounded-lg transition">+ Add Product</button>
          </div>
          {products.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400 text-xs shadow-sm">No products listed yet. Click "Add New Product" to create your first listing.</div>
          ) : (
            <div className="space-y-2">
              {products.map((p) => {
                const stock = getProductStock(p);
                const hasDiscount = p.discount_price && p.discount_price < p.price;
                const discountPercent = hasDiscount && p.price > 0 ? Math.round(((p.price - p.discount_price!) / p.price) * 100) : null;
                const imageSrc = getEffectiveCatalogImageUrl(p, categories);
                return (
                  <div key={p.id} className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 flex items-center justify-center relative">
                        {imageSrc ? <img src={imageSrc} alt={p.title} className="w-full h-full object-cover" /> : <span className="text-[10px] text-slate-400 dark:text-slate-500">🎮</span>}
                        {hasDiscount && <span className="absolute top-1 left-1 bg-rose-500 text-white text-[9px] font-bold px-1 rounded">{discountPercent}% OFF</span>}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.title}</h4>
                          {p.delivery_type === "manual" ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/10 text-amber-500 border border-amber-500/20">🕒 Manual</span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-sky-500/10 text-sky-600 border border-sky-500/20">⚡ Auto</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {p.category} • {hasDiscount ? <><span className="line-through text-slate-400">${p.price}</span> <strong className="text-emerald-500">${p.discount_price}</strong></> : <strong>${p.price}</strong>}
                          {" "}• Stock: {p.delivery_type === "manual" ? <strong className="text-amber-500">Manual</strong> : <strong className={stock === null || stock > 0 ? "text-emerald-500" : "text-rose-500"}>{stock === null ? "Available" : stock}{stock === null ? "" : " units"}</strong>}
                          {" "}• Sold: {p.sold_count || 0}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button onClick={() => startEditProduct(p)} className="text-xs text-sky-600 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-1.5 rounded-lg transition">Edit</button>
                      <button onClick={() => handleDeleteProduct(p.id)} className="text-xs text-rose-500 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 rounded-lg transition">Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT PRODUCT TAB */}
      {activeTab === "add_product" && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">{editingProductId ? "Edit Product" : "Add New Product"}</h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">{productStep === 1 ? "Step 1 of 2: Product Information" : "Step 2 of 2: Delivery Method Setup"}</span>
            </div>
            {editingProductId && <button type="button" onClick={resetProductForm} className="text-xs text-slate-500 hover:text-slate-900 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 rounded-lg">Cancel</button>}
          </div>
          {productStep === 1 && (
            <form onSubmit={handleProductStepOneSubmit} className="space-y-4">
              <div><label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Product Title</label><input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 text-xs focus:outline-none focus:border-sky-500" /></div>
              <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Category & Product Icon</label>
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-hidden shrink-0 flex items-center justify-center border border-slate-200 dark:border-slate-800">
                    {activeSelectedCategory?.image_url ? <img src={activeSelectedCategory.image_url} alt="icon" className="w-full h-full object-cover" /> : <span className="text-xs">No Icon</span>}
                  </div>
                  <div className="flex-1 space-y-1">
                    <select required value={category} onChange={(e) => setCategory(e.target.value)} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 text-xs focus:outline-none">
                      <option value="" disabled>-- Select a Category --</option>
                      {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                    </select>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><label className="block text-xs font-semibold mb-1">Regular Price (USD $)</label><input type="number" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 rounded-xl px-4 py-2 text-xs" /></div>
                <div><label className="block text-xs font-semibold mb-1">Discount Price (Optional)</label><input type="number" step="0.01" value={discountPrice} onChange={(e) => setDiscountPrice(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 rounded-xl px-4 py-2 text-xs" /></div>
              </div>
              {discountPrice && parseFloat(discountPrice) < parseFloat(price || "0") && (
                <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 rounded-xl space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs mb-1">Offer Type</label>
                      <select value={discountDurationType} onChange={(e) => setDiscountDurationType(e.target.value as any)} className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs">
                        <option value="none">No Expiry</option><option value="lifetime">Lifetime</option><option value="custom">Custom Days</option>
                      </select>
                    </div>
                    {discountDurationType === "custom" && (<div><label className="block text-xs mb-1">Days</label><input type="number" value={discountDays} onChange={(e) => setDiscountDays(e.target.value)} className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs" /></div>)}
                  </div>
                </div>
              )}
              <div><label className="block text-xs font-semibold mb-1">Description</label><textarea rows={3} required value={description} onChange={(e) => setDescription(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 rounded-xl p-3 text-xs" /></div>
              <div className="flex justify-end pt-2"><button type="submit" disabled={submitting} className="px-6 py-2.5 bg-sky-500 hover:bg-sky-600 text-white font-bold text-xs rounded-xl">{submitting ? "Saving..." : "Next →"}</button></div>
            </form>
          )}
          {productStep === 2 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div onClick={() => setDeliveryType("auto")} className={`p-5 rounded-2xl border cursor-pointer ${deliveryType === "auto" ? "bg-sky-500/10 border-sky-500" : "bg-slate-50 border-slate-200"}`}>
                  <h4 className="text-sm font-bold">⚡ Automatic Delivery</h4>
                </div>
                <div onClick={() => setDeliveryType("manual")} className={`p-5 rounded-2xl border cursor-pointer ${deliveryType === "manual" ? "bg-amber-500/10 border-amber-500" : "bg-slate-50 border-slate-200"}`}>
                  <h4 className="text-sm font-bold">🕒 Manual Delivery</h4>
                </div>
              </div>
              {deliveryType === "auto" ? (
                <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <textarea rows={4} value={voucherCodes} onChange={(e) => setVoucherCodes(e.target.value)} className="w-full font-mono bg-white border border-slate-200 rounded-xl p-3 text-xs" placeholder="Codes..." />
                </div>
              ) : (
                <div className="p-4 bg-amber-500/10 text-xs text-amber-700 rounded-xl">Manual Delivery selected.</div>
              )}
              <div className="flex items-center justify-between pt-2">
                <button type="button" onClick={() => setProductStep(1)} className="px-4 py-2 text-xs text-slate-500">← Back</button>
                <button type="button" disabled={submitting} onClick={handleProductStepTwoSubmit} className="px-6 py-2.5 bg-emerald-500 text-white font-bold text-xs rounded-xl">{submitting ? "Finalizing..." : "Publish ✓"}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CATEGORIES TAB */}
      {activeTab === "categories" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider">{editingCategoryId ? "Change Category Product Image" : "Add New Category"}</h2>
                <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  One image can represent an entire category. Products will use this image automatically without duplicating the image on every product record.
                </p>
              </div>
              {editingCategoryId && <button onClick={resetCategoryForm} className="text-xs text-slate-500 bg-slate-100 rounded-lg px-2.5 py-1">Cancel</button>}
            </div>
            <form onSubmit={handleCategorySubmit} className="space-y-4">
              <input type="text" required value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-xs" placeholder="Category Name" />
              <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="w-14 h-14 bg-slate-100 rounded-lg overflow-hidden border border-slate-200 shrink-0 flex items-center justify-center">
                  {categoryImagePreview ? <img src={categoryImagePreview} alt="Preview" className="w-full h-full object-cover" /> : <span className="text-[10px] text-slate-400">No Photo</span>}
                </div>
                <div className="flex-1 space-y-1">
                  <input type="file" id="admin-cat-img" accept="image/*" onChange={handleCategoryImageChange} className="hidden" />
                  <label htmlFor="admin-cat-img" className="inline-block px-3 py-1.5 bg-slate-100 text-xs font-semibold rounded-lg cursor-pointer border border-slate-300">{editingCategoryId ? "Replace Category Image" : "Upload Category Image"}</label>
                  {editingCategoryId && existingCategoryImageOverride && (
                    <button type="button" onClick={() => { setCategoryImageFile(null); setCategoryImagePreview(null); setExistingCategoryImageUrl(null); setExistingCategoryImageOverride(false); }} className="ml-2 text-[10px] font-bold text-rose-500 hover:text-rose-600">Remove shared image</button>
                  )}
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Recommended: square JPG, PNG, or WebP.</p>
                </div>
              </div>
              <button type="submit" disabled={submitting} className="px-5 py-2.5 bg-sky-500 text-white font-bold text-xs rounded-xl">{submitting ? "Processing..." : "Save Category"}</button>
            </form>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <input type="search" value={categorySearch} onChange={(e) => setCategorySearch(e.target.value)} placeholder="Search a category or subcategory…" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 sm:max-w-sm" />
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setCategoryScope("parent")} className={`rounded-lg px-3 py-1.5 text-[10px] font-bold ${categoryScope === "parent" ? "bg-sky-500 text-white" : "bg-white text-slate-500 dark:bg-slate-900"}`}>Main categories</button>
                  <button type="button" onClick={() => setCategoryScope("all")} className={`rounded-lg px-3 py-1.5 text-[10px] font-bold ${categoryScope === "all" ? "bg-sky-500 text-white" : "bg-white text-slate-500 dark:bg-slate-900"}`}>All / search</button>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">Showing {visibleCategoryRows.length} category rows. Main categories are selected by default so the panel stays fast.</p>
            </div>
            {visibleCategoryRows.map((cat) => (
              <div key={cat.id} className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 bg-slate-100 rounded-lg overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
                    {cat.image_url ? <img src={cat.image_url} alt={cat.name} className="w-full h-full object-cover" /> : <span className="text-xs">🎮</span>}
                  </div>
                  <div className="min-w-0"><h4 className="text-xs font-bold truncate">{cat.name}</h4><p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{cat.product_count || 0} products • {cat.image_override ? "custom shared image" : "original product images"}</p></div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => startEditCategory(cat)} className="text-xs text-sky-600 bg-sky-500/10 px-2.5 py-1 rounded-lg">Edit</button>
                  <button onClick={() => handleDeleteCategory(cat.id)} className="text-xs text-rose-500 bg-rose-500/10 px-2.5 py-1 rounded-lg">Delete</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SELLER EARNINGS TAB */}
      {activeTab === "earnings" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider">Seller Earnings & Payout Balance</h2>
              <p className="text-[11px] text-slate-500 mt-1">Completed seller orders enter a 36-hour hold, then move to the available balance.</p>
            </div>
            <button onClick={() => { fetchEarnings(); fetchSellers(); }} className="text-xs bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">Refresh</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-emerald-500/20 bg-white dark:bg-slate-900 p-5"><p className="text-[10px] uppercase font-bold text-slate-500">Available for payout</p><p className="text-2xl font-black text-emerald-600 mt-1">${totalAvailableEarnings.toFixed(2)}</p></div>
            <div className="rounded-2xl border border-amber-500/20 bg-white dark:bg-slate-900 p-5"><p className="text-[10px] uppercase font-bold text-slate-500">36-hour hold</p><p className="text-2xl font-black text-amber-600 mt-1">${totalHoldEarnings.toFixed(2)}</p></div>
            <div className="rounded-2xl border border-sky-500/20 bg-white dark:bg-slate-900 p-5"><p className="text-[10px] uppercase font-bold text-slate-500">Ledger entries</p><p className="text-2xl font-black text-sky-600 mt-1">{earnings.length}</p></div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
            <p><strong>Settlement flow:</strong> verified seller sale → Hold Balance → Available Balance after buyer-protection clearance.</p>
            <p><strong>Payout method:</strong> the seller submits a payout request through Support Desk; admin verifies the balance and sends the approved amount externally.</p>
            <p className="text-amber-700 dark:text-amber-300">Only completed, payment-verified orders are included. Pending or rejected orders never create earnings.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase text-slate-500"><tr><th className="px-4 py-3">Seller</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Sales</th><th className="px-4 py-3">Available</th><th className="px-4 py-3">Hold</th></tr></thead>
              <tbody>
                {sellers.map((seller) => (
                  <tr key={seller.id} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-3 font-bold">{seller.shop_name}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold">{seller.verification_status}</span></td><td className="px-4 py-3">{(seller as Seller & { total_sales?: number }).total_sales || 0}</td><td className="px-4 py-3 font-mono text-emerald-600">${Number((seller as Seller & { balance?: number }).balance || 0).toFixed(2)}</td><td className="px-4 py-3 font-mono text-amber-600">${Number((seller as Seller & { hold_balance?: number }).hold_balance || 0).toFixed(2)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {earnings.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider">Recent earning ledger</h3>
              {earnings.slice(0, 10).map((earning) => <div key={earning.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px]"><span>{sellerNameById.get(earning.seller_id) || earning.seller_id} · Order #{earning.order_id}</span><span className={`font-bold uppercase ${earning.status === "available" ? "text-emerald-600" : "text-amber-600"}`}>{earning.status} · ${Number(earning.net_amount || 0).toFixed(2)}</span></div>)}
            </div>
          )}
        </div>
      )}

      {/* MERCHANTS TAB */}
      {activeTab === "merchants" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">Merchant Applications ({sellers.length})</h2>
            <button onClick={fetchSellers} className="text-xs bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">Refresh</button>
          </div>
          {sellers.map((s) => (
            <div key={s.id} className="bg-white dark:bg-slate-900 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-sm font-bold">{s.shop_name} <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded-full">{s.verification_status}</span></h3>
                  <p className="text-xs text-slate-500 mt-0.5">Country: {s.country} • ID: {s.id}</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {s.document_front_url && <a href={s.document_front_url} target="_blank" rel="noreferrer" className="text-[10px] font-bold text-sky-600 bg-sky-500/10 px-2 py-1 rounded-lg">View front ID</a>}
                    {s.document_back_url && <a href={s.document_back_url} target="_blank" rel="noreferrer" className="text-[10px] font-bold text-sky-600 bg-sky-500/10 px-2 py-1 rounded-lg">View back ID</a>}
                    {s.document_number && <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-1 rounded-lg">Document: {s.document_number}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {s.verification_status !== "verified" && <button onClick={() => handleUpdateSellerStatus(s.id, "verified")} className="px-3.5 py-1.5 bg-emerald-500 text-white text-xs rounded-xl">Approve</button>}
                  {s.verification_status !== "rejected" && <button onClick={() => handleUpdateSellerStatus(s.id, "rejected")} className="px-3.5 py-1.5 bg-rose-500/10 text-rose-500 text-xs rounded-xl">Reject</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUPPORT TICKETS TAB WITH CHAT BUTTON */}
      {activeTab === "tickets" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">Support Tickets ({tickets.length})</h2>
            <button onClick={fetchTickets} className="text-xs bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">Refresh</button>
          </div>
          {tickets.map((t) => {
            const isBanned = bannedUsers.some(b => b.user_id === t.user_id);
            return (
              <div key={t.id} className="bg-white dark:bg-slate-900 border border-slate-200 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex flex-col sm:flex-row justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">#{t.id} - {t.subject}</h3>
                    <p className="text-[11px] text-slate-500 mt-1">From: <strong>{t.user_name || "User"}</strong> ({t.user_email})</p>
                  </div>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-700 whitespace-pre-line">{t.message}</div>
                
                {/* QUICK ACTIONS & ADMIN CHAT */}
                <div className="flex flex-wrap items-center gap-3 mt-4 border-t border-slate-200 pt-3">
                  <select
                    value={["open", "in_progress", "resolved"].includes(t.status) ? t.status : "open"}
                    onChange={(e) => handleQuickStatusUpdate(t.id, e.target.value)}
                    className="bg-slate-100 dark:bg-slate-800 text-xs px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none cursor-pointer font-bold"
                  >
                    <option value="open">Status: Open</option>
                    <option value="in_progress">Status: In Progress</option>
                    <option value="resolved">Status: Resolved</option>
                  </select>

                  <button type="button" onClick={() => setExpandedTicketId((current) => current === t.id ? null : t.id)} className="bg-sky-500 hover:bg-sky-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5">
                    <span>{expandedTicketId === t.id ? "Close Chat Room" : "Open Chat Room"}</span><span>💬</span>
                  </button>

                  {t.user_id && (
                    <button
                      onClick={() => handleToggleLock(t.user_id, t.user_email)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                        isBanned ? "bg-amber-500 text-white hover:bg-amber-600" : "bg-rose-500/10 text-rose-600 hover:bg-rose-500/20"
                      }`}
                    >
                      {isBanned ? "🔓 Unlock User" : "🔒 Lock User"}
                    </button>
                  )}
                </div>

                {expandedTicketId === t.id && (
                  <div className="rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/20 p-4 space-y-3">
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-xs whitespace-pre-wrap"><span className="block text-[10px] font-bold text-slate-500 mb-1">{t.user_name || "Customer"}</span>{t.message}</div>
                      {(t.messages || []).map((reply) => (
                        <div key={reply.id} className={`rounded-xl p-3 text-xs whitespace-pre-wrap border ${reply.sender_type === "admin" ? "bg-sky-100/70 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800" : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"}`}><span className="block text-[10px] font-bold text-slate-500 mb-1">{reply.sender_type === "admin" ? "Inskeys Support" : reply.sender_name || t.user_name || "Customer"}</span>{reply.message}</div>
                      ))}
                    </div>
                    <textarea rows={3} value={replyDrafts[t.id] || ""} onChange={(e) => setReplyDrafts((current) => ({ ...current, [t.id]: e.target.value }))} placeholder="Write a reply to this customer..." className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs outline-none focus:border-sky-500" />
                    <div className="flex justify-end"><button type="button" disabled={replySubmittingId === t.id || !(replyDrafts[t.id] || "").trim()} onClick={() => handleReplyTicket(t.id)} className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold">{replySubmittingId === t.id ? "Sending..." : "Send Reply"}</button></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
