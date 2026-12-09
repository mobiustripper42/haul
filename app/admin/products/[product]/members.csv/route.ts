import { activeSubscribers } from "@core/member-list.js";
import { membersCsvFilename, subscribersCsv } from "@core/member-export.js";
import { isPrepaid } from "@core/products.js";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { requireAdminProduct } from "../../../admin-product";
import { csvResponse, recordExport } from "../../../csv-response";

/**
 * The product's active subscriptions as a spreadsheet, in name order, whatever the screen is searching or sorting by. A season's
 * holders get a Bought column and the product's name for the file (issue 292); the Supper Club's keeps Joined and its own name.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ product: string }> }): Promise<Response> {
  const admin = await requireAdmin();
  const product = await requireAdminProduct((await params).product, "members");
  const repo = getRepository();
  const subscribers = activeSubscribers(await repo.listSubscribers(product.id));
  const season = isPrepaid(product);
  const file = season ? membersCsvFilename(product) : "supper-club-members.csv";
  const csv = subscribersCsv(
    product.optionTypes.map((type) => type.name),
    subscribers,
    season ? "Bought" : "Joined",
  );
  await recordExport(repo, admin, file, subscribers.length);
  return csvResponse(csv, file);
}
