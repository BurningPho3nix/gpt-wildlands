import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";

function buildLabel() {
  const deployed = process.env.VERCEL_GIT_COMMIT_SHA;
  if (deployed && /^[a-f0-9]{7,64}$/i.test(deployed))
    return `Commit ${deployed.slice(0, 7)}`;

  try {
    const head = execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return `Commit ${head.slice(0, 7)}`;
  } catch {
    return "Local build";
  }
}

export default defineConfig({
  define: { "import.meta.env.VITE_BUILD_LABEL": JSON.stringify(buildLabel()) },
});
