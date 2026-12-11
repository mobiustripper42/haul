// Issue 315, AC7: the Employee card, `EmployeeMark`, rendered through react-dom/server with a translator that writes each
// line's catalog key, so a test reads which line the card chose (the choice between lines) and not its words. Who counts
// as an employee is isEmployee's (src/members.test.ts); what the form's post does is ./members/actions.test.ts's; that
// each page holds the card for the right person is the pages' own tests.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Translator } from "@core/i18n.js";
import type { Role } from "@core/members.js";
import { Button } from "../../components/ui/button";
import { attributesOf, findAll, sentencesOf } from "../screen-test-helpers";
import { EmployeeMark } from "./employee-mark";

// The card's action, standing in for a server reference: React writes what `$$FORM_ACTION` gives as the form's `action`,
// so the markup names the action the button posts to.
vi.mock("./members/actions", () => ({
  setEmployeeMark: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_setEmployeeMark", action: "setEmployeeMark" }) }),
}));

/** Writes the key it is asked for, so the markup names the catalog line the card chose. */
const t = ((key: string) => `«${key}»`) as Translator;

const STATES = ["admin.member.employeeNo", "admin.member.employeeYes", "admin.member.employeeAdmin"].map((key) => `«${key}»`);

const MEMBER_ID = "0b6c9f4e-2a51-4c8e-9d3f-5a7e1c2b8d40";
const SUBSCRIPTION_ID = "6f1d2c3b-4a5e-4f60-8b7a-9c0d1e2f3a4b";
const PRODUCT_ID = "3c2b1a09-8f7e-4d6c-9b5a-4e3d2c1b0a98";

type Props = { employee?: boolean; role: Role; productId?: string; subscriptionId?: string };
const props = (over: Props) => ({ t, memberId: MEMBER_ID, ...over });
const render = (over: Props) => renderToStaticMarkup(createElement(EmployeeMark, props(over)));

/** Of the three state lines, the ones the card shows. */
const statesOf = (html: string): string[] => sentencesOf(html).filter((text) => STATES.includes(text));

/** Each form: the action it posts to, its hidden fields, and how many submit buttons it has. */
const formsOf = (html: string) =>
  [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map(([, attrs = "", inner = ""]) => {
    const buttons = attributesOf(inner, "button");
    return {
      action: buttons.find((button) => button.formaction !== undefined)?.formaction ?? attributesOf(`<form${attrs}>`, "form")[0]?.action ?? "",
      hidden: Object.fromEntries(attributesOf(inner, "input").filter((input) => input.type === "hidden").map((input) => [input.name, input.value])),
      submits: buttons.filter((button) => button.type === "submit").length,
    };
  });

/** The kind and type of each Button the card is drawn with. */
const buttonsOf = (over: Props) =>
  findAll(EmployeeMark(props(over)), Button).map((button) => ({ kind: button.props.kind, type: button.props.type }));

describe("AC7 (issue 315) — the Employee card", () => {
  it('AC7: an unmarked member: the "not marked" line, and one form posting setEmployeeMark with the member and employee "1"', () => {
    const html = render({ employee: false, role: "member" });
    expect(statesOf(html)).toEqual(["«admin.member.employeeNo»"]);
    expect(formsOf(html)).toEqual([{ action: "setEmployeeMark", hidden: { member: MEMBER_ID, employee: "1" }, submits: 1 }]);
  });

  it('AC7: a marked member: the "marked" line, and the same form with employee "0"', () => {
    const html = render({ employee: true, role: "member" });
    expect(statesOf(html)).toEqual(["«admin.member.employeeYes»"]);
    expect(formsOf(html)).toEqual([{ action: "setEmployeeMark", hidden: { member: MEMBER_ID, employee: "0" }, submits: 1 }]);
  });

  it("AC7: the one button is a secondary submit", () => {
    expect(buttonsOf({ employee: false, role: "member" })).toEqual([{ kind: "secondary", type: "submit" }]);
    expect(buttonsOf({ employee: true, role: "member" })).toEqual([{ kind: "secondary", type: "submit" }]);
  });

  it.each([
    ["unmarked", false],
    ["marked", true],
  ])('AC7: an admin, %s: the "admins count" line, and no form and no button', (_how, employee) => {
    const html = render({ employee, role: "admin" });
    expect(statesOf(html)).toEqual(["«admin.member.employeeAdmin»"]);
    expect(formsOf(html)).toEqual([]);
    expect(attributesOf(html, "button")).toEqual([]);
  });

  it("AC7: given no subscription id, the form has no subscription field at all", () => {
    const [found] = formsOf(render({ employee: false, role: "member" }));
    expect(found?.hidden).toEqual({ member: MEMBER_ID, employee: "1" });
    expect(attributesOf(render({ employee: false, role: "member" }), "input").map((input) => input.name)).not.toContain("subscription");
  });

  it("AC7: given a product and a subscription id, the form carries them as a hidden product and subscription (issue 385)", () => {
    expect(formsOf(render({ employee: true, role: "member", productId: PRODUCT_ID, subscriptionId: SUBSCRIPTION_ID }))).toEqual([
      { action: "setEmployeeMark", hidden: { member: MEMBER_ID, employee: "0", product: PRODUCT_ID, subscription: SUBSCRIPTION_ID }, submits: 1 },
    ]);
  });
});
