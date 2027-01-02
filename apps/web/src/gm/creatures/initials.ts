import type { Appearance } from "@lucerna/schema";
import type { i18n } from "i18next";
import { drawInitials } from "../../rendering/bitmaps.ts";
import { toInitials } from "../../rendering/initials.ts";

/**
 * The initials as the map shows them, for a creature without a picture: an appearance must have one.
 * See docs/decisions/0021.
 */
export async function drawInitialsPicture(name: string): Promise<File> {
  const bitmap = drawInitials(toInitials(name));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(bitmap);
  return new File([await canvas.convertToBlob()], "initials.png", { type: "image/png" });
}

/** An appearance with the name that the program gives to the initials, in any language. */
export function isInitials({ name }: Pick<Appearance, "name">, i18n: i18n): boolean {
  const languages = Object.keys(i18n.options.resources ?? {});
  return languages.some((lng) => i18n.t("gm.creatures.initials", { lng }) === name);
}
