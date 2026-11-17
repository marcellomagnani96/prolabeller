import { describe, expect, it } from "vitest";
import { engineLaunch } from "./enginePaths";

describe("engineLaunch", () => {
  it("development: uv run in ../engine, PYTHONPATH on src", () => {
    const l = engineLaunch({ packaged: false, resourcesPath: "/R", appPath: "/repo/claude/app", env: { HOME: "/h" } });
    expect(l.command).toBe("uv");
    expect(l.args).toEqual(["run", "--project", "/repo/claude/engine", "python", "-m", "prolabeller.rpc"]);
    expect(l.cwd).toBe("/repo/claude/engine");
    expect(l.env.PYTHONPATH).toBe("/repo/claude/engine/src");
    expect(l.env.PYTHONUNBUFFERED).toBe("1");
  });
  it("development: PROLABELLER_ENGINE_DIR and PROLABELLER_UV override", () => {
    const l = engineLaunch({ packaged: false, resourcesPath: "/R", appPath: "/a", env: { PROLABELLER_ENGINE_DIR: "/e", PROLABELLER_UV: "/bin/uv" } });
    expect(l.command).toBe("/bin/uv");
    expect(l.cwd).toBe("/e");
  });
  it("installed: bundled python, models in Resources, no outside Python settings", () => {
    const l = engineLaunch({ packaged: true, resourcesPath: "/App/Contents/Resources", appPath: "/x", env: { PYTHONPATH: "/bad", PYTHONHOME: "/bad", HOME: "/h" } });
    expect(l.command).toBe("/App/Contents/Resources/engine/bin/python3");
    expect(l.args).toEqual(["-m", "prolabeller.rpc"]);
    expect(l.cwd).toBe("/App/Contents/Resources/engine");
    expect(l.env.PROLABELLER_MODELS_DIR).toBe("/App/Contents/Resources/models");
    expect(l.env.PYTHONPATH).toBeUndefined();
    expect(l.env.PYTHONHOME).toBeUndefined();
    expect(l.env.PYTHONNOUSERSITE).toBe("1");
    expect(l.env.PYTHONDONTWRITEBYTECODE).toBe("1");
    expect(l.env.HOME).toBe("/h");
  });
});
