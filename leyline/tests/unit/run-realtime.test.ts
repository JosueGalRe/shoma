import { describe, expect, it, spyOn } from "bun:test";
import { Effect } from "effect";

import { LoggerLive, LoggerService } from "../../src/core/logger/logger-utils";
import { runRealtime } from "../../src/core/runtime";

describe("runRealtime boundary", () => {
  it("resolves when the Effect succeeds", async () => {
    await expect(runRealtime(Effect.succeed("ok"))).resolves.toBeUndefined();
  });

  it("logs and absorbs failures and defects in discarded callbacks", async () => {
    const log = await Effect.runPromise(Effect.provide(LoggerService, LoggerLive));
    const emit = spyOn(log, "error");
    const error = new Error("boom");

    try {
      await runRealtime(Effect.fail(error));
      await runRealtime(Effect.die(error));
      expect(emit).toHaveBeenCalledTimes(2);
      expect(emit).toHaveBeenCalledWith("realtime_effect_failed", { err: error });
    } finally {
      emit.mockRestore();
    }
  });

  it("raw Effect.runPromise emits an unhandled rejection when its promise is discarded", () => {
    const result = Bun.spawnSync({
      cmd: [
        "bun",
        "-e",
        [
          "import { Effect } from 'effect'",
          "void Effect.runPromise(Effect.die(new Error('defect')))",
          "await Bun.sleep(10)",
        ].join("; "),
      ],
      stderr: "pipe",
      stdout: "pipe",
    });

    const stderr = new TextDecoder().decode(result.stderr);

    expect(result.exitCode).not.toBe(0);
    expect(stderr).toContain("defect");
  });
});
