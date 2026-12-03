import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { publicLineup } from "@/lib/models";

export const alt =
  "Derby — one prompt, three free models, pick the winning answer";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LANE_COLORS: Record<string, string> = {
  groq: "#FF7A5C",
  google: "#4BC8FF",
  openrouter: "#D0F56A",
};

const LANES = publicLineup().map((model) => ({
  name: model.label,
  provider: model.providerLabel,
  color: LANE_COLORS[model.id] ?? "#8B9CFF",
}));

type LoadedFont = {
  name: string;
  data: ArrayBuffer;
  style: "normal";
  weight: 400 | 800;
};

let displayFonts: Promise<LoadedFont[] | null> | null = null;

async function readFont(file: string, weight: 400 | 800) {
  const buffer = await readFile(join(process.cwd(), "assets", file));
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return {
    name: "Archivo",
    data: copy.buffer,
    style: "normal" as const,
    weight,
  };
}

function loadFonts() {
  if (!displayFonts) {
    displayFonts = Promise.all([
      readFont("archivo-400.ttf", 400),
      readFont("archivo-800.ttf", 800),
    ]).catch(() => null);
  }
  return displayFonts;
}

export default async function OpengraphImage() {
  const fonts = await loadFonts();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#05060D",
          backgroundImage:
            "radial-gradient(900px 560px at 6% -12%, rgba(139,156,255,0.22), transparent 62%), radial-gradient(760px 480px at 100% 0%, rgba(183,156,255,0.13), transparent 66%)",
          color: "#EEF0FF",
          padding: "58px 72px 54px",
          fontFamily: "Archivo",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 54,
                height: 54,
                border: "1px solid rgba(139,156,255,0.5)",
                borderRadius: 15,
                background: "rgba(139,156,255,0.16)",
                fontSize: 32,
                fontWeight: 800,
              }}
            >
              D
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 27,
                fontWeight: 800,
                letterSpacing: 6,
              }}
            >
              DERBY
            </div>
          </div>
          <div style={{ display: "flex", color: "#9098BC", fontSize: 20 }}>
            Three free models, one prompt
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 6,
            marginBottom: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 104,
              fontWeight: 800,
              lineHeight: 0.9,
              letterSpacing: -5,
            }}
          >
            <span>Ask once.</span>
            <span style={{ color: "#8B9CFF" }}>Keep the best</span>
            <span>of three.</span>
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 26,
              maxWidth: 880,
              color: "#A6ADCE",
              fontSize: 24,
              lineHeight: 1.35,
            }}
          >
            Watch three free models answer the same prompt in parallel.
            Continue with the one that helped.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {LANES.map((lane) => (
            <div
              key={lane.name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 11,
                padding: "12px 16px",
                border: "1px solid #232A4C",
                borderRadius: 12,
                background: "rgba(11,13,25,0.72)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  width: 3,
                  height: 24,
                  borderRadius: 2,
                  background: lane.color,
                }}
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                }}
              >
                <div style={{ display: "flex", fontSize: 15, fontWeight: 800 }}>
                  {lane.name}
                </div>
                <div style={{ display: "flex", color: "#6B7295", fontSize: 12 }}>
                  {lane.provider}
                </div>
              </div>
            </div>
          ))}
          <div
            style={{
              display: "flex",
              marginLeft: "auto",
              color: "#6B7295",
              fontSize: 16,
              letterSpacing: 1,
            }}
          >
            Free tiers only
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: fonts ?? undefined,
    },
  );
}
