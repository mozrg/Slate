import { flushSync } from "react-dom";

type Doc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };
const NAME = "instance-hero";
const mark = (id: string | null, name: string) => {
  if (!id) return;
  const card = document.querySelector<HTMLElement>(`[data-instance="${CSS.escape(id)}"]`);
  card?.style.setProperty("view-transition-name", name);
};
const still = () => document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

if (typeof document !== "undefined" && "startViewTransition" in document) document.documentElement.classList.add("has-vt");

/** Cross-fades between pages; an instance card grows into its page and shrinks back. */
export function morph(instanceId: string | null, update: () => void) {
  const doc = document as Doc;
  if (!doc.startViewTransition || still()) return update();
  mark(instanceId, NAME);
  const transition = doc.startViewTransition(() => {
    mark(instanceId, "");
    flushSync(update);
    // Back in the library the card takes the shape of the page header again.
    if (!document.querySelector(".instance-hero")) mark(instanceId, NAME);
  });
  void transition.finished.catch(() => {}).finally(() => mark(instanceId, ""));
}
