import Image from "next/image";
import type { ReactElement } from "react";

/** What importing a photo file gives a page: its address, and its width and height in pixels, read from the file by the build. */
export type PhotoFile = { src: string; width: number; height: number };

/** The width a photo is drawn at: its column's, about 420-480px, from `lg` (64rem) up, and the whole screen's below it. A slight over-estimate costs bytes, never sharpness. */
const SIZES = "(min-width: 64rem) 480px, 100vw";

/**
 * A photo: Next's image component for a file in public/photos/ that the page imports, with its alternative text from the
 * catalog. Next's image service sends each browser a copy sized to the width the photo is drawn at, in AVIF or WebP as the
 * browser takes (`images.formats` in next.config.ts). Without `crop` the photo is shown whole, at the file's own proportions,
 * whatever they are: it fills its column's width, its height follows, and nothing crops it. With `crop="4:3"` it is cut to
 * that one shape, centred. The file's width and height go on the element, so the browser holds the photo's space before the
 * file arrives and the text under it does not move. It loads straight away, as the top photo on a phone must not come in after
 * the text. It has the 8px radius. A photo that fails shows its alternative text where the photo is.
 */
export function Photo({ file, alt, crop }: { file: PhotoFile; alt: string; crop?: "4:3" }): ReactElement {
  return (
    <Image
      src={file}
      alt={alt}
      sizes={SIZES}
      loading="eager"
      className={crop ? "aspect-4/3 w-full rounded-md object-cover" : "h-auto w-full rounded-md"}
    />
  );
}
