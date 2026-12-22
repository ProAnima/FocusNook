import type { ru } from "./ru";
import type { tourRu } from "./tour";

export type Dictionary = Record<keyof typeof ru, string>;

export type TranslationKey = keyof typeof ru | keyof typeof tourRu;
