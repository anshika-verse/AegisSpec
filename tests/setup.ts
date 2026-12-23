import { vi } from "vitest";

// Next.js maps "server-only" to a no-op in Server Components/Route Handlers;
// Vitest runs outside Next.js's react-server condition.
vi.mock("server-only", () => ({}));
