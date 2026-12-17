// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Hyperfluid, HyperStream } from "./hyperfluid.js";
import { StreamTicker, useClaimable, useStream } from "./react.js";

const t0 = 1_767_225_600_000;
const stream = (id: string) =>
  ({ id, unit: "u", token: { decimals: 6 }, accrued: (t: number) => BigInt(t - t0) * 1000n, claimable: (t: number) => BigInt(t - t0) * 1000n }) as unknown as HyperStream;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ now: t0 });
});
afterEach(() => vi.useRealTimers());

const mount = async (Comp: () => React.ReactNode) => {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(createElement(Comp)));
  return { el, root, pass: (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms))) };
};

it("ticks between chain reads, and renders the same on the server as at first", async () => {
  expect(renderToString(createElement(StreamTicker, { stream: stream("a") }))).toContain("–");
  const { el, pass, root } = await mount(() => createElement(StreamTicker, { stream: stream("a"), decimals: 2 }));
  expect(el.textContent).toBe("0.00");
  await pass(1000);
  expect(el.textContent).toBe("1.00");
  await act(async () => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
});

it("loads a stream, keeps it through a failed read, and drops it when the id changes", async () => {
  const get = vi.fn(async (id: string) => stream(id));
  const hf = { network: "preview", get } as unknown as Hyperfluid;
  let id = "a";
  const Show = () => {
    const { data, loading, error } = useStream(hf, id, { pollMs: 5000 });
    return `${loading ? "loading" : (data?.id ?? "none")}${error ? " error" : ""}`;
  };
  const { el, pass, root } = await mount(Show);
  expect(el.textContent).toBe("a");
  get.mockRejectedValueOnce(new Error("503"));
  await pass(5000);
  expect(el.textContent).toBe("a error");
  await pass(5000);
  expect(el.textContent).toBe("a");
  id = "b";
  await act(async () => root.render(createElement(Show)));
  await act(async () => root.render(createElement(() => createElement(Show))));
  expect(el.textContent).toBe("b");
  await act(async () => root.unmount());
});

it("adds up what is claimable", async () => {
  const hf = { network: "preview", list: async () => [stream("a"), stream("b")] } as unknown as Hyperfluid;
  const { el, pass, root } = await mount(() => {
    const { totals, streams } = useClaimable(hf, "addr");
    return `${streams.length}:${totals.u ?? 0n}`;
  });
  expect(el.textContent).toBe("0:0");
  await pass(2000);
  expect(el.textContent).toBe("2:4000000");
  await act(async () => root.unmount());
});
