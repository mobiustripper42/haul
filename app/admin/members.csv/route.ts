import { subscribersCsv } from "@core/member-export.js";
import { requireSupperClub } from "@core/products.js";
import { getRepository } from "../../services";
import { requireAdmin } from "../../session";
import { csvResponse, recordExport } from "../csv-response";

/** The Supper Club's active subscriptions as a spreadsheet, in name order, whatever the screen is searching or sorting by. */
export async function GET(): Promise<Response> {
  const admin = await requireAdmin();
  const repo = getRepository();
  const product = await requireSupperClub(repo);
  const subscribers = (await repo.listSubscribers(product.id)).filter((subscriber) => subscriber.status === "active");
  const file = "supper-club-members.csv";
  const csv = subscribersCsv(
    product.optionTypes.map((type) => type.name),
    subscribers,
  );
  await recordExport(repo, admin, file, subscribers.length);
  return csvResponse(csv, file);
}
