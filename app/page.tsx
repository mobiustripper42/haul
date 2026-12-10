import { redirect } from "next/navigation";
import { homePath } from "./home-path";
import { Landing } from "./landing";
import { titled } from "./page-title";

export const generateMetadata = titled("landing.pageTitle");

// `homePath` is the rule (issue 136, issue 271): a signed-in member goes on to their account, with a 307, a temporary
// redirect, which is what leaves `/` free to change. Signed out, `/` is the landing page (issue 98).
export default async function Home() {
  const path = await homePath();
  if (path !== "/") redirect(path);
  return <Landing />;
}
