// Issue 143, AC1 and AC2: sheepdog's minute ping, `GET /api/up`. The composition root is the real one with
// `getRepository` replaced by a spy whose repository fails on any call, so a route that reaches the database, or only
// asks for the repository, is caught. Next calls a route handler with the request; here it carries no secret.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Repository } from "@core/ports/repository.js";
import { getRepository } from "../../services";
import * as route from "./route";

/** A repository whose every method throws: any call the route makes to it rejects the request. */
const failingRepository = new Proxy({} as Repository, {
  get: (_target, property) =>
    property === "then"
      ? undefined
      : () => {
          throw new Error(`repository called: ${String(property)}`);
        },
});

vi.mock("../../services", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../services")>();
  return { ...real, getRepository: vi.fn(() => failingRepository) };
});

afterEach(() => {
  vi.mocked(getRepository).mockClear();
});

/** The route as Next calls it: with the request, which here carries no Authorization header. */
const ping = (): Promise<Response> => {
  const handler: (request: Request) => Promise<Response> = route.GET;
  return handler(new Request("http://localhost/api/up"));
};

describe("AC1 — the minute ping answers without the database", () => {
  it("AC1: with a repository that fails on any call and no secret, GET /api/up returns 200 with an empty body and never asks for the repository", async () => {
    const response = await ping();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(getRepository).not.toHaveBeenCalled();
  });
});

describe("AC2 — the ping is never served from a cache", () => {
  it("AC2: the response carries Cache-Control: no-store", async () => {
    const response = await ping();

    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it('AC2: the route module exports dynamic = "force-dynamic"', () => {
    expect(route.dynamic).toBe("force-dynamic");
  });
});
