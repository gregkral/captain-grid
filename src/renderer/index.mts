/**
 * The renderer's entry, as VS Code loads it: an ES module, and so the one
 * that can say where it is, which the viewer's bundle is beside (`main.ts`).
 */
import { renderer } from "./main.ts";

export const activate = (context: Parameters<typeof renderer>[1]) =>
  renderer(import.meta.url, context);
