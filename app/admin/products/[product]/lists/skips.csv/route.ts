import { skipsCsv } from "@core/week-lists.js";
import { WEEK_PARAM } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { requireAdminProduct } from "../../../../admin-product";
import { csvResponse } from "../../../../csv-response";
import { loadWeekLists } from "../week";

/** The chosen week's skips as a spreadsheet, in name order; a week the Week select does not offer is the default week's. */
export async function GET(request: Request, { params }: { params: Promise<{ product: string }> }): Promise<Response> {
  await requireAdmin();
  const requested = await requireAdminProduct((await params).product, "lists");
  const repo = getRepository();
  const { product, week } = await loadWeekLists(repo, new Date(), new URL(request.url).searchParams.get(WEEK_PARAM) ?? undefined, requested);
  const { skips } = await repo.listWeekBoxes(product.id, week.weekOf, week.cutoff);
  return csvResponse(
    skipsCsv(
      product.optionTypes.map((type) => type.name),
      skips,
    ),
    `supper-club-skips-${week.weekOf}.csv`,
  );
}
