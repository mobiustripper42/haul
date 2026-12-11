// Issue 291: the admin's first page, the product list: the products that have not ended, then the ended ones folded under Past,
// each row opening its product's Members. The rules (which is current, their order, the badge) are `productList`'s.
import { clevelandDate, firstWeek, type ChangedWeek } from "@core/pickup-week.js";
import { hasEnded } from "@core/products.js";
import { productList, type ListedProduct } from "@core/season.js";
import { Card } from "../../components/ui/card";
import { Disclosure } from "../../components/ui/disclosure";
import { Heading } from "../../components/ui/heading";
import { Hint } from "../../components/ui/hint";
import { Shell } from "../../components/ui/shell";
import { getLanguage, getTranslator } from "../language";
import { titled } from "../page-title";
import { getRepository } from "../services";
import { requireAdmin } from "../session";
import { SiteHeader } from "../site-header";
import { ProductRow } from "./product-row";

export const generateMetadata = titled("admin.products.title");

/** The admin's products: one row each, with how many spots are taken, the current ones in a list and the ended ones under Past. */
export default async function AdminProducts() {
  await requireAdmin();
  const [t, language] = await Promise.all([getTranslator(), getLanguage()]);
  const repo = getRepository();
  const now = new Date();
  const products = await repo.listProducts();
  const today = clevelandDate(now);
  // Only a current product's badge reads its changed weeks; an ended one is Ended whatever they say.
  const [held, changed] = await Promise.all([
    Promise.all(products.map((product) => repo.countHeldSpots(product.id))),
    Promise.all(products.map((product) => (hasEnded(product, today) ? [] : repo.listChangedWeeks(product.id, firstWeek(product))))),
  ]);
  const heldBy = new Map(products.map((product, at) => [product.id, held[at] ?? 0]));
  const changedBy = new Map<string, ChangedWeek[]>(products.map((product, at) => [product.id, changed[at] ?? []]));
  const { current, past } = productList(products, today, now, changedBy);
  const rows = (listed: ListedProduct[]) => (
    <ul className="flex flex-col">
      {listed.map((row) => (
        <ProductRow key={row.product.id} listed={row} held={heldBy.get(row.product.id) ?? 0} t={t} language={language} />
      ))}
    </ul>
  );

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-products" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex flex-col gap-1">
            <Heading>{t("admin.products.title")}</Heading>
            <Hint>{t("admin.products.intro")}</Hint>
          </div>
          <Card width="fill">
            {current.length > 0 && rows(current)}
            {past.length > 0 && (
              <div className={current.length > 0 ? "border-t border-divider pt-1" : undefined}>
                <Disclosure summary={t("admin.products.past")}>{rows(past)}</Disclosure>
              </div>
            )}
          </Card>
        </div>
      </Shell>
    </>
  );
}
