"use client";

import Script from "next/script";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

type TurnstileOptions = {
  sitekey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  size?: "normal" | "compact" | "flexible";
  appearance?: "always" | "execute" | "interaction-only";
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
};

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: TurnstileOptions) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
      execute: (widgetId?: string) => void;
    };
  }
}

export type TurnstileHandle = {
  reset: () => void;
};

type Props = {
  siteKey: string;
  action: string;
  onToken: (token: string | null) => void;
};

export const Turnstile = forwardRef<TurnstileHandle, Props>(
  function Turnstile({ siteKey, action, onToken }, ref) {
    const mountRef = useRef<HTMLDivElement>(null);
    const widgetRef = useRef<string | null>(null);

    const render = useCallback(() => {
      if (!mountRef.current || !window.turnstile || widgetRef.current) return;

      widgetRef.current = window.turnstile.render(mountRef.current, {
        sitekey: siteKey,
        action,
        theme: "dark",
        size: "flexible",
        appearance: "interaction-only",
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(null),
        "error-callback": () => onToken(null),
      });
    }, [action, onToken, siteKey]);

    useImperativeHandle(
      ref,
      () => ({
        reset() {
          onToken(null);
          if (widgetRef.current && window.turnstile) {
            window.turnstile.reset(widgetRef.current);
          }
        },
      }),
      [onToken],
    );

    useEffect(() => {
      render();
      return () => {
        if (widgetRef.current && window.turnstile) {
          window.turnstile.remove(widgetRef.current);
          widgetRef.current = null;
        }
      };
    }, [render]);

    return (
      <>
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={render}
        />
        <div ref={mountRef} />
      </>
    );
  },
);
