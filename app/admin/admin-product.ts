// Issue 291: the product an admin page reads from its URL, the one home of a product page's 404.
import { notFound } from "next/navigation";
import { adminSections, type AdminSection, type ProductWithOptions } from "@core/products.js";
import { getRepository } from "../services";

/**
 * The product whose id the URL names, found among `listProducts()` so a malformed id never reaches Postgres's uuid cast, with
 * the section asked for. Next's not-found for an id not listed and a section the product lacks (`adminSections`).
 */
export async function requireAdminProduct(id: string, section: AdminSection): Promise<ProductWithOptions> {
  const product = (await getRepository().listProducts()).find((candidate) => candidate.id === id);
  if (!product || !adminSections(product).includes(section)) notFound();
  return product;
}
