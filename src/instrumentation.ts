import { assertSecureRuntimeEnv } from "@/lib/env";

export async function register(): Promise<void> {
  assertSecureRuntimeEnv();
}
