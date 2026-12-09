import { subscribersCsv } from "@core/member-export.js";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { requireAdminProduct } from "../../../admin-product";
import { csvResponse } from "../../../csv-response";

/** The product's active subscriptions as a spreadsheet, in name order, whatever the screen is searching or sorting by. */
export async function GET(_request: Request, { params }: { params: Promise<{ product: string }> }): Promise<Response> {
  await requireAdmin();
  const product = await requireAdminProduct((await params).product, "members");
  const repo = getRepository();
  const subscribers = (await repo.listSubscribers(product.id)).filter((subscriber) => subscriber.status === "active");
  return csvResponse(
    subscribersCsv(
      product.optionTypes.map((type) => type.name),
      subscribers,
    ),
    "supper-club-members.csv",
  );
}
