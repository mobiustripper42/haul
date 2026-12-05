import { PRIVACY_PATH, TERMS_PATH } from "@core/legal-documents.js";
import type { MetadataRoute } from "next";
import { MENU_PATH } from "./paths";
import { SUPPER_CLUB_PATH } from "./supper-club/paths";

// An Allow matches by prefix, so each path is end-anchored with `$`: bare /menu would also open /menu-emails/….
const ALLOWED_PATHS = [SUPPER_CLUB_PATH, MENU_PATH, TERMS_PATH, PRIVACY_PATH].map((path) => `${path}$`);

// An allow-list: a route added later stays hidden from search engines until it is named here (issue 334).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ALLOWED_PATHS, disallow: "/" }],
  };
}
