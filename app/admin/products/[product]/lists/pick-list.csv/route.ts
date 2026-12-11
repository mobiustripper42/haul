import { pickList, pickListCsv } from "@core/week-lists.js";
import { WEEK_PARAM } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { requireAdminProduct } from "../../../../admin-product";
import { csvResponse, recordExport } from "../../../../csv-response";
import { loadWeekLists } from "../week";

/** The chosen week's pick list as a spreadsheet; a week the Week select does not offer is the default week's. */
export async function GET(request: Request, { params }: { params: Promise<{ product: string }> }): Promise<Response> {
  const admin = await requireAdmin();
  const requested = await requireAdminProduct((await params).product, "lists");
  const repo = getRepository();
  const { product, week } = await loadWeekLists(repo, new Date(), new URL(request.url).searchParams.get(WEEK_PARAM) ?? undefined, requested);
  const { boxes } = await repo.listWeekBoxes(product.id, week.weekOf, week.cutoff);
  const list = pickList(product, boxes);
  const file = `supper-club-pick-list-${week.weekOf}.csv`;
  const csv = pickListCsv(product, list);
  await recordExport(repo, admin, file, list.rows.length);
  return csvResponse(csv, file);
}
