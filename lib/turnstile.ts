const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult = {
  success: boolean;
  hostname?: string;
  action?: string;
  "error-codes"?: string[];
};

export function clientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    undefined
  );
}

export async function verifyTurnstile(
  token: string | null | undefined,
  options: {
    remoteip?: string;
    expectedAction?: string;
    expectedHostname?: string;
  } = {},
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return { success: true };
  }

  if (!token || token.length > 2048) {
    return { success: false, "error-codes": ["missing-input-response"] };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (options.remoteip) body.set("remoteip", options.remoteip);

    const response = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
      cache: "no-store",
    });

    const data = (await response.json()) as TurnstileResult;
    if (!data.success) return data;

    // Test keys do not return an action. Only enforce it when the environment
    // is a real key and the caller asked for it.
    if (options.expectedAction && data.action && data.action !== options.expectedAction) {
      return { success: false, "error-codes": ["action-mismatch"] };
    }
    if (
      options.expectedHostname &&
      data.hostname &&
      data.hostname !== options.expectedHostname
    ) {
      return { success: false, "error-codes": ["hostname-mismatch"] };
    }

    return data;
  } catch {
    return { success: false, "error-codes": ["internal-error"] };
  } finally {
    clearTimeout(timer);
  }
}

export function turnstileErrorMessage(result: TurnstileResult) {
  const codes = result["error-codes"] ?? [];
  if (codes.includes("timeout-or-duplicate")) {
    return "That human check expired. Please complete it again.";
  }
  if (codes.includes("missing-input-response")) {
    return "Complete the human check before sending.";
  }
  return "Human check failed. Refresh and try again.";
}
