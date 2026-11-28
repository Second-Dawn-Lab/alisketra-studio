// A temporary app folder and projects folder per test, on the real SQLite built into Node.

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { createNodeHost, type NodeHost } from "../node/nodeHost.ts";

export interface TestEnv {
  root: string;
  projects: string;
  host: NodeHost;
  /** Another host (another computer, or the app restarted), closed together with the first. */
  newHost(appDir: string): NodeHost;
}

export function testEnv(t: TestContext): TestEnv {
  const root = mkdtempSync(join(tmpdir(), "alisketra-test-"));
  const host = createNodeHost(join(root, "app"));
  // Zipping is Rust's job (tested there). Here "the zip" is a folder copy, enough to test the services around it.
  host.exportProject = async (project, zip) => cpSync(project, zip, { recursive: true });
  host.importProject = async (zip, parent) => {
    const target = join(parent, "Imported.alisketra");
    cpSync(zip, target, { recursive: true });
    return target;
  };
  const hosts = [host];
  const newHost = (appDir: string) => {
    const next = createNodeHost(appDir);
    next.importProject = host.importProject;
    hosts.push(next);
    return next;
  };
  t.after(() => {
    for (const h of hosts) h.dispose();
    rmSync(root, { recursive: true, force: true });
  });
  return { root, projects: join(root, "projects"), host, newHost };
}
