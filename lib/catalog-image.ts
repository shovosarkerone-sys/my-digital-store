export interface CategoryImageEntry {
  id?: number;
  name?: string | null;
  image_url?: string | null;
  image_override?: boolean | null;
  parent_category?: string | null;
  subcategory?: string | null;
}

export interface CategoryImageProduct {
  category?: string | null;
  parent_category?: string | null;
  subcategory?: string | null;
  image_url?: string | null;
}

function normalize(value?: string | null) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function splitCategory(value?: string | null) {
  const parts = String(value || "").split("/");
  return {
    parent: normalize(parts[0]),
    subcategory: normalize(parts.slice(1).join("/") || null),
  };
}

function categoryParts(category: CategoryImageEntry) {
  const fromName = splitCategory(category.name);
  return {
    parent: normalize(category.parent_category) || fromName.parent,
    subcategory: normalize(category.subcategory) || fromName.subcategory,
  };
}

/**
 * Returns the most specific admin-selected image for a product.
 * A subcategory image wins over its parent category image, then the
 * product's original provider image is used as a fallback.
 */
export function getCategoryImageUrl(
  product: CategoryImageProduct,
  categories: CategoryImageEntry[] = [],
) {
  const rawCategory = product.parent_category || product.category;
  const fromProduct = splitCategory(rawCategory);
  const productParent = normalize(product.parent_category) || fromProduct.parent;
  const productSubcategory = normalize(product.subcategory) || fromProduct.subcategory;

  if (!productParent && !productSubcategory) return null;

  // Only images explicitly chosen by an administrator are overrides. Provider
  // thumbnails stored on category rows remain fallback artwork for category
  // cards, so a parent category selection always has predictable behavior.
  const entries = categories.filter((category) => category.image_override === true && Boolean(category.image_url));

  if (productSubcategory) {
    const exact = entries.find((category) => {
      const parts = categoryParts(category);
      return parts.parent === productParent && parts.subcategory === productSubcategory;
    });
    if (exact?.image_url) return exact.image_url;
  }

  const parent = entries.find((category) => {
    const parts = categoryParts(category);
    return parts.parent === productParent && !parts.subcategory;
  });
  return parent?.image_url || null;
}

export function getEffectiveCatalogImageUrl(
  product: CategoryImageProduct,
  categories: CategoryImageEntry[] = [],
) {
  return getCategoryImageUrl(product, categories) || product.image_url || null;
}
