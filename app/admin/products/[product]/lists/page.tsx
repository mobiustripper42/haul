import { pluralKey } from "@core/i18n.js";
import { listedWeekTitle } from "@core/pickup-week.js";
import { pickList, weekSummary } from "@core/week-lists.js";
import { Badge } from "../../../../../components/ui/badge";
import { Button } from "../../../../../components/ui/button";
import { ButtonRow } from "../../../../../components/ui/button-row";
import { Card } from "../../../../../components/ui/card";
import { DataTable } from "../../../../../components/ui/data-table";
import { Field } from "../../../../../components/ui/field";
import { Heading } from "../../../../../components/ui/heading";
import { Hint } from "../../../../../components/ui/hint";
import { SelectThatApplies } from "../../../../../components/ui/select-that-applies";
import { Shell } from "../../../../../components/ui/shell";
import { getLanguage, getTranslator } from "../../../../language";
import { titled } from "../../../../page-title";
import { requireAdminProduct } from "../../../admin-product";
import { WEEK_PARAM, adminPickListCsvPath, adminPickupPrintPath, adminProductPath, adminSkipsCsvPath } from "../../../../paths";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { SiteHeader } from "../../../../site-header";
import { loadWeekLists } from "./week";

export const generateMetadata = titled("admin.lists.title");

type Query = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/**
 * Weekly lists (issue 142): the chosen week's pick list as a table of meals per combination with a total, a line counting
 * the week's members, skips and week credits, and the three actions: the two downloads and the printable pickup list. The
 * week is chosen with a GET form that names the page: a pick in the dropdown shows that week in place, as an in-app link
 * does (issue 235, `SelectThatApplies`). There is no Show week button: the page assumes its script runs (DEC-057).
 */
export default async function AdminLists({ params, searchParams }: { params: Promise<{ product: string }>; searchParams: Promise<Query> }) {
  await requireAdmin();
  const requested = await requireAdminProduct((await params).product, "lists");
  const [t, language, query] = await Promise.all([getTranslator(), getLanguage(), searchParams]);
  const repo = getRepository();
  const { product, weeks, week, cutoffPassed } = await loadWeekLists(repo, new Date(), one(query[WEEK_PARAM]), requested);
  const lists = await repo.listWeekBoxes(product.id, week.weekOf, week.cutoff);
  const list = pickList(product, lists.boxes);
  const { skipped, weekCredit, members } = weekSummary(lists);
  const credits = weekCredit.length;
  const summary = t("admin.lists.summary", {
    members: t(pluralKey(language, "admin.lists.members", members), { n: members }),
    skipped: t(pluralKey(language, "admin.lists.skipped", skipped.length), { n: skipped.length }),
    credits: t(pluralKey(language, "admin.lists.credits", credits), { n: credits }),
  });

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-lists", product })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex flex-col gap-1">
            <Heading>{t("admin.lists.title")}</Heading>
            <Hint>{t("admin.lists.hint")}</Hint>
          </div>
          <form method="get" action={adminProductPath(product.id, "lists")} className="flex flex-wrap items-end gap-x-3 gap-y-3">
            <div className="max-w-card flex-1 basis-64">
              <Field label={t("admin.lists.week")} htmlFor="week">
                <SelectThatApplies
                  id="week"
                  name={WEEK_PARAM}
                  defaultValue={week.weekOf}
                  options={weeks.map((listed) => {
                    const title = listedWeekTitle(t, listed, language);
                    return { value: listed.weekOf, label: listed.cutoffPassed ? t("admin.lists.weekPassed", { title }) : title };
                  })}
                />
              </Field>
            </div>
          </form>
          <Card width="fill">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Heading level={2}>{t("admin.lists.heading", { days: listedWeekTitle(t, week, language) })}</Heading>
              {cutoffPassed && <Badge kind="success">{t("admin.lists.final")}</Badge>}
            </div>
            <DataTable
              always
              columns={[
                ...product.optionTypes.map((type) => ({ id: type.id, label: type.name })),
                { id: "meals", label: t("admin.lists.meals"), numeric: true },
              ]}
              rows={list.rows.map((row) => ({ id: row.options.join("|"), cells: [...row.options, row.boxes] }))}
              footer={[t("admin.lists.mealsToMake"), ...product.optionTypes.slice(1).map(() => ""), list.total]}
            />
            <Hint>{summary}</Hint>
            <ButtonRow>
              <Button kind="secondary" href={adminPickListCsvPath(product.id, week.weekOf)} download>
                {t("admin.lists.downloadPickList")}
              </Button>
              <Button kind="secondary" href={adminSkipsCsvPath(product.id, week.weekOf)} download>
                {t("admin.lists.downloadSkips")}
              </Button>
              <Button kind="secondary" href={adminPickupPrintPath(product.id, week.weekOf)}>
                {t("admin.lists.print")}
              </Button>
            </ButtonRow>
          </Card>
        </div>
      </Shell>
    </>
  );
}
