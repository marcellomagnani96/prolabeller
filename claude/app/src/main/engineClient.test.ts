import { describe, expect, it } from "vitest";
import { EngineClient } from "./engineClient";

function setup() {
  const sent: string[] = [];
  const client = new EngineClient((line) => sent.push(line));
  const reply = (obj: unknown) => client.feed(JSON.stringify(obj) + "\n");
  return { client, sent, reply };
}

describe("EngineClient", () => {
  it("sends one JSON line per call with increasing ids", () => {
    const { client, sent } = setup();
    void client.call("ping");
    void client.call("open_project", { folder: "/x" });
    expect(sent.map((l) => JSON.parse(l))).toEqual([
      { id: 1, method: "ping", params: {} },
      { id: 2, method: "open_project", params: { folder: "/x" } },
    ]);
    expect(sent.every((l) => l.endsWith("\n"))).toBe(true);
  });

  it("resolves the matching call even when replies arrive out of order", async () => {
    const { client, reply } = setup();
    const a = client.call("a");
    const b = client.call("b");
    reply({ id: 2, result: "B" });
    reply({ id: 1, result: "A" });
    await expect(a).resolves.toBe("A");
    await expect(b).resolves.toBe("B");
  });

  it("reassembles replies split across chunks and several per chunk", async () => {
    const { client } = setup();
    const a = client.call("a");
    const b = client.call("b");
    const text = JSON.stringify({ id: 1, result: { big: "x".repeat(50) } }) + "\n" + JSON.stringify({ id: 2, result: 2 }) + "\n";
    client.feed(text.slice(0, 10));
    client.feed(text.slice(10, 70));
    client.feed(text.slice(70));
    await expect(a).resolves.toEqual({ big: "x".repeat(50) });
    await expect(b).resolves.toBe(2);
  });

  it("rejects with the engine error message", async () => {
    const { client, reply } = setup();
    const a = client.call("nope");
    reply({ id: 1, error: { message: "unknown method 'nope'" } });
    await expect(a).rejects.toThrow("unknown method 'nope'");
  });

  it("rejects every pending call when the engine dies", async () => {
    const { client } = setup();
    const a = client.call("a");
    client.failAll(new Error("engine exited"));
    await expect(a).rejects.toThrow("engine exited");
    await expect(client.call("b")).rejects.toThrow("engine exited");
  });
});
