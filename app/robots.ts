import { PRIVACY_PATH, TERMS_PATH } from "@core/legal-documents.js";
import type { MetadataRoute } from "next";
import { CSA_PATH } from "./csa/paths";
import { MENU_PATH, PREVIEW_IMAGE } from "./paths";
import { SUPPER_CLUB_PATH } from "./supper-club/paths";

// An Allow matches by prefix, so each path is end-anchored with `$`: bare /menu would also open /menu-emails/….
// `/$` is the landing page alone (issue 98).
const ALLOWED_PATHS = ["/", SUPPER_CLUB_PATH, CSA_PATH, MENU_PATH, TERMS_PATH, PRIVACY_PATH].map((path) => `${path}$`);
// The link-preview image, end-anchored like the pages, so a preview bot that obeys robots.txt can fetch it (issue 339).
const ALLOW_RULES = [...ALLOWED_PATHS, `${PREVIEW_IMAGE.path}$`];

// An allow-list: a route added later stays hidden from search engines until it is named here (issue 334).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ALLOW_RULES, disallow: "/" }],
  };
}
