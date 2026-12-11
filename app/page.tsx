import { Landing } from "./landing";
import { titled } from "./page-title";

export const generateMetadata = titled("landing.pageTitle");

// `/` is the landing page for everyone (issue 98); signed in, it is no longer a redirect to Your account (issue 267).
export default function Home() {
  return <Landing />;
}
