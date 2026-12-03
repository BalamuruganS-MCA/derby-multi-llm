import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Derby — one prompt, three free minds",
    short_name: "Derby",
    description:
      "Race three free LLMs on one prompt, then keep the answer that helped.",
    start_url: "/",
    display: "standalone",
    background_color: "#05060D",
    theme_color: "#05060D",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
