import { execFileSync } from "node:child_process";

/** Builds the web app the servers of the workers serve. */
export default function build() {
  execFileSync("vp", ["build"], { stdio: "inherit" });
}
