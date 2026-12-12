// The CSA sales page's paths: a plain file, as app/supper-club/paths.ts is.
import { SUPPER_CLUB_FROM_PAY } from "../supper-club/paths";

/** The buy card's anchor: the id of the buy card and of the sold-out card, and the end of every landing back on the page (issue 286). */
export const BUY_ID = "buy";
export const BUY_ANCHOR = `#${BUY_ID}`;

/** The CSA sales page. */
export const CSA_PATH = "/csa";

/** The buy card's GET form target, signed out. */
export const CSA_CONTINUE_PATH = "/csa/continue";

/** The purchase's confirmation: where a paid share lands (issue 286). */
export const CSA_DONE_PATH = "/csa/done";

/** The sales page with the Pay mark, at the buy card, which holds the already card then: where a refused Pay lands (issue 267). */
export const CSA_FROM_PAY_PATH = `${CSA_PATH}?from=${SUPPER_CLUB_FROM_PAY}${BUY_ANCHOR}`;
