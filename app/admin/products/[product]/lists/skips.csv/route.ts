import { skipsCsv } from "@core/week-lists.js";
import { WEEK_PARAM } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { requireAdminProduct } from "../../../../admin-product";
import { csvResponse, recordExport } from "../../../../csv-response";
import { loadWeekLists } from "../week";

/** The chosen week's skips as a spreadsheet, in name order; a week the Week select does not offer is the default week's. */
export async function GET(request: Request, { params }: { params: Promise<{ product: string }> }): Promise<Response> {
  const admin = await requireAdmin();
  const requested = await requireAdminProduct((await params).product, "lists");
  const repo = getRepository();
  const { product, week } = await loadWeekLists(repo, new Date(), new URL(request.url).searchParams.get(WEEK_PARAM) ?? undefined, requested);
  const { skips } = await repo.listWeekBoxes(product.id, week.weekOf, week.cutoff);
  const file = `supper-club-skips-${week.weekOf}.csv`;
  const csv = skipsCsv(
    product.optionTypes.map((type) => type.name),
    skips,
  );
  await recordExport(repo, admin, file, skips.length);
  return csvResponse(csv, file);
}
