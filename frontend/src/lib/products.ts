import type { DummyProduct } from "@/lib/types";

export const USD_TO_IDR = 16000;
export const CURRENCY = "IDR";
export const FEATURED_ID = 1;

const toIDR = (p: DummyProduct): DummyProduct => ({ ...p, price: Math.round(p.price * USD_TO_IDR) });

export async function fetchProducts(): Promise<DummyProduct[]> {
  const res = await fetch(
    "https://dummyjson.com/products?limit=12&select=id,title,price,thumbnail,brand,category,rating,discountPercentage",
  );
  if (!res.ok) throw new Error("dummyjson failed");
  return ((await res.json()) as { products: DummyProduct[] }).products.map(toIDR);
}

export async function fetchProduct(id: string): Promise<DummyProduct> {
  const res = await fetch(`https://dummyjson.com/products/${id}`);
  if (!res.ok) throw new Error("dummyjson failed");
  return toIDR((await res.json()) as DummyProduct);
}

const fmt = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
export const idr = (n: number) => fmt.format(Math.round(n));
